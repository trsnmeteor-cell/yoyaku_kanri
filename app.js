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

  /* 店舗の一覧と、店舗ごとの予約 */
  const STORES = 'room-board-stores';
  const first = { id: 'sanjo', name: '三条河原町店', rooms: Core.DEFAULT_ROOMS };
  let shops = { current: first.id, list: [first] };
  try {
    const v = JSON.parse(localStorage.getItem(STORES));
    if (v && Array.isArray(v.list) && v.list.length) shops = v;
  } catch (e) { /* 初回 */ }
  // 最初から登録しておく店舗（端末に保存済みの一覧にも追加する）
  [{ id: 'honten', name: '河原町本店', rooms: Core.parseRooms('201-213, 302-320, 323-328, 401-431, 501-512') },
    { id: 'shijo', name: '四条河原町店', rooms: Core.parseRooms('801-816, 901-930') },
    { id: 'sjk', name: 'SJK河原町本店', rooms: Core.parseRooms('601-620, 701, 703-708, 801-821') },
    { id: 'yamashina', name: '山科駅前店', rooms: Core.parseRooms('1-36') },
    { id: 'kyotoeki', name: '京都駅前店', rooms: Core.parseRooms('601-640, 701-735') },
    { id: 'doshisha', name: '同志社前店', rooms: Core.parseRooms('1-37') },
    { id: 'rokujizo', name: '六地蔵店', rooms: Core.parseRooms('101-107, 201-233') },
    { id: 'kusatsu', name: '草津駅東口店', rooms: Core.parseRooms('201-207, 301-308, 401-404, 501-507, 601-608, 701-707') },
    { id: 'momoyama', name: '桃山御陵前店', rooms: Core.parseRooms('301-316, 401-404, 504-516') },
    { id: 'kyodai', name: '京大BOX店', rooms: Core.parseRooms('101-104, 201-212, 301-314') },
    { id: 'ishiyama', name: '石山駅直結店', rooms: Core.parseRooms('401-416, 501-508, 601-612') },
    { id: 'oumiya', name: '京都河原町近江屋店', rooms: Core.parseRooms('101-106, 201-210, 301-314') },
    { id: 'ehub', name: 'E-HUB KYOTO店', rooms: Core.parseRooms('202-212, 301-312, 401-412, 501, 601-612, 701-708') },
    { id: 'kiyamachi', name: 'Night Out 木屋町店', rooms: Core.parseRooms('201-214, 301-310, 401-411') },
    { id: 'nijo', name: '二条駅前店', rooms: Core.parseRooms('1-27') }].forEach(p => {
    const same = shops.list.find(s => s.id === p.id || s.builtin === p.id || s.name === p.name);
    if (!same) shops.list.push(Object.assign({ builtin: p.id }, p));
    else if (!same.builtin) Object.assign(same, { rooms: p.rooms, builtin: p.id }); // 手で追加していた同名の店舗
  });
  const shop = () => shops.list.find(s => s.id === shops.current) || shops.list[0];
  // 三条河原町店は以前の版の保存先をそのまま使う
  const dataKey = id => id === 'sanjo' ? KEY : `${KEY}:${id}`;
  let state, date;

  function loadStore() {
    Core.setRooms(shop().rooms);
    state = { items: [], failed: [] };
    try { state = Object.assign(state, JSON.parse(localStorage.getItem(dataKey(shop().id)))); } catch (e) { /* 初回 */ }
    // 3日より前の予約（お客様情報）は自動で消す
    const limit = new Date(Date.now() - 3 * 86400e3).toISOString().slice(0, 10);
    state.items = state.items.filter(b => b.date >= limit);
    date = state.items.some(b => b.date === today()) || !state.items.length ? today() : state.items[state.items.length - 1].date;
  }
  loadStore();
  let editing = null;

  function save() {
    try { localStorage.setItem(dataKey(shop().id), JSON.stringify(state)); }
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

  /* 表示する予約と利用中。利用中と同じお客様の予約は1本にまとめる */
  function entries() {
    const list = state.items.filter(b => b.date === date).map(b => ({ b, r: Core.resolve(b) }));
    const u = state.inuse;
    if (!u || u.date !== date) return list;
    u.rooms.filter(x => x.end != null).forEach(x => {
      // 精算中は早めの退室もあるので、いま利用している時間帯の予約と合わせる
      const i = list.findIndex(({ b, r }) => !b.inuse && b.room === x.room && (x.paying
        ? r.start < u.at - 5 && (r.pending ? Math.max(u.at, ...r.options.map(o => o.end)) : r.end) >= u.at - 30
        : r.start <= u.at + 20 && x.end > r.start &&
          (r.pending ? r.options.map(o => o.end) : [r.end]).some(e => Math.abs(e - x.end) <= 30)));
      const hit = i >= 0 ? list.splice(i, 1)[0] : null;
      list.push({
        b: { inuse: x, date, room: x.room, nameImg: hit ? hit.b.nameImg : '' },
        r: x.paying
          // 退室時間は画面の時刻。入室時刻が不明な部屋は直前30分を塗る
          ? { start: hit ? hit.r.start : u.at - 30, end: u.at, type: 'inuse', pending: false, options: [] }
          : { start: hit ? Math.min(hit.r.start, u.at) : u.at, end: Math.max(x.end, u.at + 5), type: 'inuse', pending: false, options: [] }
      });
    });
    return list;
  }

  const newFloor = i => i > 0 && Math.floor(Core.ROOMS[i] / 100) !== Math.floor(Core.ROOMS[i - 1] / 100);

  function render() {
    const dates = [...new Set([date, ...state.items.map(b => b.date)])].sort();
    $('date').replaceChildren(...dates.map(d => new Option(label(d), d, false, d === date)));

    const items = entries();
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
      const line = el('div', 'line' + (newFloor(i) ? ' floor' : ''));
      const track = el('div', 'track');
      line.append(el('div', 'no', room), track);
      (byRoom[room] || []).forEach(({ b, r, clash }) => {
        const bar = el('button', `bar ${r.pending ? 'pending' : r.type}${clash ? ' clash' : ''}`);
        bar.style.left = pct(r.start) + '%';
        bar.style.width = Math.max(pct(r.end) - pct(r.start), .8) + '%';
        const kind = r.pending ? '要選択' : b.inuse && b.inuse.paying ? '精算中' : Core.TYPES[r.type].short;
        const range = `${Core.fmt(r.start)}〜${r.pending ? '?' : Core.fmt(r.end)}`;
        bar.title = `${room} ${kind} ${range}${clash ? '（同じ部屋で時間が重複）' : ''}`;
        bar.setAttribute('aria-label', bar.title);
        // 短い利用中は終了時刻を優先して表示
        const brief = b.inuse && r.end - r.start < 150;
        if (brief) bar.classList.add('brief'); // 時刻は枠の右側に出して切れないようにする
        const paid = b.inuse && b.inuse.paying;
        bar.append(el('span', '', brief ? `〜${Core.fmt(r.end)}` : paid ? range : `${kind} ${range}`));
        if (b.nameImg) bar.append(image(b.nameImg, '代表者名'));
        bar.onclick = () => (b.inuse ? removeInUse(b.inuse) : openEditor(b));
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
    const lost = items.filter(it => !Core.ROOMS.includes(it.b.room));
    if (lost.length) {
      todo.push(el('h2', '', `この店舗の部屋番号にない予約（${lost.length}件）`));
      lost.forEach(({ b, r }) => {
        const row = el('div', 'ask');
        const btn = el('button', 'btn', '部屋を直す');
        btn.onclick = () => openEditor(b);
        row.append(el('b', '', b.room), el('span', '', Core.fmt(r.start) + '〜'), btn);
        todo.push(row);
      });
    }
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
    const noTime = state.inuse && state.inuse.date === date ? state.inuse.rooms.filter(x => x.end == null) : [];
    if (noTime.length) {
      todo.push(el('h2', '', `利用中で終了時刻を読めない部屋（${noTime.length}件）`));
      noTime.forEach(x => {
        const row = el('div', 'ask');
        const btn = el('button', 'btn', '終了時刻を入力');
        btn.onclick = () => {
          const t = Core.parseTime(prompt(`${x.room}号室の終了時刻（例 19:00）`) || '');
          if (!t) return;
          x.end = Core.axisStart(t.start); save(); render();
        };
        row.append(el('b', '', x.room), btn);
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

    $('legend').replaceChildren(...['early', 'day', 'evening', 'night', 'pack', 'late', 'fixed', 'other', 'inuse', 'pending'].map(k => {
      const s = el('span');
      s.append(el('i', k), k === 'pending' ? '要選択' : Core.TYPES[k].name);
      return s;
    }), el('b', '', `予約 ${state.items.filter(b => b.date === date).length}件`));
    const u = state.inuse;
    if (u && u.date === date) $('legend').append(el('b', '', `利用中 ${u.rooms.length}部屋（${Core.fmt(u.at)}時点）`));
  }

  /* ---------- 修正・追加 ---------- */
  const form = $('form');
  const hhmm = m => m == null ? '' : String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  const toMin = v => v ? v.split(':').reduce((h, m) => h * 60 + +m, 0) : null;
  const fillRooms = () => form.room.replaceChildren(new Option('選択', ''), ...Core.ROOMS.map(r => new Option(r, r)));
  fillRooms();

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
    if (state.inuse && state.inuse.date === date) delete state.inuse;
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
      const lab = el('button', 'pick');
      lab.type = 'button'; lab.id = 'slot' + (i + 1); lab.disabled = busy;
      lab.onclick = () => openPasteBox(i);
      lab.append(el('b', '', i + 1), s ? image(s.url, `画像${i + 1}`) : el('span', '', '画像を登録'));
      box.append(lab);
      if (s && !busy) {
        const x = el('button', 'remove', '×');
        x.setAttribute('aria-label', `画像${i + 1}を外す`);
        x.onclick = () => setSlot(i, null);
        box.append(x);
      }
      return box;
    }));
    $('apply').disabled = busy || !slots.some(Boolean);
    $('store').disabled = $('storeEdit').disabled = $('inuseBtn').disabled = busy;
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

  /* 枠を押すと貼り付けボックスを開く */
  let pasteSlot = 0;
  function putPasted(i, file) {
    setSlot(i, file);
    $('status').textContent = `画像${i + 1}を登録しました。「反映」を押すと更新されます`;
  }
  function openPasteBox(i) {
    pasteSlot = i;
    $('pasteTitle').textContent = i === 'inuse' ? '利用中の画面を登録' : `画像${i + 1}を登録`;
    $('pasteArea').textContent = '';
    $('pasteMsg').textContent = '';
    $('paster').showModal();
    $('pasteArea').focus();
  }
  async function fromArea(files) {
    let file = [...files].find(f => f.type.startsWith('image/'));
    if (!file) {
      // 画像が <img> として入る端末向け
      const img = $('pasteArea').querySelector('img');
      if (img) try { file = await (await fetch(img.src)).blob(); } catch (e) { /* 下で案内 */ }
    }
    $('pasteArea').textContent = '';
    if (file && file.type.startsWith('image/')) { $('paster').close(); if (!busy) pasteSlot === 'inuse' ? registerInUse(file) : putPasted(pasteSlot, file); }
    else $('pasteMsg').textContent = '画像が見つかりません。画像をコピーしてから貼り付けてください';
  }
  $('pasteArea').addEventListener('paste', e => {
    e.stopPropagation();
    if (e.clipboardData.files.length) { e.preventDefault(); fromArea(e.clipboardData.files); }
    else setTimeout(() => fromArea([]), 100);
  });
  $('pasteArea').addEventListener('beforeinput', e => { if (!e.inputType.startsWith('insertFromPaste')) e.preventDefault(); });
  $('pasteCancel').onclick = () => $('paster').close();
  $('pasteFile').onchange = e => { if (e.target.files[0]) fromArea([e.target.files[0]]); e.target.value = ''; };

  /* ---------- 利用中登録 ---------- */
  function removeInUse(x) {
    if (!confirm(`${x.room}号室の「利用中」を消しますか？`)) return;
    state.inuse.rooms = state.inuse.rooms.filter(o => o !== x);
    save(); render();
  }

  async function registerInUse(file) {
    busy = true; renderSlots();
    try {
      const res = await OCR.readInUse(file, m => { $('status').textContent = m; });
      if (!res.rooms.length && !res.cleaning) throw new Error(`「${shop().name}」の部屋番号が読めません。店舗と画像を確認してください。`);
      const now = new Date();
      let at = res.clock != null ? res.clock : now.getHours() * 60 + now.getMinutes();
      if (at < 300) at += 1440;
      date = today();
      state.inuse = { date, at, rooms: res.rooms.map(x => ({ room: x.room, paying: !!x.paying, end: x.paying ? at : x.remain == null ? null : Core.inUseEnd(at, x.remain) })) };
      save();
      const bad = res.rooms.filter(x => x.remain == null && !x.paying).length;
      const paying = res.rooms.filter(x => x.paying).length;
      $('status').textContent = `利用中 ${res.rooms.length}部屋を登録しました` + (paying ? `／うちセルフ精算中 ${paying}部屋` : '') +
        (res.cleaning ? `／精算後清掃 ${res.cleaning}部屋は空室` : '') +
        (bad ? `／時刻の要確認 ${bad}件` : '') +
        (res.unknownRoom ? `／部屋番号が読めず除外 ${res.unknownRoom}件` : '') +
        (res.clock == null ? '／画面の時刻が読めず、端末の時刻で計算しました' : '');
    } catch (e) {
      $('status').textContent = `利用中は変更していません。${e.message}`;
    }
    busy = false; renderSlots(); render();
  }
  $('inuseBtn').onclick = () => openPasteBox('inuse');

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
      // 別の店舗の画像などで1件も反映できない場合は、今の予約を残す
      if (!items.length && rest.length) throw new Error(`部屋番号を確認できた予約がありません。「${shop().name}」の画像か確認してください。`);
      state = { items, failed: rest, inuse: state.inuse };
      date = items.length ? items.map(b => b.date).sort()[0] : today();
      save();
      slots.forEach((s, i) => setSlot(i, null));
      $('status').textContent = `${items.length}件に更新しました` + (dup ? `／重複 ${dup}件を除外` : '') + (rest.length ? `／要確認 ${rest.length}件` : '');
    } catch (e) {
      $('status').textContent = `予約は変更していません（画像${at}）。${e.message}`;
    }
    busy = false; renderSlots(); render();
  };

  document.addEventListener('paste', e => {
    if (!$('paster').open) return register(e.clipboardData.files);
    e.preventDefault();
    fromArea(e.clipboardData.files);
  });
  document.addEventListener('dragover', e => { e.preventDefault(); document.body.classList.add('drag'); });
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) document.body.classList.remove('drag'); });
  document.addEventListener('drop', e => { e.preventDefault(); document.body.classList.remove('drag'); $('paster').open ? fromArea(e.dataTransfer.files) : register(e.dataTransfer.files); });
  renderSlots();

  /* ---------- 切り取り（表全体を1枚の画像にする） ---------- */
  /* 代表者名の余白を切り、背景を白、文字を黒にする */
  function cleanName(img) {
    const c = el('canvas');
    c.width = img.width; c.height = img.height;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const data = g.getImageData(0, 0, c.width, c.height), d = data.data;
    let x0 = c.width, x1 = -1, y0 = c.height, y1 = -1;
    for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
      const i = (y * c.width + x) * 4;
      const lum = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
      const v = Math.max(0, Math.min(255, (lum - 40) * 255 / 100));
      d[i] = d[i + 1] = d[i + 2] = v;
      if (v < 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    }
    if (x1 < 0) return null;
    g.putImageData(data, 0, 0);
    const out = el('canvas');
    out.width = x1 - x0 + 5; out.height = y1 - y0 + 5;
    const o = out.getContext('2d');
    o.fillStyle = '#fff'; o.fillRect(0, 0, out.width, out.height);
    o.drawImage(c, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 2, 2, x1 - x0 + 1, y1 - y0 + 1);
    return out;
  }

  async function drawBoard() {
    // 送信先で縮小されても読めるよう、幅に対して行と文字を大きくする
    const W = 2400, HEAD = 48, ROW = 40, LEFT = 76, BAR = ROW - 4;
    const cv = el('canvas');
    cv.width = W; cv.height = HEAD + ROW * Core.ROOMS.length + 2;
    const g = cv.getContext('2d');
    const css = getComputedStyle(document.documentElement);
    const color = k => css.getPropertyValue('--' + k).trim();
    const box = (x, y, w, h, c) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
    const x = min => LEFT + pct(min) / 100 * (W - LEFT);
    const font = size => `700 ${size}px "BIZ UDPGothic","Hiragino Sans","Meiryo",system-ui,sans-serif`;
    g.textBaseline = 'middle';

    const items = entries().sort((a, c) => a.r.start - c.r.start);
    const names = new Map();
    await Promise.all(items.filter(({ b }) => b.nameImg).map(async ({ b }) => {
      const i = new Image(); i.src = b.nameImg;
      try { await i.decode(); const n = cleanName(i); if (n) names.set(b, n); } catch (e) { /* 名前なしで描く */ }
    }));

    box(0, 0, W, cv.height, '#fff');
    Core.ROOMS.forEach((room, n) => { if (n % 2 === 0) box(LEFT, HEAD + n * ROW, W, ROW, '#f1f4f7'); });
    for (let m = Core.DAY_START; m < Core.DAY_END; m += 30) box(x(m), HEAD, m % 60 ? 1 : 2, cv.height, m % 60 ? '#d3dae1' : '#8f9dab');

    box(0, 0, W, HEAD, '#16324f');
    g.font = font(28); g.fillStyle = '#fff';
    g.fillText('部屋', 10, HEAD / 2);
    for (let h = 8; h < 29; h++) {
      box(x(h * 60), 8, 2, HEAD - 16, '#7f9ab5');
      g.fillStyle = '#fff'; g.fillText(h >= 24 ? '翌' + (h - 24) : String(h), x(h * 60) + 8, HEAD / 2);
    }

    Core.ROOMS.forEach((room, n) => {
      const y = HEAD + n * ROW, mid = y + ROW / 2 + 1;
      box(0, y + ROW - 1, W, 1, '#c3ccd6');
      if (newFloor(n)) box(0, y - 2, W, 4, '#16324f');
      g.font = font(28); g.fillStyle = '#000'; g.textAlign = 'center';
      g.fillText(room, LEFT / 2, mid);
      g.textAlign = 'left';
      const list = items.filter(it => it.b.room === room);
      let last = 0;
      // 先に色を塗り、その上に文字を書く
      list.forEach(({ r }) => {
        const x0 = x(r.start), w = Math.max(x(r.end) - x0, 10);
        box(x0, y + 2, w, BAR, color(r.pending ? 'early' : r.type));
        if (r.pending) for (let s = x0 + 12; s < x0 + w; s += 24) box(s, y + 2, Math.min(12, x0 + w - s), BAR, '#fff');
        const clash = r.start < last; last = Math.max(last, r.end);
        if (r.pending || clash) { g.strokeStyle = clash ? '#d00000' : '#d9480f'; g.lineWidth = 3; g.strokeRect(x0 + 1.5, y + 3.5, w - 3, BAR - 3); }
      });
      let used = LEFT;
      list.forEach(({ b, r }, i) => {
        const x0 = x(r.start), x1 = Math.max(x(r.end), x0 + 10);
        const limit = i + 1 < list.length ? Math.max(x(list[i + 1].r.start), x0 + 40) : W;
        const kind = r.pending ? '要選択' : b.inuse && b.inuse.paying ? '' : Core.TYPES[r.type].short;
        const range = `${Core.fmt(r.start)}〜${r.pending ? '?' : Core.fmt(r.end)}`;
        g.font = font(24);
        const brief = b.inuse && r.end - r.start < 150; // 短い利用中は終了時刻だけ
        let text = brief ? `〜${Core.fmt(r.end)}` : `${kind} ${range}`.trim();
        const pic = names.get(b);
        let ph = 30, pw = pic ? pic.width * ph / pic.height : 0;
        let need = g.measureText(text).width + (pic ? pw + 10 : 0) + 12;
        if (!brief && need > limit - x0) { text = range; need = g.measureText(text).width + (pic ? pw + 10 : 0) + 12; }
        // 時間は色の中に、入りきらない名前は色の右側に書く（色を隠さない）
        const timeW = g.measureText(text).width;
        const left = Math.max(used, Math.min(x0, limit - timeW - 12));
        const room_ = Math.max(limit - left - 8, 20);
        const tw = Math.min(timeW, room_);
        const inside = left >= x0 && left + tw + 8 <= x1;
        if (!inside || r.pending) box(left + 2, y + 5, tw + 8, BAR - 6, '#fff');
        g.fillStyle = inside && !r.pending && ['night', 'pack', 'late', 'inuse'].includes(r.type) ? '#fff' : '#000';
        g.fillText(text, left + 6, mid, room_);
        used = left + tw + 12;
        if (pic) {
          // 色の中に収まらなければ右の空きへ。空きがなければ左側、最後に色の中で縮小
          let at = used;
          if (at + pw + 4 > x1 && Math.max(used, x1 + 4) + pw <= limit) at = Math.max(used, x1 + 4);
          if (at + pw > limit && left - pw - 6 >= (i ? x(list[i - 1].r.end) : LEFT)) at = left - pw - 6;
          const space = at < left ? pw : limit - at - 2;
          if (space >= 40) {
            const k = Math.min(1, space / pw);
            g.drawImage(pic, at, mid - ph * k / 2 - 1, pw * k, ph * k);
            used = Math.max(used, at + pw * k + 4);
          }
        }
      });
    });
    return cv;
  }

  let shot = null;
  const say = text => { $('shotMsg').textContent = text; };
  function copy(blob) {
    const done = () => say('コピーしました。LINEなどに貼り付けできます');
    const fail = () => say('自動でコピーできませんでした。「保存」か、画像の長押し（右クリック）でコピーしてください');
    try { navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]).then(done, fail); }
    catch (e) { fail(); }
  }

  $('shot').onclick = () => {
    const blob = drawBoard().then(cv => new Promise(ok => cv.toBlob(ok, 'image/png')));
    say('画像を作成中…');
    copy(blob); // ボタンを押した直後でないとコピーが許可されない
    blob.then(b => {
      if (shot) URL.revokeObjectURL($('shotImg').src);
      shot = new File([b], `yoyaku-${shop().name.replace(/[\\/:*?"<>|]/g, '')}-${date}.png`, { type: 'image/png' });
      const url = URL.createObjectURL(b);
      $('shotImg').src = url;
      $('shotSave').href = url;
      $('shotSave').download = shot.name;
      $('shotShare').hidden = !(navigator.canShare && navigator.canShare({ files: [shot] }));
      $('preview').showModal();
    });
  };
  $('shotCopy').onclick = () => copy(Promise.resolve(shot));
  $('shotShare').onclick = () => navigator.share({ files: [shot] }).catch(() => {});
  $('shotClose').onclick = () => $('preview').close();

  /* ---------- 店舗の選択と設定 ---------- */
  const sf = $('storeForm');
  let target = null; // 編集中の店舗（null は新規）
  const saveShops = () => { try { localStorage.setItem(STORES, JSON.stringify(shops)); } catch (e) { $('status').textContent = '店舗を保存できませんでした'; } };
  const fillStores = () => $('store').replaceChildren(...shops.list.map(s => new Option(s.name, s.id, false, s.id === shop().id)));

  function switchStore(id) {
    shops.current = id; saveShops();
    slots.forEach((s, i) => setSlot(i, null)); // 別の店舗の画像を反映しないように外す
    loadStore(); fillStores(); fillRooms(); render();
    $('status').textContent = `${shop().name}を表示しています`;
  }
  function editStore(s) {
    target = s;
    $('storeTitle').textContent = s ? '店舗の設定' : '新しい店舗';
    sf.storeName.value = s ? s.name : '';
    sf.rooms.value = s ? Core.roomsText(s.rooms) : '';
    $('storeMsg').textContent = '';
    $('storeDel').hidden = !s || s.id === 'sanjo' || !!s.builtin;
    $('storeNew').hidden = !s;
    if (!$('stores').open) $('stores').showModal();
  }
  $('store').onchange = e => switchStore(e.target.value);
  $('storeEdit').onclick = () => editStore(shop());
  $('storeNew').onclick = () => editStore(null);
  $('storeCancel').onclick = () => $('stores').close();
  sf.addEventListener('submit', e => {
    e.preventDefault();
    const name = sf.storeName.value.trim(), rooms = Core.parseRooms(sf.rooms.value);
    const error = !name ? '店舗名を入力してください'
      : shops.list.some(s => s !== target && s.name === name) ? '同じ店舗名があります'
      : !rooms ? '部屋番号は「101-108」や「101, 102」の形で入力してください' : '';
    if (error) { $('storeMsg').textContent = error; return; }
    if (target) Object.assign(target, { name, rooms });
    else { target = { id: uid(), name, rooms }; shops.list.push(target); }
    $('stores').close();
    switchStore(target.id);
  });
  $('storeDel').onclick = () => {
    if (!confirm(`${target.name}と、その予約を削除します。よろしいですか？`)) return;
    localStorage.removeItem(dataKey(target.id));
    shops.list = shops.list.filter(s => s !== target);
    $('stores').close();
    switchStore(shops.list[0].id);
  };
  fillStores();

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
