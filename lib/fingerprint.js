/**
 * Reunit image intelligence - perceptual fingerprinting.
 * Pure functions over raw RGBA pixel buffers, so the exact same code
 * runs in the browser (canvas) and in Node (seed generation).
 * No external dependencies.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.LFFingerprint = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ---------- grayscale ---------- */
  function toGray(rgba, w, h) {
    const gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      gray[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    }
    return gray;
  }

  /* ---------- average hash (64 bits) ---------- */
  function aHash(rgba, w, h) {
    const gray = toGray(rgba, w, h);
    const cell = [];
    const bw = 8, bh = 8;
    for (let y = 0; y < bh; y++) {
      for (let x = 0; x < bw; x++) {
        let sum = 0, n = 0;
        const x0 = Math.floor((x * w) / bw), x1 = Math.floor(((x + 1) * w) / bw);
        const y0 = Math.floor((y * h) / bh), y1 = Math.floor(((y + 1) * h) / bh);
        for (let yy = y0; yy < y1; yy++) {
          for (let xx = x0; xx < x1; xx++) { sum += gray[yy * w + xx]; n++; }
        }
        cell.push(n ? sum / n : 0);
      }
    }
    const avg = cell.reduce((a, b) => a + b, 0) / cell.length;
    return bitsToHex(cell.map((v) => (v >= avg ? 1 : 0)));
  }

  /* ---------- difference hash (64 bits) ---------- */
  function dHash(rgba, w, h) {
    const gray = toGray(rgba, w, h);
    const cols = 9, rows = 8;
    const cell = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        let sum = 0, n = 0;
        const x0 = Math.floor((x * w) / cols), x1 = Math.floor(((x + 1) * w) / cols);
        const y0 = Math.floor((y * h) / rows), y1 = Math.floor(((y + 1) * h) / rows);
        for (let yy = y0; yy < y1; yy++) {
          for (let xx = x0; xx < x1; xx++) { sum += gray[yy * w + xx]; n++; }
        }
        cell.push(n ? sum / n : 0);
      }
    }
    const bits = [];
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols - 1; x++) {
        bits.push(cell[y * cols + x] >= cell[y * cols + x + 1] ? 1 : 0);
      }
    }
    return bitsToHex(bits);
  }

  function bitsToHex(bits) {
    const bytes = [];
    for (let i = 0; i < bits.length; i += 4) {
      bytes.push((bits[i] << 3) | (bits[i + 1] << 2) | (bits[i + 2] << 1) | bits[i + 3]);
    }
    return bytes.map((b) => b.toString(16)).join('');
  }

  const POPCOUNT = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
  function hamming(hexA, hexB) {
    if (!hexA || !hexB || hexA.length !== hexB.length) return 64;
    let d = 0;
    for (let i = 0; i < hexA.length; i++) {
      d += POPCOUNT[parseInt(hexA[i], 16) ^ parseInt(hexB[i], 16)];
    }
    return d;
  }

  function hashSimilarity(a, b) {
    const da = hamming(a.dhash, b.dhash);
    const aa = hamming(a.ahash, b.ahash);
    return (1 - da / 64) * 0.7 + (1 - aa / 64) * 0.3;
  }

  /* ---------- color signature (4x4x4 RGB histogram) ---------- */
  function colorSignature(rgba, w, h) {
    const hist = new Float32Array(64);
    const n = w * h;
    for (let i = 0; i < n; i++) {
      const r = Math.min(3, rgba[i * 4] >> 6);
      const g = Math.min(3, rgba[i * 4 + 1] >> 6);
      const b = Math.min(3, rgba[i * 4 + 2] >> 6);
      hist[(r << 4) | (g << 2) | b]++;
    }
    let sum = 0;
    for (let i = 0; i < 64; i++) { hist[i] /= n; sum += hist[i]; }
    return Array.from(hist);
  }

  function cosine(a, b) {
    if (!a || !b || a.length !== b.length) return 0;
    let dot = 0, na = 0, nb = 0;
    for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
    return na && nb ? dot / Math.sqrt(na * nb) : 0;
  }

  /* ---------- dominant color naming ---------- */
  const PALETTE = [
    ['black', [22, 22, 24]], ['white', [240, 240, 238]], ['grey', [130, 130, 132]],
    ['red', [200, 45, 45]], ['orange', [225, 130, 40]], ['yellow', [220, 200, 60]],
    ['green', [55, 145, 80]], ['teal', [45, 150, 150]], ['blue', [50, 90, 190]],
    ['navy', [28, 40, 85]], ['purple', [120, 65, 165]], ['pink', [220, 120, 160]],
    ['brown', [120, 85, 55]], ['beige', [200, 180, 150]]
  ];

  function dominantColors(rgba, w, h, top) {
    const buckets = new Map();
    const n = w * h;
    for (let i = 0; i < n; i++) {
      const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
      const key = (r >> 5) + ',' + (g >> 5) + ',' + (b >> 5);
      const cur = buckets.get(key) || { r: 0, g: 0, b: 0, n: 0 };
      cur.r += r; cur.g += g; cur.b += b; cur.n++;
      buckets.set(key, cur);
    }
    const sorted = Array.from(buckets.values()).sort((a, b) => b.n - a.n);
    const names = [];
    for (const bucket of sorted) {
      const r = bucket.r / bucket.n, g = bucket.g / bucket.n, b = bucket.b / bucket.n;
      let best = 'grey', bestD = Infinity;
      for (const [name, [pr, pg, pb]] of PALETTE) {
        const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
        if (d < bestD) { bestD = d; best = name; }
      }
      if (!names.includes(best)) names.push(best);
      if (names.length >= (top || 3)) break;
    }
    return names;
  }

  /* ---------- content bounding box ---------- */
  // The background (estimated from the corners) is cropped away so the
  // fingerprint describes the object, not the frame around it.
  function contentBox(rgba, w, h) {
    const corners = [0, (w - 1), (h - 1) * w, (h - 1) * w + (w - 1)].map((i) => [rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]]);
    const bg = [0, 1, 2].map((c) => corners.reduce((a, p) => a + p[c], 0) / corners.length);
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const d = (rgba[i] - bg[0]) ** 2 + (rgba[i + 1] - bg[1]) ** 2 + (rgba[i + 2] - bg[2]) ** 2;
        if (d > 36 * 36) {
          if (x < x0) x0 = x; if (y < y0) y0 = y;
          if (x > x1) x1 = x; if (y > y1) y1 = y;
        }
      }
    }
    if (x1 < x0 || y1 < y0) return { x0: 0, y0: 0, w, h };
    const pad = 4;
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad);
    x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
    return { x0, y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  }

  function crop(rgba, w, box) {
    const out = new Uint8ClampedArray(box.w * box.h * 4);
    for (let y = 0; y < box.h; y++) {
      for (let x = 0; x < box.w; x++) {
        const src = ((box.y0 + y) * w + (box.x0 + x)) * 4;
        const dst = (y * box.w + x) * 4;
        out[dst] = rgba[src]; out[dst + 1] = rgba[src + 1];
        out[dst + 2] = rgba[src + 2]; out[dst + 3] = rgba[src + 3];
      }
    }
    return out;
  }

  /* ---------- full fingerprint ---------- */
  function fingerprint(rgba, w, h) {
    const box = contentBox(rgba, w, h);
    const sub = crop(rgba, w, box);
    return {
      ahash: aHash(sub, box.w, box.h),
      dhash: dHash(sub, box.w, box.h),
      colors: colorSignature(sub, box.w, box.h),
      dominant: dominantColors(sub, box.w, box.h, 3),
      box: [box.w, box.h]
    };
  }

  function imageSimilarity(a, b) {
    if (!a || !b) return null;
    const hs = hashSimilarity(a, b);
    const cs = cosine(a.colors, b.colors);
    return hs * 0.6 + cs * 0.4;
  }

  return { fingerprint, imageSimilarity, hamming, dominantColors, cosine };
});
