// 登録画面（スクロールなしの 1 画面: 使用者情報・時刻情報・3DP 情報の 3 列＋備考）
import { CONFIG } from './config.js';
import { api, apiOk, apiReady, explain } from './api.js';
import { $, $$, esc, fmtDateTime, fmtTime, toLocalInput, toast, store, orgLabel, initHeader } from './util.js';
import { formatMinutes, parseMinutes } from './parse.js';
import { INDIVIDUAL, mergePeople, localPeople, rememberPerson, lastPerson, replaceLocalPeople } from './people.js';
import { addMine } from './mine.js';
import { Timeline } from './timeline.js';

const NEW = '__new__';
const MAT_KEY = 'kuep.materials';
const PRN_KEY = 'kuep.printers';
let people = mergePeople([], localPeople());
let serverMaterials = null;   // 受け口が返した種類（読めるまでは null）
let orgTyped = false;          // 利用者が新しい団体名・名前を自分で打ったか（前回の分を自動で入れただけなら false）
let hiddenMaterials = [];
let hidden = null;
let serverPrinters = null;   // 受け口が持つ 3DP の名前の一覧（読めるまでは null）

// ---------------------------------------------------------------- 初期化

function init() {
  initHeader(CONFIG);
  $('#setup-banner').hidden = apiReady();

  renderPrinters(store.get('kuep.lastPrinter', CONFIG.PRINTERS[0]));
  renderMaterials();

  const start = new Date();
  start.setMinutes(Math.ceil(start.getMinutes() / 15) * 15, 0, 0);
  $('#start').value = toLocalInput(start);

  const last = lastPerson();
  renderOrgs(last?.org, last?.name);

  $('#org-select').addEventListener('change', () => { renderNames(); toggleNew(); });
  $$('#org-new, #name-new').forEach((el) => el.addEventListener('input', () => { orgTyped = true; }));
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
  $('#start-now').addEventListener('click', () => {
    $('#start').value = toLocalInput(new Date());
    updateEnd();
  });
  $('#minutes').addEventListener('input', updateEnd);
  $('#minutes').addEventListener('blur', () => {
    const m = parseMinutes($('#minutes').value);
    if (m !== '' && !isNaN(m)) $('#minutes').value = formatMinutes(m);
  });
  $$('input[name=kind]').forEach((r) => r.addEventListener('change', onKind));
  $('#form').addEventListener('submit', onSubmit);
  $$('[data-ocr]').forEach((el) => el.addEventListener('input', () => el.classList.remove('from-ocr')));

  setupScreenshot();
  setupPrinterEditor();
  updateEnd();
  timeline = new Timeline($('#timeline'), {
    days: 3,
    printers: printerList,
    onPick: (d) => {
      $('#start').value = toLocalInput(d);
      updateEnd();
      $('#start').classList.add('picked');
      setTimeout(() => $('#start').classList.remove('picked'), 900);
    },
  });
  loadPeople();
  loadTimeline();
}

let timeline;
async function loadTimeline() {
  if (!apiReady()) { timeline.setStatus('受け口が未設定'); return; }
  timeline.setStatus('読み込み中…');
  try {
    const r = await apiOk('history', {});
    timeline.setRecords(r.records);
    timeline.setStatus('');
  } catch (e) {
    timeline.setStatus('読めませんでした');
  }
}

function fillSelect(sel, items, value) {
  sel.innerHTML = items.map(([v, label]) => `<option value="${esc(v)}">${esc(label)}</option>`).join('');
  if (value != null && items.some(([v]) => v === value)) sel.value = value;
}

// ---------------------------------------------------------------- 団体と使用者

