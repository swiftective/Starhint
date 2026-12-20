/**
 * Pure-Node deterministic PNG generator for crisp antialiased Starhint icons.
 * Uses 4x4 supersampling + signed distance fields + built-in zlib (zero dependencies).
 */
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function blendOver(dst, srcR, srcG, srcB, srcA) {
  const a = clamp(srcA, 0, 1);
  const outA = a + dst[3] * (1 - a);
  if (outA <= 0) {
    dst[0] = dst[1] = dst[2] = dst[3] = 0;
    return;
  }
  dst[0] = (srcR * a + dst[0] * dst[3] * (1 - a)) / outA;
  dst[1] = (srcG * a + dst[1] * dst[3] * (1 - a)) / outA;
  dst[2] = (srcB * a + dst[2] * dst[3] * (1 - a)) / outA;
  dst[3] = outA;
}

function sdRoundedBox(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r;
  const qy = Math.abs(py - cy) - hh + r;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return out + inside - r;
}

// Smooth 4-point star (astroid/diamond curve with curved concave flanks)
function isInsideFourPointStar(px, py, cx, cy, radius, pinch) {
  const nx = Math.abs(px - cx) / radius;
  const ny = Math.abs(py - cy) / radius;
  if (nx > 1 || ny > 1) return false;
  // Generalized superellipse with exponent < 1 produces sharp radiant star points
  const val = Math.pow(nx, pinch) + Math.pow(ny, pinch);
  return val <= 1;
}

// Distance to rotated ellipse perimeter (approximate, great for crisp stroke)
function sdEllipseStroke(px, py, cx, cy, rx, ry, angleRad) {
  const dx = px - cx;
  const dy = py - cy;
  const cos = Math.cos(-angleRad);
  const sin = Math.sin(-angleRad);
  const lx = (dx * cos - dy * sin) / rx;
  const ly = (dx * sin + dy * cos) / ry;
  const norm = Math.hypot(lx, ly);
  if (norm < 1e-6) return Math.min(rx, ry);
  const approxScale = Math.hypot(lx / rx, ly / ry) / norm;
  return Math.abs(norm - 1) / approxScale;
}

function sampleColor(u, v) {
  // u, v in [0, 128]
  const out = [0, 0, 0, 0];

  // 1. Keycap rounded square background
  const boxDist = sdRoundedBox(u, v, 64, 64, 58, 58, 28);
  if (boxDist < 0.7) {
    const cov = clamp(0.5 - boxDist / 1.4, 0, 1);
    const t = clamp((u * 0.55 + v * 0.65) / 145, 0, 1);
    const r = lerp(31, 11, t);
    const g = lerp(37, 13, t);
    const b = lerp(52, 19, t);
    blendOver(out, r, g, b, cov);

    // Subtle top bevel highlight with smooth vertical fade
    const innerDist = sdRoundedBox(u, v, 64, 63, 55, 55, 25);
    const rim = clamp(1 - Math.abs(innerDist + 1.2) / 1.6, 0, 1);
    const topFade = clamp((68 - v) / 36, 0, 1);
    blendOver(out, 255, 255, 255, rim * 0.16 * topFade * cov);

    // Keycap outer crisp border
    const border = clamp(1 - Math.abs(boxDist + 1.8) / 1.9, 0, 1);
    blendOver(out, 58, 69, 92, border * 0.85 * cov);

    // Ambient warm starlight glow
    const glowDist = Math.hypot(u - 64, v - 61);
    const glow = Math.pow(clamp(1 - glowDist / 50, 0, 1), 2.1);
    blendOver(out, 245, 185, 66, glow * 0.30 * cov);

    // 2. Orbital domain ring (back half)
    const ringAngle = -24 * Math.PI / 180;
    const rotY = (u - 64) * Math.sin(-ringAngle) + (v - 62) * Math.cos(-ringAngle);
    const ringDist = sdEllipseStroke(u, v, 64, 62, 43, 19.5, ringAngle);
    const drawRing = (alphaScale) => {
      const ringCov = clamp((2.8 - ringDist) / 1.4, 0, 1) * cov * alphaScale;
      if (ringCov > 0) {
        const rt = clamp((u - 22) / 84, 0, 1);
        blendOver(out, lerp(79, 245, rt), lerp(209, 185, rt), lerp(197, 66, rt), ringCov);
      }
    };
    if (rotY < 0) drawRing(0.68);

    // 3. Four-point Starhint star
    const starInside = isInsideFourPointStar(u, v, 64, 62, 41, 0.62);
    if (starInside) {
      const st = clamp(((u - 28) * 0.35 + (v - 22) * 0.78) / 76, 0, 1);
      const sr = lerp(255, 224, st);
      const sg = lerp(230, 146, st);
      const sb = lerp(164, 34, st);
      blendOver(out, sr, sg, sb, cov);

      // Hot luminous core
      const coreDist = Math.hypot(u - 64, v - 62);
      const core = clamp((7.5 - coreDist) / 4.2, 0, 1);
      blendOver(out, 255, 248, 226, core * 0.90 * cov);
    }

    // 4. Orbital domain ring (front half sweeps in front of star)
    if (rotY >= 0) drawRing(0.92);

    // 5. Orbiting astral teal domain node
    const dotDist = Math.hypot(u - 98, v - 46);
    const dotHalo = clamp((8.8 - dotDist) / 1.6, 0, 1);
    if (dotHalo > 0) {
      blendOver(out, 13, 16, 23, dotHalo * cov);
    }
    const dotCore = clamp((6.2 - dotDist) / 1.4, 0, 1);
    if (dotCore > 0) {
      blendOver(out, 79, 209, 197, dotCore * cov);
      const spec = clamp((2.6 - Math.hypot(u - 96.4, v - 44.4)) / 1.6, 0, 1);
      blendOver(out, 214, 255, 250, spec * 0.75 * cov);
    }
  }

  return out;
}

function crc32(buf) {
  let c = ~0;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let k = 0; k < 8; k += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (~c) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  const combined = Buffer.concat([typeBuf, data]);
  crcBuf.writeUInt32BE(crc32(combined), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    sig,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0))
  ]);
}

function generateIcon(size) {
  const samples = size <= 32 ? 6 : 4;
  const rgba = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (let sy = 0; sy < samples; sy += 1) {
        for (let sx = 0; sx < samples; sx += 1) {
          const u = ((x + (sx + 0.5) / samples) / size) * 128;
          const v = ((y + (sy + 0.5) / samples) / size) * 128;
          const px = sampleColor(u, v);
          // Premultiply for proper antialiased averaging
          r += px[0] * px[3];
          g += px[1] * px[3];
          b += px[2] * px[3];
          a += px[3];
        }
      }
      const total = samples * samples;
      const outA = a / total;
      const idx = (y * size + x) * 4;
      if (outA > 0) {
        rgba[idx] = clamp(Math.round(r / a), 0, 255);
        rgba[idx + 1] = clamp(Math.round(g / a), 0, 255);
        rgba[idx + 2] = clamp(Math.round(b / a), 0, 255);
        rgba[idx + 3] = clamp(Math.round(outA * 255), 0, 255);
      }
    }
  }
  return encodePng(size, size, rgba);
}

const outDir = path.join(__dirname, '..', 'icons');
fs.mkdirSync(outDir, { recursive: true });
for (const size of [16, 32, 48, 128]) {
  const outPath = path.join(outDir, `icon-${size}.png`);
  fs.writeFileSync(outPath, generateIcon(size));
  console.log(`Generated ${outPath}`);
}
