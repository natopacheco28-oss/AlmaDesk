import fs from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';

const source = path.resolve('assets/almadesk-logo.svg');
const out = path.resolve('assets/generated');
if (!fs.existsSync(source)) throw new Error('No existe assets/almadesk-logo.svg');
fs.mkdirSync(out, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, value) => {
  let crc = value;
  for (let bit = 0; bit < 8; bit += 1) crc = (crc & 1) ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
  return crc >>> 0;
});

function crc32(buffer: Buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer) {
  const name = Buffer.from(type, 'ascii');
  const result = Buffer.alloc(12 + data.length);
  result.writeUInt32BE(data.length, 0);
  name.copy(result, 4);
  data.copy(result, 8);
  result.writeUInt32BE(crc32(Buffer.concat([name, data])), 8 + data.length);
  return result;
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const length = dx * dx + dy * dy;
  const t = length ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / length)) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function makeIcon(size: number) {
  const pixels = Buffer.alloc(size * size * 4);
  const radius = 0.18;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (x + 0.5) / size;
      const ny = (y + 0.5) / size;
      const qx = Math.abs(nx - 0.5) - (0.5 - radius);
      const qy = Math.abs(ny - 0.5) - (0.5 - radius);
      const outside = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const inside = Math.min(Math.max(qx, qy), 0);
      const offset = (y * size + x) * 4;
      if (outside + inside > radius) continue;

      const gradient = (nx + ny) / 2;
      pixels[offset] = Math.round(30 + gradient * 17);
      pixels[offset + 1] = Math.round(58 + gradient * 36);
      pixels[offset + 2] = Math.round(58 + gradient * 33);
      pixels[offset + 3] = 255;

      const left = Math.hypot(nx - 0.405, ny - 0.405) < 0.145;
      const right = Math.hypot(nx - 0.595, ny - 0.405) < 0.145;
      const triangle = ny >= 0.40 && ny <= 0.69 && Math.abs(nx - 0.5) < (0.69 - ny) * 0.48;
      if (left || right || triangle) {
        pixels[offset] = 167;
        pixels[offset + 1] = 211;
        pixels[offset + 2] = 201;
      }

      const pulse = distanceToSegment(nx, ny, 0.34, 0.52, 0.44, 0.52) < 0.018
        || distanceToSegment(nx, ny, 0.44, 0.52, 0.50, 0.43) < 0.018
        || distanceToSegment(nx, ny, 0.50, 0.43, 0.57, 0.59) < 0.018
        || distanceToSegment(nx, ny, 0.57, 0.59, 0.66, 0.52) < 0.018;
      if (pulse) {
        pixels[offset] = 255;
        pixels[offset + 1] = 255;
        pixels[offset + 2] = 255;
      }
    }
  }
  return pixels;
}

function encodePng(size: number) {
  const pixels = makeIcon(size);
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) {
    const row = y * (size * 4 + 1);
    raw[row] = 0;
    pixels.copy(raw, row + 1, y * size * 4, (y + 1) * size * 4);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8;
  header[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

for (const size of [512, 256]) {
  fs.writeFileSync(path.join(out, `almadesk-${size}.png`), encodePng(size));
}

const icoSizes = [16, 24, 32, 48, 64, 128, 256];
const images = icoSizes.map(size => ({ size, data: encodePng(size) }));
const header = Buffer.alloc(6);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
let offset = 6 + images.length * 16;
const directories = images.map(image => {
  const entry = Buffer.alloc(16);
  entry[0] = image.size === 256 ? 0 : image.size;
  entry[1] = entry[0];
  entry.writeUInt16LE(1, 4);
  entry.writeUInt16LE(32, 6);
  entry.writeUInt32LE(image.data.length, 8);
  entry.writeUInt32LE(offset, 12);
  offset += image.data.length;
  return entry;
});
fs.writeFileSync(path.join(out, 'almadesk.ico'), Buffer.concat([header, ...directories, ...images.map(image => image.data)]));
console.log('Iconos PNG e ICO generados en assets/generated');
