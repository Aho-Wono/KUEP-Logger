// GAS の受け口とのやり取り
import { CONFIG } from './config.js';

export function apiReady() {
  return Boolean(window.KUEP_API_HANDLER || CONFIG.GAS_URL);
}

/**
 * @param {string} action
 * @param {object} payload
 */
export async function api(action, payload = {}) {
  const body = { action, ...payload };
  // 検査ではここに偽の受け口を差し込む
  if (window.KUEP_API_HANDLER) return window.KUEP_API_HANDLER(body);
  if (!CONFIG.GAS_URL) throw new Error('受け口（GAS）の URL がまだ設定されていません（管理者へ）');
  let res;
  try {
    // text/plain にすると CORS の事前確認が起きず、GAS がそのまま受け取れる
    res = await fetch(CONFIG.GAS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(body),
      redirect: 'follow',
    });
  } catch (e) {
    throw new Error('受け口に接続できませんでした（ネット接続を確認）');
  }
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error('受け口の応答が読めませんでした（GAS のデプロイ設定を確認）');
  }
}

/** 失敗なら例外にする（重なりの警告などはそのまま返す） */
export async function apiOk(action, payload) {
  const r = await api(action, payload);
  if (!r.ok && !r.conflict) throw new Error(r.error || '失敗しました');
  return r;
}
