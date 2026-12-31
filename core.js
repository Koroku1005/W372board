/* 輪班、假日、排加班的共用邏輯（index.html 與 admin.html 都用這支） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // 三個地方要一起改：這裡、index.html／admin.html 的 APP_VERSION、sw.js 的 CACHE
  const VERSION = 21;

  // ---------- 班表 ----------
  const PATTERN = ['休','早','早','早','早','早','休','休','晚','晚','晚','晚','晚','休','休','中','中','中','中','中'];
  const TEAMS = ['A','B','C','D'];
  const OFFSET = { A: 0, B: 5, C: 10, D: 15 };
  const REF = Date.UTC(2026, 5, 23) / 864e5;
  // 晚班歸屬「下班那天」：1/5 晚班 = 1/4 23:00 – 1/5 07:10
  const TIMES = { '早': '07:00–15:10', '中': '15:00–23:10', '晚': '前一日 23:00–07:10', '休': '輪休日' };
  const START = { '晚': -60, '早': 420, '中': 900 };   // 相對當日 00:00 的分鐘數
  const HANDOVER = 10;

  const POSTS = { L: [1,3], FLUX: [1,3], OG: [1,3], T: [1,3], HM: [1,2], KR: [1,2,3] };
  const CODES = [];
  for (const p in POSTS) for (const t of TEAMS) for (const n of POSTS[p]) CODES.push(p + t + n);
  const CODE_SET = new Set(CODES);
  const PARSED = new Map(CODES.map(c => { const m = /^([A-Z]+)([ABCD])([123])$/.exec(c); return [c, { post: m[1], team: m[2], no: +m[3] }]; }));
  const parse = code => PARSED.get(code) || null;

  // 畫面上的崗位名稱。資料檔一律存原代號（LA1、TA1），要改名只改這裡
  const POST_NAMES = { L: '領班', T: '傾爐' };
  const postName = p => POST_NAMES[p] || p;
  const label = code => { const p = parse(code); return p ? postName(p.post) + p.team + p.no : code; };
  // 從文字找代號：LA1、領班A1 都認得；找不到回傳 null
  function findCode(text) {
    let t = String(text).trim().toUpperCase();
    for (const p in POST_NAMES) if (t.startsWith(POST_NAMES[p])) t = p + t.slice(POST_NAMES[p].length).trim();
    return CODE_SET.has(t) ? t : null;
  }

  // 日期一律用「自 1970-01-01 起的天數」計算，避開時區問題
  const dayCache = new Map();
  const toDay = s => {
    let d = dayCache.get(s);
    if (d === undefined) dayCache.set(s, d = Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5);
    return d;
  };
  const strCache = new Map();
  const toStr = d => {
    let s = strCache.get(d);
    if (!s) strCache.set(d, s = new Date(d * 864e5).toISOString().slice(0, 10));
    return s;
  };
  const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  const mod20 = n => ((n % 20) + 20) % 20;
  const idxOf = (team, day) => mod20(day - REF + OFFSET[team]);
  const shiftOf = (team, day) => PATTERN[idxOf(team, day)];
  function detail(team, day) {
    const i = idxOf(team, day), shift = PATTERN[i];
    let s = i; while (s > 0 && PATTERN[s - 1] === shift) s--;
    return { shift, day: i - s + 1 };
  }
  const teamOn = (shift, day) => TEAMS.find(t => shiftOf(t, day) === shift);

  // ---------- 國定假日（人事總處辦公日曆；每年公告後在這裡加一年） ----------
  const HOLIDAYS = {
    '2026-01-01':'元旦','2026-02-15':'小年夜','2026-02-16':'除夕','2026-02-17':'春節','2026-02-18':'春節','2026-02-19':'春節','2026-02-20':'補假',
    '2026-02-27':'補假','2026-02-28':'228','2026-04-03':'補假','2026-04-04':'兒童節','2026-04-05':'清明節','2026-04-06':'補假','2026-05-01':'勞動節',
    '2026-06-19':'端午節','2026-09-25':'中秋節','2026-09-28':'教師節','2026-10-09':'補假','2026-10-10':'國慶日','2026-10-25':'光復節','2026-10-26':'補假','2026-12-25':'行憲日',
    '2027-01-01':'元旦','2027-02-04':'小年夜','2027-02-05':'除夕','2027-02-06':'春節','2027-02-07':'春節','2027-02-08':'春節','2027-02-09':'補假','2027-02-10':'補假',
    '2027-02-28':'228','2027-03-01':'補假','2027-04-04':'兒童節','2027-04-05':'清明節','2027-04-06':'補假','2027-04-30':'補假','2027-05-01':'勞動節',
    '2027-06-09':'端午節','2027-09-15':'中秋節','2027-09-28':'教師節','2027-10-10':'國慶日','2027-10-11':'補假','2027-10-25':'光復節','2027-12-24':'補假','2027-12-25':'行憲日','2027-12-31':'補假'
  };

  // ---------- 農曆 ----------
  const TRAD = { '惊':'驚','蛰':'蟄','谷':'穀','满':'滿','种':'種','处':'處','腊':'臘','闰':'閏' };
  const trad = s => (s || '').replace(/[惊蛰谷满种处腊闰]/g, c => TRAD[c]);
  function lunar(lib, y, m, d) {
    const SL = lib && (lib.default || lib);
    if (!SL || !SL.solar2lunar) return { text: '', term: '' };
    try {
      const L = SL.solar2lunar(y, m, d);
      return { text: trad(L.monthCn) + (L.dayCn || ''), term: L.isTerm ? trad(L.term) : '' };
    } catch (e) { console.error(e); return { text: '', term: '' }; }
  }

  // ---------- 公佈資料 ----------
  // 整班：{date, off, cover}　前4後4：{date, off, front, back}　未補：{date, off}
  /* 調班：{date, off, move, front, back}
     move 這個人當天原本上別的班，改來上請假者的班；front／back 補「他空出來那一班」的前4、後4（同一人 = 整班）。
     連環調班再加 move2：move2 改上 move 空出來的班，front／back 就變成補 move2 空出來的那一班
     front 也可以是 move 本人（例如 02 調 01 再加 0700~1100）。舊資料的 02 調 01 沒有 front，視同本人 */
  const canSwap = (who, day, shift) => { const v = shiftOf(parse(who).team, day); return v !== '休' && v !== shift; };
  // 第二個調班的人：上的班要和請假的班、第一個人空出來的班都不同
  const canChain = (off, m1, m2, day) => canSwap(m2, day, shiftOf(parse(off).team, day)) && canSwap(m2, day, shiftOf(parse(m1).team, day));
  function normalize(raw) {
    const seen = new Set(), events = [];
    for (const e of (raw && Array.isArray(raw.events) ? raw.events : [])) {
      if (!e || !/^\d{4}-\d{2}-\d{2}$/.test(e.date) || !CODE_SET.has(e.off)) continue;
      const day = toDay(e.date);
      if (!(day > 0) || toStr(day) !== e.date || shiftOf(parse(e.off).team, day) === '休') continue;
      const k = e.date + e.off;
      if (seen.has(k)) continue;
      seen.add(k);
      const o = { date: e.date, off: e.off };
      if (e.manual === true) o.manual = true;    // 手動排的，自動重排時不動
      if (e.vacant === true) o.vacant = true;    // 缺員（沒有這個欄位就是請假）
      const h = {}; for (const k of ['front', 'back']) if (CODE_SET.has(e[k])) h[k] = e[k];
      if (CODE_SET.has(e.cover)) o.cover = e.cover;
      else if (CODE_SET.has(e.move) && canSwap(e.move, day, shiftOf(parse(e.off).team, day))) {
        const two = CODE_SET.has(e.move2) && canChain(o.off, e.move, e.move2, day);
        // 沒有 front 欄位的舊 02 調 01 = 本人；空字串 = 前4 未補
        const old = e.front === undefined && shiftOf(parse(e.move).team, day) === '早' && shiftOf(parse(e.off).team, day) === '晚';
        o.move = e.move; if (two) o.move2 = e.move2;
        o.front = h.front || (old && !two ? e.move : '');
        if (h.back) o.back = h.back;
      } else Object.assign(o, h);
      events.push(o);
    }
    events.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : CODES.indexOf(a.off) - CODES.indexOf(b.off));
    return { updated: raw && typeof raw.updated === 'string' ? raw.updated.replace(/[^\d\-: ]/g, '').slice(0, 16) : '', events };
  }
  const shiftOfEvent = e => shiftOf(parse(e.off).team, toDay(e.date));
  const isFilled = e => !!(e.cover || (e.front && e.back));
  // 調班的人空出來的班別
  const vacated = e => e.move ? shiftOf(parse(e.move2 || e.move).team, toDay(e.date)) : null;    // 最後空出來、要用 front／back 補的班
  // 每個人實際上的時段：s = 班別，part = full 整班／front 前4／back 後4／swap 調班過來；own = 調班的人自己再多上的 4 小時
  function coversOf(e) {
    const S = shiftOfEvent(e), r = [];
    if (e.cover) return [{ who: e.cover, part: 'full', s: S, hours: 8 }];
    const s = e.move ? vacated(e) : S;
    if (e.move) r.push({ who: e.move, part: 'swap', s: S, hours: 0 });
    if (e.move2) r.push({ who: e.move2, part: 'swap', s: shiftOf(parse(e.move).team, toDay(e.date)), hours: 0 });
    const isOwn = w => !!w && (w === e.move || w === e.move2);
    if (e.front && e.front === e.back) r.push({ who: e.front, part: 'full', s, hours: 8, own: isOwn(e.front) });
    else for (const k of ['front', 'back']) if (e[k]) r.push({ who: e[k], part: k, s, hours: 4, own: isOwn(e[k]) });
    return r;
  }
  function hours(events, who, from, to) {
    let h = 0;
    for (const e of events) if (e.date >= from && e.date <= to) for (const c of coversOf(e)) if (c.who === who) h += c.hours;
    return h;
  }

  // ---------- 規則檢查 ----------
  const DEFAULTS = { minRest: 8, handover: false, maxRun: 6, monthCap: 46, noOT: [] };
  // 不加班名單 noOT：[{ who, from, to }]，to 空白 = 一直有效
  const noOvertime = (opt, who, day) => { const s = toStr(day); return (opt.noOT || []).some(x => x.who === who && x.from <= s && (!x.to || s <= x.to)); };
  const MAX_SHIFT = 720;   // 一次上班最長 12 小時（交接另計）

  // 前一班 / 後一班（回傳日期與班別）
  const prevShift = (d, s) => s === '早' ? [d, '晚'] : s === '中' ? [d, '早'] : [d - 1, '中'];
  const nextShift = (d, s) => s === '早' ? [d, '中'] : s === '中' ? [d + 1, '晚'] : [d, '早'];

  function seg(day, shift, part, opt) {    // part：full／swap 8 小時、front 前4、back 後4
    const s = day * 1440 + START[shift] + (part === 'back' ? 240 : 0);
    return { s, e: s + (part === 'full' || part === 'swap' ? 480 : 240) + (opt.handover ? HANDOVER : 0) };
  }
  const LOOSE = '沒有相連的班';
  const onLeave = (events, who, day) => { const s = toStr(day); for (const e of events) if (e.off === who && e.date === s) return true; return false; };

  const isMoved = (events, who, day) => { const s = toStr(day); for (const e of events) if ((e.move === who || e.move2 === who) && e.date === s) return true; return false; };
  // 當天照原班表上班（沒請假也沒被調走）
  const onDuty = (events, who, day, shift) => shiftOf(parse(who).team, day) === shift && !onLeave(events, who, day) && !isMoved(events, who, day);

  /* 前後 4 小時要接在哪一班：本人原本的班，或他正在代的整班（休假者連上 12 小時）
     回傳那一班的日期；沒有相連的班回傳 null */
  function linkedDay(events, who, day, shift, part) {
    const [d, s] = (part === 'front' ? prevShift : nextShift)(day, shift);
    if (onDuty(events, who, d, s)) return d;
    const date = toStr(d);
    for (const e of events) if (e.date === date && coversOf(e).some(c => c.who === who && c.s === s && (c.part === 'full' || c.part === 'swap'))) return d;
    return null;
  }

  // 歸屬日：整班算那一班的日期；多上的 4 小時跟著相連的那一班
  function ownDate(events, who, day, shift, part) {
    if (part !== 'front' && part !== 'back') return day;
    const l = linkedDay(events, who, day, shift, part);
    return l === null ? day : l;
  }

  function timeline(events, who, day, opt) {
    const team = parse(who).team, list = [];
    for (let d = day - 14; d <= day + 14; d++) {
      const s = shiftOf(team, d);
      if (s !== '休' && onDuty(events, who, d, s)) list.push({ ...seg(d, s, 'full', opt), date: d });
    }
    for (const e of events) {
      const d = toDay(e.date);
      if (Math.abs(d - day) > 14) continue;
      for (const c of coversOf(e)) if (c.who === who) {
        list.push({ ...seg(d, c.s, c.part, opt), date: ownDate(events, who, d, c.s, c.part) });
      }
    }
    return list;
  }

  /* 檢查 who 能不能補 day 的 shift（part: full/front/back）
     回傳 { hard, issues }：hard = 時間上不可能；issues = 違反的規則說明 */
  function check(events, who, day, shift, part, options) {
    const opt = { ...DEFAULTS, ...options }, issues = [], team = parse(who).team;
    if (onLeave(events, who, day)) {
      // 例外：1/5 晚班請假、1/6 晚班銷假的人，1/5 19:00 提早來時間上可行，只提醒、不自動排
      if (part !== 'back' || linkedDay(events, who, day, shift, part) === null) return { hard: true, issues: ['當天請假或缺員'] };
      issues.push('當天請假或缺員');
    }
    if (noOvertime(opt, who, day)) issues.push('不加班');
    const own = shiftOf(team, day);
    if (part === 'swap' && (own === '休' || own === shift || !onDuty(events, who, day, own))) return { hard: true, issues: ['當天沒有別的班可調'] };
    // 調班的人原本的班要先拿掉
    const others = timeline(part === 'swap' ? events.concat({ date: toStr(day), off: who }) : events, who, day, opt);
    const x = { ...seg(day, shift, part, opt), date: ownDate(events, who, day, shift, part) };

    if (others.some(o => Math.min(o.e, x.e) - Math.max(o.s, x.s) > HANDOVER)) return { hard: true, issues: ['該時段已在上班'] };

    if (part === 'swap') { /* 原班調動，不需要相連的班 */ }
    else if (part !== 'full') {
      if (shift === '晚') issues.push('夜班不能前4後4');
      if (linkedDay(events, who, day, shift, part) === null) issues.push(LOOSE);
    } else if (shiftOf(team, day) === '休') {
      // 休假前後緊接著請假，多半人不在，不自動排
      let p = day, n = day;
      while (shiftOf(team, p) === '休') p--;
      while (shiftOf(team, n) === '休') n++;
      if (onLeave(events, who, p) || onLeave(events, who, n)) issues.push('休假前後有請假或缺員');
    } else issues.push('當天不是休假');

    // 相連的時段併成一段，再看長度與前後間隔
    let s = x.s, e = x.e, grew = true;
    const rest = others.slice();
    while (grew) {
      grew = false;
      for (let i = rest.length - 1; i >= 0; i--) if (rest[i].s <= e && rest[i].e >= s) {
        s = Math.min(s, rest[i].s); e = Math.max(e, rest[i].e); rest.splice(i, 1); grew = true;
      }
    }
    if (e - s > MAX_SHIFT + HANDOVER) issues.push('連續上班超過 12 小時');
    let gap = Infinity;
    for (const o of rest) gap = Math.min(gap, o.s >= e ? o.s - e : s - o.e);
    if (gap < opt.minRest * 60) issues.push(`間隔只有 ${Math.floor(gap / 60)} 小時${gap % 60 ? ` ${gap % 60} 分` : ''}`);

    // 歸屬日不能連續 7 天（maxRun = 6）
    const worked = new Set(others.map(o => o.date)); worked.add(x.date);
    let a = x.date, b = x.date;
    while (worked.has(a - 1)) a--;
    while (worked.has(b + 1)) b++;
    if (b - a + 1 > opt.maxRun) issues.push(`歸屬日連續 ${b - a + 1} 天`);

    const mon = toStr(day).slice(0, 7);
    const h = hours(events, who, mon + '-01', mon + '-31') + (part === 'full' ? 8 : part === 'swap' ? 0 : 4);
    if (h > opt.monthCap) issues.push(`當月加班達 ${h} 小時`);
    return { hard: false, issues };
  }

  const same = (off, team) => { const p = parse(off); return p.post + team + p.no; };

  /* 自動排班：同崗位的人輪流，請假者的同號先排。同崗位、日期相近的請假一起重排，回傳 { events, added, changed }
     依序最佳化：1. 缺的時數最少
                 2. 人力代價最低：休假者出來一次算 6，當班的人每多上 1 小時算 1
                    → 一人請假：休假者整班(6) 優於 前4後4(8)
                    → 兩人請假：休假者連上 12 小時＋另一人 4 小時(10) 優於 兩個休假者各 8 小時(12)
                 3. 盡量不動已排好的　4. 同崗位各號輪流（見 turnNo）　5. 加班時數最平均（含近 90 天）
     夜班只排整班；沒有休假者能補時，改由當天早班的人 02 調 01 再加 4 小時；早班也調不出人，才用中班 03 調 01
     today 之前的、手動指定其他崗位的，都不會動 */
  const CALL = 6, EXT = 4;
  /* 輪流：每一股各自輪。第一次用和請假者同號，之後換下一號；隔 3 天以上沒輪到就重新從同號開始。
     調班（02 調 01）不算輪到一次 */
  function turnNo(events, off, team, day) {
    const { post, no } = parse(off), nos = POSTS[post];
    let last = null, at = -1;
    for (const e of events) if (e.off === off) {
      const d = toDay(e.date);
      if (d >= day || day - d > 2 || d <= at) continue;
      const c = coversOf(e).find(x => x.part !== 'swap' && !x.own && parse(x.who).team === team && parse(x.who).post === post);
      if (c) { last = parse(c.who).no; at = d; }
    }
    return last === null ? no : nos[(nos.indexOf(last) + 1) % nos.length];
  }
  function autoFill(events, off, from, to, options, today, vacant) {
    const me = parse(off), mates = CODES.filter(c => parse(c).post === me.post), isMate = c => mates.includes(c);
    const added = [];
    for (let d = toDay(from); d <= toDay(to); d++)
      if (shiftOf(me.team, d) !== '休' && !onLeave(events, off, d)) added.push(vacant ? { date: toStr(d), off, vacant: true } : { date: toStr(d), off });
    if (!added.length) return { events, added, changed: [] };

    // 前後 2 天內、同崗位的既有安排一起重排
    const newDays = added.map(e => toDay(e.date));
    const redo = events.filter(e => !e.manual && isMate(e.off) && (!today || e.date >= today) && coversOf(e).every(c => isMate(c.who))
      && newDays.some(d => Math.abs(d - toDay(e.date)) <= 2));
    const fixed = events.filter(e => !redo.includes(e));
    // 檢查時只需要跟這組人有關的資料
    const base = fixed.filter(e => isMate(e.off) || coversOf(e).some(c => isMate(c.who)));
    const at = (d, s) => d * 1440 + START[s];
    const slots = redo.concat(added).map(old => ({ old, date: old.date, off: old.off, d: toDay(old.date), s: shiftOfEvent(old) }))
      .sort((a, b) => at(a.d, a.s) - at(b.d, b.s) || CODES.indexOf(a.off) - CODES.indexOf(b.off));
    const since = toStr(slots[0].d - 90), past = {};
    for (const m of mates) past[m] = hours(fixed, m, since, '9999');
    const spread = h => mates.reduce((a, m) => a + h[m] * h[m], 0);
    const eq = (a, b) => ['cover', 'front', 'back', 'move', 'move2'].every(k => a[k] === b[k]);

    let beam = [{ picks: [], miss: 0, cost: 0, moved: 0, other: 0, h: past, wait: [] }];
    slots.forEach((slot, i) => {
      const { d, s: shift } = slot, next = [], blank = slots.slice(i).map(x => ({ date: x.date, off: x.off }));
      const no = parse(slot.off).no, now = at(d, shift);
      const near = mates.slice().sort((a, b) => (parse(a).no !== no) - (parse(b).no !== no));    // 同號碼排前面
      const [nd, ns] = nextShift(d, shift), then = at(nd, ns);
      const chain = slots.slice(i + 1).some(x => x.d === nd && x.s === ns);    // 下一班也缺人，休假者可以從這班後半開始連上 12 小時
      const restTeam = teamOn('休', d);
      for (const st of beam) {
        if (st.wait.some(w => w.t < now)) continue;    // 說好要接整班的人沒接到
        const ctx = base.concat(st.picks, blank);
        const turn = {}; for (const t of TEAMS) turn[t] = turnNo(ctx, slot.off, t, d);
        const test = (w, part, c = ctx) => { const q = check(c, w, d, shift, part, options); return !q.hard && (q.issues.length ? q.issues : true); };
        const push = (ev, miss, cost, wait) => {
          const h = { ...st.h }, e = { date: slot.date, off: slot.off, ...(slot.old.vacant && { vacant: true }), ...ev };
          let other = st.other;
          for (const c of coversOf(e)) { h[c.who] += c.hours; if (!c.own && parse(c.who).no !== (c.part === 'swap' ? no : turn[parse(c.who).team])) other++; }
          next.push({ picks: st.picks.concat(e), miss: st.miss + miss, cost: st.cost + cost, other, h, wait: wait || st.wait,
            moved: st.moved + (redo.includes(slot.old) && !eq(e, slot.old) ? 1 : 0) });
        };
        let whole = false;
        // 中班：休假那股前一天已經有人出來補過，這天就改前4後4（補不滿時才再叫休假的人）
        const yday = toStr(d - 1), again = shift === '中' && ctx.some(e => e.off === slot.off && e.date === yday && e.cover && parse(e.cover).team === restTeam);
        for (const w of near) if (parse(w).team === restTeam && test(w, 'full') === true) {
          const left = st.wait.filter(x => !(x.w === w && x.t === now));
          whole = true; push({ cover: w }, 0, left.length < st.wait.length ? 0 : again ? 2 * EXT + 1 : CALL, left);    // 先答應的人，代價已經算過
        }
        if (shift === '晚') {
          // 代價：早班的人調過來最低；早班補得滿就不考慮中班
          let done = whole;
          for (const v of ['早', '中']) {
            if (done) break;
            for (const m of near) if (onDuty(ctx, m, d, v) && test(m, 'swap') === true) {
              const mk = ev => base.concat(st.picks, blank.slice(1), { date: slot.date, off: slot.off, move: m, ...ev });
              const can = (w, part, c) => { const q = check(c, w, d, v, part, options); return !q.hard && !q.issues.length; };
              const own = v === '早', c0 = mk({});
              if (own && !can(m, 'front', c0)) continue;
              const c2 = own ? mk({ front: m }) : c0, [bd, bs] = nextShift(d, v);
              const F = own ? [m] : [null, ...near.filter(w => onDuty(c2, w, d, '早') && can(w, 'front', c2))];
              const B = [null, ...near.filter(w => onDuty(c2, w, bd, bs) && can(w, 'back', c2))];
              for (const f of F) for (const b of B) {
                if (f && b) done = true;
                push({ move: m, front: f || '', ...(b && { back: b }) }, (f ? 0 : 4) + (b ? 0 : 4), (f ? EXT : 0) + (b ? EXT : 0) + (own ? 0 : 1));
              }
            }
          }
          push({}, 8, 0);
          continue;
        }
        // 前4：前一班延長，或休假者正好代完前一班；後4：後一班提早，或休假者接著代下一班
        const [pd, ps] = prevShift(d, shift), F = [[null, 0]], B = [[null, 0]];
        for (const w of near) {
          if (linkedDay(ctx, w, d, shift, 'front') !== null && test(w, 'front') === true) F.push([w, onDuty(ctx, w, pd, ps) ? EXT : 0]);
          if (linkedDay(ctx, w, d, shift, 'back') !== null) { if (test(w, 'back') === true) B.push([w, onDuty(ctx, w, nd, ns) ? EXT : 0]); }
          else if (chain && parse(w).team === restTeam) {
            const q = test(w, 'back');
            if (q && q.length === 1 && q[0] === LOOSE) B.push([w, CALL, { w, t: then }]);
          }
        }
        for (const [f, cf] of F) for (const [b, cb, wait] of B) {
          if (f && f === b) continue;
          const ev = {}; if (f) ev.front = f; if (b) ev.back = b;
          push(ev, (f ? 0 : 4) + (b ? 0 : 4), cf + cb, wait && st.wait.concat(wait));
        }
      }
      next.sort((x, y) => x.miss - y.miss || x.cost - y.cost || x.moved - y.moved || x.other - y.other || spread(x.h) - spread(y.h));
      // 天數多時少留一點候選，手機才不會卡；另外保留沒有「等下一班」的方案，確保最後一定有完整的解
      const size = slots.length > 14 ? 60 : 200;
      beam = next.slice(0, size).concat(next.slice(size).filter(x => !x.wait.length).slice(0, 40));
    });
    const picks = beam.find(b => !b.wait.length).picks;
    const changed = slots.map((x, i) => [x.old, picks[i]]).filter(([o, p]) => redo.includes(o) && !eq(o, p)).map(([, p]) => p);
    return { events: fixed.concat(picks), added: picks.filter(p => added.some(a => a.date === p.date && a.off === p.off)), changed };
  }

  /* 今天以後的請假／缺員照目前規則全部重排。手動排的不動。
     連續的請假當成一段來排，輪流的順序才會對 */
  function replanAll(events, options, today) {
    const redo = events.filter(e => !e.manual && e.date >= today && coversOf(e).every(c => parse(c.who).post === parse(e.off).post));
    let out = events.filter(e => !redo.includes(e));
    const runs = [];
    for (const e of redo.slice().sort((a, b) => a.off === b.off ? (a.date < b.date ? -1 : 1) : CODES.indexOf(a.off) - CODES.indexOf(b.off))) {
      const l = runs[runs.length - 1], d = toDay(e.date);
      let next = null;
      if (l) { next = l.to + 1; while (shiftOf(parse(l.off).team, next) === '休') next++; }
      if (l && l.off === e.off && !!l.vacant === !!e.vacant && next === d) l.to = d;
      else runs.push({ off: e.off, vacant: e.vacant, from: d, to: d });
    }
    runs.sort((a, b) => a.from - b.from);
    for (const x of runs) out = autoFill(out, x.off, toStr(x.from), toStr(x.to), options, today, x.vacant).events;
    return out;
  }

  // ---------- 加班的寫法 ----------
  // 整班 8 小時寫班別「01夜班」；4 小時只寫時間「0700~1100」；休假者連上 12 小時寫「01+0700~1100」
  const NO = { '晚': '01', '早': '02', '中': '03' };
  const shiftName = s => `${NO[s]}${s === '晚' ? '夜' : s}班`;
  const hm = m => { m = ((m % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0'); };
  const rawSeg = (e, c) => seg(toDay(e.date), c.s, c.part, { handover: false });

  // 同一人與這筆相連的另一筆代班（組成 12 小時）；沒有就是 undefined
  function partner(events, e, c) {
    const a = rawSeg(e, c), d = toDay(e.date);
    for (const o of events) if (o !== e && Math.abs(toDay(o.date) - d) <= 1)
      for (const k of coversOf(o)) if (k.who === c.who) {
        const b = rawSeg(o, k);
        if (a.e === b.s || b.e === a.s) return { e: o, c: k };
      }
  }
  // 從前一天晚上開始的 4 小時附上日期，避免跑錯天
  function timeText(e, c, withDate) {
    const d = toDay(e.date), g = rawSeg(e, c), y = toStr(d - 1);
    return `${withDate && g.s < d * 1440 ? `${+y.slice(5, 7)}/${+y.slice(8)} ` : ''}${hm(g.s)}~${hm(g.e)}`;
  }
  function coverLabel(events, e, c) {
    if (c.part === 'swap') {    // 02調01、03調01，自己再多上的 4 小時接在後面
      const own = coversOf(e).filter(x => x.own && x.who === c.who);
      return `${NO[shiftOf(parse(c.who).team, toDay(e.date))]}調${NO[c.s]}` + own.map(x => '+' + (x.part === 'full' ? shiftName(x.s) : timeText(e, x, false))).join('');
    }
    if (c.part === 'front' || c.part === 'back') return timeText(e, c, true);
    const p = partner(events, e, c);
    return p && (p.c.part === 'front' || p.c.part === 'back') ? `${NO[c.s]}+${timeText(p.e, p.c, false)}` : shiftName(c.s);
  }

  // 已排好的一筆是否違規（手動調整後給提示用）
  function auditEvent(events, e, options) {
    const out = [];
    for (const c of coversOf(e)) {
      const ctx = events.map(x => {
        if (x !== e) return x;
        const y = { ...x };
        if (c.part === 'swap') { if (c.who === e.move) delete y.move; delete y.move2; delete y.front; delete y.back; }    // 沒有調班就沒有空出來的班
        else if (c.part !== 'full') delete y[c.part];
        else { delete y.cover; delete y.front; delete y.back; }
        return y;
      });
      const r = check(ctx, c.who, toDay(e.date), c.s, c.part, options);
      r.issues.forEach(m => out.push(`${label(c.who)}：${m}`));
    }
    return out;
  }

  return { VERSION, PATTERN, TEAMS, TIMES, POSTS, CODES, postName, label, findCode, HOLIDAYS, DEFAULTS, parse, toDay, toStr, ymd, shiftOf, detail, teamOn, same,
    lunar, normalize, shiftOfEvent, isFilled, coversOf, hours, prevShift, nextShift, check, autoFill, replanAll, auditEvent, partner, shiftName, coverLabel, vacated, canSwap, canChain };
});
