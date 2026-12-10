// 我的帳本 — 年度回顧：像限時動態一樣一頁一頁看完這一年的帳
// 依賴 app.js / home.js / extras.js 的全域：all、allLoaded、accounts、todayIso、money、esc、catText、groupSum、
// balancesAsOf、isBankAcc、HM_TREE_STAGES、hmTreeStage、HM_ACTORS、HM_IMG_V、plStats、plRankOf、PL_ACHS

const yrIsDay = iso => /^\d{4}-\d{2}-\d{2}$/.test(iso || '');
// 預設看哪一年：12 月和 1 月看「今年／去年」，其他時間看今年
function yrDefaultYear() {
  const t = todayIso();
  return Number(t.slice(5, 7)) === 1 ? String(Number(t.slice(0, 4)) - 1) : t.slice(0, 4);
}

function yrStats(year) {
  const today = todayIso();
  const end = today.slice(0, 4) === year ? today : `${year}-12-31`;
  const recs = all.filter(r => yrIsDay(r.iso) && r.iso.startsWith(year) && r.iso <= end);
  const real = recs.filter(r => r.type !== '轉帳');
  const exps = real.filter(r => Number(r.expense) > 0);
  const inc = real.reduce((s, r) => s + (Number(r.income) || 0), 0);
  const exp = exps.reduce((s, r) => s + (Number(r.expense) || 0), 0);
  // 記帳天數、今年最長連續
  const days = [...new Set(recs.map(r => r.iso))].sort();
  let best = 0, run = 0, prev = null;
  days.forEach(d => { const t = new Date(d + 'T00:00:00').getTime(); run = prev !== null && t - prev === 86400000 ? run + 1 : 1; best = Math.max(best, run); prev = t; });
  // 分類
  const cats = groupSum(exps, r => r.category || '未分類', 'expense');
  // 每個月
  const months = Array.from({ length: 12 }, (_, i) => ({ m: i + 1, inc: 0, exp: 0, n: 0 }));
  recs.forEach(r => { const m = months[Number(r.iso.slice(5, 7)) - 1]; m.n++; if (r.type !== '轉帳') { m.inc += Number(r.income) || 0; m.exp += Number(r.expense) || 0; } });
  const active = months.filter(m => m.n > 0);
  const spendMax = active.filter(m => m.exp > 0).sort((a, b) => b.exp - a.exp)[0] || null;
  // 還沒過完的月份（例如本月）不比「最省」和「儲蓄率最高」，避免只過了幾天就得獎
  const done = m => Number(`${year}${String(m.m).padStart(2, '0')}`) < Number(today.slice(0, 7).replace('-', ''));
  const spendMin = active.filter(m => m.exp > 0 && done(m)).sort((a, b) => a.exp - b.exp)[0] || null;
  const bestRate = active.filter(m => m.inc > 0 && done(m)).map(m => ({ ...m, rate: (m.inc - m.exp) / m.inc })).sort((a, b) => b.rate - a.rate)[0] || null;
  // 最大一筆、最常出現的項目
  const biggest = exps.slice().sort((a, b) => b.expense - a.expense)[0] || null;
  const itemCount = new Map();
  exps.forEach(r => { const k = (r.item || '').trim(); if (!k) return; const v = itemCount.get(k) || { n: 0, sum: 0 }; v.n++; v.sum += Number(r.expense) || 0; itemCount.set(k, v); });
  const favItem = [...itemCount.entries()].sort((a, b) => b[1].n - a[1].n)[0] || null;
  // 轉帳與股息
  const xfers = recs.filter(r => r.type === '轉帳');
  const divs = xfers.filter(r => /股息/.test(r.item || ''));
  const divSum = divs.reduce((s, r) => s + (Number(r.transfer) || 0), 0);
  // 存錢樹：年初（去年底）和現在的現金與銀行合計
  const sumBank = b => Object.entries(b).filter(([n]) => isBankAcc(n)).reduce((s, [, v]) => s + v, 0);
  const startBank = sumBank(balancesAsOf(`${Number(year) - 1}-12-31`));
  const endBank = sumBank(balancesAsOf(end));
  return {
    year, end, partial: end !== `${year}-12-31`,
    count: recs.length, days: days.length, best, inc, exp, bal: inc - exp, rate: inc ? (inc - exp) / inc : null,
    cats, months, active, spendMax, spendMin, bestRate, biggest, favItem,
    xferCount: xfers.length, divCount: divs.length, divSum,
    startBank, endBank, startStage: hmTreeStage(Math.max(0, startBank)), endStage: hmTreeStage(Math.max(0, endBank)),
  };
}

