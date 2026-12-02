/**
 * KUEP-Logger — Google Apps Script の受け口
 *
 * カレンダーの持ち主の Google アカウントで、ウェブアプリとしてデプロイする（README の手順）。
 *   実行するユーザー: 自分 / アクセスできるユーザー: 全員
 * ブラウザ（GitHub Pages）からは text/plain の POST で JSON を送る（CORS の事前確認を避けるため）。
 *
 * スクリプト プロパティ:
 *   ADMIN_PASSWORD  管理ページのパスワード（必須。ソースには書かない）
 *   SPREADSHEET_ID  記録のスプレッドシート（setup() が作って書き込む）
 *   CALENDAR_ID     書き込むカレンダー（無ければ下の DEFAULT_CALENDAR_ID）
 *   PRINTERS        3DP の名前の一覧（JSON。画面から編集すると作られる）
 *   HIDDEN          管理者が選択肢から消した団体・使用者・フィラメントの種類（JSON。管理ページから操作すると作られる）
 */

var DEFAULT_CALENDAR_ID = '4j9h5u08kqjfhe9faj31ui71i4@group.calendar.google.com';
// 3DP の選択肢の最初の中身（スクリプト プロパティ PRINTERS に JSON で持ち、画面から名前の編集・追加・削除ができる）
var DEFAULT_PRINTERS = ['P1S 1号機', 'P1S 2号機', 'P2S 3号機'];
var SHEET_NAME = 'records';
var HEADERS = [
  'id', 'createdAt', 'updatedAt', 'status', 'kind',
  'name', 'org', 'contact', 'printer', 'start', 'end', 'printMinutes',
  'filamentType', 'filamentBrand', 'color', 'grams', 'meters', 'actualGrams',
  'nozzle', 'fileName', 'purpose', 'note', 'eventId', 'tokenHash'
];
// 公開の履歴に出す項目（トークンや予定 ID は出さない）。
// filamentBrand・nozzle・fileName・purpose の列は 0.1.0 の名残で、今は使っていない（既存シートの列をずらさないため残す）
var PUBLIC_FIELDS = [
  'id', 'createdAt', 'status', 'kind', 'name', 'org', 'contact', 'printer', 'start', 'end', 'printMinutes',
  'filamentType', 'color', 'grams', 'meters', 'actualGrams', 'note'
];
var NUMBER_FIELDS = ['printMinutes', 'grams', 'meters', 'actualGrams', 'nozzle'];
var STATUSES = ['reserved', 'done', 'failed', 'cancelled'];
var STATUS_LABEL = { reserved: '予定', done: '完了', failed: '失敗', cancelled: '取消' };
var LIMITS = { name: 40, org: 60, contact: 100, printer: 40, filamentType: 30, filamentBrand: 40,
  color: 30, fileName: 120, purpose: 200, note: 500 };
var MAX_FAILS = 10;          // 管理パスワードの失敗がこの回数を超えたら
var LOCK_SECONDS = 600;      // しばらく受け付けない

// ---------------------------------------------------------------- 入口

function doPost(e) {
  var res;
  try {
    var body = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    res = handle_(body);
  } catch (err) {
    res = { ok: false, error: String(err && err.message || err) };
  }
  return ContentService.createTextOutput(JSON.stringify(res)).setMimeType(ContentService.MimeType.JSON);
}

function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, service: 'KUEP-Logger' }))
    .setMimeType(ContentService.MimeType.JSON);
}

/** 初回に一度だけエディタから実行する: スプレッドシートを作り、カレンダーの権限を確認する */
function setup() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('SPREADSHEET_ID');
  if (!id) {
    var ss = SpreadsheetApp.create('KUEP-Logger 使用記録');
    id = ss.getId();
    props.setProperty('SPREADSHEET_ID', id);
  }
  var sheet = getSheet_();
  var cal = getCalendar_();
  if (!props.getProperty('ADMIN_PASSWORD')) {
    Logger.log('注意: スクリプト プロパティ ADMIN_PASSWORD がまだありません（管理ページが使えません）');
  }
  Logger.log('スプレッドシート: ' + SpreadsheetApp.openById(id).getUrl());
  Logger.log('カレンダー: ' + cal.getName());
  return sheet.getName();
}

