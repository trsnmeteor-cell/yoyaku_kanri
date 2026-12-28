(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const KEY = 'room-board-v1';
  const SPAN = Core.DAY_END - Core.DAY_START;
  const WEEK = '日月火水木金土';

  const today = () => {
    const d = new Date(Date.now() - 5 * 3600e3); // 5時までは前日の営業日
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  };

  let state = { items: [], failed: [] };
  try { state = Object.assign(state, JSON.parse(localStorage.getItem(KEY))); } catch (e) { /* 初回 */ }
  // 3日より前の予約（お客様情報）は自動で消す
  const limit = new Date(Date.now() - 3 * 86400e3).toISOString().slice(0, 10);
  state.items = state.items.filter(b => b.date >= limit);
  let date = state.items.some(b => b.date === today()) || !state.items.length ? today() : state.items[state.items.length - 1].date;
  let editing = null;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch (e) { $('status').textContent = '保存できませんでした（端末の空き容量を確認してください）'; }
  }
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const label = d => { const [y, m, n] = d.split('-').map(Number); return `${m}/${n}（${WEEK[new Date(y, m - 1, n).getDay()]}）`; };
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const image = (src, alt) => { const i = el('img'); i.src = src; i.alt = alt; return i; };
  const pct = min => (Math.min(Math.max(min, Core.DAY_START), Core.DAY_END) - Core.DAY_START) / SPAN * 100;

  /* 予約番号が同じなら同じ予約。番号がない行は日付・部屋・時間で判定 */
  function isSame(a, b) {
    if (a.rsv && b.rsv) return a.rsv === b.rsv;
    return a.date === b.date && a.room === b.room && a.start === b.start && (!a.no || !b.no || a.no === b.no || a.end === b.end);
  }

  /* 重複していたら後の画像の内容で上書きして false を返す */
  function addUnique(list, b) {
    const i = list.findIndex(o => isSame(o, b));
    if (i < 0) { list.push(Object.assign({ id: uid(), choice: '' }, b)); return true; }
    list[i] = Object.assign({}, list[i], b, { id: list[i].id, choice: list[i].choice, rsv: b.rsv || list[i].rsv });
    return false;
  }

  function render() {
    const dates = [...new Set([date, ...state.items.map(b => b.date)])].sort();
    $('date').replaceChildren(...dates.map(d => new Option(label(d), d, false, d === date)));

    const items = state.items.filter(b => b.date === date).map(b => ({ b, r: Core.resolve(b) }));
    const byRoom = {};
    items.forEach(it => (byRoom[it.b.room] = byRoom[it.b.room] || []).push(it));
    Object.values(byRoom).forEach(list => {
      list.sort((a, c) => a.r.start - c.r.start);
      list.forEach((a, i) => list.slice(i + 1).forEach(c => { if (c.r.start < a.r.end) a.clash = c.clash = true; }));
    });

    const head = el('div', 'line head'), ht = el('div', 'track');
    head.append(el('div', 'no', '部屋'), ht);
    for (let h = 8; h < 29; h++) {
      const s = el('span', '', h >= 24 ? '翌' + (h - 24) : String(h));
      s.style.left = pct(h * 60) + '%';
      ht.append(s);
    }

    const now = new Date();
    let nowMin = now.getHours() * 60 + now.getMinutes();
    if (nowMin < 300) nowMin += 1440;

    const lines = Core.ROOMS.map((room, i) => {
      const line = el('div', 'line' + (i && room.endsWith('01') ? ' floor' : ''));
      const track = el('div', 'track');
      line.append(el('div', 'no', room), track);
      (byRoom[room] || []).forEach(({ b, r, clash }) => {
        const bar = el('button', `bar ${r.pending ? 'pending' : r.type}${clash ? ' clash' : ''}`);
        bar.style.left = pct(r.start) + '%';
        bar.style.width = Math.max(pct(r.end) - pct(r.start), .8) + '%';
        const kind = r.pending ? '要選択' : Core.TYPES[r.type].short;
        const range = `${Core.fmt(r.start)}〜${r.pending ? '?' : Core.fmt(r.end)}`;
        bar.title = `${room} ${kind} ${range}${clash ? '（同じ部屋で時間が重複）' : ''}`;
        bar.setAttribute('aria-label', bar.title);
        bar.append(el('span', '', `${kind} ${range}`));
        if (b.nameImg) bar.append(image(b.nameImg, '代表者名'));
        bar.onclick = () => openEditor(b);
        track.append(bar);
      });
      if (date === today() && nowMin >= Core.DAY_START && nowMin <= Core.DAY_END) {
        const n = el('div', 'now'); n.style.left = pct(nowMin) + '%'; track.append(n);
      }
      return line;
    });
    $('board').replaceChildren(head, ...lines);

    /* 選択・確認が必要なもの */
    const todo = [];
    const pending = items.filter(it => it.r.pending);
    if (pending.length) {
      todo.push(el('h2', '', `フリータイムを選んでください（${pending.length}件）`));
      pending.sort((a, c) => a.b.room - c.b.room).forEach(({ b, r }) => {
        const row = el('div', 'ask');
        row.append(el('b', '', b.room), el('span', '', Core.fmt(r.start) + '〜'));
        if (b.nameImg) row.append(image(b.nameImg, '代表者名'));
        r.options.forEach(o => {
          const btn = el('button', 'btn', `${Core.TYPES[o.type].name}（〜${Core.fmt(o.end)}）`);
          btn.onclick = () => { b.choice = o.type; save(); render(); };
          row.append(btn);
        });
        if (!r.options.length) { const btn = el('button', 'btn', '終了時間を入力'); btn.onclick = () => openEditor(b); row.append(btn); }
        todo.push(row);
      });
    }
    if (state.failed.length) {
      todo.push(el('h2', '', `読み取れなかった行（${state.failed.length}件）：押して入力してください`));
      state.failed.forEach(f => {
        const row = el('div', 'ask');
        const btn = el('button', 'btn', '入力する');
        btn.onclick = () => openEditor(f, true);
        const skip = el('button', 'btn', '無視');
        skip.onclick = () => { state.failed = state.failed.filter(x => x !== f); save(); render(); };
        row.append(image(f.rowImg, '読み取れなかった行'), btn, skip);
        todo.push(row);
      });
    }
    $('todo').replaceChildren(...todo);

    $('legend').replaceChildren(...['early', 'day', 'evening', 'night', 'pack', 'late', 'fixed', 'other', 'pending'].map(k => {
      const s = el('span');
      s.append(el('i', k), k === 'pending' ? '要選択' : Core.TYPES[k].name);
      return s;
    }), el('b', '', `予約 ${items.length}件`));
  }

  /* ---------- 修正・追加 ---------- */
  const form = $('form');
  const hhmm = m => m == null ? '' : String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const toMin = v => v ? v.split(':').reduce((h, m) => h * 60 + +m, 0) : null;
  form.room.replaceChildren(new Option('選択', ''), ...Core.ROOMS.map(r => new Option(r, r)));

  function choices(selected) {
    const s = toMin(form.start.value);
    const opts = s == null || form.end.value || !form.date.value ? [] : Core.candidates(form.date.value, s);
    form.choice.replaceChildren(
      new Option(form.end.value ? '時間指定' : opts.length > 1 ? '未選択' : '自動判定', ''),
      ...opts.map(o => new Option(`${Core.TYPES[o.type].name}（〜${Core.fmt(o.end)}）`, o.type)));
    form.choice.value = opts.some(o => o.type === selected) ? selected : '';
  }
  ['date', 'start', 'end'].forEach(n => form[n].addEventListener('input', () => choices(form.choice.value)));

  function openEditor(b, isFailed) {
    editing = b ? { b, isFailed } : null;
    $('formTitle').textContent = b && !isFailed ? '予約の修正' : '予約の追加';
    const src = b && (b.rowImg || b.nameImg);
    $('formImg').hidden = !src;
    if (src) $('formImg').src = src;
    form.date.value = (b && b.date) || date;
    form.room.value = (b && b.room) || '';
    form.rsv.value = (b && b.rsv) || '';
    form.rsv.placeholder = '例：073T27325';
    form.rsv.setCustomValidity('');
    form.start.value = hhmm(b ? b.start : null);
    form.end.value = hhmm(b ? b.end : null);
    choices(b && b.choice);
    $('del').hidden = !b;
    $('editor').showModal();
  }

  form.rsv.addEventListener('input', () => form.rsv.setCustomValidity(''));
  form.addEventListener('submit', e => {
    const typed = form.rsv.value.trim();
    const rsv = typed ? Core.parseRsv(typed) : '';
    if (rsv === null) {
      e.preventDefault();
      form.rsv.setCustomValidity('予約番号は 073T27325 の形式で入力してください');
      form.rsv.reportValidity();
      return;
    }
    const other = rsv && state.items.find(o => o.rsv === rsv && (!editing || o !== editing.b));
    if (other) {
      e.preventDefault();
      form.rsv.setCustomValidity(`この予約番号は ${other.room} 号室で登録済みです`);
      form.rsv.reportValidity();
      return;
    }
    const v = {
      rsv,
      date: form.date.value, room: form.room.value,
      start: toMin(form.start.value), end: toMin(form.end.value), choice: form.choice.value
    };
    if (editing && !editing.isFailed) Object.assign(editing.b, v);
    else {
      const base = editing ? editing.b : {};
      if (editing) state.failed = state.failed.filter(x => x !== editing.b);
      state.items.push(Object.assign({ id: uid(), no: '', nameImg: '' }, base, v, { rowImg: '' }));
    }
    date = v.date; save(); render();
  });
  $('cancel').onclick = () => $('editor').close();
  $('del').onclick = () => {
    state.items = state.items.filter(x => x !== editing.b);
    state.failed = state.failed.filter(x => x !== editing.b);
    $('editor').close(); save(); render();
  };
  $('add').onclick = () => openEditor(null);
  $('clear').onclick = () => {
    if (!confirm(label(date) + ' の予約をすべて消します。よろしいですか？')) return;
    state.items = state.items.filter(b => b.date !== date);
    state.failed = [];
    save(); render();
  };
  $('date').onchange = e => { date = e.target.value; render(); };

  /* ---------- 画像の登録と反映 ---------- */
  const slots = [null, null, null];
  let busy = false;

  function setSlot(i, file) {
    if (slots[i]) URL.revokeObjectURL(slots[i].url);
    slots[i] = file ? { file, url: URL.createObjectURL(file) } : null;
    renderSlots();
  }

  function renderSlots() {
    $('slotList').replaceChildren(...slots.map((s, i) => {
      const box = el('div', 'slot' + (s ? ' full' : ''));
      const lab = el('label');
      const input = el('input', 'sr');
      input.type = 'file'; input.accept = 'image/*'; input.id = 'file' + (i + 1); input.disabled = busy;
      input.onchange = () => { if (input.files[0]) setSlot(i, input.files[0]); };
      lab.append(el('b', '', i + 1), s ? image(s.url, `画像${i + 1}`) : el('span', '', '画像を登録'), input);
      box.append(lab);
      if (s && !busy) {
        const x = el('button', '', '×');
        x.setAttribute('aria-label', `画像${i + 1}を外す`);
        x.onclick = () => setSlot(i, null);
        box.append(x);
      }
      return box;
    }));
    $('apply').disabled = busy || !slots.some(Boolean);
  }

  /* 貼り付け・ドロップ・共有は空いている枠へ順に入れる */
  function register(files) {
    if (busy) return;
    const list = [...files].filter(f => f.type.startsWith('image/'));
    if (!list.length) return;
    let over = 0;
    list.forEach(f => { const i = slots.indexOf(null); if (i < 0) over++; else setSlot(i, f); });
    $('status').textContent = over ? '登録は3枚までです。×で外してから登録してください' : '「反映」を押すと更新されます';
  }

  $('apply').onclick = async () => {
    busy = true; renderSlots();
    const items = [], failed = [];
    let at = 0, dup = 0;
    try {
      for (let i = 0; i < slots.length; i++) {
        if (!slots[i]) continue;
        at = i + 1;
        const res = await OCR.read(slots[i].file, m => { $('status').textContent = `画像${at}：${m}`; });
        res.bookings.forEach(b => { if (!addUnique(items, b)) dup++; });
        failed.push(...res.failed);
      }
      // 全画像を読めた場合だけ置き換える。同じ予約で選んだフリータイムは引き継ぐ
      items.forEach(b => {
        const old = state.items.find(o => isSame(o, b) && o.start === b.start && o.end === b.end);
        if (old) b.choice = old.choice;
      });
      // 読み取れなかった行でも、登録済みの予約番号なら除く
      const rest = failed.filter((f, i) => !f.rsv || (!items.some(o => o.rsv === f.rsv) && failed.findIndex(o => o.rsv === f.rsv) === i));
      state = { items, failed: rest };
      date = items.length ? items.map(b => b.date).sort()[0] : today();
      save();
      slots.forEach((s, i) => setSlot(i, null));
      $('status').textContent = `${items.length}件に更新しました` + (dup ? `／重複 ${dup}件を除外` : '') + (rest.length ? `／要確認 ${rest.length}件` : '');
    } catch (e) {
      $('status').textContent = `画像${at}を読めないため、予約は変更していません。${e.message}`;
    }
    busy = false; renderSlots(); render();
  };

  document.addEventListener('paste', e => register(e.clipboardData.files));
  document.addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drag'); });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
  document.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); register(e.dataTransfer.files); });
  renderSlots();

  render();
  setInterval(() => { if (!$('editor').open) render(); }, 60000);

  /* 共有メニューから受け取った画像 */
  async function takeShared() {
    if (!('caches' in window)) return;
    const c = await caches.open('room-board-shared');
    const keys = await c.keys();
    const files = [];
    for (const k of keys) { files.push(await (await c.match(k)).blob()); await c.delete(k); }
    register(files);
  }

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(takeShared).catch(() => {});
})();
