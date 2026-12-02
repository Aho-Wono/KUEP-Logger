// 直近 3 日の使用状況（Google カレンダーの日表示のような縦の時間軸）。登録画面の左に置く
import { esc, fmtTime, orgLabel } from './util.js';

// 3DP ごとの色（分類用に検証済みの色。並びは固定し、3DP の並びの順に割り当てる）
const COLORS = {
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#6250d6', '#e87ba4', '#008300', '#eda100', '#e34948'],
  dark: ['#3987e5', '#d95926', '#199e70', '#9085e9', '#d55181', '#008300', '#c98500', '#e66767'],
};
const WD = '日月火水木金土';
const DAY = 86400000;

function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

/** 同じ日の中で重なる予定を横に並べる（列の番号と列の数） */
function lanes(items) {
  items.sort((a, b) => a.s - b.s || b.e - a.e);
  const ends = [];
  let group = [], groupEnd = -Infinity;
  const flush = () => { const n = Math.max(1, ...group.map((g) => g.lane + 1)); group.forEach((g) => { g.lanes = n; }); };
  for (const it of items) {
    if (it.s >= groupEnd && group.length) { flush(); group = []; ends.length = 0; }
    let lane = ends.findIndex((e) => e <= it.s);
    if (lane < 0) { lane = ends.length; ends.push(it.e); } else ends[lane] = it.e;
    it.lane = lane;
    group.push(it);
    groupEnd = Math.max(groupEnd, it.e);
  }
  if (group.length) flush();
  return items;
}

export class Timeline {
  /**
   * @param {HTMLElement} root
   * @param {{days?: number, printers: () => string[], onPick?: (date: Date) => void}} opt
   */
  constructor(root, opt) {
    this.root = root;
    this.days = opt.days || 3;
    this.printers = opt.printers;
    this.onPick = opt.onPick;
    this.records = [];
    this.first = this.home();
    root.innerHTML = `
      <div class="tl-head">
        <button type="button" class="ghost tl-prev" title="前の日">‹</button>
        <button type="button" class="ghost tl-today">今日</button>
        <button type="button" class="ghost tl-next" title="次の日">›</button>
        <span class="tl-status sub"></span>
      </div>
      <div class="tl-days"></div>
      <div class="tl-body"><div class="tl-hours"></div><div class="tl-grid"></div></div>
      <div class="tl-legend"></div>`;
    root.querySelector('.tl-prev').addEventListener('click', () => this.shift(-1));
    root.querySelector('.tl-next').addEventListener('click', () => this.shift(1));
    root.querySelector('.tl-today').addEventListener('click', () => { this.first = this.home(); this.render(); });
    root.querySelector('.tl-grid').addEventListener('click', (e) => this.pick(e));
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => this.render());
    setInterval(() => this.renderNow(), 60000);
    this.render();
  }

  /** 今日が真ん中に来る最初の日（3 日なら昨日） */
  home() { return new Date(startOfDay(new Date()).getTime() - Math.floor(this.days / 2) * DAY); }

  shift(n) { this.first = new Date(this.first.getTime() + n * DAY); this.render(); }

  setStatus(text) { this.root.querySelector('.tl-status').textContent = text; }

  setRecords(records) {
    this.records = records.filter((r) => r.status !== 'cancelled');
    this.render();
  }

  color(printer) {
    const pal = COLORS[matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'];
    const list = this.printerOrder();
    const i = list.indexOf(printer);
    return i >= 0 && i < pal.length ? pal[i] : '#8a8f8c';
  }

  printerOrder() {
    const list = [...this.printers()];
    for (const r of this.records) if (r.printer && !list.includes(r.printer)) list.push(r.printer);
    return list;
  }

  render() {
    const days = [...Array(this.days)].map((_, i) => new Date(this.first.getTime() + i * DAY));
    const today = startOfDay(new Date()).getTime();
    this.root.querySelector('.tl-days').innerHTML = days.map((d) =>
      `<div class="${d.getTime() === today ? 'today' : ''}">${d.getMonth() + 1}/${d.getDate()}<small>(${WD[d.getDay()]})</small></div>`).join('');
    this.root.querySelector('.tl-hours').innerHTML = [0, 3, 6, 9, 12, 15, 18, 21]
      .map((h) => `<span style="top:${(h / 24) * 100}%">${h}</span>`).join('');

    const grid = this.root.querySelector('.tl-grid');
    const t0 = this.first.getTime();
    let html = days.map((_, i) => `<div class="tl-col" style="left:${(i / this.days) * 100}%;width:${100 / this.days}%"></div>`).join('');
    html += [3, 6, 9, 12, 15, 18, 21].map((h) => `<div class="tl-line${h % 6 ? ' minor' : ''}" style="top:${(h / 24) * 100}%"></div>`).join('');
    const used = new Set();
    for (let i = 0; i < this.days; i++) {
      const ds = t0 + i * DAY, de = ds + DAY;
      const items = this.records.map((r) => ({ r, s: Math.max(new Date(r.start).getTime(), ds), e: Math.min(new Date(r.end).getTime(), de) }))
        .filter((x) => x.e > x.s);
      for (const it of lanes(items)) {
        const r = it.r;
        used.add(r.printer);
        const top = ((it.s - ds) / DAY) * 100, h = ((it.e - it.s) / DAY) * 100;
        const w = 100 / this.days / it.lanes;
        const left = (i / this.days) * 100 + it.lane * w;
        const short = String(r.printer).replace(/^Bambu\s*Lab\s*/i, '');
        const tip = `${short}\n${fmtTime(r.start)}〜${fmtTime(r.end)}\n${r.name}（${orgLabel(r.org)}）` +
          (r.filamentType ? `\n${r.filamentType}${r.color ? ' ' + r.color : ''}` : '') + (r.status === 'done' ? '\n完了' : r.status === 'failed' ? '\n失敗' : '');
        html += `<div class="tl-ev st-${esc(r.status)}" title="${esc(tip)}"
          style="top:${top}%;height:${h}%;left:calc(${left}% + 1px);width:calc(${w}% - 3px);--c:${this.color(r.printer)}">
          <b>${esc(short)}</b> <span>${esc(r.name)}</span></div>`;
      }
    }
    html += '<div class="tl-now"></div>';
    grid.innerHTML = html;
    this.renderNow();

    const legend = this.printerOrder().filter((p) => this.printers().includes(p) || used.has(p));
    this.root.querySelector('.tl-legend').innerHTML = legend.map((p) =>
      `<span><i style="background:${this.color(p)}"></i>${esc(String(p).replace(/^Bambu\s*Lab\s*/i, ''))}</span>`).join('');
  }

  renderNow() {
    const now = Date.now(), i = Math.floor((now - this.first.getTime()) / DAY);
    const el = this.root.querySelector('.tl-now');
    if (!el) return;
    el.hidden = i < 0 || i >= this.days;
    const day0 = this.first.getTime() + i * DAY;
    el.style.top = `${((now - day0) / DAY) * 100}%`;
    el.style.left = `${(i / this.days) * 100}%`;
    el.style.width = `${100 / this.days}%`;
  }

  /** 空いているところを押すと、その日時（30 分単位）を開始日時にする */
  pick(e) {
    if (!this.onPick || e.target.closest('.tl-ev')) return;
    const grid = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - grid.left) / grid.width, y = (e.clientY - grid.top) / grid.height;
    const i = Math.min(this.days - 1, Math.max(0, Math.floor(x * this.days)));
    const minutes = Math.round((y * 1440) / 30) * 30;
    this.onPick(new Date(this.first.getTime() + i * DAY + Math.min(minutes, 1410) * 60000));
  }
}
