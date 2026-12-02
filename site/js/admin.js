// 管理者用の利用分析（どこからもリンクしない。パスワードは GAS 側で照合する）
import { CONFIG } from './config.js';
import { api, apiOk } from './api.js';
import { $, $$, esc, fmtDateTime, fmtTime, STATUS_LABEL, orgLabel, usedGrams, toast, toLocalInput } from './util.js';
import { formatMinutes, parseMinutes } from './parse.js';
import { filterRecords, totals, byOrg, byPerson, byMaterial, byPrinter, monthly, toCsv } from './stats.js';

const PW_KEY = 'kuep.adminPw';
// 検証済みの分類用の色（固定の順番で使う）
const SERIES = {
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'],
  dark: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'],
};
const OTHER = '#9a9893';
let all = [];
let charts = [];
let password = '';

function isDark() { return matchMedia('(prefers-color-scheme: dark)').matches; }
function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }

function init() {
  $('#version').textContent = `v${CONFIG.VERSION}`;
  $('#login').addEventListener('submit', (e) => { e.preventDefault(); login($('#password').value); });
  $('#reload').addEventListener('click', () => reload());
  $('#logout').addEventListener('click', () => {
    try { sessionStorage.removeItem(PW_KEY); } catch (e) { /* なし */ }
    location.reload();
  });
  $('#csv').addEventListener('click', downloadCsv);
  $('#edit-save').addEventListener('click', saveEdit);
  $$('#ch-people, #ch-materials, #ch-printers').forEach((el) => el.addEventListener('click', onChoice));
  $('#f-range').addEventListener('change', applyRange);
  $$('.filters input, .filters select, #f-cancelled').forEach((el) => el.addEventListener('input', render));
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render);
  let saved = '';
  try { saved = sessionStorage.getItem(PW_KEY) || ''; } catch (e) { /* なし */ }
  if (saved) login(saved);
}

async function login(pw) {
  const msg = $('#login-msg');
  msg.textContent = '確認中…';
  msg.className = 'msg';
  try {
    const r = await api('admin', { password: pw });
    if (!r.ok) throw new Error(r.error || '失敗しました');
    password = pw;
    try { sessionStorage.setItem(PW_KEY, pw); } catch (e) { /* なし */ }
    all = r.records;
    $('#login-card').hidden = true;
    $('#dash').hidden = false;
    fillFilters();
    render();
    loadChoices();
  } catch (e) {
    msg.textContent = e.message;
    msg.className = 'msg error';
    try { sessionStorage.removeItem(PW_KEY); } catch (e2) { /* なし */ }
  }
}

function fillFilters() {
  const keep = (sel) => $(sel).value;
  const orgs = [...new Set(all.map((r) => r.org || '-'))].sort((a, b) => a.localeCompare(b, 'ja'));
  const printers = [...new Set(all.map((r) => r.printer))].sort();
  const o = keep('#f-org'), p = keep('#f-printer');
  $('#f-org').innerHTML = '<option value="">すべて</option>' + orgs.map((v) => `<option value="${esc(v)}">${esc(orgLabel(v))}</option>`).join('');
  $('#f-printer').innerHTML = '<option value="">すべて</option>' + printers.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
  $('#f-org').value = o; $('#f-printer').value = p;
}

function applyRange() {
  const v = $('#f-range').value;
  const d = new Date();
  const ymd = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  let from = '';
  if (v === 'month') from = ymd(new Date(d.getFullYear(), d.getMonth(), 1));
  else if (v === '30') from = ymd(new Date(d.getTime() - 30 * 86400000));
  else if (v === 'fy') from = ymd(new Date(d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1, 3, 1));
  $('#f-from').value = from;
  $('#f-to').value = v ? ymd(d) : '';
  render();
}

function current(includeCancelled = false) {
  return filterRecords(all, {
    from: $('#f-from').value, to: $('#f-to').value, org: $('#f-org').value,
    printer: $('#f-printer').value, includeCancelled,
  });
}

function yen(list) {
  const t = CONFIG.YEN_PER_GRAM;
  return Math.round(list.filter((r) => r.status !== 'cancelled')
    .reduce((a, r) => a + usedGrams(r) * (t[String(r.filamentType).split('+')[0]] ?? t.default), 0));
}

