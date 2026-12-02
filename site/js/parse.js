// スライサー（Bambu Studio / OrcaSlicer など）の画面を OCR した文字から、使用量・時間・材料を拾う。
// OCR は日本語を取りこぼしやすいので、数字と英字の形（87.91 g, 28.78 m, 3h46m, Generic PETG）を手がかりにする。

export const MATERIALS = [
  'PETG-CF', 'PLA-CF', 'PA6-CF', 'PA-CF', 'PAHT-CF', 'PET-CF', 'ABS-GF', 'ASA-CF',
  'PETG', 'PLA', 'ABS', 'ASA', 'TPU', 'PA6', 'PA', 'PC', 'PVA', 'HIPS', 'PET', 'PPS', 'BVOH',
];
const BRANDS = ['Generic', 'Bambu', 'Polymaker', 'PolyTerra', 'PolyLite', 'eSUN', 'SUNLU', 'Overture',
  'Elegoo', 'Jayo', 'Kingroon', 'Prusament', 'Creality', 'Anycubic', 'Eryone', 'ZIRO', 'Amolen'];
const VARIANTS = ['Basic', 'Matte', 'Silk', 'Tough', 'HF', 'Translucent', 'Support', 'Galaxy', 'Metal',
  'Marble', 'Sparkle', 'Glow', 'Aero', 'Lite', 'Pro', 'Plus'];
const PRINTERS = [
  [/Bambu\s*Lab\s*X1\s*-?\s*Carbon|Bambu\s*Lab\s*X1C\b/i, 'Bambu Lab X1C'],
  [/Bambu\s*Lab\s*X1E\b/i, 'Bambu Lab X1E'],
  [/Bambu\s*Lab\s*P1S\b/i, 'Bambu Lab P1S'],
  [/Bambu\s*Lab\s*P1P\b/i, 'Bambu Lab P1P'],
  [/Bambu\s*Lab\s*P2S\b/i, 'Bambu Lab P2S'],
  [/Bambu\s*Lab\s*A1\s*mini\b/i, 'Bambu Lab A1 mini'],
  [/Bambu\s*Lab\s*A1\b/i, 'Bambu Lab A1'],
  [/Bambu\s*Lab\s*H2D\b/i, 'Bambu Lab H2D'],
  [/Bambu\s*Lab\s*H2S\b/i, 'Bambu Lab H2S'],
];

/** OCR で混ざりやすい文字を直す（全角→半角、カンマの小数点など） */
export function normalize(text) {
  return String(text || '')
    .replace(/[０-９Ａ-Ｚａ-ｚ．：，]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/(\d),(\d{2})(?!\d)/g, '$1.$2')   // 87,91 g → 87.91 g
    .replace(/(\d)\s+\.\s*(\d)/g, '$1.$2')    // 87 .91
    .replace(/\r/g, '');
}

/** 文字列中の時間（3h46m, 6m16s, 1d2h3m）を分にして全部返す */
export function durations(text) {
  const out = [];
  const re = /(?<![\d.])(?:(\d{1,2})\s?d\s?)?(?:(\d{1,3})\s?[hn]\s?)?(\d{1,2})\s?m(?:in)?(?:\s?(\d{1,2})\s?s)?(?![a-z])/gi;
  let m;
  while ((m = re.exec(text))) {
    const [, d, h, mi, s] = m;
    if (!d && !h && !s) continue;               // "28 m" のような長さと区別するため、単独の分は使わない
    const total = (+d || 0) * 1440 + (+h || 0) * 60 + (+mi || 0) + (+s || 0) / 60;
    out.push({ text: m[0].trim(), minutes: total });
  }
  // "3h" だけ（分なし）
  const reH = /(?<![\d.])(\d{1,3})\s?h(?!\s?\d)(?![a-z])/gi;
  while ((m = reH.exec(text))) out.push({ text: m[0].trim(), minutes: +m[1] * 60 });
  return out;
}

/**
 * "87.91 g" のような量を全部返す。スライサーは小数 2 桁で表示するが、OCR は小数点を落としやすい
 * （"8791g"）。小数点の無い 3 桁以上の数は 100 で割って戻す。2 桁以下で小数点が無いものは雑音として捨てる。
 */