async function loadPeople() {
  if (!apiReady()) return;
  try {
    const r = await api('people');
    if (!r.ok) return;
    let org = currentOrg(), name = currentName();
    hidden = r.hidden || null;
    hiddenMaterials = hidden?.materials || [];
    // 受け口が読めたら、選択肢は受け口の一覧だけにする（管理者が消したもの・記録を削除したものを端末の記憶から復活させない）。
    // 端末の記憶は受け口に届かないときの予備なので、受け口の一覧で置き換えておく
    people = mergePeople(r.orgs, {}, hidden);
    replaceLocalPeople(r.orgs);
    serverMaterials = r.materials || [];
    store.set(MAT_KEY, serverMaterials.filter((m) => !CONFIG.MATERIALS.includes(m)));
    if (Array.isArray(r.printers) && r.printers.length) serverPrinters = r.printers;
    // 前回の団体・名前が消されていたら「-（個人）」から始める（自分で打った新しい団体名はそのまま）
    if (!orgTyped) {
      if (!people[org]) { org = INDIVIDUAL; name = ''; } else if (name && !people[org].includes(name)) name = '';
    }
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
  for (const m of serverMaterials ?? store.get(MAT_KEY, [])) {
    if (m && !list.includes(m) && !hiddenMaterials.includes(m)) list.push(m);
  }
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

/** 受け口の一覧があればそれ（名前の編集が全員に効く）。無ければ設定の一覧＋この端末で入れたもの */
function printerList() {
  if (serverPrinters) return [...serverPrinters];
  const list = [...CONFIG.PRINTERS];
  for (const p of store.get(PRN_KEY, [])) if (p && !list.includes(p)) list.push(p);
  return list;
}

function setupPrinterEditor() {
  const dlg = $('#dlg-printers');
  $('#edit-printers').addEventListener('click', () => {
    $('#printer-msg').textContent = '';
    renderPrinterEditor();
    dlg.showModal();
  });
  $('#printer-list').addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-act]');
    if (!btn) return;
    e.preventDefault();
    const li = btn.closest('li');
    const from = li.dataset.name;
    const msg = $('#printer-msg');
    msg.className = 'msg';
    msg.textContent = '保存中…';
    try {
      let r;
      if (btn.dataset.act === 'rename') {
        const to = li.querySelector('input').value.trim();
        if (!to) throw new Error('名前を入れてください');
        if (to === from) { msg.textContent = ''; return; }
        r = await api('renamePrinter', { from, to });
        if (!r.ok) throw new Error(explain(r.error));
        if (store.get('kuep.lastPrinter', '') === from) store.set('kuep.lastPrinter', to);
        if ($('#printer').value === from) { serverPrinters = r.printers; renderPrinters(to); }
        msg.textContent = `「${from}」を「${to}」に変えました（記録 ${r.changed} 件）`;
      } else {
        if (!confirm(`「${from}」を選択肢から外しますか？（記録は消えません）`)) { msg.textContent = ''; return; }
        r = await api('removePrinter', { name: from });
        if (!r.ok) throw new Error(explain(r.error));
        msg.textContent = `「${from}」を選択肢から外しました`;
      }
      msg.className = 'msg ok';
      serverPrinters = r.printers;
      renderPrinters();
      renderPrinterEditor();
      loadTimeline();
    } catch (err) {
      msg.className = 'msg error';
      msg.textContent = err.message;
    }
  });
}

function renderPrinterEditor() {
  $('#printer-list').innerHTML = printerList().map((p) => `<li data-name="${esc(p)}">
      <input type="text" maxlength="40" value="${esc(p)}" aria-label="3DP の名前">
      <button type="button" data-act="rename">名前を保存</button>
      <button type="button" data-act="remove" class="danger">削除</button></li>`).join('');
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
  if (isNaN(start)) { out.textContent = '-'; return; }
  if (isNaN(m)) { out.textContent = '造形時間の書き方が読めません（例 3h46m）'; return; }
  if (m === '') {
    out.textContent = `${fmtDateTime(new Date(start.getTime() + 3600000).toISOString())}（空欄なので 1 時間）`;
    return;
  }
  out.textContent = fmtDateTime(new Date(start.getTime() + m * 60000).toISOString());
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
  $('#drop').classList.add('has-shot');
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
    msg.innerHTML = '登録しました。カレンダーに入りました。 <a href="history.html">使用履歴を見る</a>';
    msg.className = 'msg ok';
    toast('登録しました');
    resetAfterSubmit();
    people = mergePeople([], localPeople(), hidden);
    renderOrgs(rec.org, rec.name);
    renderMaterials('');
    renderPrinters(rec.printer);
    loadPeople();
    loadTimeline();
  } catch (e2) {
    msg.textContent = e2.message;
    msg.className = 'msg error';
  } finally {
    btn.disabled = false;
  }
}

function resetAfterSubmit() {
  orgTyped = false;
  for (const id of ['minutes', 'color', 'grams', 'meters', 'note', 'material-other']) $(`#${id}`).value = '';
  $('#material-other').hidden = true;
  $$('.from-ocr').forEach((el) => el.classList.remove('from-ocr'));
  $('#shot-preview').hidden = true;
  $('#drop-text').hidden = false;
  $('#drop').classList.remove('has-shot');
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

init();
