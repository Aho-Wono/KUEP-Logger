// 団体と使用者名の選択肢。これまでの登録（受け口の people）と、この端末で入れたものを合わせる。
import { store } from './util.js';

const KEY = 'kuep.people';
export const INDIVIDUAL = '-';

/** {org: [name, ...]} 新しく使ったものほど前。hidden は管理者が消した団体・使用者（端末が覚えている分からも外す） */
export function mergePeople(serverOrgs = [], local = {}, hidden = null) {
  const map = new Map();
  const add = (org, names) => {
    org = (org || INDIVIDUAL).trim() || INDIVIDUAL;
    if (!map.has(org)) map.set(org, []);
    const list = map.get(org);
    for (const n of names) if (n && !list.includes(n)) list.push(n);
  };
  const hOrgs = hidden?.orgs || [], hNames = hidden?.names || [];
  for (const [org, names] of Object.entries(local)) {
    const o = (org || INDIVIDUAL).trim() || INDIVIDUAL;
    if (hOrgs.includes(o)) continue;
    add(o, names.filter((n) => !hNames.includes(`${o}\u0000${n}`)));
  }
  for (const o of serverOrgs) add(o.org, o.names || []);
  if (!map.has(INDIVIDUAL)) map.set(INDIVIDUAL, []);
  // 「-」（個人）は先頭、ほかは名前順
  const orgs = [...map.keys()].filter((o) => o !== INDIVIDUAL).sort((a, b) => a.localeCompare(b, 'ja'));
  const out = { [INDIVIDUAL]: map.get(INDIVIDUAL) };
  for (const o of orgs) out[o] = map.get(o);
  return out;
}

export function localPeople() {
  return store.get(KEY, {});
}

/** 登録に使った団体・名前を覚える */
export function rememberPerson(org, name) {
  org = (org || INDIVIDUAL).trim() || INDIVIDUAL;
  const p = localPeople();
  const list = (p[org] || []).filter((n) => n !== name);
  list.unshift(name);
  p[org] = list.slice(0, 50);
  store.set(KEY, p);
  store.set('kuep.me', { org, name });
}

/** 端末の記憶を受け口の一覧で置き換える（受け口に届かないときの予備） */
export function replaceLocalPeople(serverOrgs = []) {
  const p = {};
  for (const o of serverOrgs) p[o.org || INDIVIDUAL] = [...(o.names || [])];
  store.set(KEY, p);
}

export function lastPerson() {
  return store.get('kuep.me', null);
}
