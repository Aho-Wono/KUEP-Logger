// 記録の絞り込みと集計（履歴と管理ページで共通）
import { usedGrams } from './util.js';

/** 取消は集計に入れない */
export const counts = (r) => r.status !== 'cancelled';

export function filterRecords(list, f = {}) {
  const from = f.from ? new Date(f.from + 'T00:00:00') : null;
  const to = f.to ? new Date(f.to + 'T23:59:59') : null;
  const q = (f.q || '').trim().toLowerCase();
  return list.filter((r) => {
    if (!f.includeCancelled && r.status === 'cancelled') return false;
    const s = new Date(r.start);
    if (from && s < from) return false;
    if (to && s > to) return false;
    if (f.org && (r.org || '-') !== f.org) return false;
    if (f.printer && r.printer !== f.printer) return false;
    if (f.status && r.status !== f.status) return false;
    if (q && ![r.name, r.fileName, r.purpose, r.org].some((v) => String(v || '').toLowerCase().includes(q))) return false;
    return true;
  });
}

function minutesOf(r) {
  if (r.printMinutes !== '' && r.printMinutes != null) return Number(r.printMinutes);
  const d = (new Date(r.end) - new Date(r.start)) / 60000;
  return isFinite(d) ? d : 0;
}

export function totals(list) {
  const c = list.filter(counts);
  return {
    count: c.length,
    grams: round(c.reduce((a, r) => a + usedGrams(r), 0)),
    minutes: Math.round(c.reduce((a, r) => a + minutesOf(r), 0)),
    people: new Set(c.map((r) => `${r.org || '-'}\u0000${r.name}`)).size,
    failed: c.filter((r) => r.status === 'failed').length,
  };
}

function round(x) { return Math.round(x * 100) / 100; }

/**
 * キーごとに集計する。key は関数
 * @returns {{key:string, count:number, grams:number, minutes:number, failed:number}[]} 使用量の多い順
 */
export function groupBy(list, keyFn) {
  const map = new Map();
  for (const r of list.filter(counts)) {
    const k = keyFn(r);
    if (!map.has(k)) map.set(k, { key: k, count: 0, grams: 0, minutes: 0, failed: 0 });
    const g = map.get(k);
    g.count += 1;
    g.grams += usedGrams(r);
    g.minutes += minutesOf(r);
    if (r.status === 'failed') g.failed += 1;
  }
  return [...map.values()]
    .map((g) => ({ ...g, grams: round(g.grams), minutes: Math.round(g.minutes) }))
    .sort((a, b) => b.grams - a.grams || b.minutes - a.minutes);
}

export const byOrg = (list) => groupBy(list, (r) => r.org || '-');
export const byPerson = (list) => groupBy(list, (r) => `${r.name}（${r.org && r.org !== '-' ? r.org : '個人'}）`);
export const byMaterial = (list) => groupBy(list, (r) => r.filamentType || '不明');
export const byPrinter = (list) => groupBy(list, (r) => r.printer || '不明');

/** "2026-12" ごと、団体ごとの使用量 */
export function monthly(list) {
  const months = new Set(), orgs = new Set(), cell = new Map();
  for (const r of list.filter(counts)) {
    const d = new Date(r.start);
    const m = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const o = r.org || '-';
    months.add(m); orgs.add(o);
    cell.set(`${m}|${o}`, (cell.get(`${m}|${o}`) || 0) + usedGrams(r));
  }
  const ms = [...months].sort();
  const os = [...orgs].sort((a, b) => a.localeCompare(b, 'ja'));
  return { months: ms, orgs: os, value: (m, o) => round(cell.get(`${m}|${o}`) || 0) };
}

/** CSV（Excel で開けるよう BOM 付き） */
export function toCsv(list, columns) {
  const q = (v) => {
    const s = v == null ? '' : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [columns.map((c) => q(c[1])).join(',')];
  for (const r of list) lines.push(columns.map(([k]) => q(typeof k === 'function' ? k(r) : r[k])).join(','));
  return '﻿' + lines.join('\r\n');
}
