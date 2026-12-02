// 登録と使用履歴（1 画面）
import { CONFIG } from './config.js';
import { api, apiOk, apiReady } from './api.js';
import { $, $$, esc, fmtDateTime, fmtTime, toLocalInput, toast, store, STATUS_LABEL, orgLabel, usedGrams } from './util.js';
import { formatMinutes, parseMinutes } from './parse.js';
import { INDIVIDUAL, mergePeople, localPeople, rememberPerson, lastPerson } from './people.js';
import { filterRecords, totals } from './stats.js';

const NEW = '__new__';
const MINE_KEY = 'kuep.mine';
const MAT_KEY = 'kuep.materials';
const PRN_KEY = 'kuep.printers';
let people = mergePeople([], localPeople());
let serverMaterials = [];
let serverPrinters = [];
let records = [];

// ---------------------------------------------------------------- 初期化

function init() {
  $('#version').textContent = `v${CONFIG.VERSION}`;
  $('#cal-link').href = CONFIG.CALENDAR_EMBED;
  $('#ics-link').href = CONFIG.CALENDAR_ICS;
  $('#setup-banner').hidden = apiReady();

  renderPrinters(store.get('kuep.lastPrinter', CONFIG.PRINTERS[0]));
  renderMaterials();
  fillSelect($('#f-org'), [['', 'すべての団体']]);

  const start = new Date();
  start.setMinutes(Math.ceil(start.getMinutes() / 15) * 15, 0, 0);
  $('#start').value = toLocalInput(start);

  const last = lastPerson();
  renderOrgs(last?.org, last?.name);

  $('#org-select').addEventListener('change', () => { renderNames(); toggleNew(); });
  $('#name-select').addEventListener('change', toggleNew);
  $('#material').addEventListener('change', () => {
    $('#material-other').hidden = $('#material').value !== NEW;
    if ($('#material').value === NEW) $('#material-other').focus();
  });
  $('#printer').addEventListener('change', () => {
    $('#printer-other').hidden = $('#printer').value !== NEW;
    if ($('#printer').value === NEW) $('#printer-other').focus();
  });
  $('#start').addEventListener('input', updateEnd);
  $('#minutes').addEventListener('input', updateEnd);
  $('#minutes').addEventListener('blur', () => {
    const m = parseMinutes($('#minutes').value);
    if (m !== '' && !isNaN(m)) $('#minutes').value = formatMinutes(m);
  });
  $$('input[name=kind]').forEach((r) => r.addEventListener('change', onKind));
  $('#form').addEventListener('submit', onSubmit);
  $$('[data-ocr]').forEach((el) => el.addEventListener('input', () => el.classList.remove('from-ocr')));
  $$('#f-q, #f-org, #f-cancelled').forEach((el) => el.addEventListener('input', renderHistory));
  $('#reload').addEventListener('click', loadAll);

  setupScreenshot();
  updateEnd();
  loadAll();
}

function fillSelect(sel, items, value) {
  sel.innerHTML = items.map(([v, label]) => `<option value="${esc(v)}">${esc(label)}</option>`).join('');
  if (value != null && items.some(([v]) => v === value)) sel.value = value;
}

async function loadAll() {
  if (!apiReady()) {
    $('#rows').innerHTML = '<tr><td colspan="12" class="empty">受け口が未設定のため、履歴を読めません</td></tr>';
    return;
  }
  await Promise.all([loadPeople(), loadHistory()]);
}

// ---------------------------------------------------------------- 団体と使用者

async function loadPeople() {
  try {
    const r = await api('people');
    if (!r.ok) return;
    const org = currentOrg(), name = currentName();
    people = mergePeople(r.orgs, localPeople());
    serverMaterials = r.materials || [];
    serverPrinters = r.printers || [];
    renderOrgs(org, name);
    renderMaterials();
    renderPrinters();
  } catch (e) {
    // 選択肢が取れなくても登録はできる
  }
}