// ── 畫面 ────────────────────────────────────────────────────
function yrImg(id) {
  const has = (typeof HM_ACTORS !== 'undefined') && HM_ACTORS.some(a => a.id === id);
  return has ? `<img class="yr-char" src="img/${id}.png?v=${typeof HM_IMG_V !== 'undefined' ? HM_IMG_V : 1}" alt="" draggable="false">` : '';
}
const yrNum = (v, prefix = '', suffix = '') => `<b class="yr-num" data-to="${Math.round(v)}" data-pre="${esc(prefix)}" data-suf="${esc(suffix)}">${prefix}0${suffix}</b>`;
const yrMoney = v => yrNum(Math.abs(v), (v < 0 ? '−' : '') + 'NT$ ');
const yrPct = v => `${Math.round(v * 100)}%`;

function yrSlides(s) {
  const Y = s.year, until = s.partial ? `（截至 ${Number(s.end.slice(5, 7))}/${Number(s.end.slice(8))}）` : '';
  const slides = [];
  slides.push({ bg: 'a', html: `<div class="yr-kicker">📒 我的帳本大樓</div><h2 class="yr-big">${Y}<br>年度回顧</h2><p>這一年，你的錢都去了哪裡？${until}</p>
    <div class="yr-crew">${['me', 'book', 'chart', 'stock', 'xfer'].map(yrImg).join('')}</div><p class="yr-tap">點右邊看下一頁 ▶</p>` });
  slides.push({ bg: 'b', html: `${yrImg('book')}<div class="yr-kicker">小記的記帳報告</div>
    <p>今年一共記了</p>${yrNum(s.count, '', ' 筆')}<p>有記帳的日子 <b>${s.days}</b> 天<br>最長連續記帳 <b>${s.best}</b> 天 🔥</p>
    <p class="yr-say">「每一筆我都好好收著了 📒」</p>` });
  slides.push({ bg: 'c', html: `${yrImg('me')}<div class="yr-kicker">老闆的年度成績單</div>
    <div class="yr-rows"><div><span>💚 收入</span>${yrMoney(s.inc)}</div><div><span>🧾 支出</span>${yrMoney(s.exp)}</div><div class="yr-hl"><span>🌟 結餘</span>${yrMoney(s.bal)}</div></div>
    ${s.rate != null ? `<p>年度儲蓄率 <b class="yr-pill">${yrPct(s.rate)}</b></p>` : ''}
    <p class="yr-say">${s.bal >= 0 ? '「今年有存到錢，辛苦了！🎉」' : '「今年花得比賺得多，明年一起調整 💪」'}</p>` });
  if (s.cats.length) {
    const top = s.cats.slice(0, 3);
    slides.push({ bg: 'd', html: `${yrImg('chart')}<div class="yr-kicker">小分的分類分析</div><p>今年花最多的是</p>
      <h3 class="yr-mid">${esc(catText(top[0][0]))}</h3>${yrMoney(top[0][1])}<p>占全年支出 <b>${Math.round(top[0][1] / s.exp * 100)}%</b></p>
      <div class="yr-bars">${top.map(([n, v], i) => `<div><span>${i + 1}. ${esc(catText(n))}</span><i><em style="width:${(v / top[0][1] * 100).toFixed(1)}%"></em></i><small>${money(v)}</small></div>`).join('')}</div>` });
  }
  if (s.active.length) {
    const mx = Math.max(...s.months.map(m => m.exp), 1);
    slides.push({ bg: 'e', html: `<div class="yr-kicker">📅 每個月的支出</div>
      <div class="yr-chart">${s.months.map(m => `<div class="${s.spendMax && m.m === s.spendMax.m ? 'hi' : ''}"><i style="height:${(m.exp / mx * 100).toFixed(1)}%"></i><span>${m.m}</span></div>`).join('')}</div>
      ${s.spendMax ? `<p>花最多的是 <b>${s.spendMax.m} 月</b>：${money(s.spendMax.exp)}</p>` : ''}
      ${s.spendMin && s.spendMin.m !== (s.spendMax || {}).m ? `<p>最省的是 <b>${s.spendMin.m} 月</b>：${money(s.spendMin.exp)} ✂️</p>` : ''}
      ${s.bestRate && s.bestRate.rate > 0 ? `<p>儲蓄率最高的是 <b>${s.bestRate.m} 月</b>：${yrPct(s.bestRate.rate)} 🐷</p>` : ''}` });
  }
  if (s.biggest || s.favItem) {
    const b = s.biggest, f = s.favItem;
    slides.push({ bg: 'f', html: `<div class="yr-kicker">🏅 年度之最</div>
      ${b ? `<div class="yr-card"><small>最大一筆支出</small><h3 class="yr-mid">${esc(b.item || '（未命名）')}</h3>${yrMoney(b.expense)}<small>${Number(b.iso.slice(5, 7))}/${Number(b.iso.slice(8))}${b.category ? ' · ' + esc(catText(b.category)) : ''}</small></div>` : ''}
      ${f ? `<div class="yr-card"><small>最常出現的項目</small><h3 class="yr-mid">${esc(f[0])}</h3><p><b>${f[1].n}</b> 次，共 ${money(f[1].sum)}</p></div>` : ''}` });
  }
  if (s.xferCount || s.divCount) {
    slides.push({ bg: 'g', html: `<div class="yr-crew small">${yrImg('xfer')}${yrImg('stock')}</div><div class="yr-kicker">小轉和小股</div>
      <p>今年搬了 <b>${s.xferCount}</b> 筆轉帳 🔁</p>
      ${s.divCount ? `<p>收到 <b>${s.divCount}</b> 筆股息，共</p>${yrMoney(s.divSum)}<p class="yr-say">「讓錢自己去工作 🐢」</p>` : '<p class="yr-say">「明年試試讓股息幫你賺錢？🐢」</p>'}` });
  }
  const st0 = HM_TREE_STAGES[s.startStage][1], st1 = HM_TREE_STAGES[s.endStage][1];
  const grow = s.endBank - s.startBank;
  slides.push({ bg: 'h', html: `<div class="yr-kicker">🌳 屋頂的存錢樹</div>
    <div class="yr-tree"><div><span class="yr-tree-ic">${['🌰', '🌱', '🌿', '🌳', '🌳', '🌸', '💰'][s.startStage]}</span><small>年初・${st0}</small></div><b>➜</b><div><span class="yr-tree-ic big">${['🌰', '🌱', '🌿', '🌳', '🌳', '🌸', '💰'][s.endStage]}</span><small>現在・${st1}</small></div></div>
    <p>現金與銀行 ${grow >= 0 ? '多了' : '少了'}</p>${yrMoney(Math.abs(grow))}
    <p class="yr-say">${s.endStage > s.startStage ? `「長大了 ${s.endStage - s.startStage} 個階段！🌱」` : grow >= 0 ? '「穩穩地長大中 🌱」' : '「明年多澆點水 💧」'}</p>` });
  // 稱號與成就
  if (typeof plStats === 'function' && typeof PL_ACHS !== 'undefined') {
    const ps = plStats();
    const got = PL_ACHS.filter(a => a.ok(ps));
    const titles = ['me', 'book', 'chart', 'stock', 'xfer', 'dog'].map(id => {
      const r = plRankOf(id, ps); const nm = (HM_ACTORS.find(a => a.id === id) || {}).name || id;
      return `<div><span>${esc(nm)}</span><b>${esc(r.title)}</b></div>`;
    }).join('');
    slides.push({ bg: 'i', html: `<div class="yr-kicker">🎖️ 大樓的人事公告</div><div class="yr-titles">${titles}</div>
      <p>累積解鎖成就 <b>${got.length} / ${PL_ACHS.length}</b></p><div class="yr-badges">${got.slice(0, 12).map(a => `<span title="${esc(a.name)}">${a.icon}</span>`).join('')}</div>` });
  }
  // 頒獎與結尾
  const awards = [];
  if (s.bestRate && s.bestRate.rate > 0) awards.push(['🏆 年度最佳月份', `${s.bestRate.m} 月（儲蓄率 ${yrPct(s.bestRate.rate)}）`]);
  if (s.cats[0]) awards.push(['❤️ 年度最愛', catText(s.cats[0][0])]);
  if (s.best >= 2) awards.push(['🔥 毅力獎', `連續記帳 ${s.best} 天`]);
  if (s.favItem) awards.push(['🍱 常客獎', `${s.favItem[0]}（${s.favItem[1].n} 次）`]);
  slides.push({ bg: 'a', html: `<div class="yr-kicker">🎉 ${Y} 頒獎典禮</div>
    <div class="yr-awards">${awards.map(([t, v]) => `<div><small>${t}</small><b>${esc(v)}</b></div>`).join('')}</div>
    <div class="yr-crew">${['me', 'book', 'chart', 'stock', 'xfer', 'dog'].map(yrImg).join('')}</div>
    <p class="yr-say">「${Number(Y) + 1} 年也請多多指教！」</p><button type="button" class="btn primary yr-done">完成</button>` });
  return slides;
}

