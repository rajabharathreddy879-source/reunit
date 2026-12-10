/**
 * Generates demo item images (plain PNGs, zero dependencies), computes their
 * perceptual fingerprints with the shared fingerprint library, and writes
 * data/seed.json from data/seed.source.json.
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const fp = require('../lib/fingerprint');

const SIZE = 160;
const BG = [242, 239, 233, 255];

/* ---------------- tiny raster helpers ---------------- */
function canvas() {
  const px = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) px.set(BG, i * 4);
  return px;
}

function setPx(px, x, y, color) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const i = (y * SIZE + x) * 4;
  px[i] = color[0]; px[i + 1] = color[1]; px[i + 2] = color[2]; px[i + 3] = color[3] ?? 255;
}

function fillRect(px, x0, y0, w, h, color) {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) setPx(px, x, y, color);
}

function fillCircle(px, cx, cy, r, color) {
  for (let y = cy - r; y <= cy + r; y++) {
    for (let x = cx - r; x <= cx + r; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) setPx(px, x, y, color);
    }
  }
}

function line(px, x0, y0, x1, y1, color, thick) {
  const steps = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const x = Math.round(x0 + (x1 - x0) * t);
    const y = Math.round(y0 + (y1 - y0) * t);
    fillCircle(px, x, y, thick || 1, color);
  }
}

function roundedRect(px, x0, y0, w, h, r, color) {
  fillRect(px, x0 + r, y0, w - 2 * r, h, color);
  fillRect(px, x0, y0 + r, w, h - 2 * r, color);
  for (const [cx, cy] of [[x0 + r, y0 + r], [x0 + w - r, y0 + r], [x0 + r, y0 + h - r], [x0 + w - r, y0 + h - r]]) {
    fillCircle(px, cx, cy, r, color);
  }
}

/* ---------------- PNG encoding ---------------- */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function encodePNG(px, w, h) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    Buffer.from(px.buffer, y * w * 4, w * 4).copy(raw, y * (w * 4 + 1) + 1);
  }
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

/* ---------------- image specs ---------------- */
const SPECS = {
  'phone-found': (px) => {
    roundedRect(px, 52, 22, 58, 118, 12, [38, 82, 150, 255]);   // blue case
    roundedRect(px, 57, 27, 48, 108, 9, [24, 24, 28, 255]);     // black phone
    fillRect(px, 70, 30, 20, 4, [60, 60, 65, 255]);
    line(px, 60, 40, 96, 110, [225, 225, 225, 255], 1);         // crack
    line(px, 96, 110, 78, 130, [225, 225, 225, 255], 1);
    fillCircle(px, 84, 88, 7, [225, 140, 60, 255]);             // cat sticker
    fillCircle(px, 82, 86, 2, [30, 30, 30, 255]);
    fillCircle(px, 88, 86, 2, [30, 30, 30, 255]);
  },
  'phone-lost': (px) => {
    roundedRect(px, 56, 26, 54, 114, 11, [46, 90, 158, 255]);
    roundedRect(px, 61, 31, 44, 104, 8, [26, 26, 30, 255]);
    fillRect(px, 73, 34, 18, 4, [60, 60, 65, 255]);
    line(px, 64, 44, 98, 112, [220, 220, 220, 255], 1);
  },
  backpack: (px) => {
    roundedRect(px, 46, 34, 68, 96, 16, [30, 44, 96, 255]);     // navy body
    roundedRect(px, 62, 24, 36, 18, 8, [30, 44, 96, 255]);      // top handle
    fillRect(px, 56, 60, 8, 52, [20, 32, 72, 255]);             // straps
    fillRect(px, 96, 60, 8, 52, [20, 32, 72, 255]);
    fillRect(px, 54, 96, 52, 3, [70, 86, 130, 255]);            // zipper
    fillCircle(px, 106, 98, 3, [70, 86, 130, 255]);
    fillRect(px, 70, 110, 20, 10, [24, 36, 80, 255]);           // bottom pocket
  },
  bottle: (px) => {
    roundedRect(px, 62, 30, 36, 104, 12, [40, 96, 170, 255]);   // blue body
    fillRect(px, 70, 20, 20, 14, [30, 34, 40, 255]);            // cap
    fillRect(px, 70, 34, 20, 6, [60, 66, 74, 255]);
    fillRect(px, 74, 70, 14, 18, [235, 235, 230, 255]);         // sticker
    fillRect(px, 76, 74, 10, 3, [180, 40, 40, 255]);
    fillRect(px, 76, 79, 10, 3, [40, 80, 180, 255]);
    fillCircle(px, 80, 128, 5, [24, 60, 110, 255]);             // dent
  }
};

/* ---------------- main ---------------- */
const source = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'seed.source.json'), 'utf8'));
const outDir = path.join(__dirname, '..', 'assets', 'img');
fs.mkdirSync(outDir, { recursive: true });

const cache = {};
for (const item of source.items) {
  if (!item.image || !item.image.spec) continue;
  const spec = item.image.spec;
  if (!cache[spec]) {
    const px = canvas();
    SPECS[spec](px);
    const file = spec + '.png';
    fs.writeFileSync(path.join(outDir, file), encodePNG(px, SIZE, SIZE));
    const fingerprint = fp.fingerprint(px, SIZE, SIZE);
    cache[spec] = { file: 'assets/img/' + file, fingerprint };
  }
  item.image = cache[spec];
}

fs.writeFileSync(path.join(__dirname, '..', 'lib', 'seed-data.js'), 'module.exports = ' + JSON.stringify(source, null, 2) + ';\n');
console.log('lib/seed-data.js written with', source.items.length, 'items;', Object.keys(cache).length, 'images generated');
for (const [spec, { fingerprint }] of Object.entries(cache)) {
  console.log(' ', spec.padEnd(12), 'dominant:', fingerprint.dominant.join(', '));
}
