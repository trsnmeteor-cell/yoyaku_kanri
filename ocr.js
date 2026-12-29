/* 画像 → 予約一覧。文字認識は端末内で実行（画像は送信しない） */
(function () {
  'use strict';
  const CDN = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
  let workerPromise = null;

  function loadScript(src) {
    return new Promise((ok, ng) => {
      const s = document.createElement('script');
      s.src = src; s.onload = ok;
      s.onerror = () => { s.remove(); ng(new Error('文字認識の部品を読み込めません。初回はネット接続が必要です。')); };
      document.head.appendChild(s);
    });
  }

  function getWorker() {
    if (!workerPromise) workerPromise = (async () => {
      if (!window.Tesseract) await loadScript(CDN);
      const w = await window.Tesseract.createWorker('eng');
      await w.setParameters({ tessedit_pageseg_mode: '7' });
      return w;
    })().catch(e => { workerPromise = null; throw e; });
    return workerPromise;
  }

  function crop(src, x0, y0, x1, y1, scale) {
    const c = document.createElement('canvas');
    const pad = 12;
    c.width = (x1 - x0) * scale + pad * 2;
    c.height = (y1 - y0) * scale + pad * 2;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = 'high';
    g.drawImage(src, x0, y0, x1 - x0, y1 - y0, pad, pad, (x1 - x0) * scale, (y1 - y0) * scale);
    return c;
  }

  /* 背景色（白・灰・水色）を飛ばして白黒にする */
  function binarize(c) {
    const g = c.getContext('2d');
    const img = g.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 < 125 ? 0 : 255;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  async function read(file, onProgress) {
    const bmp = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width; canvas.height = bmp.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    const table = Core.findTable(ctx.getImageData(0, 0, bmp.width, bmp.height));
    if (!table || !table.rows.length) throw new Error('予約一覧の表が見つかりません。見出し行（店舗名〜処理）が全部写ったスクリーンショットを使ってください。');

    onProgress('文字認識を準備中…');
    const worker = await getWorker();
    const { cols, rows, headerHeight } = table;
    const n = cols.length;
    const bookings = [], failed = [];

    for (let i = 0; i < rows.length; i++) {
      onProgress(`読み取り中 ${i + 1} / ${rows.length} 行`);
      const [ya, yb] = rows[i];
      const y0 = Math.max(0, ya - 3), y1 = Math.min(bmp.height, yb + 4);
      // 拡大率と白黒化を変えて読み、妥当な結果が2回一致したら採用
      const read1 = async (col, parse, chars = '0123456789:/~-') => {
        await worker.setParameters({ tessedit_char_whitelist: chars });
        const votes = new Map();
        for (const [scale, bw] of [[3, true], [4, false], [2, false], [4, true], [3, false]]) {
          let c = crop(canvas, cols[col][0], y0, cols[col][1], y1, scale);
          if (bw) c = binarize(c);
          const v = parse((await worker.recognize(c)).data.text.trim());
          if (v == null || v === '') continue;
          const key = JSON.stringify(v);
          const hit = votes.get(key) || { v, n: 0 };
          hit.n++; votes.set(key, hit);
          if (hit.n >= 2) return v;
        }
        const best = [...votes.values()].sort((a, b) => b.n - a.n)[0];
        return best ? best.v : null;
      };
      const picture = (col, type) => crop(canvas, cols[col][0], y0, cols[col][1], y1, 1).toDataURL(type);

      const date = await read1(1, Core.parseDate);
      const time = await read1(2, Core.parseTime);
      const no = (await read1(3, Core.digits)) || '';
      const room = (await read1(n - 2, t => { const d = Core.digits(t); return Core.ROOMS.includes(d) ? d : null; })) || '';

      const rsv = (await read1(n - 3, Core.parseRsv, '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ')) || '';

      // 区分が「web」以外で代表者名が空の行は「その他」
      const [nx0, nx1] = cols[4];
      const px = ctx.getImageData(nx0, y0, nx1 - nx0, y1 - y0).data;
      let dark = 0;
      for (let k = 0; k < px.length; k += 4) if (px[k] < 100 && px[k + 1] < 100 && px[k + 2] < 100) dark++;

      const b = {
        date, no, room, rsv,
        start: time ? time.start : null,
        end: time ? time.end : null,
        other: dark < headerHeight / 3,
        nameImg: dark < headerHeight / 3 ? '' : picture(4, 'image/png'),
        rowImg: ''
      };
      if (!date || !time || !room) {
        b.rowImg = crop(canvas, cols[1][0], y0, cols[n - 2][1], y1, 1).toDataURL('image/jpeg', 0.85);
        failed.push(b);
      } else bookings.push(b);
    }
    return { bookings, failed };
  }

  /* ---------- 利用中の画面（部屋のマス目） ---------- */
  /* 利用中の部屋 = 部屋番号の欄に色（緑・青など）が付いたマス */
  function findCards(img) {
    const { width: W, height: H, data: d } = img;
    const color = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      // 濃い色のほか、薄い赤の番号欄も対象にする
      const paleRed = r > 240 && g > 185 && g < 225 && b > 190 && b < 230 && r - g > 28;
      color[i] = Math.max(r, g, b) - Math.min(r, g, b) > 70 || paleRed ? 1 : 0;
    }
    const found = [], stack = [];
    for (let s = 0; s < W * H; s++) {
      if (color[s] !== 1) continue;
      let x0 = W, x1 = 0, y0 = H, y1 = 0, area = 0;
      color[s] = 2; stack.push(s);
      while (stack.length) {
        const p = stack.pop(), x = p % W, y = (p - x) / W;
        area++;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (const q of [x > 0 ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) {
          if (q >= 0 && q < W * H && color[q] === 1) { color[q] = 2; stack.push(q); }
        }
      }
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      // 番号欄は横:縦がおよそ2:1（時刻のラベルはもっと横長）
      if (w >= 20 && w / h >= 1.6 && w / h <= 2.35 && area > w * h * 0.5) found.push({ bx: x0, by: y0, bw: w, bh: h });
    }
    if (!found.length) return [];
    // 番号欄の大きさは中央値を基準にする（紫の「18」などの大きいマークを除く）
    const median = list => list.slice().sort((a, b) => a - b)[list.length >> 1];
    const bw = median(found.map(c => c.bw)), bh = median(found.map(c => c.bh));
    const good = found.filter(c => Math.abs(c.bw - bw) <= bw * 0.08 && Math.abs(c.bh - bh) <= bh * 0.15);

    // 見つかった欄からマス目の位置を割り出し、全マスを調べる（見出し文字とつながった欄も拾う）
    const lines = values => {
      const groups = [];
      values.sort((a, b) => a - b).forEach(v => {
        const g = groups[groups.length - 1];
        if (g && v - g[g.length - 1] <= 4) g.push(v); else groups.push([v]);
      });
      const pos = groups.map(median);
      const gaps = pos.slice(1).map((v, i) => v - pos[i]);
      const pitch = Math.min(...gaps.filter(g => g > bh * 2));
      const all = pos.slice(0, 1);
      pos.slice(1).forEach(v => {
        const last = all[all.length - 1], n = Math.max(1, Math.round((v - last) / pitch));
        for (let i = 1; i <= n; i++) all.push(Math.round(last + (v - last) * i / n));
      });
      return all;
    };
    const filled = (x0, y0) => {
      let n = 0;
      for (let y = y0; y < y0 + bh; y++) for (let x = x0; x < x0 + bw; x++) {
        const i = (y * W + x) * 4, r = d[i], g = d[i + 1], b = d[i + 2];
        if (Math.max(r, g, b) - Math.min(r, g, b) > 70 || (r > 240 && g > 185 && g < 225 && b > 190 && b < 230 && r - g > 28)) n++;
      }
      return n / (bw * bh);
    };
    const cards = [];
    const w = Math.round(bw * 2.44);
    for (const by of lines(good.map(c => c.by))) for (const bx of lines(good.map(c => c.bx))) {
      if (filled(bx, by) > 0.5) cards.push({ bx, by, bw, bh, w, x: Math.round(bx - bw * 1.42), y: by + bh + 1 });
    }
    return cards;
  }

  /* 文字の画素を黒、ほかを白にする */
  function mask(c, isText) {
    const g = c.getContext('2d');
    const img = g.getImageData(0, 0, c.width, c.height), d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = isText(d[i], d[i + 1], d[i + 2]) ? 0 : 255;
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    g.putImageData(img, 0, 0);
    return c;
  }
  const lum = (r, g, b) => (r * 299 + g * 587 + b * 114) / 1000;

  /* 枠の背景色（いちばん多い色） */
  function background(ctx, x, y, w, h) {
    const d = ctx.getImageData(x, y, w, h).data, count = new Map();
    let best = [255, 255, 255], n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const key = (d[i] >> 4) * 256 + (d[i + 1] >> 4) * 16 + (d[i + 2] >> 4);
      const m = (count.get(key) || 0) + 1;
      count.set(key, m);
      if (m > n) { n = m; best = [d[i], d[i + 1], d[i + 2]]; }
    }
    return best;
  }

  async function vote(worker, make, parse) {
    const votes = new Map();
    for (const scale of [4, 3, 5, 6, 2]) {
      const v = parse((await worker.recognize(make(scale))).data.text.trim());
      if (v == null) continue;
      const hit = votes.get(v) || { v, n: 0 };
      hit.n++; votes.set(v, hit);
      if (hit.n >= 2) return v;
    }
    const best = [...votes.values()].sort((a, b) => b.n - a.n)[0];
    return best ? best.v : null;
  }

  /* 左上の現在時刻（大きい青文字） */
  async function readClock(worker, canvas, ctx, right) {
    const H = Math.min(canvas.height, Math.round(canvas.height * 0.4));
    if (right < 20) return null;
    const d = ctx.getImageData(0, 0, right, H).data;
    const bands = [];
    let cur = null;
    for (let y = 0; y <= H; y++) {
      let n = 0, x0 = right, x1 = 0;
      if (y < H) for (let x = 0; x < right; x++) {
        const i = (y * right + x) * 4;
        if (d[i + 2] > 130 && d[i] < 110 && d[i + 1] < 110) { n++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
      }
      if (n) {
        cur = cur || { y0: y, x0, x1 };
        cur.y1 = y + 1; cur.x0 = Math.min(cur.x0, x0); cur.x1 = Math.max(cur.x1, x1);
      } else if (cur) { bands.push(cur); cur = null; }
    }
    const band = bands.sort((a, b) => (b.y1 - b.y0) - (a.y1 - a.y0))[0];
    if (!band || band.y1 - band.y0 < 8) return null;
    await worker.setParameters({ tessedit_char_whitelist: '0123456789:' });
    return vote(worker,
      scale => mask(crop(canvas, Math.max(0, band.x0 - 2), Math.max(0, band.y0 - 2), band.x1 + 3, band.y1 + 2, Math.min(scale, 3)), (r, g, b) => lum(r, g, b) < 150),
      t => { const m = t.match(/(\d{1,2}):(\d{2}):\d{2}/); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; });
  }

  async function readInUse(file, onProgress) {
    const bmp = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bmp.width; canvas.height = bmp.height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(bmp, 0, 0);
    const cards = findCards(ctx.getImageData(0, 0, bmp.width, bmp.height));
    if (!cards.length) throw new Error('利用中の部屋が見つかりません。部屋のマス目が並んだ画面のスクリーンショットを使ってください。');

    onProgress('文字認識を準備中…');
    const worker = await getWorker();
    const clock = await readClock(worker, canvas, ctx, Math.min(Math.round(canvas.width * 0.25), ...cards.map(c => c.x - 4)));
    const rooms = [];
    let unknownRoom = 0, cleaning = 0;
    for (let i = 0; i < cards.length; i++) {
      onProgress(`利用中を読み取り中 ${i + 1} / ${cards.length} 部屋`);
      const { x, y, w, bx, by, bw, bh } = cards[i];
      const at = k => Math.round(w * k);
      // 番号欄の背景色と違う画素を文字とする
      const nx = bx + 1, ny = by, nw = bw - 2, nh = bh;
      const bg = background(ctx, nx, ny, nw, nh);
      // 番号欄が赤 = 精算後清掃。空室なので利用中にしない
      if (bg[0] > 180 && bg[1] < 90 && bg[2] < 90) { cleaning++; continue; }
      // 余白が文字扱いにならないよう、拡大する前に白黒にする
      const label = document.createElement('canvas');
      label.width = nw; label.height = nh;
      label.getContext('2d').drawImage(canvas, nx, ny, nw, nh, 0, 0, nw, nh);
      mask(label, (r, g, b) => Math.abs(r - bg[0]) + Math.abs(g - bg[1]) + Math.abs(b - bg[2]) > 180);
      await worker.setParameters({ tessedit_char_whitelist: '0123456789' });
      const room = await vote(worker,
        scale => crop(label, 0, 0, nw, nh, scale),
        t => { const d = Core.digits(t); return Core.ROOMS.includes(d) ? d : null; });
      if (!room) { unknownRoom++; continue; }
      // 番号欄が黄色 = セルフ精算中。残り時間は使わない
      if (bg[0] > 220 && bg[1] > 220 && bg[2] < 100) { rooms.push({ room, remain: null, paying: true }); continue; }
      // 本文の右側：残り時間
      await worker.setParameters({ tessedit_char_whitelist: '0123456789:' });
      const remain = await vote(worker,
        scale => mask(crop(canvas, x + at(0.5), y + at(0.135), x + w, y + at(0.31), scale), (r, g, b) => lum(r, g, b) < 150),
        Core.parseRemain);
      rooms.push({ room, remain });
    }
    return { clock, rooms, unknownRoom, cleaning };
  }

  window.OCR = { read, readInUse };
})();
