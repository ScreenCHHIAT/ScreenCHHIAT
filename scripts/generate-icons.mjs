import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const assetsDir = path.resolve(process.cwd(), 'assets');
fs.mkdirSync(assetsDir, { recursive: true });

// CRC32 table for PNG chunks
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  crcTable[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // color type RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter none
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', idat),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function setPixel(buf, size, x, y, r, g, b, a = 255) {
  const xi = Math.round(x);
  const yi = Math.round(y);
  if (xi < 0 || yi < 0 || xi >= size || yi >= size) return;
  const idx = (yi * size + xi) * 4;
  const srcA = a / 255;
  const dstA = buf[idx + 3] / 255;
  const outA = srcA + dstA * (1 - srcA);
  if (outA <= 0) return;
  buf[idx] = Math.round((r * srcA + buf[idx] * dstA * (1 - srcA)) / outA);
  buf[idx + 1] = Math.round((g * srcA + buf[idx + 1] * dstA * (1 - srcA)) / outA);
  buf[idx + 2] = Math.round((b * srcA + buf[idx + 2] * dstA * (1 - srcA)) / outA);
  buf[idx + 3] = Math.round(outA * 255);
}

function fillRoundedRect(buf, size, x0, y0, w, h, radius, colorFn) {
  for (let y = Math.floor(y0); y < Math.ceil(y0 + h); y++) {
    for (let x = Math.floor(x0); x < Math.ceil(x0 + w); x++) {
      const cx = Math.max(x0 + radius, Math.min(x, x0 + w - radius - 1));
      const cy = Math.max(y0 + radius, Math.min(y, y0 + h - radius - 1));
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= radius + 0.5) {
        const cov = Math.max(0, Math.min(1, radius + 0.5 - dist));
        const [r, g, b, a] = colorFn(x, y);
        setPixel(buf, size, x, y, r, g, b, Math.round(a * cov));
      }
    }
  }
}

function renderAppIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const pad = size * 0.06;
  const box = size - pad * 2;
  const radius = size * 0.22;

  // Background gradient tile
  fillRoundedRect(buf, size, pad, pad, box, box, radius, (x, y) => {
    const t = (x + y) / (size * 2);
    const r = Math.round(15 + t * 18);
    const g = Math.round(23 + t * 32);
    const b = Math.round(42 + t * 65);
    return [r, g, b, 255];
  });

  // Outer monitor bezel
  const monX = size * 0.19;
  const monY = size * 0.22;
  const monW = size * 0.62;
  const monH = size * 0.42;
  fillRoundedRect(buf, size, monX, monY, monW, monH, size * 0.06, () => [56, 189, 248, 255]);

  // Inner screen
  const scrPad = size * 0.04;
  fillRoundedRect(
    buf,
    size,
    monX + scrPad,
    monY + scrPad,
    monW - scrPad * 2,
    monH - scrPad * 2,
    size * 0.035,
    (x, y) => {
      const t = x / size;
      return [
        Math.round(17 + t * 14),
        Math.round(28 + t * 38),
        Math.round(58 + t * 50),
        255,
      ];
    },
  );

  // Switch arrows inside monitor (cyan + indigo)
  const midY = monY + monH * 0.5;
  const leftX = monX + monW * 0.26;
  const rightX = monX + monW * 0.74;
  const stroke = Math.max(2, size * 0.035);

  // Top arrow -> right
  const topY = midY - size * 0.055;
  fillRoundedRect(buf, size, leftX, topY - stroke / 2, rightX - leftX - size * 0.04, stroke, stroke / 2, () => [56, 189, 248, 255]);
  for (let i = 0; i <= Math.ceil(size * 0.07); i++) {
    const px = rightX - i;
    const spread = i * 0.75;
    fillRoundedRect(buf, size, px - 1, topY - spread, 2, spread * 2, 1, () => [56, 189, 248, 255]);
  }

  // Bottom arrow -> left
  const botY = midY + size * 0.055;
  fillRoundedRect(buf, size, leftX + size * 0.04, botY - stroke / 2, rightX - leftX - size * 0.04, stroke, stroke / 2, () => [167, 139, 250, 255]);
  for (let i = 0; i <= Math.ceil(size * 0.07); i++) {
    const px = leftX + i;
    const spread = i * 0.75;
    fillRoundedRect(buf, size, px - 1, botY - spread, 2, spread * 2, 1, () => [167, 139, 250, 255]);
  }

  // Monitor neck & base
  fillRoundedRect(buf, size, size * 0.45, monY + monH, size * 0.1, size * 0.09, size * 0.015, () => [148, 163, 184, 255]);
  fillRoundedRect(buf, size, size * 0.34, monY + monH + size * 0.08, size * 0.32, size * 0.045, size * 0.02, () => [226, 232, 240, 255]);

  return encodePng(size, size, buf);
}

