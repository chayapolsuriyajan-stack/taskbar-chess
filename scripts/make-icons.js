const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function crc32(buf) {
  let c;
  const table = crc32.table || (crc32.table = (() => {
    const t = [];
    for (let n = 0; n < 256; n++) {
      c = n;
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
      t[n] = c;
    }
    return t;
  })());
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

// pixels: array of [r,g,b,a] rows x cols
function encodePNG(width, height, pixels) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdrData = Buffer.alloc(13);
  ihdrData.writeUInt32BE(width, 0);
  ihdrData.writeUInt32BE(height, 4);
  ihdrData[8] = 8; // bit depth
  ihdrData[9] = 6; // color type RGBA
  ihdrData[10] = 0;
  ihdrData[11] = 0;
  ihdrData[12] = 0;
  const ihdr = chunk('IHDR', ihdrData);

  const rowSize = width * 4;
  const raw = Buffer.alloc((rowSize + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (rowSize + 1)] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixels[y][x];
      const offset = y * (rowSize + 1) + 1 + x * 4;
      raw[offset] = r;
      raw[offset + 1] = g;
      raw[offset + 2] = b;
      raw[offset + 3] = a;
    }
  }
  const compressed = zlib.deflateSync(raw);
  const idat = chunk('IDAT', compressed);
  const iend = chunk('IEND', Buffer.alloc(0));

  return Buffer.concat([sig, ihdr, idat, iend]);
}

// --- pixel-art pawn glyph, 16x16, 1-bit mask ---
const PAWN_16 = [
  '................',
  '.....######.....',
  '....########....',
  '....########....',
  '.....######.....',
  '......####......',
  '.....######.....',
  '....########....',
  '...##########...',
  '...##########...',
  '....########....',
  '...##########...',
  '..############..',
  '..############..',
  '..############..',
  '................'
];

function pixelsFromGlyph(glyph, size, fg, bg) {
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = [];
    const line = glyph[y] || ''.padEnd(size, '.');
    for (let x = 0; x < size; x++) {
      const ch = line[x] || '.';
      row.push(ch === '#' ? fg : bg);
    }
    rows.push(row);
  }
  return rows;
}

function upscale(pixels, factor) {
  const out = [];
  for (const row of pixels) {
    const newRow = [];
    for (const px of row) {
      for (let i = 0; i < factor; i++) newRow.push(px);
    }
    for (let i = 0; i < factor; i++) out.push(newRow);
  }
  return out;
}

const outDir = path.join(__dirname, '..', 'src', 'assets', 'sprites');
fs.mkdirSync(outDir, { recursive: true });

// Tray icon: white pawn on transparent background, 16x16 (crisp at tray size).
const trayPixels = pixelsFromGlyph(PAWN_16, 16, [240, 240, 235, 255], [0, 0, 0, 0]);
fs.writeFileSync(path.join(outDir, 'tray-icon.png'), encodePNG(16, 16, trayPixels));

// App/window icon: larger upscaled pawn, 64x64, on a dark board-square background.
const iconPixelsBase = pixelsFromGlyph(PAWN_16, 16, [240, 240, 235, 255], [40, 30, 20, 255]);
const iconPixels = upscale(iconPixelsBase, 4);
fs.writeFileSync(path.join(outDir, 'app-icon.png'), encodePNG(64, 64, iconPixels));

console.log('Wrote tray-icon.png and app-icon.png to', outDir);