function renderOrgs(org, name) {
  const items = Object.keys(people).map((o) => [o, orgLabel(o)]);
  items.push([NEW, '＋ 新しい団体を入力']);
  fillSelect($('#org-select'), items, org && people[org] ? org : INDIVIDUAL);
  if (org && !people[org]) { $('#org-select').value = NEW; $('#org-new').value = org; }
  renderNames(name);
  toggleNew();
}

function renderNames(name) {
  const org = $('#org-select').value;
  const names = org === NEW ? [] : people[org] || [];
  const items = names.map((n) => [n, n]);
  items.push([NEW, names.length ? '＋ 新しい名前を入力' : '＋ 名前を入力']);
  fillSelect($('#name-select'), items, name && names.includes(name) ? name : names[0] ?? NEW);
  if (name && !names.includes(name)) { $('#name-select').value = NEW; $('#name-new').value = name; }
}

function toggleNew() {
  const orgNew = $('#org-select').value === NEW;
  $('#org-new').hidden = !orgNew;
  $('#name-new').hidden = !(orgNew || $('#name-select').value === NEW);
  // 新しい団体なら名前も新しく入れるしかないので、選択欄を隠す
  $('#name-select').hidden = orgNew || $('#name-select').options.length === 1;
}

function currentOrg() {
  const v = $('#org-select').value;
  return v === NEW ? $('#org-new').value.trim() : v;
}

function currentName() {
  const v = $('#name-select').value;
  return $('#org-select').value === NEW || v === NEW ? $('#name-new').value.trim() : v;
}

// ---------------------------------------------------------------- フィラメントの種類

/** 決まった種類＋これまでに登録された種類＋この端末で入れた種類 */
function materialList() {
  const list = [...CONFIG.MATERIALS];
  for (const m of [...serverMaterials, ...store.get(MAT_KEY, [])]) if (m && !list.includes(m)) list.push(m);
  return list;
}

function renderMaterials(value) {
  const sel = $('#material');
  const cur = value ?? sel.value;
  fillSelect(sel, [['', '（選択）'], ...materialList().map((m) => [m, m]), [NEW, 'その他（入力）']], cur);
}

function rememberMaterial(m) {
  if (!m || CONFIG.MATERIALS.includes(m)) return;
  store.set(MAT_KEY, [m, ...store.get(MAT_KEY, []).filter((x) => x !== m)].slice(0, 30));
}

// ---------------------------------------------------------------- 使う 3DP

function printerList() {
  const list = [...CONFIG.PRINTERS];
  for (const p of [...store.get(PRN_KEY, []), ...serverPrinters]) if (p && !list.includes(p)) list.push(p);
  return list;
}

function renderPrinters(value) {
  const sel = $('#printer');
  const cur = value ?? sel.value;
  fillSelect(sel, [...printerList().map((p) => [p, p]), [NEW, '自由入力']], cur);
  $('#printer-other').hidden = sel.value !== NEW;
}

function currentPrinter() {
  return $('#printer').value === NEW ? $('#printer-other').value.trim() : $('#printer').value;
}

function rememberPrinter(p) {
  store.set('kuep.lastPrinter', p);
  if (!p || CONFIG.PRINTERS.includes(p)) return;
  store.set(PRN_KEY, [p, ...store.get(PRN_KEY, []).filter((x) => x !== p)].slice(0, 30));
}

// ---------------------------------------------------------------- 時間

function updateEnd() {
  const start = new Date($('#start').value);
  const m = parseMinutes($('#minutes').value);
  const out = $('#end-text');
  if (isNaN(start) || m === '' || isNaN(m)) {
    out.textContent = isNaN(m) ? '書き方が読めません（例 3h46m / 226 / 3:46）' : '空欄なら 1 時間で登録';
    return;
  }
  out.textContent = `終了 ${fmtDateTime(new Date(start.getTime() + m * 60000).toISOString())}`;
}

