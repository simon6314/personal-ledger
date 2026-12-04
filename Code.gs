// 個人帳本 — Apps Script 後端（綁定在新的 Google 試算表）
// 每月一個分頁（例如 2026/11月），一列一筆。
// 收入／支出：帳戶 = 這筆錢進出的帳戶。
// 轉帳：帳戶 = 轉出帳戶，轉入帳戶 = 轉入帳戶，金額放「轉帳金額」，不計入收入或支出。
// 設定：專案設定 → 指令碼屬性 → 新增 TOKEN（自己取一組長一點的亂數字串）

const HEADERS = ['日期', '項目', '收入', '支出', '轉帳金額', '帳戶', '轉入帳戶', '分類', '備註', '類型'];
const IMPORT_SHEET = '匯入';   // 把 CSV 匯入到這個分頁後，執行 importFromSheet()
const COL = { date: 0, item: 1, income: 2, expense: 3, transfer: 4, account: 5, toAccount: 6, category: 7, note: 8, type: 9 };

// 一列只要有日期或任何金額就算有資料（項目可以空白，例如部分收入）
function hasData_(v) {
  return !!(v[COL.date] || v[COL.item] || v[COL.income] || v[COL.expense] || v[COL.transfer]);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function checkToken_(token) {
  const expected = PropertiesService.getScriptProperties().getProperty('TOKEN');
  return !!expected && token === expected;
}

// 2026-11-08 → 2026/11月
// 月份版本號：寫入後更新，前端只重抓版本變動的月份
function bumpVer_(sheetName) {
  PropertiesService.getScriptProperties().setProperty('ver:' + sheetName, String(Date.now()));
}
function bumpAllVers_() {
  SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(sh => {
    if (/^\d{4}\/\d{1,2}月$/.test(sh.getName())) bumpVer_(sh.getName());
  });
}

function monthSheetName_(dateStr) {
  const m = String(dateStr).match(/^(\d{4})-(\d{1,2})/);
  return m ? m[1] + '/' + parseInt(m[2], 10) + '月' : dateStr;
}

// 日期統一成分頁內的 MM/DD
function shortDate_(v) {
  if (v instanceof Date) {
    return ('0' + (v.getMonth() + 1)).slice(-2) + '/' + ('0' + v.getDate()).slice(-2);
  }
  const s = String(v).trim();
  const iso = s.match(/^\d{4}-(\d{1,2})-(\d{1,2})/);
  if (iso) return ('0' + iso[1]).slice(-2) + '/' + ('0' + iso[2]).slice(-2);
  return s; // 已是 MM/DD
}

function getMonthSheet_(name, create) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh && create) {
    sh = ss.insertSheet(name);
    sh.appendRow(HEADERS);
    sh.setFrozenRows(1);
  }
  return sh;
}

function rowToRecord_(v, rowIndex) {
  return {
    row: rowIndex,
    date: shortDate_(v[COL.date]),
    item: String(v[COL.item] || ''),
    income: Number(v[COL.income]) || 0,
    expense: Number(v[COL.expense]) || 0,
    transfer: Number(v[COL.transfer]) || 0,
    account: String(v[COL.account] || ''),
    toAccount: String(v[COL.toAccount] || ''),
    category: String(v[COL.category] || ''),
    note: String(v[COL.note] || ''),
    type: String(v[COL.type] || '')
  };
}

function recordToRow_(d) {
  const type = d.type || (Number(d.transfer) > 0 ? '轉帳' : (Number(d.income) > 0 ? '收入' : (Number(d.expense) > 0 ? '支出' : '')));
  const row = new Array(HEADERS.length).fill('');
  row[COL.date] = shortDate_(d.date);
  row[COL.item] = d.item || (type === '轉帳' ? '轉帳' : '');
  row[COL.income] = Number(d.income) || '';
  row[COL.expense] = Number(d.expense) || '';
  row[COL.transfer] = Number(d.transfer) || '';
  row[COL.account] = d.account || '';
  row[COL.toAccount] = type === '轉帳' ? (d.toAccount || '') : '';
  row[COL.category] = type === '轉帳' ? '' : (d.category || '');
  row[COL.note] = d.note || '';
  row[COL.type] = type;
  return row;
}

