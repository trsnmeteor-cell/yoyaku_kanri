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

  window.OCR = { read };
})();