function handle_(body) {
  switch (body.action) {
    case 'ping': return { ok: true };
    case 'create': return withLock_(function () { return create_(body); });
    case 'update': return withLock_(function () { return update_(body); });
    case 'cancel': return withLock_(function () { return cancel_(body); });
    case 'history': return history_(body);
    case 'people': return people_();
    case 'renamePrinter': return withLock_(function () { return renamePrinter_(body); });
    case 'removePrinter': return withLock_(function () { return removePrinter_(body); });
    case 'admin': return admin_(body);
    case 'deleteRecord': return withLock_(function () { return deleteRecord_(body); });
    case 'hideChoice': return withLock_(function () { return hideChoice_(body); });
    default: throw new Error('不明な操作です: ' + body.action);
  }
}

// ---------------------------------------------------------------- 操作

function create_(body) {
  var rec = validate_(body.record || {});
  var now = new Date().toISOString();
  rec.id = Utilities.getUuid().slice(0, 8);
  rec.createdAt = now;
  rec.updatedAt = now;
  if (!rec.status) rec.status = rec.kind === 'log' ? 'done' : 'reserved';

  var rows = readAll_();
  var conflicts = findConflicts_(rows, rec);
  if (conflicts.length && !body.force) {
    return { ok: false, conflict: conflicts.map(publicView_) };
  }

  addPrinter_(rec.printer);
  unhide_(rec);
  var token = Utilities.getUuid();
  rec.tokenHash = hash_(token);
  rec.eventId = createEvent_(rec);
  appendRow_(rec);
  return { ok: true, id: rec.id, token: token, record: publicView_(rec) };
}

function update_(body) {
  var found = findRow_(body.id);
  authorize_(found.rec, body);
  var patch = body.record || {};
  var merged = {};
  HEADERS.forEach(function (h) { merged[h] = found.rec[h]; });
  ['name', 'org', 'contact', 'printer', 'start', 'end', 'printMinutes', 'filamentType', 'filamentBrand',
    'color', 'grams', 'meters', 'actualGrams', 'nozzle', 'fileName', 'purpose', 'note', 'status', 'kind']
    .forEach(function (k) { if (patch[k] !== undefined) merged[k] = patch[k]; });
  var rec = validate_(merged);
  ['id', 'createdAt', 'eventId', 'tokenHash'].forEach(function (k) { rec[k] = found.rec[k]; });
  rec.updatedAt = new Date().toISOString();
  if (rec.status === 'cancelled') {
    deleteEvent_(rec.eventId);
    rec.eventId = '';
  } else if (rec.eventId) {
    updateEvent_(rec);
  } else {
    rec.eventId = createEvent_(rec);
  }
  if (rec.status !== 'cancelled') addPrinter_(rec.printer);
  writeRow_(found.row, rec);
  return { ok: true, record: publicView_(rec) };
}

function cancel_(body) {
  var found = findRow_(body.id);
  authorize_(found.rec, body);
  var rec = found.rec;
  deleteEvent_(rec.eventId);
  rec.eventId = '';
  rec.status = 'cancelled';
  rec.updatedAt = new Date().toISOString();
  writeRow_(found.row, rec);
  return { ok: true, record: publicView_(rec) };
}

function history_(body) {
  var rows = readAll_().map(function (r) { return r.rec; });
  if (!body.includeCancelled) rows = rows.filter(function (r) { return r.status !== 'cancelled'; });
  rows.sort(function (a, b) { return a.start < b.start ? 1 : -1; });
  return { ok: true, records: rows.map(publicView_) };
}

/** これまでに登録された団体と、その団体の使用者名（入力欄の選択肢に使う） */
function people_() {
  var map = {}, materials = {}, hidden = getHidden_();
  readAll_().forEach(function (r) {
    var mat = r.rec.filamentType;
    if (mat && r.rec.status !== 'cancelled' && hidden.materials.indexOf(mat) < 0 &&
      (materials[mat] || '') < r.rec.start) materials[mat] = r.rec.start;
    var org = r.rec.org || '-', name = r.rec.name;
    if (!name || r.rec.status === 'cancelled') return;   // 取消した登録（試しの登録など）は選択肢に出さない
    if (hidden.orgs.indexOf(org) >= 0 || hidden.names.indexOf(personKey_(org, name)) >= 0) return;   // 管理者が消したもの
    if (!map[org]) map[org] = {};
    map[org][name] = (map[org][name] || '') < r.rec.start ? r.rec.start : map[org][name];
  });
  var orgs = Object.keys(map).sort().map(function (org) {
    var names = Object.keys(map[org]).sort(function (a, b) { return map[org][a] < map[org][b] ? 1 : -1; });
    return { org: org, names: names };
  });
  var mats = Object.keys(materials).sort(function (a, b) { return materials[a] < materials[b] ? 1 : -1; });
  // hidden は各端末が覚えている選択肢からも消してもらうために返す
  return { ok: true, orgs: orgs, materials: mats, printers: getPrinters_(), hidden: hidden };
}