function render() {
  if ($('#dash').hidden) return;
  const list = current();
  const t = totals(list);
  const fmtG = (g) => g.toLocaleString('ja-JP', { maximumFractionDigits: 2 });
  $('#summary').innerHTML = `
    <div class="stat"><b>${t.count}</b><span>件</span></div>
    <div class="stat"><b>${fmtG(t.grams)} g</b><span>フィラメント</span></div>
    <div class="stat"><b>${formatMinutes(t.minutes) || '0m'}</b><span>造形時間</span></div>
    <div class="stat"><b>${t.people}</b><span>人 / ${new Set(list.map((r) => r.org || '-')).size} 団体</span></div>
    <div class="stat"><b>${t.count ? Math.round((t.failed / t.count) * 100) : 0}%</b><span>失敗の割合（${t.failed} 件）</span></div>
    <div class="stat"><b>約 ${yen(list).toLocaleString('ja-JP')} 円</b><span>材料費の目安</span></div>`;

  const org = byOrg(list), person = byPerson(list), mat = byMaterial(list), printer = byPrinter(list);
  groupTable('#t-org', '団体', org, orgLabel);
  groupTable('#t-person', '使用者', person);
  groupTable('#t-material', 'フィラメント', mat);
  groupTable('#t-printer', '3DP', printer);
  drawCharts(list, org, person, mat);
  renderRows();
}

function groupTable(sel, label, rows, fmt = (v) => v) {
  const total = rows.reduce((a, r) => a + r.grams, 0) || 1;
  $(sel).innerHTML = `<thead><tr><th>${esc(label)}</th><th class="num">件数</th><th class="num">使用量 g</th>
    <th class="num">割合</th><th class="num">造形時間</th><th class="num">失敗</th></tr></thead><tbody>` +
    (rows.length ? rows.map((r) => `<tr><td>${esc(fmt(r.key))}</td><td class="num">${r.count}</td>
      <td class="num">${r.grams.toLocaleString('ja-JP', { maximumFractionDigits: 2 })}</td>
      <td class="num">${Math.round((r.grams / total) * 1000) / 10}%</td>
      <td class="num">${esc(formatMinutes(r.minutes))}</td><td class="num">${r.failed || ''}</td></tr>`).join('')
      : '<tr><td colspan="6" class="empty">記録がありません</td></tr>') + '</tbody>';
}

function drawCharts(list, org, person, mat) {
  charts.forEach((c) => c.destroy());
  charts = [];
  if (!window.Chart) return;            // CDN が読めないときは表だけ
  const pal = SERIES[isDark() ? 'dark' : 'light'];
  const text = css('--sub'), grid = css('--line');
  const Chart = window.Chart;
  Chart.defaults.color = text;
  Chart.defaults.font.family = getComputedStyle(document.body).fontFamily;
  const scales = (horizontal, stacked = false) => ({
    x: { grid: { display: !horizontal ? false : true, color: grid }, border: { display: false }, stacked, beginAtZero: true },
    y: { grid: { display: horizontal ? false : true, color: grid }, border: { display: false }, stacked, beginAtZero: true },
  });
  const tip = { callbacks: { label: (c) => `${c.dataset.label ? c.dataset.label + ': ' : ''}${c.parsed[c.chart.options.indexAxis === 'y' ? 'x' : 'y']} g` } };
  const bar = (id, rows, label) => {
    charts.push(new Chart($(id), {
      type: 'bar',
      data: { labels: rows.map((r) => label(r.key)), datasets: [{ data: rows.map((r) => r.grams), backgroundColor: pal[0], borderRadius: 4, maxBarThickness: 22 }] },
      options: { indexAxis: 'y', maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: tip }, scales: scales(true) },
    }));
  };
  bar('#c-org', org.slice(0, 15), orgLabel);
  bar('#c-person', person.slice(0, 15), (k) => k);
  bar('#c-material', mat.slice(0, 12), (k) => k);

  // 月別: 使用量の多い 7 団体は固有の色、残りは「その他」にまとめる（色は団体に固定）
  const m = monthly(list);
  const ranked = byOrg(all).map((r) => r.key);
  const top = ranked.slice(0, 7);
  const rest = m.orgs.filter((o) => !top.includes(o));
  const datasets = top.filter((o) => m.orgs.includes(o)).map((o) => ({
    label: orgLabel(o), data: m.months.map((mo) => m.value(mo, o)),
    backgroundColor: pal[ranked.indexOf(o)], borderColor: css('--card'), borderWidth: 1, borderRadius: 2, maxBarThickness: 36,
  }));
  if (rest.length) {
    datasets.push({ label: 'その他', data: m.months.map((mo) => rest.reduce((a, o) => a + m.value(mo, o), 0)),
      backgroundColor: OTHER, borderColor: css('--card'), borderWidth: 1, borderRadius: 2, maxBarThickness: 36 });
  }
  charts.push(new Chart($('#c-month'), {
    type: 'bar',
    data: { labels: m.months, datasets },
    options: { maintainAspectRatio: false, interaction: { mode: 'index' },
      plugins: { legend: { display: datasets.length > 1, position: 'bottom', labels: { boxWidth: 10, boxHeight: 10 } }, tooltip: tip },
      scales: scales(false, true) },
  }));
}

