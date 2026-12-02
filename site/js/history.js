// 使用履歴（スプシ風の表）。この端末で登録した行からは結果の記録・取消ができる
import { CONFIG } from './config.js';
import { apiOk, apiReady } from './api.js';
import { $, $$, esc, fmtDateTime, fmtTime, toast, STATUS_LABEL, orgLabel, usedGrams, initHeader } from './util.js';
import { formatMinutes } from './parse.js';
import { filterRecords, totals } from './stats.js';
import { mineTokens } from './mine.js';

let records = [];

function init() {
  initHeader(CONFIG);
  $('#setup-banner').hidden = apiReady();
  $$('#f-q, #f-org, #f-printer, #f-cancelled').forEach((el) => el.addEventListener('input', render));
  $('#reload').addEventListener('click', load);
  load();
}

function fillFilter(sel, allLabel, values, label = (v) => v) {
  const keep = $(sel).value;
  $(sel).innerHTML = `<option value="">${esc(allLabel)}</option>` +
    values.map((v) => `<option value="${esc(v)}">${esc(label(v))}</option>`).join('');
  if (values.includes(keep)) $(sel).value = keep;
}

async function load() {
  if (!apiReady()) {
    $('#rows').innerHTML = '<tr><td colspan="12" class="empty">受け口が未設定のため、履歴を読めません</td></tr>';
    return;
  }
  try {
    const r = await apiOk('history', { includeCancelled: true });
    records = r.records;
  } catch (e) {
    $('#rows').innerHTML = `<tr><td colspan="12" class="empty">${esc(e.message)}</td></tr>`;
    return;
  }
  fillFilter('#f-org', 'すべての団体', [...new Set(records.map((r) => r.org || '-'))].sort((a, b) => a.localeCompare(b, 'ja')), orgLabel);
  fillFilter('#f-printer', 'すべての 3DP', [...new Set(records.map((r) => r.printer))].sort((a, b) => a.localeCompare(b, 'ja')));
  render();
}

function render() {
  const list = filterRecords(records, {
    org: $('#f-org').value, printer: $('#f-printer').value, q: $('#f-q').value,
    includeCancelled: $('#f-cancelled').checked,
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
    await load();
  } catch (err) {
    toast(err.message, 'error');
  }
}

init();