// ---------------------------------------------------------------- 管理者が消した選択肢

function personKey_(org, name) { return (org || '-') + '\u0000' + name; }

function getHidden_() {
  var h = {};
  try { h = JSON.parse(PropertiesService.getScriptProperties().getProperty('HIDDEN') || '{}'); } catch (e) { h = {}; }
  return { orgs: h.orgs || [], names: h.names || [], materials: h.materials || [] };
}

function setHidden_(h) {
  PropertiesService.getScriptProperties().setProperty('HIDDEN', JSON.stringify(h));
}

/** 管理者: 団体（name なし）・使用者（org と name）・フィラメントの種類（material）を選択肢から消す。記録は消さない */
function hideChoice_(body) {
  checkAdmin_(body.password);
  var h = getHidden_();
  var add = function (list, v) { if (list.indexOf(v) < 0) list.push(v); };
  if (body.material) add(h.materials, String(body.material));
  else if (body.org && body.name) add(h.names, personKey_(String(body.org), String(body.name)));
  else if (body.org) add(h.orgs, String(body.org));
  else throw new Error('消すものが指定されていません');
  setHidden_(h);
  return people_();
}

/** 同じ団体・名前・種類でもう一度登録されたら、選択肢に戻す */
function unhide_(rec) {
  var h = getHidden_(), org = rec.org || '-';
  var before = JSON.stringify(h);
  h.orgs = h.orgs.filter(function (o) { return o !== org; });
  h.names = h.names.filter(function (k) { return k !== personKey_(org, rec.name); });
  h.materials = h.materials.filter(function (m) { return m !== rec.filamentType; });
  if (JSON.stringify(h) !== before) setHidden_(h);
}

/** 管理者: 記録をスプレッドシートから消し、カレンダーの予定も消す */
function deleteRecord_(body) {
  checkAdmin_(body.password);
  var found = findRow_(body.id);
  deleteEvent_(found.rec.eventId);
  getSheet_().deleteRow(found.row);
  return { ok: true, id: found.rec.id };
}

// ---------------------------------------------------------------- 3DP の名前

function getPrinters_() {
  var raw = PropertiesService.getScriptProperties().getProperty('PRINTERS');
  if (!raw) return DEFAULT_PRINTERS.slice();
  try { return JSON.parse(raw); } catch (e) { return DEFAULT_PRINTERS.slice(); }
}

function setPrinters_(list) {
  PropertiesService.getScriptProperties().setProperty('PRINTERS', JSON.stringify(list));
}

function printerName_(v) {
  var name = String(v == null ? '' : v).trim();
  if (!name) throw new Error('3DP の名前を入れてください');
  if (name.length > LIMITS.printer) throw new Error('3DP の名前が長すぎます（' + LIMITS.printer + ' 文字まで）');
  return name;
}

function addPrinter_(name) {
  var list = getPrinters_();
  if (list.indexOf(name) < 0) { list.push(name); setPrinters_(list); }
}

/** 名前を変える。その 3DP の記録も新しい名前にし、これからの予定はカレンダーの表示も直す */
function renamePrinter_(body) {
  var from = printerName_(body.from), to = printerName_(body.to);
  var list = getPrinters_();
  var i = list.indexOf(from);
  if (i < 0) throw new Error('その 3DP は一覧にありません: ' + from);
  if (from === to) return { ok: true, printers: list, changed: 0 };
  if (list.indexOf(to) >= 0) throw new Error('同じ名前の 3DP がもうあります: ' + to);
  list[i] = to;
  setPrinters_(list);

  var rows = readAll_();
  var now = Date.now(), changed = 0;
  rows.forEach(function (r) {
    if (r.rec.printer !== from) return;
    r.rec.printer = to;
    changed++;
    if (r.rec.status !== 'cancelled' && r.rec.eventId && new Date(r.rec.end).getTime() >= now) updateEvent_(r.rec);
  });
  if (changed) {
    getSheet_().getRange(2, 1, rows.length, HEADERS.length)
      .setValues(rows.map(function (r) { return toRow_(r.rec); }));
  }
  return { ok: true, printers: list, changed: changed };
}