function onKind() {
  const log = $('input[name=kind]:checked').value === 'log';
  $('#submit').textContent = log ? '記録してカレンダーに入れる' : '登録してカレンダーに入れる';
}

// ---------------------------------------------------------------- スクショ

function setupScreenshot() {
  const drop = $('#drop'), file = $('#shot-file');
  file.addEventListener('change', () => file.files[0] && handleImage(file.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    const f = [...e.dataTransfer.files].find((x) => x.type.startsWith('image/'));
    if (f) handleImage(f);
  });
  document.addEventListener('paste', (e) => {
    const item = [...(e.clipboardData?.items || [])].find((i) => i.type.startsWith('image/'));
    if (item) { e.preventDefault(); handleImage(item.getAsFile()); }
  });
}

let ocrBusy = false;
async function handleImage(blob) {
  if (ocrBusy) return toast('読み取り中です。終わってからもう一度入れてください');
  ocrBusy = true;
  const prev = $('#shot-preview');
  prev.src = URL.createObjectURL(blob);
  prev.hidden = false;
  $('#drop-text').hidden = true;
  const st = $('#ocr-status'), bar = $('#ocr-progress'), msg = $('#ocr-msg');
  st.hidden = false;
  $('#ocr-result').hidden = true;
  try {
    const { readScreenshot } = await import('./ocr.js');
    const { values } = await readScreenshot(blob, (m, ratio) => {
      msg.textContent = m;
      if (ratio != null) bar.value = ratio;
    });
    applyOcr(values);
  } catch (e) {
    toast(e.message, 'error');
  } finally {
    st.hidden = true;
    ocrBusy = false;
  }
}

/** 読めた値を欄に入れ、色で示す */
function applyOcr(v) {
  const got = [];
  const set = (sel, value, label) => {
    const el = $(sel);
    el.value = value;
    el.classList.add('from-ocr');
    got.push(label);
  };
  if (v.printMinutes != null) set('#minutes', formatMinutes(v.printMinutes), formatMinutes(v.printMinutes));
  if (v.grams != null) set('#grams', v.grams, `${v.grams} g`);
  if (v.meters != null) set('#meters', v.meters, `${v.meters} m`);
  if (v.filamentType) {
    if (!materialList().includes(v.filamentType)) {
      $('#material').insertAdjacentHTML('beforeend', `<option value="${esc(v.filamentType)}">${esc(v.filamentType)}</option>`);
    }
    $('#material-other').hidden = true;
    set('#material', v.filamentType, v.filamentType);
  }
  if (v.printer) {
    // スクショからは機種（P1S など）しかわからない。号機は選んでもらい、機種が今の選択と違うときだけ候補に切り替える
    const model = v.printer.replace(/^Bambu\s*Lab\s*/i, '').split(' ')[0].toUpperCase();
    const cur = currentPrinter().toUpperCase();
    const match = printerList().filter((p) => p.toUpperCase().includes(model));
    if (match.length && !cur.includes(model)) {
      $('#printer-other').hidden = true;
      set('#printer', match[0], match.length > 1 ? `${match[0]}（号機を確認）` : match[0]);
    } else if (cur.includes(model)) {
      got.push(`3DP ${model}`);
    }
  }
  updateEnd();
  const box = $('#ocr-result');
  box.hidden = false;
  box.className = `ocr-result ${got.length ? 'ok' : 'ng'}`;
  box.textContent = got.length
    ? `読み取り: ${got.join(' / ')}（色の付いた欄。違っていたら直してください）`
    : '読み取れませんでした。スライス結果（使用量・時間）が写った画面で試すか、手で入れてください。';
}

// ---------------------------------------------------------------- 登録

