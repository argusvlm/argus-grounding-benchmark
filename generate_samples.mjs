#!/usr/bin/env node
/**
 * Zero-dependency deterministic PNG generator for UI visual grounding benchmarks.
 * Uses only Node.js built-ins (fs, path, zlib) to produce 3 clean synthetic UI fixtures
 * plus ground-truth normalized coordinates in samples/manifest.json.
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) {
    c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const t = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter type None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

function makeCanvas(width, height, bg = [248, 250, 252, 255]) {
  const buf = Buffer.alloc(width * height * 4);
  for (let i = 0; i < width * height; i += 1) {
    buf[i * 4] = bg[0];
    buf[i * 4 + 1] = bg[1];
    buf[i * 4 + 2] = bg[2];
    buf[i * 4 + 3] = bg[3];
  }
  const fillRect = (x0, y0, w, h, color) => {
    const x1 = Math.min(width, Math.max(0, Math.round(x0 + w)));
    const y1 = Math.min(height, Math.max(0, Math.round(y0 + h)));
    const xs = Math.max(0, Math.round(x0));
    const ys = Math.max(0, Math.round(y0));
    for (let y = ys; y < y1; y += 1) {
      for (let x = xs; x < x1; x += 1) {
        const idx = (y * width + x) * 4;
        buf[idx] = color[0];
        buf[idx + 1] = color[1];
        buf[idx + 2] = color[2];
        buf[idx + 3] = color[3];
      }
    }
  };
  const strokeRect = (x0, y0, w, h, thickness, color) => {
    fillRect(x0, y0, w, thickness, color);
    fillRect(x0, y0 + h - thickness, w, thickness, color);
    fillRect(x0, y0, thickness, h, color);
    fillRect(x0 + w - thickness, y0, thickness, h, color);
  };
  const fillCircle = (cx, cy, r, color) => {
    const r2 = r * r;
    for (let y = Math.max(0, Math.floor(cy - r)); y <= Math.min(height - 1, Math.ceil(cy + r)); y += 1) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(width - 1, Math.ceil(cx + r)); x += 1) {
        const dx = x - cx;
        const dy = y - cy;
        if (dx * dx + dy * dy <= r2) {
          const idx = (y * width + x) * 4;
          buf[idx] = color[0];
          buf[idx + 1] = color[1];
          buf[idx + 2] = color[2];
          buf[idx + 3] = color[3];
        }
      }
    }
  };
  return { buf, fillRect, strokeRect, fillCircle };
}

const outDir = path.resolve('samples');
fs.mkdirSync(outDir, { recursive: true });
const W = 800;
const H = 500;

// 1. Canvas toolbar primary action button
{
  const c = makeCanvas(W, H, [241, 245, 249, 255]);
  // Subtle grid background
  for (let x = 40; x < W; x += 40) c.fillRect(x, 60, 1, H - 60, [226, 232, 240, 255]);
  for (let y = 100; y < H; y += 40) c.fillRect(0, y, W, 1, [226, 232, 240, 255]);
  // Top toolbar
  c.fillRect(0, 0, W, 60, [15, 23, 42, 255]);
  c.fillRect(24, 16, 120, 28, [51, 65, 85, 255]);
  c.fillRect(160, 16, 90, 28, [51, 65, 85, 255]);
  // Target: bright indigo button on top-right
  c.fillRect(632, 12, 144, 36, [79, 70, 229, 255]);
  c.strokeRect(632, 12, 144, 36, 2, [199, 210, 254, 255]);
  // Main whiteboard cards
  c.fillRect(120, 150, 220, 180, [255, 255, 255, 255]);
  c.strokeRect(120, 150, 220, 180, 2, [203, 213, 225, 255]);
  c.fillRect(420, 180, 240, 160, [255, 255, 255, 255]);
  c.strokeRect(420, 180, 240, 160, 2, [203, 213, 225, 255]);
  fs.writeFileSync(path.join(outDir, 'canvas-toolbar-click.png'), encodePng(W, H, c.buf));
}

// 2. Whiteboard draggable node & target outline slot
{
  const c = makeCanvas(W, H, [248, 250, 252, 255]);
  c.fillRect(0, 0, W, 48, [30, 41, 59, 255]);
  // Track band
  c.fillRect(60, 170, 680, 160, [226, 232, 240, 255]);
  // Draggable solid emerald node (center = 160, 250 -> [0.20, 0.50])
  c.fillRect(110, 200, 100, 100, [16, 185, 129, 255]);
  c.strokeRect(110, 200, 100, 100, 3, [5, 150, 105, 255]);
  c.fillCircle(160, 250, 14, [255, 255, 255, 255]);
  // Empty dashed-like target slot outline (center = 620, 250 -> [0.775, 0.50])
  c.fillRect(570, 200, 100, 100, [248, 250, 252, 255]);
  c.strokeRect(570, 200, 100, 100, 4, [71, 85, 105, 255]);
  fs.writeFileSync(path.join(outDir, 'whiteboard-node-drag.png'), encodePng(W, H, c.buf));
}

// 3. Embedded bar chart Q4 bar selection
{
  const c = makeCanvas(W, H, [255, 255, 255, 255]);
  // Axes
  c.fillRect(90, 80, 3, 340, [100, 116, 139, 255]);
  c.fillRect(90, 417, 630, 3, [100, 116, 139, 255]);
  // Bars Q1..Q4
  c.fillRect(150, 300, 90, 117, [148, 163, 184, 255]);
  c.fillRect(290, 240, 90, 177, [148, 163, 184, 255]);
  c.fillRect(430, 200, 90, 217, [148, 163, 184, 255]);
  // Target: Q4 tallest highlighted bar (center = 615, 268.5 -> [0.76875, 0.537])
  c.fillRect(570, 120, 90, 297, [14, 165, 233, 255]);
  fs.writeFileSync(path.join(outDir, 'chart-bar-select.png'), encodePng(W, H, c.buf));
}

const manifest = {
  version: '1.0.0',
  width: W,
  height: H,
  cases: [
    {
      id: 'canvas-toolbar-click',
      file: 'canvas-toolbar-click.png',
      task: 'point',
      prompt: 'Click the primary indigo action button in the top-right corner of the dark toolbar',
      expected: { type: 'point', x: 704 / W, y: 30 / H, tolPx: 72 }
    },
    {
      id: 'whiteboard-node-drag',
      file: 'whiteboard-node-drag.png',
      task: 'spatial-drag',
      prompt: 'Drag the green node block into the empty outlined target slot on the right',
      expected: { type: 'drag', fromX: 160 / W, fromY: 250 / H, toX: 620 / W, toY: 250 / H, tolPx: 60 }
    },
    {
      id: 'chart-bar-select',
      file: 'chart-bar-select.png',
      task: 'point',
      prompt: 'Select the tallest highlighted blue Q4 bar on the far right of the bar chart',
      expected: { type: 'point', x: 615 / W, y: 268.5 / H, tolPx: 55 }
    }
  ]
};

fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(`Generated ${manifest.cases.length} PNG fixtures in ${outDir}`);
