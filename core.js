/* 輪班、假日、排加班的共用邏輯（index.html 與 admin.html 都用這支） */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Core = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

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
  function parse(code) {
    const m = /^(L|FLUX|OG|T|HM|KR)([ABCD])([123])$/.exec(code);
    return m && { post: m[1], team: m[2], no: +m[3] };
  }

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
  const toDay = s => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / 864e5;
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
  // 夜班調班：{date, off, move, back}　move = 當天早班的人 02 調 01 再加 4 小時（前一日 23:00–11:00），back = 中班的人提早 4 小時（11:00–15:00）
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
      if (e.vacant === true) o.vacant = true;    // 缺員（沒有這個欄位就是請假）
      if (CODE_SET.has(e.cover)) o.cover = e.cover;
      else if (shiftOf(parse(e.off).team, day) === '晚' && CODE_SET.has(e.move) && shiftOf(parse(e.move).team, day) === '早') {
        o.move = e.move; if (CODE_SET.has(e.back)) o.back = e.back;
      } else { if (CODE_SET.has(e.front)) o.front = e.front; if (CODE_SET.has(e.back)) o.back = e.back; }
      events.push(o);
    }
    events.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : CODES.indexOf(a.off) - CODES.indexOf(b.off));
    return { updated: raw && typeof raw.updated === 'string' ? raw.updated.replace(/[^\d\-: ]/g, '').slice(0, 16) : '', events };
  }
  const shiftOfEvent = e => shiftOf(parse(e.off).team, toDay(e.date));
  const isFilled = e => !!(e.cover || (e.back && (e.front || e.move)));
  function coversOf(e) {
    const r = [];
    if (e.cover) r.push({ who: e.cover, part: 'full', hours: 8 });
    if (e.front) r.push({ who: e.front, part: 'front', hours: 4 });
    if (e.move) r.push({ who: e.move, part: 'move', hours: 4 });
    if (e.back) r.push({ who: e.back, part: e.move ? 'late' : 'back', hours: 4 });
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

  /* part：full 整班、front 前4、back 後4、
           move 早班的人調去夜班再加 4 小時、late 補他早班空出來的後 4 小時 */
  function seg(day, shift, part, opt) {
    if (part === 'late') return seg(day, '早', 'back', opt);
    if (part === 'move') return { s: day * 1440 + START['晚'], e: day * 1440 + START['晚'] + 720 };
    const s = day * 1440 + START[shift] + (part === 'back' ? 240 : 0);
    return { s, e: s + (part === 'full' ? 480 : 240) + (opt.handover ? HANDOVER : 0) };
  }
  const LOOSE = '沒有相連的班';
  const onLeave = (events, who, day) => { const s = toStr(day); for (const e of events) if (e.off === who && e.date === s) return true; return false; };

  const isMoved = (events, who, day) => { const s = toStr(day); for (const e of events) if (e.move === who && e.date === s) return true; return false; };
  // 當天照原班表上班（沒請假也沒被調走）
  const onDuty = (events, who, day, shift) => shiftOf(parse(who).team, day) === shift && !onLeave(events, who, day) && !isMoved(events, who, day);

  /* 前後 4 小時要接在哪一班：本人原本的班，或他正在代的整班（休假者連上 12 小時）
     回傳那一班的日期；沒有相連的班回傳 null */
  function linkedDay(events, who, day, shift, part) {
    const [d, s] = (part === 'front' ? prevShift : nextShift)(day, shift);
    if (onDuty(events, who, d, s)) return d;
    const date = toStr(d);
    return events.some(e => e.cover === who && e.date === date && shiftOfEvent(e) === s) ? d : null;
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
        const sh = shiftOfEvent(e);
        list.push({ ...seg(d, sh, c.part, opt), date: ownDate(events, who, d, sh, c.part) });
      }
    }
    return list;
  }

  /* 檢查 who 能不能補 day 的 shift（part: full/front/back）
     回傳 { hard, issues }：hard = 時間上不可能；issues = 違反的規則說明 */
  function check(events, who, day, shift, part, options) {
    if (part === 'late') return check(events, who, day, '早', 'back', options);
    const opt = { ...DEFAULTS, ...options }, issues = [], team = parse(who).team;
    if (onLeave(events, who, day)) {
      // 例外：1/5 晚班請假、1/6 晚班銷假的人，1/5 19:00 提早來時間上可行，只提醒、不自動排
      if (part !== 'back' || linkedDay(events, who, day, shift, part) === null) return { hard: true, issues: ['當天請假或缺員'] };
      issues.push('當天請假或缺員');
    }
    if (noOvertime(opt, who, day)) issues.push('不加班');
    if (part === 'move' && !onDuty(events, who, day, '早')) return { hard: true, issues: ['當天不是上早班'] };
    // 調班的人原本的早班要先拿掉
    const others = timeline(part === 'move' ? events.concat({ date: toStr(day), off: who }) : events, who, day, opt);
    const x = { ...seg(day, shift, part, opt), date: ownDate(events, who, day, shift, part) };

    if (others.some(o => Math.min(o.e, x.e) - Math.max(o.s, x.s) > HANDOVER)) return { hard: true, issues: ['該時段已在上班'] };

    if (part === 'move') { /* 原班調動，不需要相連的班 */ }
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
    const h = hours(events, who, mon + '-01', mon + '-31') + (part === 'full' ? 8 : 4);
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
     夜班只排整班；沒有休假者能補時，改由當天早班的人 02 調 01（見 move）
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
      const c = coversOf(e).find(x => x.part !== 'move' && parse(x.who).team === team && parse(x.who).post === post);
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
    const redo = events.filter(e => isMate(e.off) && (!today || e.date >= today) && coversOf(e).every(c => isMate(c.who))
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
    const eq = (a, b) => ['cover', 'front', 'back', 'move'].every(k => a[k] === b[k]);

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
          for (const c of coversOf(e)) { h[c.who] += c.hours; if (parse(c.who).no !== (c.part === 'move' ? no : turn[parse(c.who).team])) other++; }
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
          if (!whole) for (const m of near) if (onDuty(ctx, m, d, '早') && test(m, 'move') === true) {
            const c2 = base.concat(st.picks, blank.slice(1), { date: slot.date, off: slot.off, move: m });
            let got = false;
            for (const b of near) if (onDuty(c2, b, d, '中') && test(b, 'late', c2) === true) { got = true; push({ move: m, back: b }, 0, 2 * EXT); }
            if (!got) push({ move: m }, 4, EXT);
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

  /* 今天以後的請假／缺員照目前規則全部重排。手動指定其他崗位的不動。
     連續的請假當成一段來排，輪流的順序才會對 */
  function replanAll(events, options, today) {
    const redo = events.filter(e => e.date >= today && coversOf(e).every(c => parse(c.who).post === parse(e.off).post));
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
  const rawSeg = (e, c) => seg(toDay(e.date), shiftOfEvent(e), c.part, { handover: false });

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
    if (c.part === 'move') return '02調01+0700~1100';
    if (c.part !== 'full') return timeText(e, c, true);
    const s = shiftOfEvent(e), p = partner(events, e, c);
    return p && p.c.part !== 'full' && p.c.part !== 'move' ? `${NO[s]}+${timeText(p.e, p.c, false)}` : shiftName(s);
  }

  const KEY = { full: 'cover', front: 'front', back: 'back', move: 'move', late: 'back' };
  // 已排好的一筆是否違規（手動調整後給提示用）
  function auditEvent(events, e, options) {
    const out = [];
    for (const c of coversOf(e)) {
      const ctx = events.map(x => {
        if (x !== e) return x;
        const y = { ...x };
        delete y[KEY[c.part]];
        if (c.part === 'move') delete y.back;    // 沒有調班就沒有空出來的早班
        return y;
      });
      const r = check(ctx, c.who, toDay(e.date), shiftOfEvent(e), c.part, options);
      r.issues.forEach(m => out.push(`${label(c.who)}：${m}`));
    }
    return out;
  }

  return { PATTERN, TEAMS, TIMES, POSTS, CODES, postName, label, findCode, HOLIDAYS, DEFAULTS, parse, toDay, toStr, ymd, shiftOf, detail, teamOn, same,
    lunar, normalize, shiftOfEvent, isFilled, coversOf, hours, prevShift, nextShift, check, autoFill, replanAll, auditEvent, partner, shiftName, coverLabel, KEY };
});