let yrState = null;
function yrOpen(year) {
  if (!allLoaded) { toast('資料還在載入，請稍等一下'); return; }
  year = String(year || yrDefaultYear());
  const s = yrStats(year);
  if (!s.count) { toast(`${year} 年還沒有紀錄`); return; }
  const slides = yrSlides(s);
  document.querySelector('.yr-wrap')?.remove();
  const el = document.createElement('div');
  el.className = 'yr-wrap';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', `${year} 年度回顧`);
  el.innerHTML = `<div class="yr-prog">${slides.map(() => '<i><em></em></i>').join('')}</div>
    <button type="button" class="yr-x" aria-label="關閉">✕</button>
    <div class="yr-stage"></div>
    <button type="button" class="yr-nav prev" aria-label="上一頁"></button><button type="button" class="yr-nav next" aria-label="下一頁"></button>`;
  document.body.appendChild(el);
  document.body.classList.add('yr-lock');
  yrState = { el, slides, i: -1 };
  el.querySelector('.yr-x').addEventListener('click', yrClose);
  el.querySelector('.yr-nav.prev').addEventListener('click', () => yrGo(yrState.i - 1));
  el.querySelector('.yr-nav.next').addEventListener('click', () => yrGo(yrState.i + 1));
  el.addEventListener('keydown', e => { if (e.key === 'ArrowRight') yrGo(yrState.i + 1); else if (e.key === 'ArrowLeft') yrGo(yrState.i - 1); else if (e.key === 'Escape') yrClose(); });
  // 左右滑動
  let x0 = null;
  el.addEventListener('touchstart', e => { x0 = e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 50) yrGo(yrState.i + (dx < 0 ? 1 : -1)); x0 = null; });
  el.tabIndex = -1; el.focus();
  yrGo(0);
}
function yrGo(i) {
  const st = yrState;
  if (!st) return;
  if (i >= st.slides.length) return yrClose();
  i = Math.max(0, i);
  const dir = i >= st.i ? 1 : -1;
  st.i = i;
  const sl = st.slides[i];
  const stage = st.el.querySelector('.yr-stage');
  stage.className = `yr-stage bg-${sl.bg}`;
  stage.innerHTML = `<div class="yr-slide ${dir > 0 ? 'in-r' : 'in-l'}">${sl.html}</div>`;
  st.el.querySelectorAll('.yr-prog em').forEach((e, k) => { e.style.width = k < i ? '100%' : k === i ? '100%' : '0'; e.classList.toggle('now', k === i); });
  stage.querySelector('.yr-done')?.addEventListener('click', e => { e.stopPropagation(); yrClose(); });
  // 數字跳動
  stage.querySelectorAll('.yr-num').forEach(n => {
    const to = Number(n.dataset.to) || 0, pre = n.dataset.pre || '', suf = n.dataset.suf || '';
    const t0 = performance.now(), dur = 900;
    const step = now => {
      const k = Math.min(1, (now - t0) / dur), v = Math.round(to * (1 - Math.pow(1 - k, 3)));
      n.textContent = pre + v.toLocaleString('zh-TW') + suf;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  });
}
function yrClose() {
  yrState?.el.remove();
  yrState = null;
  document.body.classList.remove('yr-lock');
}

// 年度頁與大樓頁的入口
function yrRenderEntry() {
  const t = todayIso(), m = Number(t.slice(5, 7));
  const year = yrDefaultYear();
  // 年度頁：一律有按鈕（看下拉選單選的年份）
  const ys = document.getElementById('yearSel');
  if (ys && !document.getElementById('yrBtn')) {
    const b = document.createElement('button');
    b.id = 'yrBtn'; b.type = 'button'; b.className = 'btn primary yr-btn';
    b.textContent = '🎁 年度回顧';
    b.addEventListener('click', () => yrOpen(ys.value || year));
    ys.insertAdjacentElement('afterend', b);
  }
  // 大樓頁：12 月與 1 月顯示橫幅
  const slot = document.getElementById('yrBanner');
  if (slot) {
    if (m === 12 || m === 1) {
      slot.innerHTML = `<button type="button" class="yr-banner">🎁 <b>${year} 年度回顧</b>出爐了！<span>來看看這一年 ›</span></button>`;
      slot.querySelector('button').onclick = () => yrOpen(year);
      slot.classList.remove('hidden');
    } else { slot.innerHTML = ''; slot.classList.add('hidden'); }
  }
}