function renderRows() {
  const list = current($('#f-cancelled').checked);
  $('#rows').innerHTML = list.map((r) => `<tr class="st-${esc(r.status)}" data-id="${esc(r.id)}">
    <td><span class="badge st-${esc(r.status)}">${esc(STATUS_LABEL[r.status] || r.status)}</span></td>
    <td>${esc(fmtDateTime(r.start, true))}〜${esc(fmtTime(r.end))}</td>
    <td>${esc(r.name)}</td><td>${esc(orgLabel(r.org))}</td><td>${esc(r.contact)}</td><td>${esc(r.printer)}</td>
    <td>${esc([r.filamentType, r.color].filter(Boolean).join(' '))}</td>
    <td class="num">${esc(r.grams)}</td><td class="num">${esc(r.actualGrams)}</td>
    <td class="num">${esc(formatMinutes(r.printMinutes))}</td>
    <td>${esc(r.note)}</td>
    <td class="row-btns"><button data-act="edit">編集</button>${r.status !== 'cancelled' ? '<button class="danger" data-act="cancel">取消</button>' : ''}<button class="danger" data-act="delete">削除</button></td></tr>`).join('')
    || '<tr><td colspan="12" class="empty">記録がありません</td></tr>';
  $$('#rows button[data-act]').forEach((b) => b.addEventListener('click', onRowAction));
}

async function onRowAction(e) {
  const id = e.target.closest('tr').dataset.id;
  const rec = all.find((r) => r.id === id);
  const act = e.target.dataset.act;
  if (act === 'edit') return openEdit(rec);
  try {
    if (act === 'cancel') {
      if (!confirm('この記録を取消しますか？（記録は残り、カレンダーからは消えます）')) return;
      const res = await apiOk('cancel', { id, password });
      all = all.map((r) => (r.id === id ? { ...r, status: res.record.status } : r));
      toast('取消しました');
    } else if (act === 'delete') {
      const what = `${fmtDateTime(rec.start, true)} ${rec.printer} ${rec.name}`;
      if (!confirm(`この記録を削除しますか？\n${what}\n（スプレッドシートの行とカレンダーの予定を消します。元に戻せません）`)) return;
      await apiOk('deleteRecord', { id, password });
      all = all.filter((r) => r.id !== id);
      toast('削除しました');
    }
    fillFilters();
    render();
  } catch (err) { toast(err.message, 'error'); }
}

// ---------------------------------------------------------------- 記録の編集

let editing = null;
function openEdit(r) {
  editing = r;
  $('#edit-id').textContent = `ID ${r.id}`;
  const set = (id, v) => { $(id).value = v == null ? '' : v; };
  set('#e-org', r.org); set('#e-name', r.name); set('#e-contact', r.contact); set('#e-printer', r.printer);
  set('#e-start', toLocalInput(new Date(r.start)));
  set('#e-minutes', formatMinutes(r.printMinutes !== '' && r.printMinutes != null
    ? r.printMinutes : Math.round((new Date(r.end) - new Date(r.start)) / 60000)));
  set('#e-status', r.status); set('#e-material', r.filamentType); set('#e-color', r.color);
  set('#e-grams', r.grams); set('#e-actual', r.actualGrams); set('#e-meters', r.meters); set('#e-note', r.note);
  $('#e-printer-list').innerHTML = choices.printers.map((p) => `<option value="${esc(p)}">`).join('');
  $('#edit-msg').textContent = '';
  $('#dlg-edit').showModal();
}

async function saveEdit() {
  const msg = $('#edit-msg');
  const fail = (t) => { msg.textContent = t; msg.className = 'msg error'; };
  const minutes = parseMinutes($('#e-minutes').value);
  const start = new Date($('#e-start').value);
  if (isNaN(start)) return fail('開始日時が正しくありません');
  if (minutes === '' || isNaN(minutes) || minutes <= 0) return fail('造形時間を入れてください（例 3h46m）');
  const record = {
    org: $('#e-org').value.trim() || '-', name: $('#e-name').value.trim(), contact: $('#e-contact').value.trim(),
    printer: $('#e-printer').value.trim(), start: start.toISOString(), printMinutes: minutes,
    end: new Date(start.getTime() + minutes * 60000).toISOString(), status: $('#e-status').value,
    filamentType: $('#e-material').value.trim(), color: $('#e-color').value.trim(),
    grams: $('#e-grams').value, actualGrams: $('#e-actual').value, meters: $('#e-meters').value,
    note: $('#e-note').value.trim(),
  };
  msg.textContent = '保存中…';
  msg.className = 'msg';
  try {
    await apiOk('update', { id: editing.id, password, record });
    $('#dlg-edit').close();
    toast('保存しました');
    await reload();
  } catch (err) {
    fail(err.message);
  }
}

