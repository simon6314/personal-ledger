// 我的帳本 — 大樓頁的加值功能：固定收支一鍵帶入、角色稱號（升職）、成就、月底結算
// 依賴 app.js 與 home.js 的全域：all、allLoaded、accounts、current、todayIso、sheetFromIso、money、esc、toast、
// apiPost、applyLocalChange、removeLocalRecord、loadAll、handleError、hmData_、hmActors、hmSay、hmJoy、hmGo、hmWait、
// hmShowFloor、hmPop、HM_TREE_STAGES、hmTreeStage、HM_ROOM、HM_SPOTS

const PL_FIXED_HIDDEN = 'pl_fixed_hidden_v1';   // 不再提醒的固定項目
const PL_RANK_SEEN = 'pl_rank_seen_v2';         // 每位角色上次看到的稱號等級（升職時慶祝）
const PL_ACH_SEEN = 'pl_ach_seen_v1';           // 已經看過的成就（新解鎖時提示）
const PL_SETTLE_SEEN = 'pl_settle_seen_v1';     // 已經播過結算的月份
const plLoad = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch (e) { return d; } };
const plSave = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } };
const plPad = n => String(n).padStart(2, '0');
const plYM = d => `${d.getFullYear()}-${plPad(d.getMonth() + 1)}`;
const plAmt = r => Number(r.type === '轉帳' ? r.transfer : r.type === '收入' ? r.income : r.expense) || 0;
const plMonthLabel = ym => `${Number(ym.slice(5))} 月`;