/** 選択肢から外す（記録は消さない） */
function removePrinter_(body) {
  var name = printerName_(body.name);
  var list = getPrinters_().filter(function (p) { return p !== name; });
  setPrinters_(list);
  return { ok: true, printers: list };
}

function admin_(body) {
  checkAdmin_(body.password);
  var rows = readAll_().map(function (r) {
    var o = {};
    HEADERS.forEach(function (h) { if (h !== 'tokenHash') o[h] = r.rec[h]; });
    return o;
  });
  rows.sort(function (a, b) { return a.start < b.start ? 1 : -1; });
  return { ok: true, records: rows };
}

// ---------------------------------------------------------------- 検査

function validate_(src) {
  var rec = {};
  Object.keys(LIMITS).forEach(function (k) {
    var v = src[k] == null ? '' : String(src[k]).trim();
    if (v.length > LIMITS[k]) throw new Error(k + ' が長すぎます（' + LIMITS[k] + ' 文字まで）');
    rec[k] = v;
  });
  if (!rec.name) throw new Error('使用者名を入れてください');
  if (!rec.org) throw new Error('団体を入れてください（個人なら「-」）');
  if (!rec.printer) throw new Error('使う 3DP を選んでください');

  var start = new Date(src.start);
  if (isNaN(start.getTime())) throw new Error('開始日時が正しくありません');
  var minutes = num_(src.printMinutes, 0, 60 * 24 * 14, '造形時間');
  var end = src.end ? new Date(src.end) : new Date(start.getTime() + (minutes || 60) * 60000);
  if (isNaN(end.getTime()) || end <= start) throw new Error('終了日時が正しくありません');
  if (end - start > 14 * 24 * 3600 * 1000) throw new Error('使用期間が長すぎます（14 日まで）');
  rec.start = start.toISOString();
  rec.end = end.toISOString();
  rec.printMinutes = minutes;

  rec.grams = num_(src.grams, 0, 100000, '使用量');
  rec.meters = num_(src.meters, 0, 100000, '長さ');
  rec.actualGrams = num_(src.actualGrams, 0, 100000, '実際の使用量');
  rec.nozzle = num_(src.nozzle, 0, 5, 'ノズル径');

  rec.kind = src.kind === 'log' ? 'log' : 'plan';
  rec.status = src.status ? String(src.status) : '';
  if (rec.status && STATUSES.indexOf(rec.status) < 0) throw new Error('状態が正しくありません');
  return rec;
}

function num_(v, lo, hi, label) {
  if (v === '' || v == null) return '';
  var n = Number(v);
  if (!isFinite(n) || n < lo || n > hi) throw new Error(label + ' の値が正しくありません');
  return Math.round(n * 100) / 100;
}

function findConflicts_(rows, rec) {
  var s = new Date(rec.start).getTime(), e = new Date(rec.end).getTime();
  return rows.map(function (r) { return r.rec; }).filter(function (r) {
    if (r.status === 'cancelled' || r.printer !== rec.printer || r.id === rec.id) return false;
    return new Date(r.start).getTime() < e && s < new Date(r.end).getTime();
  });
}

function authorize_(rec, body) {
  if (body.password) { checkAdmin_(body.password); return; }
  if (!body.token || hash_(String(body.token)) !== rec.tokenHash) {
    throw new Error('この記録を変更する権限がありません（登録した端末から操作してください）');
  }
}

function checkAdmin_(password) {
  var cache = CacheService.getScriptCache();
  var fails = Number(cache.get('adminFails') || 0);
  if (fails >= MAX_FAILS) throw new Error('パスワードの失敗が続いたため、しばらく受け付けません');
  var expected = PropertiesService.getScriptProperties().getProperty('ADMIN_PASSWORD');
  if (!expected) throw new Error('管理パスワードが設定されていません（スクリプト プロパティ ADMIN_PASSWORD）');
  if (String(password || '') !== expected) {
    cache.put('adminFails', String(fails + 1), LOCK_SECONDS);
    throw new Error('パスワードが違います');
  }
}

function hash_(s) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
  return bytes.map(function (b) { return ('0' + (b & 0xff).toString(16)).slice(-2); }).join('');
}

function publicView_(rec) {
  var o = {};
  PUBLIC_FIELDS.forEach(function (k) { o[k] = rec[k]; });
  return o;
}

// ---------------------------------------------------------------- カレンダー

function getCalendar_() {
  var id = PropertiesService.getScriptProperties().getProperty('CALENDAR_ID') || DEFAULT_CALENDAR_ID;
  var cal = CalendarApp.getCalendarById(id);
  if (!cal) throw new Error('カレンダーが開けません（持ち主のアカウントでデプロイしているか確認）');
  return cal;
}