// ---------------------------------------------------------------- 選択肢の管理

let choices = { orgs: [], materials: [], printers: [] };

async function loadChoices() {
  try {
    const r = await apiOk('people');
    choices = { orgs: r.orgs || [], materials: r.materials || [], printers: r.printers || [] };
  } catch (e) { /* 表だけでも使える */ }
  renderChoices();
}

function renderChoices() {
  $('#ch-people').innerHTML = choices.orgs.length ? choices.orgs.map((o) => `<li data-org="${esc(o.org)}">
      <div class="ch-org"><b>${esc(orgLabel(o.org))}</b>
        ${o.org !== '-' ? '<button type="button" class="danger" data-ch="org">団体ごと消す</button>' : ''}</div>
      <div class="ch-names">${o.names.map((n) => `<span class="chip">${esc(n)}<button type="button" data-ch="name" data-name="${esc(n)}" title="消す">×</button></span>`).join('')}</div>
    </li>`).join('') : '<li class="sub">まだありません</li>';
  const custom = choices.materials.filter((m) => !CONFIG.MATERIALS.includes(m));
  $('#ch-materials').innerHTML = custom.length
    ? custom.map((m) => `<li><span class="chip">${esc(m)}<button type="button" data-ch="material" data-material="${esc(m)}" title="消す">×</button></span></li>`).join('')
    : '<li class="sub">自由入力された種類はありません（決まった種類は config.js で変えます）</li>';
  $('#ch-printers').innerHTML = choices.printers.map((p) => `<li data-printer="${esc(p)}" class="ch-printer">
      <input value="${esc(p)}" maxlength="40" aria-label="3DP の名前">
      <button type="button" data-ch="rename">名前を保存</button>
      <button type="button" class="danger" data-ch="printer">削除</button></li>`).join('');
}

async function onChoice(e) {
  const btn = e.target.closest('button[data-ch]');
  if (!btn) return;
  const kind = btn.dataset.ch;
  const org = btn.closest('[data-org]')?.dataset.org;
  const msg = $('#ch-msg');
  const show = (t, ok) => { msg.textContent = t; msg.className = `msg ${ok ? 'ok' : 'error'}`; };
  let label = '', call;
  if (kind === 'org') {
    label = `団体「${org}」とその使用者`;
    call = () => apiOk('hideChoice', { password, org });
  } else if (kind === 'name') {
    label = `「${btn.dataset.name}」（${orgLabel(org)}）`;
    call = () => apiOk('hideChoice', { password, org, name: btn.dataset.name });
  } else if (kind === 'material') {
    label = `フィラメント「${btn.dataset.material}」`;
    call = () => apiOk('hideChoice', { password, material: btn.dataset.material });
  } else {
    const from = btn.closest('[data-printer]').dataset.printer;
    if (kind === 'printer') {
      label = `3DP「${from}」`;
      call = () => apiOk('removePrinter', { name: from });
    } else {
      const to = btn.closest('li').querySelector('input').value.trim();
      if (!to || to === from) return;
      try {
        const r = await apiOk('renamePrinter', { from, to });
        show(`「${from}」を「${to}」に変えました（記録 ${r.changed} 件）`, true);
        await reload();
      } catch (err) { show(err.message, false); }
      return;
    }
  }
  if (!confirm(`${label}を選択肢から消しますか？（記録は消えません）`)) return;
  try {
    await call();
    show(`${label}を選択肢から消しました`, true);
    await loadChoices();
  } catch (err) { show(err.message, false); }
}

async function reload() {
  const r = await api('admin', { password });
  if (r.ok) { all = r.records; fillFilters(); render(); }
  await loadChoices();
}

function downloadCsv() {
  const cols = [
    ['id', 'ID'], ['status', '状態'], [(r) => fmtDateTime(r.start, true), '開始'], [(r) => fmtDateTime(r.end, true), '終了'],
    ['name', '使用者'], ['org', '団体'], ['contact', '連絡先'], ['printer', '3DP'],
    ['filamentType', '種類'], ['color', '色'], ['grams', '予定 g'], ['actualGrams', '実際 g'],
    ['meters', '長さ m'], ['printMinutes', '造形時間（分）'], ['note', '備考'], ['createdAt', '登録日時'],
  ];
  const blob = new Blob([toCsv(current(true), cols)], { type: 'text/csv' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `kuep-logger-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

init();