// ── 讀取：GET ?token=...&action=getSheets | getAccounts | getAllRecords | getAll&sheet=... ──────────
function doGet(e) {
  const p = e.parameter;
  if (!checkToken_(p.token)) return json_({ error: 'unauthorized' });

  // 每個月分頁的版本號（寫入時更新），供前端判斷哪個月份需要重抓
  if (p.action === 'getVersions') {
    const props = PropertiesService.getScriptProperties().getProperties();
    const versions = {};
    Object.keys(props).forEach(k => { if (k.indexOf('ver:') === 0) versions[k.slice(4)] = props[k]; });
    return json_({ versions });
  }

  if (p.action === 'getTpass') {
    return json_(readTpass_());
  }

  if (p.action === 'getSheets') {
    const names = SpreadsheetApp.getActiveSpreadsheet().getSheets()
      .map(s => s.getName()).filter(n => /^\d{4}\/\d{1,2}月$/.test(n));
    return json_({ sheets: names });
  }

  if (p.action === 'getAccounts') {
    const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName('帳戶');
    if (!sh) return json_({ accounts: [] });
    const values = sh.getDataRange().getValues();
    const accounts = [];
    for (let i = 1; i < values.length; i++) {
      if (!values[i][0]) continue;
      accounts.push({ name: String(values[i][0]), type: String(values[i][1] || '') });
    }
    return json_({ accounts });
  }

  if (p.action === 'getAllRecords') {
    return json_({ records: getAllRecords_() });
  }

  if (p.action === 'getAll') {
    const sh = getMonthSheet_(p.sheet, false);
    if (!sh) return json_({ records: [] });
    const values = sh.getDataRange().getValues();
    const records = [];
    for (let i = 1; i < values.length; i++) {
      if (!hasData_(values[i])) continue;     // 完全空白的列略過（項目可以是空的）
      records.push(rowToRecord_(values[i], i + 1));
    }
    return json_({ records });
  }

  return json_({ error: 'bad action' });
}

// ── 寫入：POST，body 為 JSON（含 token）─────────────────────────────
// add:          { action, token, sheet, data: {date,item,income,expense,transfer,account,toAccount,category,note,type} }
// updateRecord: { action, token, sheet, row, data: {..., expectedItem} }
// delete:       { action, token, sheet, row }
// addAccount:    { action, token, data: {name, type} }
// updateAccount: { action, token, name (原名稱), data: {name (新名稱), type} }   改名會同步更新所有交易
// deleteAccount: { action, token, name }   若仍有交易使用，會拒絕刪除
function doPost(e) {
  const body = JSON.parse(e.postData.contents);
  if (!checkToken_(body.token)) return json_({ error: 'unauthorized' });
  const data = typeof body.data === 'string' ? JSON.parse(body.data) : (body.data || {});

  if (body.action === 'saveTpass') {
    return json_(saveTpass_(data));
  }

  if (body.action === 'addAccount' || body.action === 'updateAccount' || body.action === 'deleteAccount') {
    const res = handleAccount_(body.action, body, data);
    if (!res.error && body.action !== 'addAccount') bumpAllVers_();   // 改名／刪除會影響所有月份的交易
    return json_(res);
  }

  if (body.action === 'add') {
    const sh = getMonthSheet_(body.sheet || monthSheetName_(data.date), true);
    sh.appendRow(recordToRow_(data));
    bumpVer_(sh.getName());
    return json_({ ok: true });
  }

  const sh = getMonthSheet_(body.sheet, false);
  if (!sh) return json_({ error: 'sheet not found' });
  const row = Number(body.row);
  if (!row || row < 2) return json_({ error: 'bad row' });

  if (body.action === 'updateRecord') {
    const current = sh.getRange(row, 1, 1, HEADERS.length).getValues()[0];
    if (data.expectedItem !== undefined && String(current[COL.item]) !== String(data.expectedItem)) {
      return json_({ error: 'conflict', message: '這一列已被改動，請重新整理' });
    }
    sh.getRange(row, 1, 1, HEADERS.length).setValues([recordToRow_(data)]);
    bumpVer_(sh.getName());
    return json_({ ok: true });
  }

  if (body.action === 'delete') {
    sh.deleteRow(row);
    bumpVer_(sh.getName());
    return json_({ ok: true });
  }

  return json_({ error: 'bad action' });
}

// ── 一次性匯入：把 CSV 貼到「匯入」分頁（表頭需含：日期,項目,收入,支出,轉帳金額,帳戶,轉入帳戶,分類,備註,類型）
//    執行 importFromSheet()，會依月份附加到各個月分頁。注意：重跑會重複寫入，請先清空已匯入的月份分頁
function importFromSheet() {
  const src = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(IMPORT_SHEET);
  if (!src) throw new Error('找不到「' + IMPORT_SHEET + '」分頁');
  const values = src.getDataRange().getValues();
  const groups = {};
  let count = 0;
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (!r[0] || !r[1]) continue;
    const dateKey = r[0] instanceof Date
      ? r[0].getFullYear() + '-' + (r[0].getMonth() + 1) + '-' + r[0].getDate()
      : r[0];
    const name = monthSheetName_(dateKey);
    (groups[name] = groups[name] || []).push(recordToRow_({
      date: r[0], item: r[1], income: r[2], expense: r[3], transfer: r[4],
      account: r[5], toAccount: r[6], category: r[7], note: r[8], type: r[9]
    }));
    count++;
  }
  Object.keys(groups).forEach(name => {
    const sh = getMonthSheet_(name, true);
    const rows = groups[name];
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEADERS.length).setValues(rows);
  });
  Logger.log('匯入完成：' + Object.keys(groups).length + ' 個月份，共 ' + count + ' 筆');
}