function eventTitle_(rec) {
  var p = rec.printer.replace(/^Bambu\s*Lab\s*/i, '');
  var g = rec.actualGrams !== '' ? rec.actualGrams : rec.grams;
  var mark = rec.status === 'failed' ? '【失敗】' : rec.status === 'done' && rec.kind === 'plan' ? '【完了】' : '';
  return mark + '[' + p + '] ' + rec.name + (rec.org && rec.org !== '-' ? '（' + rec.org + '）' : '') +
    (rec.filamentType ? ' ' + rec.filamentType : '') + (g !== '' ? ' ' + g + 'g' : '');
}

function eventDescription_(rec) {
  var lines = [
    '使用者: ' + rec.name,
    '団体: ' + (rec.org === '-' ? '-（個人）' : rec.org),
    '連絡先: ' + (rec.contact || '-'),
    '3DP: ' + rec.printer,
    'フィラメント: ' + ([rec.filamentType, rec.color].filter(String).join(' ') || '-'),
    '使用量（予定）: ' + (rec.grams !== '' ? rec.grams + ' g' : '-') + (rec.meters !== '' ? ' / ' + rec.meters + ' m' : ''),
    '使用量（実際）: ' + (rec.actualGrams !== '' ? rec.actualGrams + ' g' : '-'),
    '造形時間: ' + (rec.printMinutes !== '' ? Math.floor(rec.printMinutes / 60) + 'h' + (rec.printMinutes % 60) + 'm' : '-'),
    '備考: ' + (rec.note || '-'),
    '状態: ' + (STATUS_LABEL[rec.status] || rec.status),
    '記録ID: ' + rec.id,
    '',
    'KUEP-Logger で登録'
  ];
  return lines.join('\n');
}

function createEvent_(rec) {
  var ev = getCalendar_().createEvent(eventTitle_(rec), new Date(rec.start), new Date(rec.end),
    { description: eventDescription_(rec) });
  return ev.getId();
}

function updateEvent_(rec) {
  var ev = getCalendar_().getEventById(rec.eventId);
  if (!ev) { rec.eventId = createEvent_(rec); return; }
  ev.setTitle(eventTitle_(rec));
  ev.setTime(new Date(rec.start), new Date(rec.end));
  ev.setDescription(eventDescription_(rec));
}

function deleteEvent_(eventId) {
  if (!eventId) return;
  var ev = getCalendar_().getEventById(eventId);
  if (ev) ev.deleteEvent();
}

// ---------------------------------------------------------------- スプレッドシート

function getSheet_() {
  var id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id) throw new Error('まだ setup() が実行されていません');
  var ss = SpreadsheetApp.openById(id);
  var sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    // 日時などを勝手に日付型にされないよう、すべて書式なしテキストにする
    sheet.getRange(1, 1, sheet.getMaxRows(), HEADERS.length).setNumberFormat('@');
    sheet.getRange(1, 1, 1, HEADERS.length).setValues([HEADERS]);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function readAll_() {
  var sheet = getSheet_();
  var values = sheet.getDataRange().getValues();
  var head = values[0] || HEADERS;
  var out = [];
  for (var i = 1; i < values.length; i++) {
    var rec = {};
    head.forEach(function (h, j) {
      var v = values[i][j];
      if (v instanceof Date) v = v.toISOString();
      v = v == null ? '' : String(v);
      if (NUMBER_FIELDS.indexOf(h) >= 0) v = v === '' ? '' : Number(v);
      rec[h] = v;
    });
    if (rec.id) out.push({ row: i + 1, rec: rec });
  }
  return out;
}

function findRow_(id) {
  var rows = readAll_();
  for (var i = 0; i < rows.length; i++) if (rows[i].rec.id === String(id)) return rows[i];
  throw new Error('記録が見つかりません: ' + id);
}

function toRow_(rec) {
  return HEADERS.map(function (h) { return rec[h] == null ? '' : String(rec[h]); });
}

function appendRow_(rec) {
  var sheet = getSheet_();
  var row = sheet.getLastRow() + 1;
  sheet.getRange(row, 1, 1, HEADERS.length).setNumberFormat('@').setValues([toRow_(rec)]);
}

function writeRow_(row, rec) {
  getSheet_().getRange(row, 1, 1, HEADERS.length).setValues([toRow_(rec)]);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}