// ── 1. 固定收支一鍵帶入 ─────────────────────────────────────
// 自動找出「每個月都會有一次」的項目：最近 4 個月裡至少 3 個月出現（或最近 2 個月都有），
// 而且每個月最多 2 筆（排除午餐這類天天都有的）。金額預設帶上一次的，可以改。
function plFixedKey(r) { return [r.type, r.item, r.account, r.toAccount || ''].join('|'); }
function plFixedCandidates() {
  if (!allLoaded) return [];
  const today = todayIso(), thisYM = today.slice(0, 7);
  const base = new Date(thisYM + '-01T00:00:00');
  const prev = [1, 2, 3, 4].map(i => { const d = new Date(base); d.setMonth(d.getMonth() - i); return plYM(d); });
  const groups = new Map();
  all.forEach(r => {
    if (!r.item || !r.iso || !r.type) return;
    const k = plFixedKey(r), ym = r.iso.slice(0, 7);
    if (!groups.has(k)) groups.set(k, { perMonth: {}, last: null, thisMonth: false });
    const g = groups.get(k);
    g.perMonth[ym] = (g.perMonth[ym] || 0) + 1;
    if (ym === thisYM) g.thisMonth = true;
    if (ym < thisYM && (!g.last || r.iso > g.last.iso)) g.last = r;
  });
  const hidden = new Set(plLoad(PL_FIXED_HIDDEN, []));
  const lastDay = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
  const out = [];
  groups.forEach((g, k) => {
    if (!g.last || g.thisMonth || hidden.has(k)) return;
    const hits = prev.filter(ym => g.perMonth[ym]);
    const regular = hits.length >= 3 || (g.perMonth[prev[0]] && g.perMonth[prev[1]]);
    if (!regular || hits.some(ym => g.perMonth[ym] > 2)) return;
    const day = Math.min(Number(g.last.iso.slice(8)), lastDay);
    out.push({ key: k, rec: g.last, amount: plAmt(g.last), date: `${thisYM}-${plPad(day)}` });
  });
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
function plRenderFixed() {
  const box = document.getElementById('plFixed');
  if (!box) return;
  const isNow = current === sheetFromIso(todayIso());
  const list = isNow ? plFixedCandidates() : [];
  if (!list.length) { box.innerHTML = ''; box.classList.add('hidden'); return; }
  box.classList.remove('hidden');
  const icon = t => (t === '收入' ? '💚' : t === '轉帳' ? '🔁' : '🧾');
  box.innerHTML = `<div class="pl-fixed">
    <div class="pl-fixed-head"><b>📌 這個月還沒記的固定項目</b><small>依前幾個月自動找出，勾選要記的項目，金額可以改</small><button type="button" class="pl-fixed-all" id="plFixedAll">全選</button></div>
    ${list.map((c, i) => `<div class="pl-fixed-row" data-i="${i}">
      <label class="pl-fixed-pick"><input type="checkbox" data-pick="${i}"><span>${icon(c.rec.type)} ${esc(c.rec.item)}<small>${esc(c.rec.type === '轉帳' ? `${c.rec.account} → ${c.rec.toAccount}` : `${c.rec.account}${c.rec.category ? '・' + c.rec.category : ''}`)}</small></span></label>
      <input type="date" value="${c.date}" data-date="${i}" aria-label="日期">
      <input type="number" inputmode="numeric" min="0" value="${c.amount}" data-amt="${i}" aria-label="金額">
      <button type="button" class="pl-fixed-hide" data-hide="${i}" title="不再提醒這個項目">✕</button>
    </div>`).join('')}
    <button type="button" class="btn primary pl-fixed-go" id="plFixedGo" disabled>先勾選要記的項目</button>
  </div>`;
  box.querySelectorAll('[data-hide]').forEach(b => b.addEventListener('click', () => {
    const c = list[+b.dataset.hide];
    const hid = plLoad(PL_FIXED_HIDDEN, []);
    hid.push(c.key); plSave(PL_FIXED_HIDDEN, hid);
    toast(`之後不再提醒「${c.rec.item}」`);
    plRenderFixed();
  }));
  // 預設不勾，勾了幾項按鈕就顯示幾項
  const picks = () => [...box.querySelectorAll('[data-pick]')];
  const sync = () => {
    const n = picks().filter(x => x.checked).length, go = document.getElementById('plFixedGo');
    go.disabled = !n; go.textContent = n ? `記錄勾選的 ${n} 項` : '先勾選要記的項目';
    document.getElementById('plFixedAll').textContent = n === picks().length ? '全不選' : '全選';
  };
  box.querySelectorAll('[data-pick]').forEach(x => x.addEventListener('change', sync));
  document.getElementById('plFixedAll').addEventListener('click', () => { const all = picks().every(x => x.checked); picks().forEach(x => { x.checked = !all; }); sync(); });
  document.getElementById('plFixedGo').addEventListener('click', () => plSaveFixed(list, box));
}
async function plSaveFixed(list, box) {
  const picks = list.map((c, i) => ({ c, i })).filter(({ i }) => box.querySelector(`[data-pick="${i}"]`).checked);
  if (!picks.length) return toast('沒有勾選任何項目');
  const btn = document.getElementById('plFixedGo');
  btn.disabled = true;
  let done = 0;
  try {
    for (const { c, i } of picks) {
      const amount = Math.max(0, Number(box.querySelector(`[data-amt="${i}"]`).value) || 0);
      const date = box.querySelector(`[data-date="${i}"]`).value || c.date;
      if (!amount) continue;
      const r = c.rec, t = r.type;
      const data = {
        date, item: r.item,
        income: t === '收入' ? amount : 0, expense: t === '支出' ? amount : 0, transfer: t === '轉帳' ? amount : 0,
        account: r.account, toAccount: t === '轉帳' ? r.toAccount : '', category: t === '轉帳' ? '' : (r.category || ''),
        note: r.note || '', type: t
      };
      const sheet = sheetFromIso(date);
      const local = applyLocalChange(sheet, data, null);
      try { await apiPost({ action: 'add', sheet, data }); }
      catch (err) { if (local) removeLocalRecord(local); throw err; }
      done++;
    }
    toast(`已記錄 ${done} 筆固定項目 ✓`);
    if (typeof hmSay === 'function') { hmSay('book', `固定項目 ${done} 筆一次記好了 📌`, 3000); hmJoy('book', 900); }
    loadAll().catch(handleError);
  } catch (err) {
    handleError(err);
    loadAll().catch(() => {});
  } finally { btn.disabled = false; }
}

// ── 統計（稱號和成就共用） ─────────────────────────────────
function plStats() {
  const recs = all.filter(r => r.iso && (r.item || plAmt(r)));
  const thisYM = todayIso().slice(0, 7);
  const byMonth = {};
  recs.forEach(r => {
    const ym = r.iso.slice(0, 7);
    const m = byMonth[ym] || (byMonth[ym] = { inc: 0, exp: 0, days: new Set() });
    if (r.type !== '轉帳') { m.inc += Number(r.income) || 0; m.exp += Number(r.expense) || 0; }
    m.days.add(r.iso);
  });
  const done = Object.keys(byMonth).filter(ym => ym < thisYM).sort();     // 已經結束的月份
  const bal = ym => byMonth[ym].inc - byMonth[ym].exp;
  const rateOf = ym => byMonth[ym].inc ? bal(ym) / byMonth[ym].inc : null;
  let posStreak = 0, posBest = 0, posMonths = 0;
  done.forEach(ym => { if (bal(ym) > 0) { posMonths++; posStreak++; posBest = Math.max(posBest, posStreak); } else posStreak = 0; });
  // 連續記帳天數（最長、目前）
  const days = [...new Set(recs.map(r => r.iso))].sort();
  let best = 0, run = 0, prev = null;
  days.forEach(d => {
    const t = new Date(d + 'T00:00:00').getTime();
    run = prev !== null && t - prev === 86400000 ? run + 1 : 1;
    best = Math.max(best, run); prev = t;
  });
  const today = new Date(todayIso() + 'T00:00:00').getTime();
  const cur = prev !== null && (today - prev <= 86400000) ? run : 0;
  const fullMonth = done.some(ym => {
    const [y, m] = ym.split('-').map(Number);
    return byMonth[ym].days.size >= new Date(y, m, 0).getDate();
  });
  const lessThanPrev = done.some((ym, i) => i > 0 && byMonth[ym].exp > 0 && byMonth[ym].exp < byMonth[done[i - 1]].exp);
  const divRecs = recs.filter(r => r.type === '轉帳' && /股息/.test(r.item || ''));
  const yr = todayIso().slice(0, 4);
  const divYear = divRecs.filter(r => r.iso.startsWith(yr)).reduce((s, r) => s + (Number(r.transfer) || 0), 0);
  const d = typeof hmData_ !== 'undefined' && hmData_ ? hmData_ : {};
  const savings = d.savings == null ? null : d.savings;
  // 更多成就用的統計
  const nDays = days.length;
  const perDay = {}; recs.forEach(r => { perDay[r.iso] = (perDay[r.iso] || 0) + 1; });
  const maxDay = Math.max(0, ...Object.values(perDay));
  const cats = new Set(recs.map(r => r.category).filter(Boolean)).size;
  const accs = new Set(recs.flatMap(r => [r.account, r.toAccount]).filter(Boolean)).size;
  const notes = recs.filter(r => (r.note || '').trim()).length;
  const bigExp = recs.reduce((m, r) => Math.max(m, r.type === '轉帳' ? 0 : Number(r.expense) || 0), 0);
  let lessRun = 0, lessBest = 0;
  done.forEach((ym, i) => { if (i > 0 && byMonth[ym].exp > 0 && byMonth[ym].exp < byMonth[done[i - 1]].exp) { lessRun++; lessBest = Math.max(lessBest, lessRun); } else lessRun = 0; });
  const yearsFull = new Set(Object.keys(byMonth).map(ym => ym.slice(0, 4))).size
    && [...new Set(Object.keys(byMonth).map(ym => ym.slice(0, 4)))].some(y => Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`).every(ym => byMonth[ym]));
  const newYear = recs.some(r => r.iso.slice(5) === '01-01');
  const divMonths = new Set(divRecs.filter(r => r.iso.startsWith(yr)).map(r => r.iso.slice(5, 7))).size;
  const divTotal = divRecs.reduce((s, r) => s + (Number(r.transfer) || 0), 0);
  const incMax = done.reduce((m, ym) => Math.max(m, byMonth[ym].inc), 0);
  return {
    nDays, maxDay, cats, accs, notes, bigExp, lessBest, yearsFull, newYear, divMonths, divTotal, incMax,
    total: recs.length,
    months: Object.keys(byMonth).length,
    xfers: recs.filter(r => r.type === '轉帳').length,
    divCount: divRecs.length, divYear,
    posMonths, posBest, bestStreak: best, curStreak: cur, fullMonth, lessThanPrev,
    bestRate: done.reduce((m, ym) => Math.max(m, rateOf(ym) ?? -1), -1),
    stage: savings == null ? -1 : hmTreeStage(savings),
    byMonth, done,
  };
}

// ── 2. 角色稱號（依累積的紀錄升職） ─────────────────────────
const PL_RANKS = {
  me:    { by: 'posMonths',  unit: '個月結餘為正', ranks: [['路邊攤老闆', 0], ['創業小老闆', 1], ['小店長', 2], ['老闆', 3], ['連鎖店老闆', 5], ['大老闆', 6], ['總經理', 9], ['董事長', 12], ['集團總裁', 18], ['財富自由人', 24], ['財富傳說', 36], ['宇宙首富', 60]] },
  book:  { by: 'total',      unit: '筆紀錄',       ranks: [['實習記帳員', 0], ['見習記帳員', 30], ['記帳員', 100], ['熟練記帳員', 250], ['資深記帳員', 500], ['記帳組長', 750], ['記帳主任', 1000], ['會計經理', 1500], ['財務長', 2000], ['傳說帳神', 3000], ['帳本之神', 5000], ['永恆帳神', 10000]] },
  chart: { by: 'months',     unit: '個月的資料',   ranks: [['實習分析員', 0], ['助理分析員', 2], ['分析員', 3], ['資深分析員', 4], ['分析師', 6], ['資深分析師', 9], ['首席分析師', 12], ['研究主任', 18], ['數據大師', 24], ['預言家', 36], ['時光觀測者', 60]] },
  stock: { by: 'divCount',   unit: '筆股息',       ranks: [['股市新手', 0], ['存股小白', 1], ['存股族', 3], ['穩健存股族', 6], ['資深存股族', 12], ['股息獵人', 18], ['股息達人', 24], ['現金流大師', 36], ['傳說股神', 60], ['股海之王', 100]] },
  xfer:  { by: 'xfers',      unit: '筆轉帳',       ranks: [['轉帳新手', 0], ['轉帳學徒', 10], ['轉帳專員', 30], ['資深專員', 60], ['交易員', 100], ['資深交易員', 150], ['調度主任', 300], ['資金經理', 500], ['金流總監', 800], ['央行總裁', 1500]] },
  dog:   { by: 'bestStreak', unit: '天連續記帳',   ranks: [['小狗狗', 0], ['乖狗狗', 3], ['看門狗', 7], ['巡邏犬', 14], ['招財狗', 30], ['幸運犬', 60], ['吉祥物', 100], ['守護神犬', 180], ['傳說神犬', 365], ['天狗', 730]] },
};
function plRankOf(id, st) {
  const R = PL_RANKS[id];
  if (!R) return null;
  const v = st[R.by] || 0;
  let i = 0; R.ranks.forEach(([, t], k) => { if (v >= t) i = k; });
  const next = R.ranks[i + 1];
  return { idx: i, levels: R.ranks.length, title: R.ranks[i][0], value: v, next: next ? { title: next[0], need: next[1] - v } : null, unit: R.unit };
}
// 點角色時的名稱（home.js 會呼叫）
function plTitleOf(id) {
  if (!allLoaded) return null;
  const r = plRankOf(id, plStats());
  return r ? r.title : null;
}

// ── 3. 成就 ─────────────────────────────────────────────────
const PL_ACHS = [
  // 記帳量
  { id: 'first', icon: '✍️', name: '第一筆', desc: '記下第一筆帳', ok: s => s.total >= 1 },
  { id: 'r100', icon: '📒', name: '百筆達成', desc: '累積 100 筆紀錄', ok: s => s.total >= 100, prog: s => [s.total, 100] },
  { id: 'r500', icon: '📚', name: '記帳狂熱', desc: '累積 500 筆紀錄', ok: s => s.total >= 500, prog: s => [s.total, 500] },
  { id: 'r1000', icon: '🏛️', name: '千筆帳本', desc: '累積 1,000 筆紀錄', ok: s => s.total >= 1000, prog: s => [s.total, 1000] },
  { id: 'r3000', icon: '🗄️', name: '帳本圖書館', desc: '累積 3,000 筆紀錄', ok: s => s.total >= 3000, prog: s => [s.total, 3000] },
  { id: 'r5000', icon: '🏯', name: '帳本博物館', desc: '累積 5,000 筆紀錄', ok: s => s.total >= 5000, prog: s => [s.total, 5000] },
  { id: 'busy10', icon: '⚡', name: '忙碌的一天', desc: '同一天記了 10 筆', ok: s => s.maxDay >= 10, prog: s => [s.maxDay, 10] },
  { id: 'note50', icon: '📝', name: '備註控', desc: '50 筆紀錄有寫備註', ok: s => s.notes >= 50, prog: s => [s.notes, 50] },
  { id: 'cat10', icon: '🗂️', name: '分類達人', desc: '用過 10 種分類', ok: s => s.cats >= 10, prog: s => [s.cats, 10] },
  { id: 'acc5', icon: '🏦', name: '帳戶收藏家', desc: '用過 5 個帳戶', ok: s => s.accs >= 5, prog: s => [s.accs, 5] },
  // 持續
  { id: 'streak7', icon: '🔥', name: '一週不間斷', desc: '連續 7 天都有記帳', ok: s => s.bestStreak >= 7, prog: s => [s.bestStreak, 7] },
  { id: 'streak30', icon: '🌟', name: '整月不間斷', desc: '連續 30 天都有記帳', ok: s => s.bestStreak >= 30, prog: s => [s.bestStreak, 30] },
  { id: 'streak100', icon: '💯', name: '百日不間斷', desc: '連續 100 天都有記帳', ok: s => s.bestStreak >= 100, prog: s => [s.bestStreak, 100] },
  { id: 'streak365', icon: '👑', name: '一整年不間斷', desc: '連續 365 天都有記帳', ok: s => s.bestStreak >= 365, prog: s => [s.bestStreak, 365] },
  { id: 'fullmonth', icon: '🗓️', name: '全勤月', desc: '某個月每一天都有記帳', ok: s => s.fullMonth },
  { id: 'days100', icon: '📆', name: '百日紀錄', desc: '累積 100 天有記帳', ok: s => s.nDays >= 100, prog: s => [s.nDays, 100] },
  { id: 'days365', icon: '🎂', name: '三百六十五天', desc: '累積 365 天有記帳', ok: s => s.nDays >= 365, prog: s => [s.nDays, 365] },
  { id: 'm12', icon: '🧭', name: '記帳一週年', desc: '累積 12 個月的資料', ok: s => s.months >= 12, prog: s => [s.months, 12] },
  { id: 'm24', icon: '🏔️', name: '記帳兩週年', desc: '累積 24 個月的資料', ok: s => s.months >= 24, prog: s => [s.months, 24] },
  { id: 'fullyear', icon: '📅', name: '完整的一年', desc: '同一年 1～12 月都有紀錄', ok: s => s.yearsFull },
  { id: 'newyear', icon: '🎆', name: '新年第一筆', desc: '在 1 月 1 日記帳', ok: s => s.newYear },
  // 存錢
  { id: 'pos1', icon: '🌱', name: '有存到錢', desc: '某個月結餘為正', ok: s => s.posMonths >= 1 },
  { id: 'pos3', icon: '🌿', name: '連續三個月', desc: '連續 3 個月結餘為正', ok: s => s.posBest >= 3, prog: s => [s.posBest, 3] },
  { id: 'pos6', icon: '🍀', name: '半年都有存', desc: '連續 6 個月結餘為正', ok: s => s.posBest >= 6, prog: s => [s.posBest, 6] },
  { id: 'pos12', icon: '🌳', name: '存錢一整年', desc: '連續 12 個月結餘為正', ok: s => s.posBest >= 12, prog: s => [s.posBest, 12] },
  { id: 'pos24', icon: '🏰', name: '存錢兩整年', desc: '連續 24 個月結餘為正', ok: s => s.posBest >= 24, prog: s => [s.posBest, 24] },
  { id: 'rate20', icon: '🐷', name: '儲蓄率 20%', desc: '某個月儲蓄率達到 20%', ok: s => s.bestRate >= 0.2 },
  { id: 'rate40', icon: '💎', name: '儲蓄率 40%', desc: '某個月儲蓄率達到 40%', ok: s => s.bestRate >= 0.4 },
  { id: 'rate60', icon: '🚀', name: '儲蓄率 60%', desc: '某個月儲蓄率達到 60%', ok: s => s.bestRate >= 0.6 },
  { id: 'less', icon: '✂️', name: '比上月省', desc: '某個月支出比前一個月少', ok: s => s.lessThanPrev },
  { id: 'less3', icon: '📉', name: '越來越省', desc: '連續 3 個月支出一個月比一個月少', ok: s => s.lessBest >= 3, prog: s => [s.lessBest, 3] },
  { id: 'inc100k', icon: '💵', name: '月入十萬', desc: '某個月收入超過 10 萬', ok: s => s.incMax >= 100000 },
  { id: 'big10k', icon: '🛍️', name: '豪氣一擲', desc: '單筆支出超過 1 萬', ok: s => s.bigExp >= 10000 },
  // 存錢樹
  { id: 'tree1', icon: '🌱', name: '發芽了', desc: '存錢樹發芽（1 萬）', ok: s => s.stage >= 1 },
  { id: 'tree2', icon: '🪴', name: '小苗', desc: '存錢樹長成小苗（5 萬）', ok: s => s.stage >= 2 },
  { id: 'tree3', icon: '🌳', name: '小樹成形', desc: '存錢樹長成小樹（10 萬）', ok: s => s.stage >= 3 },
  { id: 'tree4', icon: '🌲', name: '大樹', desc: '存錢樹長成大樹（30 萬）', ok: s => s.stage >= 4 },
  { id: 'tree5', icon: '🌸', name: '存錢樹開花', desc: '存錢樹開花（50 萬）', ok: s => s.stage >= 5 },
  { id: 'tree6', icon: '💰', name: '金果實', desc: '存錢樹結出金果實（100 萬）', ok: s => s.stage >= 6 },
  // 股息
  { id: 'div1', icon: '🐢', name: '第一筆股息', desc: '收到第一筆股息', ok: s => s.divCount >= 1 },
  { id: 'div12', icon: '🧺', name: '一打股息', desc: '累積收到 12 筆股息', ok: s => s.divCount >= 12, prog: s => [s.divCount, 12] },
  { id: 'div10k', icon: '🏆', name: '股息破萬', desc: '今年股息超過 1 萬', ok: s => s.divYear >= 10000, prog: s => [s.divYear, 10000] },
  { id: 'div50k', icon: '🥇', name: '股息五萬', desc: '今年股息超過 5 萬', ok: s => s.divYear >= 50000, prog: s => [s.divYear, 50000] },
  { id: 'divAll100k', icon: '🏦', name: '累積股息十萬', desc: '股息累計超過 10 萬', ok: s => s.divTotal >= 100000, prog: s => [s.divTotal, 100000] },
  { id: 'divMonthly', icon: '📬', name: '月月領息', desc: '今年有 6 個月都收到股息', ok: s => s.divMonths >= 6, prog: s => [s.divMonths, 6] },
  // 轉帳
  { id: 'x100', icon: '🔁', name: '百次調度', desc: '累積 100 筆轉帳', ok: s => s.xfers >= 100, prog: s => [s.xfers, 100] },
];
let plAchAll = false;
function plRenderAch(st) {
  const box = document.getElementById('plAch');
  if (!box) return;
  const seen = new Set(plLoad(PL_ACH_SEEN, []));
  const got = PL_ACHS.filter(a => a.ok(st));
  const fresh = got.filter(a => !seen.has(a.id));
  if (fresh.length && seen.size) {
    // 第一次開啟時不提示（避免一次跳一堆），之後新解鎖的才提示
    toast(fresh.length > 3 ? `🏅 一口氣解鎖 ${fresh.length} 個成就！` : `🏅 解鎖成就：${fresh.map(a => a.name).join('、')}`);
    if (typeof hmSay === 'function') { hmSay('me', `解鎖成就「${fresh[0].name}」！🎉`, 3200); hmJoy('me', 1200); }
  }
  plSave(PL_ACH_SEEN, got.map(a => a.id));
  // 預設只顯示已解鎖的，加上最接近解鎖的幾個
  const near = new Set(PL_ACHS.filter(a => !a.ok(st) && a.prog).map(a => { const [v, t] = a.prog(st); return [a.id, v / t]; })
    .sort((x, y) => y[1] - x[1]).slice(0, 6).map(x => x[0]));
  const ids = ['me', 'book', 'chart', 'stock', 'xfer', 'dog'];
  const names = Object.fromEntries((typeof HM_ACTORS !== 'undefined' ? HM_ACTORS : []).map(a => [a.id, a.name]));
  const rankSeen = plLoad(PL_RANK_SEEN, null);
  const rankNow = {};
  const rows = ids.map(id => {
    const r = plRankOf(id, st);
    rankNow[id] = r.idx;
    const pct = r.next ? Math.min(100, Math.round(r.value / (r.value + r.next.need) * 100)) : 100;
    return `<div class="pl-rank"><span class="pl-rank-who">${esc(names[id] || id)}</span><b>${esc(r.title)}<span class="pl-lv">Lv.${r.idx + 1}</span></b>
      <i class="pl-bar"><em style="width:${pct}%"></em></i>
      <small>${r.next ? `再 ${r.next.need.toLocaleString('zh-TW')} ${r.unit} → ${esc(r.next.title)}` : '已經是最高職位 👑'}</small></div>`;
  }).join('');
  // 升職慶祝（第一次載入只記錄，不慶祝）
  if (rankSeen) ids.forEach(id => {
    if (rankNow[id] > (rankSeen[id] ?? 0) && typeof hmSay === 'function') {
      setTimeout(() => { hmSay(id, `升職了！現在是「${plRankOf(id, st).title}」🎉`, 3600); hmJoy(id, 1400); }, 1200);
    }
  });
  plSave(PL_RANK_SEEN, rankNow);
  box.innerHTML = `
    <div class="pl-ranks">${rows}</div>
    <div class="pl-ach-head"><b>🏅 成就 ${got.length} / ${PL_ACHS.length}</b><button type="button" class="btn ghost pl-replay" id="plReplay">🎬 重播上月結算</button></div>
    <div class="pl-achs${plAchAll ? '' : ' short'}">${PL_ACHS.map(a => {
      const on = a.ok(st);
      const p = !on && a.prog ? a.prog(st) : null;
      return `<div class="pl-ach${on ? ' on' : ''}${!on && near.has(a.id) ? ' near' : ''}" title="${esc(a.desc)}"><span class="pl-ach-ic">${on ? a.icon : '🔒'}</span><b>${esc(a.name)}</b><small>${esc(a.desc)}${p ? `<br>${Math.min(p[0], p[1]).toLocaleString('zh-TW')} / ${p[1].toLocaleString('zh-TW')}` : ''}</small></div>`;
    }).join('')}</div>
    <button type="button" class="btn ghost pl-ach-more" id="plAchMore">${plAchAll ? '收起來' : `看全部 ${PL_ACHS.length} 個成就（還有 ${PL_ACHS.length - got.length} 個沒解鎖）`}</button>`;
  document.getElementById('plAchMore').addEventListener('click', () => { plAchAll = !plAchAll; plRenderAch(st); });
  document.getElementById('plReplay').addEventListener('click', () => plSettle(true));
}

// ── 4. 月底結算：新的月份第一次打開時，大家到老闆辦公室開結算會議 ─────────
let plSettling = false;
async function plSettle(force) {
  if (plSettling || !allLoaded || typeof hmActors === 'undefined' || !hmActors.me) return;
  const st = plStats();
  const ym = st.done[st.done.length - 1];
  if (!ym) { if (force) toast('還沒有已結束的月份可以結算'); return; }
  const seen = plLoad(PL_SETTLE_SEEN, []);
  if (!force && seen.includes(ym)) return;
  // 第一次使用時，不補播很久以前的月份：只播上個月
  const lastMonth = (() => { const d = new Date(todayIso().slice(0, 7) + '-01T00:00:00'); d.setMonth(d.getMonth() - 1); return plYM(d); })();
  if (!force && ym !== lastMonth) return;
  plSave(PL_SETTLE_SEEN, [...seen, ym].slice(-24));
  const m = st.byMonth[ym];
  const bal = m.inc - m.exp, rate = m.inc ? Math.round(bal / m.inc * 100) : null;
  const label = plMonthLabel(ym);
  const staff = ['book', 'chart', 'stock', 'xfer'].filter(id => hmActors[id]);
  plSettling = true;
  // 等角色手上的事做完再集合（同時被兩件事指揮，走路會卡住）；走路最多等 15 秒，避免整段卡住
  const claim = async id => { for (let i = 0; i < 60 && hmActors[id].busy; i++) await hmWait(250); hmActors[id].busy = true; };
  const go = (id, key) => Promise.race([hmGo(id, key), hmWait(15000)]);
  await Promise.all(staff.concat('me').map(claim));
  try {
    hmShowFloor(HM_ROOM.boss);
    hmSay('me', `${label}結算會議，大家集合！📣`, 3000);
    await Promise.all(staff.map(id => go(id, ({ book: 'meetBook', chart: 'meetChart', stock: 'meetStock', xfer: 'meetXfer' })[id])));
    hmSay('book', `${label}收入 ${money(m.inc)} 💚`, 2800); await hmWait(2600);
    hmSay('chart', `支出 ${money(m.exp)} 🧾`, 2800); await hmWait(2600);
    hmSay('me', bal >= 0 ? `結餘 +${money(bal)}${rate != null ? `，儲蓄率 ${rate}%` : ''} 🎉` : `超支 ${money(-bal)}…這個月要加油 💪`, 3400);
    if (bal >= 0) {
      ['🎉', '✨', '💰', '🎊'].forEach((e, i) => setTimeout(() => hmPop(e, 300 + i * 140, HM_FT[HM_ROOM.boss] + 140), i * 180));
      staff.concat('me').forEach(id => hmJoy(id, 1600));
    }
    await hmWait(3200);
    const tree = st.stage >= 0 ? HM_TREE_STAGES[st.stage][1] : null;
    if (tree) { hmSay('xfer', `屋頂的存錢樹現在是「${tree}」🌳`, 2800); await hmWait(2600); }
    plShowSettleCard(label, m, bal, rate, tree);
    hmSay('me', pk(['辛苦了，這個月繼續加油！☕', '散會～回去工作吧 😆', '下個月也一起努力 💪']), 2800);
    await hmWait(1500);
  } finally {
    staff.forEach(id => { go(id, hmActors[id].seat).finally(() => { hmActors[id].busy = false; }); });
    hmActors.me.busy = false;
    plSettling = false;
  }
}
function plShowSettleCard(label, m, bal, rate, tree) {
  const box = document.getElementById('hmScene');
  if (!box) return;
  box.querySelector('.pl-settle')?.remove();
  const el = document.createElement('div');
  el.className = 'pl-settle';
  el.style.top = ((HM_FT[HM_ROOM.boss] + 30) / HM_H * 100) + '%';   // 放在老闆辦公室（開會的樓層），畫面一定看得到
  el.innerHTML = `<div class="pl-settle-card">
    <div class="pl-settle-title">📊 ${esc(label)}結算</div>
    <div class="pl-settle-grid"><span>收入</span><b class="amt-inc">${money(m.inc)}</b><span>支出</span><b class="amt-exp">${money(m.exp)}</b>
      <span>結餘</span><b class="${bal >= 0 ? 'amt-inc' : 'amt-exp'}">${bal >= 0 ? '+' : '−'}${money(Math.abs(bal))}</b>${rate != null ? `<span>儲蓄率</span><b>${rate}%</b>` : ''}
      ${tree ? `<span>存錢樹</span><b>${esc(tree)}</b>` : ''}</div>
    <button type="button" class="btn primary">好！</button></div>`;
  el.querySelector('button').addEventListener('click', () => el.remove());
  box.appendChild(el);
}

// ── 進入點：renderHome 最後呼叫 ─────────────────────────────
function plExtrasRender() {
  plRenderFixed();
  if (!allLoaded) return;
  if (typeof yrRenderEntry === 'function') yrRenderEntry();   // 年度回顧入口（yearreview.js）
  const st = plStats();
  plRenderAch(st);
  setTimeout(() => plSettle(false), 2500);
}
