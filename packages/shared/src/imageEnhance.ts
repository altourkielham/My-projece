/**
 * Photo enhancer, runs fully in the browser (no server, no cost).
 * Pipeline: upscale → remove a plain background (flood fill from the edges) → white background →
 * auto levels / colour boost / sharpen → crop to the subject and centre on a square canvas.
 * It is classic image processing, not a neural network: it works best on photos taken on a plain
 * surface. A real AI provider (background removal / super-resolution API) can replace `enhanceImage`
 * later without changing any screen, because screens only call this function.
 */
export interface EnhanceOptions { whiteBackground: boolean; improve: boolean; upscale: boolean; square: boolean }
export const DEFAULT_ENHANCE: EnhanceOptions = { whiteBackground: true, improve: true, upscale: true, square: true };

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('تعذّر قراءة الصورة')); i.src = src; });
}
export const fileToUrl = (f: File) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result as string); r.onerror = () => rej(r.error); r.readAsDataURL(f); });

const dist = (r: number, g: number, b: number, c: number[]) => Math.abs(r - c[0]) + Math.abs(g - c[1]) + Math.abs(b - c[2]);
const median = (a: number[]) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

/** Boolean mask (1 = background) by flood fill from the image border. */
function backgroundMask(d: Uint8ClampedArray, w: number, h: number) {
  const border: number[][] = [[], [], []];
  const push = (x: number, y: number) => { const i = (y * w + x) * 4; border[0].push(d[i]); border[1].push(d[i + 1]); border[2].push(d[i + 2]); };
  for (let x = 0; x < w; x += 3) { push(x, 0); push(x, h - 1); }
  for (let y = 0; y < h; y += 3) { push(0, y); push(w - 1, y); }
  const bg = border.map(median);
  // how uniform is the border? (mean distance to its median)
  let spread = 0; for (let k = 0; k < border[0].length; k++) spread += Math.abs(border[0][k] - bg[0]) + Math.abs(border[1][k] - bg[1]) + Math.abs(border[2][k] - bg[2]);
  spread /= border[0].length;
  const tol = Math.min(110, 48 + spread * 1.2); // looser tolerance for gradient/shaded backgrounds
  const mask = new Uint8Array(w * h);
  const stack = new Int32Array(w * h); let sp = 0;
  const seed = (x: number, y: number) => { const p = y * w + x; if (!mask[p]) { const i = p * 4; if (dist(d[i], d[i + 1], d[i + 2], bg) < tol) { mask[p] = 1; stack[sp++] = p; } } };
  for (let x = 0; x < w; x++) { seed(x, 0); seed(x, h - 1); }
  for (let y = 0; y < h; y++) { seed(0, y); seed(w - 1, y); }
  while (sp) {
    const p = stack[--sp]; const x = p % w, y = (p / w) | 0; const i = p * 4;
    const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1];
    for (const q of nb) {
      if (q < 0 || mask[q]) continue; const j = q * 4;
      // grow while close to the background colour AND smooth w.r.t. the neighbour (stops at edges)
      if (dist(d[j], d[j + 1], d[j + 2], bg) < tol && Math.abs(d[j] - d[i]) + Math.abs(d[j + 1] - d[i + 1]) + Math.abs(d[j + 2] - d[i + 2]) < 36) { mask[q] = 1; stack[sp++] = q; }
    }
  }
  const covered = mask.reduce((a, b) => a + b, 0) / mask.length;
  return { mask, covered, bg };
}

function boxBlurMask(m: Float32Array, w: number, h: number) {
  const o = new Float32Array(m.length);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += m[yy * w + xx]; n++; } }
    o[y * w + x] = s / n;
  }
  return o;
}