function collect() {
  const minutes = parseMinutes($('#minutes').value);
  const material = $('#material').value === NEW ? $('#material-other').value.trim() : $('#material').value;
  const startD = new Date($('#start').value);
  return {
    kind: $('input[name=kind]:checked').value,
    org: currentOrg(),
    name: currentName(),
    contact: $('#contact').value.trim(),
    printer: currentPrinter(),
    start: isNaN(startD) ? '' : startD.toISOString(),
    printMinutes: minutes === '' || isNaN(minutes) ? '' : minutes,
    filamentType: material,
    color: $('#color').value.trim(),
    grams: $('#grams').value,
    meters: $('#meters').value,
    note: $('#note').value.trim(),
  };
}

function check(rec) {
  if (!rec.org) return '団体を選ぶか入力してください（個人なら「-」）';
  if (!rec.name) return '使用者の名前を入れてください';
  if (!rec.printer) return '使う 3DP を選ぶか入力してください';
  if (!rec.start) return '開始日時を入れてください';
  if (isNaN(parseMinutes($('#minutes').value))) return '造形時間の書き方が読めません（例 3h46m）';
  if ($('#material').value === NEW && !rec.filamentType) return 'フィラメントの種類を入力してください';
  return '';
}

async function onSubmit(e) {
  e.preventDefault();
  const rec = collect();
  const err = check(rec);
  const msg = $('#form-msg');
  if (err) { msg.textContent = err; msg.className = 'msg error'; return; }
  if (rec.kind === 'log') rec.status = 'done';
  await send(rec, false);
}

async function send(rec, force) {
  const btn = $('#submit'), msg = $('#form-msg');
  btn.disabled = true;
  msg.textContent = '送信中…';
  msg.className = 'msg';
  try {
    const r = await apiOk('create', { record: rec, force });
    if (r.conflict) {
      msg.textContent = '';
      if (await askConflict(r.conflict)) return send(rec, true);
      return;
    }
    rememberPerson(rec.org, rec.name);
    rememberMaterial(rec.filamentType);
    rememberPrinter(rec.printer);
    addMine(r.id, r.token);
    msg.textContent = '登録しました。カレンダーに入りました。';
    msg.className = 'msg ok';
    toast('登録しました');
    resetAfterSubmit();
    people = mergePeople([], localPeople());
    renderOrgs(rec.org, rec.name);
    renderMaterials('');
    renderPrinters(rec.printer);
    await loadAll();
  } catch (e2) {
    msg.textContent = e2.message;
    msg.className = 'msg error';
  } finally {
    btn.disabled = false;
  }
}

function resetAfterSubmit() {
  for (const id of ['minutes', 'color', 'grams', 'meters', 'note', 'material-other']) $(`#${id}`).value = '';
  $('#material-other').hidden = true;
  $$('.from-ocr').forEach((el) => el.classList.remove('from-ocr'));
  $('#shot-preview').hidden = true;
  $('#drop-text').hidden = false;
  $('#ocr-result').hidden = true;
  updateEnd();
}

function askConflict(list) {
  const dlg = $('#dlg-conflict');
  $('#conflict-list').innerHTML = list.map((c) =>
    `<li>${esc(fmtDateTime(c.start))}〜${esc(fmtTime(c.end))} ${esc(c.name)}（${esc(orgLabel(c.org))}）</li>`).join('');
  return new Promise((resolve) => {
    dlg.addEventListener('close', () => resolve(dlg.returnValue === 'force'), { once: true });
    dlg.showModal();
  });
}

// ---------------------------------------------------------------- 使用履歴

/** この端末で登録した記録の {id: token} */
function mineTokens() {
  const v = store.get(MINE_KEY, []);
  // 0.1.0 では [{id, token, record}] の配列で持っていた
  const out = {};
  for (const x of Array.isArray(v) ? v : []) if (x && x.id && x.token) out[x.id] = x.token;
  return out;
}

function addMine(id, token) {
  const list = store.get(MINE_KEY, []).filter((x) => x && x.id !== id);
  list.unshift({ id, token });
  store.set(MINE_KEY, list.slice(0, 100));
}

