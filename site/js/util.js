// 画面で共通に使う小物

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const STATUS_LABEL = { reserved: '予定', done: '完了', failed: '失敗', cancelled: '取消' };

const WD = '日月火水木金土';
/** ISO → "12/3(水) 14:00" */
export function fmtDateTime(iso, withYear = false) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${withYear ? d.getFullYear() + '/' : ''}${d.getMonth() + 1}/${d.getDate()}(${WD[d.getDay()]}) ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function fmtTime(iso) {
  const d = new Date(iso);
  return isNaN(d) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** Date → datetime-local の値 */
export function toLocalInput(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function toast(msg, kind = '') {
  let box = $('#toast');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toast';
    document.body.appendChild(box);
  }
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => el.remove(), kind === 'error' ? 8000 : 4000);
}

export const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v == null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 保存できない環境では覚えない */ }
  },
};

/** 使用量（実際があればそちら） */
export function usedGrams(r) {
  return r.actualGrams !== '' && r.actualGrams != null ? Number(r.actualGrams) : Number(r.grams || 0);
}

export function orgLabel(org) {
  return !org || org === '-' ? '-（個人）' : org;
}

/** ヘッダーの版の番号とカレンダーのリンク */
export function initHeader(config) {
  const v = document.getElementById('version');
  if (v) v.textContent = `v${config.VERSION}`;
  for (const a of document.querySelectorAll('.cal-link')) a.href = config.CALENDAR_EMBED;
  for (const a of document.querySelectorAll('.ics-link')) a.href = config.CALENDAR_ICS;
}