// ── 補匯入：只把「項目空白」的列從「匯入」分頁補進月份分頁（上次匯入時這些列被略過）
//    只需執行一次；執行後請勿重複執行，否則會重複寫入
function importBlankItemRows() {
  const src = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(IMPORT_SHEET);
  if (!src) throw new Error('找不到「' + IMPORT_SHEET + '」分頁');
  const values = src.getDataRange().getValues();
  const groups = {};
  let count = 0;
  for (let i = 1; i < values.length; i++) {
    const r = values[i];
    if (!r[0] || r[1]) continue;          // 只要項目空白、日期有值的列
    const dateKey = r[0] instanceof Date
      ? r[0].getFullYear() + '-' + (r[0].getMonth() + 1) + '-' + r[0].getDate()
      : r[0];
    const name = monthSheetName_(dateKey);
    (groups[name] = groups[name] || []).push(recordToRow_({
      date: r[0], item: '', income: r[2], expense: r[3], transfer: r[4],
      account: r[5], toAccount: r[6], category: r[7], note: r[8], type: r[9]
    }));
    count++;
  }
  Object.keys(groups).forEach(name => {
    const sh = getMonthSheet_(name, true);
    const rows = groups[name];
    sh.getRange(sh.getLastRow() + 1, 1, rows.length, HEADERS.length).setValues(rows);
  });
  Logger.log('補匯入完成：' + Object.keys(groups).length + ' 個月份，共 ' + count + ' 筆');
}

// ── 帳戶清單（分頁「帳戶」：名稱、類型）────────────────────────────
function accountSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName('帳戶');
  if (!sh) {
    sh = ss.insertSheet('帳戶');
    sh.appendRow(['名稱', '類型']);
    sh.setFrozenRows(1);
  }
  return sh;
}

function findAccountRow_(sh, name) {
  const values = sh.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    if (String(values[i][0]) === String(name)) return i + 1;
  }
  return -1;
}

// 所有月份分頁中，帳戶欄位（F 轉出／帳戶、G 轉入帳戶）的 range 與值
function monthTransactionRanges_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSheets()
    .filter(s => /^\d{4}\/\d{1,2}月$/.test(s.getName()) && s.getLastRow() > 1)
    .map(s => ({ sh: s, range: s.getRange(2, COL.account + 1, s.getLastRow() - 1, 2) }));
}

function handleAccount_(action, body, data) {
  const sh = accountSheet_();

  if (action === 'addAccount') {
    const name = String(data.name || '').trim();
    if (!name) return { error: 'name required', message: '請輸入帳戶名稱' };
    if (findAccountRow_(sh, name) > 0) return { error: 'duplicate', message: '已有同名帳戶' };
    sh.appendRow([name, String(data.type || '其他')]);
    return { ok: true };
  }

  const oldName = String(body.name || '');
  const row = findAccountRow_(sh, oldName);
  if (row < 0) return { error: 'not found', message: '找不到這個帳戶' };

  if (action === 'updateAccount') {
    const newName = String(data.name || '').trim();
    if (!newName) return { error: 'name required', message: '請輸入帳戶名稱' };
    if (newName !== oldName && findAccountRow_(sh, newName) > 0) return { error: 'duplicate', message: '已有同名帳戶' };
    sh.getRange(row, 1, 1, 2).setValues([[newName, String(data.type || '其他')]]);
    if (newName !== oldName) {
      monthTransactionRanges_().forEach(({ range }) => {
        const vals = range.getValues();
        let changed = false;
        vals.forEach(r => r.forEach((v, j) => { if (String(v) === oldName) { r[j] = newName; changed = true; } }));
        if (changed) range.setValues(vals);
      });
    }
    return { ok: true };
  }

  if (action === 'deleteAccount') {
    let used = 0;
    monthTransactionRanges_().forEach(({ range }) => {
      range.getValues().forEach(r => r.forEach(v => { if (String(v) === oldName) used++; }));
    });
    if (used > 0) return { error: 'in use', message: '還有 ' + used + ' 筆交易使用此帳戶，無法刪除' };
    sh.deleteRow(row);
    return { ok: true };
  }

  return { error: 'bad action' };
}