async function loadHistory() {
  try {
    const r = await apiOk('history', { includeCancelled: true });
    records = r.records;
  } catch (e) {
    $('#rows').innerHTML = `<tr><td colspan="12" class="empty">${esc(e.message)}</td></tr>`;
    return;
  }
  const orgs = [...new Set(records.map((r) => r.org || '-'))].sort((a, b) => a.localeCompare(b, 'ja'));
  const keep = $('#f-org').value;
  fillSelect($('#f-org'), [['', 'すべての団体'], ...orgs.map((o) => [o, orgLabel(o)])], keep);
  renderHistory();
}

function renderHistory() {
  const list = filterRecords(records, {
    org: $('#f-org').value, q: $('#f-q').value, includeCancelled: $('#f-cancelled').checked,
  });
  const t = totals(list);
  $('#summary').textContent = `${t.count} 件 / ${t.grams.toLocaleString('ja-JP', { maximumFractionDigits: 2 })} g / ${formatMinutes(t.minutes) || '0m'}`;
  const tokens = mineTokens();
  $('#rows').innerHTML = list.length ? list.map((r) => {
    const mine = tokens[r.id];
    const g = usedGrams(r);
    const acts = !mine || r.status === 'cancelled' ? '' : `<span class="row-actions">
        <button type="button" data-act="done">結果を記録</button>
        <button type="button" data-act="cancel" class="danger">取消</button></span>`;
    return `<tr class="st-${esc(r.status)}${mine ? ' mine' : ''}" data-id="${esc(r.id)}">
      <td><span class="badge st-${esc(r.status)}">${esc(STATUS_LABEL[r.status] || r.status)}</span></td>
      <td>${esc(fmtDateTime(r.start, true))}〜${esc(fmtTime(r.end))}</td>
      <td class="num">${esc(formatMinutes(r.printMinutes))}</td>
      <td>${esc(String(r.printer).replace(/^Bambu\s*Lab\s*/i, ''))}</td>
      <td>${esc(r.name)}</td>
      <td>${esc(orgLabel(r.org))}</td>
      <td>${esc(r.contact)}</td>
      <td>${esc(r.filamentType)}</td>
      <td>${esc(r.color)}</td>
      <td class="num">${g ? esc(g) : ''}${r.actualGrams !== '' && r.actualGrams != null ? '<small>（実）</small>' : ''}</td>
      <td class="note">${esc(r.note)}</td>
      <td>${acts}</td>
    </tr>`;
  }).join('') : '<tr><td colspan="12" class="empty">該当する記録はありません</td></tr>';
  $$('#rows button').forEach((b) => b.addEventListener('click', onRowAction));
}

async function onRowAction(e) {
  const id = e.target.closest('tr').dataset.id;
  const token = mineTokens()[id];
  const rec = records.find((r) => r.id === id);
  try {
    if (e.target.dataset.act === 'cancel') {
      if (!confirm('この予定を取消しますか？（カレンダーからも消えます）')) return;
      await apiOk('cancel', { id, token });
      toast('取消しました');
    } else {
      const dlg = $('#dlg-done');
      $('#done-target').textContent = `${fmtDateTime(rec.start)} ${rec.printer} ${rec.name}`;
      $('#done-grams').value = rec.actualGrams !== '' && rec.actualGrams != null ? rec.actualGrams : rec.grams ?? '';
      $('#done-status').value = rec.status === 'failed' ? 'failed' : 'done';
      dlg.showModal();
      const ok = await new Promise((res) => dlg.addEventListener('close', () => res(dlg.returnValue === 'ok'), { once: true }));
      if (!ok) return;
      await apiOk('update', { id, token, record: { status: $('#done-status').value, actualGrams: $('#done-grams').value } });
      toast('記録しました');
    }
    await loadHistory();
  } catch (err) {
    toast(err.message, 'error');
  }
}

init();