export function amounts(text, unit) {
  const re = new RegExp(String.raw`(?<![\d.])(\d{1,5})(?:\.(\d{1,2}))?\s?` + unit + String.raw`(?![a-zA-Z\d])`, 'g');
  const out = [];
  for (const m of text.matchAll(re)) {
    if (m[2] != null) out.push(+`${m[1]}.${m[2]}`);
    else if (m[1].length >= 3) out.push(+m[1] / 100);
  }
  return out;
}

function maxBy(arr, f) {
  return arr.reduce((best, x) => (best == null || f(x) > f(best) ? x : best), null);
}

/**
 * OCR の文字からスライス結果を読む。読めなかった項目は入れない。
 * @returns {{grams?:number, meters?:number, printMinutes?:number, materials?:string[],
 *   filamentType?:string, filamentBrand?:string, printer?:string, nozzle?:number, fileName?:string}}
 */
export function parseSlicerText(raw) {
  const text = normalize(raw);
  const res = {};

  // 使用量: 「合計」列が一番大きいので最大値を取る（モデル/サポート/合計の 3 列が並ぶ）
  const grams = amounts(text, 'g');
  if (grams.length) res.grams = Math.max(...grams);
  const meters = amounts(text, 'm');
  if (meters.length) res.meters = Math.max(...meters);

  // 時間: 「合計時間」の行があれば優先、無ければ最も長い時間（準備＋造形の合計が最大）
  const totalLine = text.split('\n').find((l) => /合計時間|Total\s*time/i.test(l));
  const dLine = totalLine ? durations(totalLine) : [];
  const best = dLine.length ? dLine[dLine.length - 1] : maxBy(durations(text), (d) => d.minutes);
  if (best) res.printMinutes = Math.round(best.minutes);

  // 材料
  const matRe = new RegExp(
    `(?:\\b(${BRANDS.join('|')})\\s+)?\\b(${MATERIALS.join('|').replace(/-/g, '\\-')})(?![A-Za-z])` +
    `(?:\\s*(\\+|${VARIANTS.join('|')})\\b)?`, 'g');
  const found = [];
  for (const m of text.matchAll(matRe)) {
    const [, brand, mat, variant] = m;
    // "PA" や "PC" は英単語の一部や略語に紛れやすいので、銘柄が前にあるときだけ採る
    if (['PA', 'PC', 'PET'].includes(mat) && !brand) continue;
    found.push({ brand: brand || '', mat: mat.toUpperCase(), variant: variant || '' });
  }
  if (found.length) {
    const mats = [...new Set(found.map((f) => f.mat))];
    res.materials = mats;
    res.filamentType = mats.join('+');
    const withBrand = found.find((f) => f.brand) || found[0];
    const brand = [withBrand.brand, withBrand.variant].filter(Boolean).join(' ');
    if (brand) res.filamentBrand = brand;
  }

  for (const [re, name] of PRINTERS) {
    if (re.test(text)) { res.printer = name; break; }
  }

  const noz = text.match(/(?:直径|ノズル|nozzle)\D{0,6}(0\.[2-8])\b/i);
  if (noz) res.nozzle = +noz[1];

  // データ名: タイトルバーの「* 名前」（未保存の印）か、名前.3mf
  const f3 = text.match(/([A-Za-z0-9_\-.]{3,})\.3mf\b/);
  const fstar = text.match(/(?:^|\n|\s)\*\s?([A-Za-z0-9][A-Za-z0-9_\-.]{2,})/);
  if (f3) res.fileName = f3[1];
  else if (fstar) res.fileName = fstar[1];

  return res;
}

/** 分 → "3h46m" */
export function formatMinutes(min) {
  if (min === '' || min == null || isNaN(min)) return '';
  const h = Math.floor(min / 60), m = Math.round(min % 60);
  return h ? `${h}h${String(m).padStart(2, '0')}m` : `${m}m`;
}

/** "3h46m" / "3:46" / "226" → 分 */
export function parseMinutes(s) {
  s = normalize(s).trim();
  if (!s) return '';
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(+s);
  const c = s.match(/^(\d+):(\d{1,2})$/);
  if (c) return +c[1] * 60 + +c[2];
  const d = durations(s);
  if (d.length) return Math.round(d[0].minutes);
  const m = s.match(/^(\d+)\s?m(in)?$/i);
  if (m) return +m[1];
  return NaN;
}