// 全部月份的紀錄（供統計使用）：每筆含 sheet、row、iso（YYYY-MM-DD）
function getAllRecords_() {
  const out = [];
  SpreadsheetApp.getActiveSpreadsheet().getSheets().forEach(sh => {
    const name = sh.getName();
    const m = name.match(/^(\d{4})\/(\d{1,2})月$/);
    if (!m || sh.getLastRow() < 2) return;
    const values = sh.getRange(2, 1, sh.getLastRow() - 1, HEADERS.length).getValues();
    values.forEach((v, i) => {
      if (!hasData_(v)) return;
      const rec = rowToRecord_(v, i + 2);
      rec.sheet = name;
      rec.iso = m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + rec.date.split('/')[1]).slice(-2);
      out.push(rec);
    });
  });
  return out;
}


// ── Tpass 搭乘紀錄（火車時刻網站的 Tpass 頁面同步用）──────────────
// 分頁「Tpass搭乘」：編號、日期、出發站代碼、到達站代碼、出發站、到達站、票價
// 分頁「Tpass期數」：編號、啟用日、月票價格
// 票價設定（各路線票價、車種）與最後更新時間存在指令碼屬性
const TPASS_TRIPS = 'Tpass搭乘';
const TPASS_PERIODS = 'Tpass期數';
const TRIP_HEADERS = ['編號', '日期', '出發站代碼', '到達站代碼', '出發站', '到達站', '票價'];
const PERIOD_HEADERS = ['編號', '啟用日', '月票價格'];

function tpassSheet_(name, headers) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, headers.length).setValues([headers]);
    sh.getRange('A:D').setNumberFormat('@');   // 編號、日期、站號都當文字，避免被轉成數字或日期
  }
  return sh;
}

function readTpass_() {
  const props = PropertiesService.getScriptProperties();
  const updatedAt = Number(props.getProperty('tpass:updatedAt') || 0);
  let settings = {};
  try { settings = JSON.parse(props.getProperty('tpass:settings') || '{}'); } catch (e) { settings = {}; }
  const trips = [];
  const tv = tpassSheet_(TPASS_TRIPS, TRIP_HEADERS).getDataRange().getValues();
  for (let i = 1; i < tv.length; i++) {
    const r = tv[i];
    if (!r[0]) continue;
    const t = { id: String(r[0]), date: fmtDate_(r[1]), from: String(r[2]), to: String(r[3]) };
    if (r[6] !== '' && r[6] !== null) t.fare = Number(r[6]);
    trips.push(t);
  }
  const periods = [];
  const pv = tpassSheet_(TPASS_PERIODS, PERIOD_HEADERS).getDataRange().getValues();
  for (let i = 1; i < pv.length; i++) {
    const r = pv[i];
    if (!r[0]) continue;
    periods.push({ id: String(r[0]), start: fmtDate_(r[1]), price: r[2] === '' ? '' : Number(r[2]) });
  }
  return { updatedAt, data: { trips, periods, fares: settings.fares || {}, fareType: settings.fareType || '' } };
}

// 整份覆寫：前端送來完整資料（資料量小，一次寫入最簡單也最不會不同步）
function saveTpass_(d) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const trips = Array.isArray(d.trips) ? d.trips : [];
    const periods = Array.isArray(d.periods) ? d.periods : [];
    const names = d.names || {};
    const tsh = tpassSheet_(TPASS_TRIPS, TRIP_HEADERS);
    const psh = tpassSheet_(TPASS_PERIODS, PERIOD_HEADERS);
    if (tsh.getLastRow() > 1) tsh.getRange(2, 1, tsh.getLastRow() - 1, TRIP_HEADERS.length).clearContent();
    if (psh.getLastRow() > 1) psh.getRange(2, 1, psh.getLastRow() - 1, PERIOD_HEADERS.length).clearContent();
    const trows = trips.slice().sort((a, b) => String(a.date).localeCompare(String(b.date))).map(t => [
      String(t.id), String(t.date), String(t.from), String(t.to),
      names[t.from] || '', names[t.to] || '', typeof t.fare === 'number' ? t.fare : ''
    ]);
    if (trows.length) tsh.getRange(2, 1, trows.length, TRIP_HEADERS.length).setValues(trows);
    const prows = periods.map(p => [String(p.id), String(p.start), p.price === '' || p.price === undefined ? '' : Number(p.price)]);
    if (prows.length) psh.getRange(2, 1, prows.length, PERIOD_HEADERS.length).setValues(prows);
    const updatedAt = Date.now();
    const props = PropertiesService.getScriptProperties();
    props.setProperty('tpass:settings', JSON.stringify({ fares: d.fares || {}, fareType: d.fareType || '' }));
    props.setProperty('tpass:updatedAt', String(updatedAt));
    return { ok: true, updatedAt };
  } finally {
    lock.releaseLock();
  }
}

function fmtDate_(v) {
  if (v instanceof Date) return Utilities.formatDate(v, 'Asia/Taipei', 'yyyy-MM-dd');
  return String(v || '');
}
