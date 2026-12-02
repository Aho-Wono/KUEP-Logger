// 公開の使用履歴
import { CONFIG } from './config.js';
import { apiOk, apiReady } from './api.js';
import { $, $$, esc, fmtDateTime, fmtTime, STATUS_LABEL, orgLabel, usedGrams, toast } from './util.js';
import { formatMinutes } from './parse.js';
import { filterRecords, totals } from './stats.js';

let all = [];

async function init() {
  $('#version').textContent = `v${CONFIG.VERSION}`;
  $('#nav-calendar').href = CONFIG.CALENDAR_EMBED;
  $('#ics-link').href = CONFIG.CALENDAR_ICS;
  $('#cal-frame').src = CONFIG.CALENDAR_EMBED + '&mode=WEEK';
  $('#setup-banner').hidden = apiReady();
  $$('.filters input, .filters select').forEach((el) => el.addEventListener('input', render));
  if (!apiReady()) { $('#rows').innerHTML = '<tr><td colspan="10" class="empty">まだ記録を読めません</td></tr>'; return; }
  try {
    const r = await apiOk('history', { includeCancelled: true });
    all = r.records;
  } catch (e) {
    toast(e.message, 'error');
    $('#rows').innerHTML = `<tr><td colspan="10" class="empty">${esc(e.message)}</td></tr>`;
    return;
  }
  fillFilter('#f-org', 'すべての団体', [...new Set(all.map((r) => r.org || '-'))].sort((a, b) => a.localeCompare(b, 'ja')), orgLabel);
  fillFilter('#f-printer', 'すべて', [...new Set(all.map((r) => r.printer))].sort());
  render();
}

function fillFilter(sel, allLabel, values, label = (v) => v) {
  $(sel).innerHTML = `<option value="">${esc(allLabel)}</option>` +
    values.map((v) => `<option value="${esc(v)}">${esc(label(v))}</option>`).join('');
}

function render() {
  const list = filterRecords(all, {
    from: $('#f-from').value, to: $('#f-to').value, org: $('#f-org').value,
    printer: $('#f-printer').value, q: $('#f-q').value, includeCancelled: $('#f-cancelled').checked,
  });
  const t = totals(list);
  $('#summary').innerHTML = `
    <div class="stat"><b>${t.count}</b><span>件</span></div>
    <div class="stat"><b>${t.grams.toLocaleString('ja-JP', { maximumFractionDigits: 2 })} g</b><span>フィラメント</span></div>
    <div class="stat"><b>${formatMinutes(t.minutes) || '0m'}</b><span>造形時間</span></div>
    <div class="stat"><b>${t.people}</b><span>人</span></div>`;
  $('#rows').innerHTML = list.length ? list.map((r) => `
    <tr class="st-${esc(r.status)}">
      <td><span class="badge st-${esc(r.status)}">${esc(STATUS_LABEL[r.status] || r.status)}</span></td>
      <td>${esc(fmtDateTime(r.start, true))}〜${esc(fmtTime(r.end))}</td>
      <td class="num">${esc(formatMinutes(r.printMinutes))}</td>
      <td>${esc(r.printer)}</td>
      <td>${esc(r.name)}</td>
      <td>${esc(orgLabel(r.org))}</td>
      <td>${esc([r.filamentBrand, r.filamentType, r.color].filter(Boolean).join(' '))}</td>
      <td class="num">${usedGrams(r) ? esc(usedGrams(r)) + ' g' : ''}</td>
      <td>${esc(r.fileName)}</td>
      <td>${esc(r.purpose)}</td>
    </tr>`).join('') : '<tr><td colspan="10" class="empty">該当する記録はありません</td></tr>';
}

init();
