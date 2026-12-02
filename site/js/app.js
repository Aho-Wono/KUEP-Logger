// 登録画面
import { CONFIG } from './config.js';
import { api, apiOk, apiReady } from './api.js';
import { $, $$, esc, fmtDateTime, fmtTime, toLocalInput, toast, store, STATUS_LABEL, orgLabel } from './util.js';
import { formatMinutes, parseMinutes } from './parse.js';
import { INDIVIDUAL, mergePeople, localPeople, rememberPerson, lastPerson } from './people.js';

const NEW = '__new__';
const MINE_KEY = 'kuep.mine';
let people = mergePeople([], localPeople());

// ---------------------------------------------------------------- 初期化

function init() {
  $('#version').textContent = `v${CONFIG.VERSION}`;
  $('#nav-calendar').href = CONFIG.CALENDAR_EMBED;
  $('#setup-banner').hidden = apiReady();

  fillSelect($('#printer'), CONFIG.PRINTERS.map((p) => [p, p]).concat([['その他', 'その他']]));
  fillSelect($('#material'), [['', '（選択）'], ...CONFIG.MATERIALS.map((m) => [m, m]), [NEW, 'その他（入力）']]);

  const start = new Date();
  start.setMinutes(Math.ceil(start.getMinutes() / 15) * 15, 0, 0);
  $('#start').value = toLocalInput(start);

  const last = lastPerson();
  renderOrgs(last?.org, last?.name);

  $('#org-select').addEventListener('change', () => { renderNames(); toggleNew(); });
  $('#name-select').addEventListener('change', toggleNew);
  $('#material').addEventListener('change', () => {
    $('#material-other').hidden = $('#material').value !== NEW;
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

  setupScreenshot();
  renderMine();
  updateEnd();
  loadPeople();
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
    const org = currentOrg(), name = currentName();
    people = mergePeople(r.orgs, localPeople());
    renderOrgs(org, name);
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
  const nameNew = $('#name-select').value === NEW;
  $('#name-new').hidden = !nameNew;
  // 新しい団体なら名前も新しく入れるしかないので、選択欄を隠す
  $('#name-select').hidden = orgNew || $('#name-select').options.length === 1;
  if (orgNew) $('#name-new').hidden = false;
}

function currentOrg() {
  const v = $('#org-select').value;
  return v === NEW ? $('#org-new').value.trim() : v;
}

function currentName() {
  const orgNew = $('#org-select').value === NEW;
  const v = $('#name-select').value;
  return orgNew || v === NEW ? $('#name-new').value.trim() : v;
}

// ---------------------------------------------------------------- 時間

function updateEnd() {
  const start = new Date($('#start').value);
  const m = parseMinutes($('#minutes').value);
  const out = $('#end-text');
  if (isNaN(start) || m === '' || isNaN(m)) {
    out.textContent = isNaN(m) ? '時間の書き方が読めません（例 3h46m / 226 / 3:46）' : '空欄なら 1 時間で登録します';
    return;
  }
  const end = new Date(start.getTime() + m * 60000);
  out.textContent = `終了 ${fmtDateTime(end.toISOString())}`;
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
  $('#drop-text').textContent = '別の画像に替えるには、もう一度入れてください';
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
export function applyOcr(v) {
  const got = [];
  const set = (sel, value, label) => {
    if (value == null || value === '') return;
    const el = $(sel);
    el.value = value;
    el.classList.add('from-ocr');
    got.push(label);
  };
  if (v.printMinutes != null) set('#minutes', formatMinutes(v.printMinutes), `造形時間 ${formatMinutes(v.printMinutes)}`);
  if (v.grams != null) set('#grams', v.grams, `${v.grams} g`);
  if (v.meters != null) set('#meters', v.meters, `${v.meters} m`);
  if (v.nozzle != null) set('#nozzle', v.nozzle, `ノズル ${v.nozzle}`);
  if (v.filamentBrand) set('#brand', v.filamentBrand, v.filamentBrand);
  if (v.fileName) set('#fileName', v.fileName, v.fileName);
  if (v.filamentType) {
    const sel = $('#material');
    if ([...sel.options].some((o) => o.value === v.filamentType)) {
      sel.value = v.filamentType;
      $('#material-other').hidden = true;
      sel.classList.add('from-ocr');
    } else {
      sel.value = NEW;
      $('#material-other').hidden = false;
      $('#material-other').value = v.filamentType;
      $('#material-other').classList.add('from-ocr');
    }
    got.push(v.filamentType);
  }
  if (v.printer) {
    const sel = $('#printer');
    if (![...sel.options].some((o) => o.value === v.printer)) {
      sel.insertAdjacentHTML('afterbegin', `<option value="${esc(v.printer)}">${esc(v.printer)}</option>`);
    }
    sel.value = v.printer;
    sel.classList.add('from-ocr');
    got.push(v.printer);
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
    printer: $('#printer').value,
    start: isNaN(startD) ? '' : startD.toISOString(),
    printMinutes: minutes === '' || isNaN(minutes) ? '' : minutes,
    filamentType: material,
    filamentBrand: $('#brand').value.trim(),
    color: $('#color').value.trim(),
    grams: $('#grams').value,
    meters: $('#meters').value,
    nozzle: $('#nozzle').value,
    fileName: $('#fileName').value.trim(),
    purpose: $('#purpose').value.trim(),
    note: $('#note').value.trim(),
  };
}

function check(rec) {
  if (!rec.org) return '団体を選ぶか入力してください（個人なら「-」）';
  if (!rec.name) return '使用者の名前を入れてください';
  if (!rec.start) return '開始日時を入れてください';
  if (isNaN(parseMinutes($('#minutes').value))) return '造形時間の書き方が読めません（例 3h46m）';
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
      const ok = await askConflict(r.conflict);
      if (ok) return send(rec, true);
      return;
    }
    rememberPerson(rec.org, rec.name);
    addMine({ id: r.id, token: r.token, record: r.record });
    msg.textContent = '登録しました。カレンダーに入りました。';
    msg.className = 'msg ok';
    toast('登録しました');
    resetAfterSubmit();
    people = mergePeople([], localPeople());
    loadPeople();
    renderOrgs(rec.org, rec.name);
  } catch (e2) {
    msg.textContent = e2.message;
    msg.className = 'msg error';
  } finally {
    btn.disabled = false;
  }
}

function resetAfterSubmit() {
  for (const id of ['minutes', 'brand', 'color', 'grams', 'meters', 'fileName', 'purpose', 'note', 'material-other']) {
    $(`#${id}`).value = '';
  }
  $('#material').value = '';
  $('#material-other').hidden = true;
  $$('.from-ocr').forEach((el) => el.classList.remove('from-ocr'));
  $('#shot-preview').hidden = true;
  $('#ocr-result').hidden = true;
  $('#drop-text').textContent = 'ここに画像をドロップ / クリックして選択 / Ctrl+V で貼り付け';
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

// ---------------------------------------------------------------- この端末の登録

function mine() { return store.get(MINE_KEY, []); }

function addMine(item) {
  const list = mine().filter((x) => x.id !== item.id);
  list.unshift(item);
  store.set(MINE_KEY, list.slice(0, 30));
  renderMine();
}

function updateMine(id, record) {
  store.set(MINE_KEY, mine().map((x) => (x.id === id ? { ...x, record } : x)));
  renderMine();
}

function renderMine() {
  const list = mine();
  $('#mine-card').hidden = list.length === 0;
  $('#mine').innerHTML = list.map(({ id, record: r }) => {
    const g = r.actualGrams !== '' && r.actualGrams != null ? `${r.actualGrams} g（実際）` : r.grams !== '' ? `${r.grams} g` : '';
    const active = r.status === 'reserved' || (r.status === 'done' && r.kind === 'log');
    return `<li class="st-${esc(r.status)}" data-id="${esc(id)}">
      <div><span class="badge">${esc(STATUS_LABEL[r.status] || r.status)}</span>
        ${esc(fmtDateTime(r.start))}〜${esc(fmtTime(r.end))} ${esc(r.printer)}
        <span class="sub">${esc(r.name)} / ${esc([r.filamentType, g].filter(Boolean).join(' '))}</span></div>
      <div class="row-actions">
        ${r.status !== 'cancelled' ? '<button data-act="done">結果を記録</button>' : ''}
        ${active ? '<button data-act="cancel" class="danger">取消</button>' : ''}
        <button data-act="forget" class="ghost" title="この一覧から消す（記録は消えない）">×</button>
      </div></li>`;
  }).join('');
  $$('#mine button').forEach((b) => b.addEventListener('click', onMineAction));
}

async function onMineAction(e) {
  const li = e.target.closest('li');
  const id = li.dataset.id;
  const item = mine().find((x) => x.id === id);
  const act = e.target.dataset.act;
  if (act === 'forget') {
    store.set(MINE_KEY, mine().filter((x) => x.id !== id));
    return renderMine();
  }
  try {
    if (act === 'cancel') {
      if (!confirm('この予定を取消しますか？（カレンダーからも消えます）')) return;
      const r = await apiOk('cancel', { id, token: item.token });
      updateMine(id, r.record);
      toast('取消しました');
    } else if (act === 'done') {
      const dlg = $('#dlg-done');
      $('#done-target').textContent = `${fmtDateTime(item.record.start)} ${item.record.printer}`;
      $('#done-grams').value = item.record.actualGrams !== '' && item.record.actualGrams != null
        ? item.record.actualGrams : item.record.grams ?? '';
      $('#done-status').value = item.record.status === 'failed' ? 'failed' : 'done';
      dlg.showModal();
      const ok = await new Promise((res) => dlg.addEventListener('close', () => res(dlg.returnValue === 'ok'), { once: true }));
      if (!ok) return;
      const r = await apiOk('update', {
        id, token: item.token,
        record: { status: $('#done-status').value, actualGrams: $('#done-grams').value },
      });
      updateMine(id, r.record);
      toast('記録しました');
    }
  } catch (err) {
    toast(err.message, 'error');
  }
}

init();
