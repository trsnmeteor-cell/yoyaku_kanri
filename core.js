/* 判定ルールと表の解析（ブラウザ / Node 共通） */
(function (root) {
  'use strict';

  const ROOMS = [];
  [[1, 8], [2, 15], [3, 13], [4, 16], [5, 15]].forEach(([floor, n]) => {
    for (let i = 1; i <= n; i++) ROOMS.push(String(floor * 100 + i));
  });

  const DAY_START = 8 * 60;   // 表示開始 8:00
  const DAY_END = 29 * 60;    // 表示終了 翌5:00
  const hm = (h, m) => h * 60 + (m || 0);

  const TYPES = {
    early:   { name: '早朝ﾌﾘｰﾀｲﾑ', short: '早朝' },
    day:     { name: '昼ﾌﾘｰﾀｲﾑ',   short: '昼' },
    evening: { name: '夕方ﾌﾘｰﾀｲﾑ', short: '夕方' },
    night:   { name: '夜ﾌﾘｰﾀｲﾑ',   short: '夜' },
    pack:    { name: 'ナイトパック', short: 'ナイト' },
    late:    { name: '深夜ﾌﾘｰﾀｲﾑ', short: '深夜' },
    fixed:   { name: '時間指定',     short: '' },
    other:   { name: 'その他',       short: 'その他' },
    inuse:   { name: '利用中',       short: '利用中' }
  };

  /* date: 'YYYY-MM-DD' */
  function eveningEnd(date) {
    const [y, m, d] = date.split('-').map(Number);
    if ((m === 12 && d >= 29) || (m === 1 && d <= 3)) return hm(21);
    const w = new Date(y, m - 1, d).getDay();
    return (w === 5 || w === 6) ? hm(21) : hm(22);
  }

  /* start: 0:00 からの分 (0〜1439)。該当するフリータイムをすべて返す */
  function candidates(date, start) {
    const s = start % 1440, out = [];
    const within = (a, b) => s >= a && s <= b;
    if (within(hm(5), hm(10, 59))) out.push({ type: 'early', end: hm(14) });
    if (within(hm(11), hm(16))) out.push({ type: 'day', end: hm(19) });
    if (within(hm(15), hm(18, 59))) out.push({ type: 'evening', end: eveningEnd(date) });
    if (within(hm(19), hm(22, 59))) out.push({ type: 'night', end: hm(29) });
    // 翌10:00（0時以降の受付は同じ営業日の翌10:00）
    if (s >= hm(22) || s <= hm(4, 59)) out.push({ type: 'pack', end: hm(34) });
    if (s >= hm(23) || s <= hm(2, 59)) out.push({ type: 'late', end: hm(29) });
    return out;
  }

  /* 営業日の時間軸に変換。0:00〜4:59 は翌日扱い */
  const axisStart = s => (s < hm(5) ? s + 1440 : s);

  /* 予約 → 塗る範囲 */
  function resolve(b) {
    const start = axisStart(b.start);
    if (b.end != null) {
      let end = b.end;
      while (end <= start) end += 1440;
      return { start, end, type: b.other ? 'other' : 'fixed', pending: false, options: [] };
    }
    const options = candidates(b.date, b.start);
    const chosen = options.find(o => o.type === b.choice) || (options.length === 1 ? options[0] : null);
    if (chosen) return { start, end: chosen.end, type: chosen.type, pending: false, options };
    // 未選択：確実に埋まっている時間（一番早い終了まで）だけ仮表示
    const end = options.length ? Math.min(...options.map(o => o.end)) : start + 60;
    return { start, end, type: null, pending: true, options };
  }

  const fmt = min => (min >= 1440 ? '翌' : '') + Math.floor((min % 1440) / 60) + ':' + String(min % 60).padStart(2, '0');

  /* ---------- 表の位置検出 ---------- */
  function findTable(img) {
    const { width: W, height: H, data } = img;
    const lum = (x, y) => { const i = (y * W + x) * 4; return (data[i] * 299 + data[i + 1] * 587 + data[i + 2] * 114) / 1000; };
    const neutral = (x, y) => { const i = (y * W + x) * 4; return Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) < 14; };
    const headerGray = (x, y) => { const v = lum(x, y); return v >= 158 && v <= 180 && neutral(x, y); };

    // 見出し行 = 灰色(169)が横に長く続く帯
    const bands = [];
    let from = -1;
    for (let y = 0; y <= H; y++) {
      let hit = false;
      if (y < H) {
        let n = 0;
        for (let x = 0; x < W; x += 2) if (headerGray(x, y)) n++;
        hit = n > W * 0.5 * 0.4;
      }
      if (hit && from < 0) from = y;
      if (!hit && from >= 0) { if (y - from >= 14) bands.push([from, y - 1]); from = -1; }
    }
    if (!bands.length) return null;
    const [top, bottom] = bands[0];
    const h = bottom - top + 1;

    let left = W, right = 0;
    const midY = top + 2;
    for (let x = 0; x < W; x++) if (headerGray(x, midY)) { left = Math.min(left, x); right = Math.max(right, x); }

    // 列の区切り = 見出しの高さいっぱいの明るい縦線
    const seps = [];
    let run = -1;
    for (let x = left + 3; x <= right - 3; x++) {
      let n = 0;
      for (let y = top + 1; y < bottom; y++) if (lum(x, y) > 205) n++;
      const hit = n >= (h - 2) * 0.9;
      if (hit && run < 0) run = x;
      if (!hit && run >= 0) { seps.push(Math.round((run + x - 1) / 2)); run = -1; }
    }
    const edges = [left, ...seps, right + 1];
    const cols = [];
    for (let i = 0; i < edges.length - 1; i++) if (edges[i + 1] - edges[i] > h * 0.6) cols.push([edges[i] + 2, edges[i + 1] - 2]);
    if (cols.length < 13) return null;

    // 行 = 「ご利用時間」列で文字がある帯
    const [tx0, tx1] = cols[2];
    const rows = [];
    from = -1;
    for (let y = bottom + 2; y <= H; y++) {
      let n = 0;
      if (y < H) for (let x = tx0; x < tx1; x++) if (lum(x, y) < 110) n++;
      if (n > 0 && from < 0) from = y;
      if (n === 0 && from >= 0) {
        const th = y - from;
        if (th >= h * 0.25 && th <= h * 0.9) rows.push([from, y - 1]);
        from = -1;
      }
    }
    return { cols, rows, headerHeight: h };
  }

  /* ---------- OCR結果の解釈 ---------- */
  const digits = s => String(s).replace(/\D/g, '');

  function parseDate(text) {
    const d = digits(text);
    const m = d.match(/(20\d\d).{0,1}?(0[1-9]|1[0-2])\D?(0[1-9]|[12]\d|3[01])$/);
    const p = d.length === 8 ? [d.slice(0, 4), d.slice(4, 6), d.slice(6)] : m ? [m[1], m[2], m[3]] : null;
    if (!p || +p[1] < 1 || +p[1] > 12 || +p[2] < 1 || +p[2] > 31) return null;
    return p.join('-');
  }

  const toMin = t => {
    const h = +t.slice(0, -2), m = +t.slice(-2);
    return h < 30 && m < 60 ? (h % 24) * 60 + m : null;
  };

  function parseTime(text) {
    const s = String(text).replace(/\s/g, '');
    let t = (s.match(/\d{1,2}[:.]\d{2}/g) || []).map(digits);
    const d = digits(s);
    if (t.length < 2 && d.length >= 8) t = [d.slice(0, 4), d.slice(-4)];
    else if (!t.length && d.length >= 3) t = [d.slice(0, 4)];
    if (!t.length) return null;
    const start = toMin(t[0]);
    const end = t.length > 1 ? toMin(t[1]) : null;
    if (start == null || (t.length > 1 && end == null)) return null;
    return { start, end };
  }

  /* 予約番号（例 073T27325）は中央の英字を読み違えやすいので、前3桁＋後5桁の数字で照合する */
  function parseRsv(text) {
    const s = String(text).toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (s.length !== 8 && s.length !== 9) return null;
    const num = t => t.replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/Z/g, '2').replace(/S/g, '5').replace(/B/g, '8');
    const key = num(s.slice(0, 3)) + num(s.slice(s.length === 9 ? 4 : 3));
    return /^\d{8}$/.test(key) ? key : null;
  }

  const DEFAULT_ROOMS = ROOMS.slice();

  /* "101-108, 201, 202" のような入力を部屋番号の一覧にする。読めない指定があれば null */
  function parseRooms(text) {
    const s = String(text).replace(/[０-９]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/\s*[-~〜～ー－]\s*/g, '-');
    const out = new Set();
    for (const part of s.split(/[\s,、，]+/).filter(Boolean)) {
      const m = part.match(/^([1-9]\d{0,3})(?:-([1-9]\d{0,3}))?$/);
      if (!m) return null;
      const a = +m[1], b = +(m[2] || m[1]);
      if (b < a || b - a > 99) return null;
      for (let n = a; n <= b; n++) out.add(n);
    }
    return out.size && out.size <= 300 ? [...out].sort((x, y) => x - y).map(String) : null;
  }

  /* 一覧を「101-108」の形にまとめる */
  function roomsText(list) {
    const lines = [];
    let from = null, prev = null;
    const flush = () => { if (from != null) lines.push(from === prev ? String(from) : `${from}-${prev}`); };
    list.map(Number).forEach(n => { if (prev == null || n !== prev + 1) { flush(); from = n; } prev = n; });
    flush();
    return lines.join('\n');
  }

  /* 表示中の店舗の部屋番号に入れ替える */
  const setRooms = list => { ROOMS.splice(0, ROOMS.length, ...list); };

  /* 利用中画面：終了時刻 = 画面の時刻 + 残り時間（秒の切り捨て分は5分単位に丸めて吸収） */
  const inUseEnd = (at, remain) => Math.round((at + remain) / 5) * 5;

  function parseRemain(text) {
    const m = String(text).replace(/\s/g, '').match(/^\D?(\d{1,2}):?([0-5]\d)\D?$/);
    return m && +m[1] <= 24 ? +m[1] * 60 + +m[2] : null;
  }

  const api = { inUseEnd, parseRemain, DEFAULT_ROOMS, parseRooms, roomsText, setRooms, parseRsv, ROOMS, TYPES, DAY_START, DAY_END, candidates, resolve, axisStart, fmt, findTable, parseDate, parseTime, digits };
  if (typeof module !== 'undefined') module.exports = api;
  else root.Core = api;
})(this);
