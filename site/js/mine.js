// この端末で登録した記録（予定の変更・取消に使う合言葉）
import { store } from './util.js';

const MINE_KEY = 'kuep.mine';

/** {id: token} */
export function mineTokens() {
  const v = store.get(MINE_KEY, []);
  const out = {};
  for (const x of Array.isArray(v) ? v : []) if (x && x.id && x.token) out[x.id] = x.token;
  return out;
}

export function addMine(id, token) {
  const list = store.get(MINE_KEY, []).filter((x) => x && x.id !== id);
  list.unshift({ id, token });
  store.set(MINE_KEY, list.slice(0, 100));
}