function sharpen(d: Uint8ClampedArray, w: number, h: number, amount: number) {
  const src = new Uint8ClampedArray(d);
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = (y * w + x) * 4;
    for (let c = 0; c < 3; c++) {
      const blur = (src[i + c - 4] + src[i + c + 4] + src[i + c - w * 4] + src[i + c + w * 4] + src[i + c] * 4) / 8;
      d[i + c] = src[i + c] + (src[i + c] - blur) * amount;
    }
  }
}

export async function enhanceImage(srcUrl: string, o: EnhanceOptions, maxSide = 1000): Promise<string> {
  const img = await loadImage(srcUrl);
  const longest = Math.max(img.naturalWidth, img.naturalHeight);
  const scale = o.upscale ? Math.min(2.5, maxSide / longest) : Math.min(1, maxSide / longest);
  const w = Math.max(2, Math.round(img.naturalWidth * scale)), h = Math.max(2, Math.round(img.naturalHeight * scale));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);
  const id = ctx.getImageData(0, 0, w, h); const d = id.data;

  let bgMask: Float32Array | null = null;
  if (o.whiteBackground) {
    const { mask, covered } = backgroundMask(d, w, h);
    if (covered > 0.08 && covered < 0.97) { // only trust it when it found a believable background
      const f = new Float32Array(mask.length); for (let k = 0; k < mask.length; k++) f[k] = mask[k];
      bgMask = boxBlurMask(boxBlurMask(f, w, h), w, h); // soft edge
    }
  }
  if (o.improve) {
    // auto levels on the subject
    const hist = new Uint32Array(256); let n = 0;
    for (let p = 0, k = 0; p < d.length; p += 4, k++) { if (bgMask && bgMask[k] > 0.5) continue; hist[Math.round(0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2])]++; n++; }
    let lo = 0, hi = 255, acc = 0;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.005) { lo = v; break; } }
    acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.005) { hi = v; break; } }
    const gain = Math.min(255 / Math.max(40, hi - lo), 1.3); // limit the stretch so colours stay natural
    for (let p = 0; p < d.length; p += 4) {
      const r = (d[p] - lo) * gain, g = (d[p + 1] - lo) * gain, b = (d[p + 2] - lo) * gain;
      const l = 0.299 * r + 0.587 * g + 0.114 * b; const sat = 1.08; // gentle colour boost
      d[p] = l + (r - l) * sat; d[p + 1] = l + (g - l) * sat; d[p + 2] = l + (b - l) * sat;
    }
    sharpen(d, w, h, 0.55);
  }
  if (bgMask) for (let p = 0, k = 0; p < d.length; p += 4, k++) { const a = bgMask[k]; if (a > 0) { d[p] = d[p] * (1 - a) + 255 * a; d[p + 1] = d[p + 1] * (1 - a) + 255 * a; d[p + 2] = d[p + 2] * (1 - a) + 255 * a; } }
  ctx.putImageData(id, 0, 0);

  if (o.square) {
    // crop to the subject (non-white) and centre it on a white square
    let x0 = w, y0 = h, x1 = 0, y1 = 0;
    for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) { const i = (y * w + x) * 4; if (d[i] < 244 || d[i + 1] < 244 || d[i + 2] < 244) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
    if (x1 <= x0 || y1 <= y0 || !bgMask) { x0 = 0; y0 = 0; x1 = w; y1 = h; }
    const bw = x1 - x0, bh = y1 - y0; const side = Math.round(Math.max(bw, bh) * 1.12);
    const out = document.createElement('canvas'); out.width = out.height = Math.min(side, 1000);
    const k = out.width / side; const octx = out.getContext('2d')!;
    octx.fillStyle = '#fff'; octx.fillRect(0, 0, out.width, out.height); octx.imageSmoothingQuality = 'high';
    octx.drawImage(c, x0, y0, bw, bh, ((side - bw) / 2) * k, ((side - bh) / 2) * k, bw * k, bh * k);
    return out.toDataURL('image/jpeg', 0.82);
  }
  return c.toDataURL('image/jpeg', 0.82);
}