function renderTrayIcon(size, monochrome = false) {
  const buf = Buffer.alloc(size * size * 4);
  const fg = monochrome ? [0, 0, 0, 255] : [248, 250, 252, 255];
  const accent = monochrome ? [0, 0, 0, 255] : [56, 189, 248, 255];

  // Monitor frame
  const x0 = size * 0.1;
  const y0 = size * 0.16;
  const w = size * 0.8;
  const h = size * 0.54;
  const border = Math.max(2, Math.round(size * 0.09));

  fillRoundedRect(buf, size, x0, y0, w, h, size * 0.09, () => fg);
  // Clear center
  for (let y = Math.round(y0 + border); y < Math.round(y0 + h - border); y++) {
    for (let x = Math.round(x0 + border); x < Math.round(x0 + w - border); x++) {
      const idx = (y * size + x) * 4;
      buf[idx] = 0;
      buf[idx + 1] = 0;
      buf[idx + 2] = 0;
      buf[idx + 3] = 0;
    }
  }

  // Two input bars inside
  fillRoundedRect(buf, size, x0 + border * 1.6, y0 + h * 0.36, w - border * 3.2, Math.max(2, size * 0.08), 1, () => accent);
  fillRoundedRect(buf, size, x0 + border * 1.6, y0 + h * 0.56, w - border * 3.2, Math.max(2, size * 0.08), 1, () => fg);

  // Stand
  fillRoundedRect(buf, size, size * 0.43, y0 + h, size * 0.14, size * 0.11, 1, () => fg);
  fillRoundedRect(buf, size, size * 0.28, y0 + h + size * 0.1, size * 0.44, Math.max(2, size * 0.08), 1, () => fg);

  return encodePng(size, size, buf);
}

function encodeIco(pngBuffers) {
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type = icon
  header.writeUInt16LE(count, 4);

  const entries = [];
  let offset = 6 + count * 16;

  for (const { size, png } of pngBuffers) {
    const entry = Buffer.alloc(16);
    entry[0] = size >= 256 ? 0 : size;
    entry[1] = size >= 256 ? 0 : size;
    entry[2] = 0;
    entry[3] = 0;
    entry.writeUInt16LE(1, 4); // planes
    entry.writeUInt16LE(32, 6); // bpp
    entry.writeUInt32LE(png.length, 8);
    entry.writeUInt32LE(offset, 12);
    entries.push(entry);
    offset += png.length;
  }

  return Buffer.concat([header, ...entries, ...pngBuffers.map((p) => p.png)]);
}

const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256" fill="none">
  <defs>
    <linearGradient id="bg" x1="16" y1="16" x2="240" y2="240" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#1e293b"/>
    </linearGradient>
    <linearGradient id="accent" x1="48" y1="56" x2="208" y2="164" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#38bdf8"/>
      <stop offset="100%" stop-color="#818cf8"/>
    </linearGradient>
  </defs>
  <rect x="16" y="16" width="224" height="224" rx="52" fill="url(#bg)"/>
  <rect x="48" y="56" width="160" height="108" rx="16" stroke="url(#accent)" stroke-width="12" fill="#0b1224"/>
  <path d="M84 96H164M164 96L148 80M164 96L148 112" stroke="#38bdf8" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M172 128H92M92 128L108 112M92 128L108 144" stroke="#a78bfa" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>
  <rect x="114" y="168" width="28" height="22" rx="4" fill="#94a3b8"/>
  <rect x="86" y="188" width="84" height="12" rx="6" fill="#e2e8f0"/>
</svg>
`;

const png512 = renderAppIcon(512);
const png256 = renderAppIcon(256);
const png48 = renderAppIcon(48);
const png32 = renderAppIcon(32);
const png16 = renderAppIcon(16);
const ico = encodeIco([
  { size: 16, png: png16 },
  { size: 32, png: png32 },
  { size: 48, png: png48 },
  { size: 256, png: png256 },
]);

const trayPng = renderTrayIcon(32, false);
// macOS menu bar icons are 18 points wide; provide a 2x representation for
// Retina displays so Electron doesn't treat the 32px app icon as 32 points.
const trayTemplatePng = renderTrayIcon(18, true);
const trayTemplate2xPng = renderTrayIcon(36, true);

fs.writeFileSync(path.join(assetsDir, 'icon.svg'), iconSvg);
fs.writeFileSync(path.join(assetsDir, 'icon.png'), png512);
fs.writeFileSync(path.join(assetsDir, 'icon.ico'), ico);
fs.writeFileSync(path.join(assetsDir, 'tray.png'), trayPng);
fs.writeFileSync(path.join(assetsDir, 'trayTemplate.png'), trayTemplatePng);
fs.writeFileSync(path.join(assetsDir, 'trayTemplate@2x.png'), trayTemplate2xPng);

console.log('Generated icons in', assetsDir);
