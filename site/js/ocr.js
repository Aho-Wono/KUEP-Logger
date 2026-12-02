// スクリーンショットを端末の中で文字認識する（Tesseract.js。画像は外に送らない）
import { parseSlicerText } from './parse.js';

const TESSERACT_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js';
let workerPromise = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('文字認識の部品を読み込めませんでした（ネット接続を確認）'));
    document.head.appendChild(s);
  });
}

async function getWorker(onProgress) {
  if (!workerPromise) {
    workerPromise = (async () => {
      await loadScript(TESSERACT_URL);
      return window.Tesseract.createWorker('eng', 1, {
        logger: (m) => onProgress && onProgress(m),
      });
    })().catch((e) => { workerPromise = null; throw e; });
  }
  return workerPromise;
}

function loadImage(blob) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('画像を開けませんでした')); };
    img.src = url;
  });
}

/**
 * 白黒にした画像を作る。invert=true なら暗い背景に明るい文字（スライス結果のパネル）を黒文字にする。
 * 小さい文字が読めるよう、長辺が 3000px 前後になるまで拡大する。
 */
function prepare(img, invert) {
  const scale = Math.min(3, Math.max(1, 3000 / Math.max(img.width, img.height)));
  const w = Math.round(img.width * scale), h = Math.round(img.height * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h);
  const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    let y = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    if (invert) y = 255 - y;
    // コントラストを上げる（薄い灰色の文字も拾えるように）
    y = Math.max(0, Math.min(255, (y - 128) * 1.6 + 128));
    p[i] = p[i + 1] = p[i + 2] = y;
  }
  ctx.putImageData(d, 0, 0);
  return c;
}

/**
 * 画像から値を読む
 * @param {Blob} blob
 * @param {(msg:string, ratio?:number)=>void} onProgress
 * @returns {Promise<{values: object, text: string}>}
 */
export async function readScreenshot(blob, onProgress = () => {}) {
  const img = await loadImage(blob);
  let stage = '';
  const worker = await getWorker((m) => {
    if (m.status === 'recognizing text') onProgress(`${stage}文字を読んでいます`, m.progress);
    else if (m.status) onProgress('文字認識の準備中（初回のみ数秒〜十数秒）', m.progress);
  });
  const texts = [];
  for (const [label, invert] of [['1/2 ', false], ['2/2 ', true]]) {
    stage = label;
    const { data } = await worker.recognize(prepare(img, invert));
    texts.push(data.text);
  }
  const text = texts.join('\n');
  // 2 回分の結果をまとめて読む（明るい部分と暗い部分でそれぞれ読める文字が違う）
  return { values: parseSlicerText(text), text };
}
