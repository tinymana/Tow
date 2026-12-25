/** Every surface texture is painted in code at load time. Alpha carries gloss: 1 = glass, 0 = matte. */
import * as THREE from 'three';
import { Rng } from '../../../shared/math';
export const LAYERS = ['plain', 'asphalt', 'concrete', 'grass', 'sand', 'dirt', 'tower', 'glass', 'midrise', 'apartment', 'stucco', 'shop', 'warehouse', 'parking', 'civic', 'roof', 'tile', 'construct', 'hotel', 'rock'] as const;
export type Layer = (typeof LAYERS)[number];
export const L = Object.fromEntries(LAYERS.map((n, i) => [n, i])) as Record<Layer, number>;

export function cityTexture(size: number, aniso: number) {
  const S = size, cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d', { willReadFrequently: true })!, out = new Uint8Array(S * S * 4 * LAYERS.length), rng = new Rng(4242), k = S / 512;
  const R = (a: number, b: number) => rng.range(a, b);
  const fill = (c: string) => { g.fillStyle = c; g.fillRect(0, 0, S, S); };
  const speck = (n: number, lo: number, hi: number, a: number, r = 1.6) => { for (let i = 0; i < n; i++) { const v = R(lo, hi) | 0; g.fillStyle = `rgba(${v},${v},${v},${a})`; const q = R(0.5, r) * k; g.fillRect(R(0, S), R(0, S), q, q); } };
  const blot = (n: number, c: string, rad: number) => { for (let i = 0; i < n; i++) { const x = R(0, S), y = R(0, S), r = R(rad * 0.4, rad) * k; for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) { if (x + ox + r < 0 || x + ox - r > S || y + oy + r < 0 || y + oy - r > S) continue; const q = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r); q.addColorStop(0, c); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(x + ox - r, y + oy - r, r * 2, r * 2); } } };
  const gloss: [number, number, number, number, number][] = [];
  /** A grid of windows; pane cells become glossy glass. */
  const windows = (nx: number, ny: number, mx: number, my0: number, my1: number, pane: () => string, frame: string, mull = 0) => {
    const w = S / nx, h = S / ny; for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = i * w + w * mx, y = j * h + h * my0, ww = w * (1 - 2 * mx), hh = h * (my1 - my0); g.fillStyle = frame; g.fillRect(x - 3 * k, y - 3 * k, ww + 6 * k, hh + 6 * k); const gr = g.createLinearGradient(x, y, x, y + hh), c = pane(); gr.addColorStop(0, c); gr.addColorStop(1, '#2b3d4a'); g.fillStyle = gr; g.fillRect(x, y, ww, hh); g.fillStyle = 'rgba(255,255,255,.10)'; g.beginPath(); g.moveTo(x, y + hh * 0.7); g.lineTo(x + ww * 0.55, y); g.lineTo(x + ww * 0.8, y); g.lineTo(x, y + hh); g.fill(); g.fillStyle = frame; for (let m = 1; m <= mull; m++) g.fillRect(x + ww * m / (mull + 1) - 1.5 * k, y, 3 * k, hh); gloss.push([x, y, ww, hh, 1]); }
  };
  const blue = () => ['#6f95ad', '#5f869f', '#577a90', '#7da0b3'][rng.int(0, 3)];
  const paint: Record<Layer, () => void> = {
    plain: () => fill('#ffffff'),
    asphalt: () => { fill('#7b7874'); blot(26, 'rgba(52,50,48,.26)', 120); blot(16, 'rgba(165,160,152,.16)', 90); speck(26000 * k * k, 40, 175, 0.34); g.strokeStyle = 'rgba(24,24,28,.55)'; for (let i = 0; i < 6; i++) { g.lineWidth = R(1, 2.4) * k; g.beginPath(); let x = R(0, S), y = R(0, S); g.moveTo(x, y); for (let q = 0; q < 9; q++) { x += R(-34, 34) * k; y += R(-12, 38) * k; g.lineTo(x, y); } g.stroke(); } },
    concrete: () => { fill('#b9b5ac'); blot(22, 'rgba(120,114,104,.24)', 100); speck(12000 * k * k, 110, 215, 0.3); g.strokeStyle = 'rgba(70,66,60,.5)'; g.lineWidth = 2.4 * k; for (let i = 0; i < 4; i++) { const p = (i + 0.5) * S / 4; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, S); g.moveTo(0, p); g.lineTo(S, p); g.stroke(); } },
    grass: () => { fill('#6f7f45'); blot(40, 'rgba(150,140,72,.34)', 90); blot(30, 'rgba(56,84,38,.4)', 80); for (let i = 0; i < 15000 * k * k; i++) { g.fillStyle = `hsla(${R(62, 92)},${R(26, 46)}%,${R(24, 46)}%,.5)`; g.fillRect(R(0, S), R(0, S), 1.4 * k, R(2, 6) * k); } },
    sand: () => { fill('#dcc8a0'); blot(30, 'rgba(190,160,112,.3)', 80); speck(18000 * k * k, 150, 250, 0.25); },
    dirt: () => { fill('#9a7c5a'); blot(34, 'rgba(92,68,46,.34)', 80); speck(12000 * k * k, 70, 190, 0.28, 3); },
    tower: () => { fill('#c9c4ba'); speck(6000, 150, 220, 0.18); windows(4, 4, 0.13, 0.12, 0.8, blue, '#8d887e', 1); g.fillStyle = 'rgba(0,0,0,.12)'; for (let j = 0; j < 4; j++) g.fillRect(0, (j + 0.93) * S / 4, S, 5 * k); },
    glass: () => { fill('#6d7d88'); windows(4, 4, 0.025, 0.03, 0.8, () => ['#86b2c9', '#76a3bc', '#93bccf', '#6c98b0'][rng.int(0, 3)], '#59666f', 1); },
    midrise: () => { fill('#c4a184'); g.strokeStyle = 'rgba(90,60,42,.2)'; g.lineWidth = k; for (let y = 0; y < S; y += 9 * k) { g.beginPath(); g.moveTo(0, y); g.lineTo(S, y); g.stroke(); } windows(4, 4, 0.24, 0.2, 0.76, blue, '#efe6d6', 1); },
    apartment: () => { fill('#e6dbc8'); speck(9000, 170, 245, 0.22); windows(4, 4, 0.16, 0.16, 0.66, blue, '#fbf6ec', 1); for (let i = 0; i < 4; i += 2) for (let j = 0; j < 4; j++) { const x = (i + 0.06) * S / 4, y = (j + 0.62) * S / 4; g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(x, y + 28 * k, S * 0.22, 7 * k); g.fillStyle = '#6a5f55'; g.fillRect(x, y, S * 0.22, 4 * k); for (let b = 0; b < 12; b++) g.fillRect(x + b * S * 0.22 / 11.5, y, 2.4 * k, 28 * k); } },
    stucco: () => { fill('#efe3cf'); blot(16, 'rgba(190,160,120,.18)', 100); speck(14000 * k * k, 170, 255, 0.22); windows(4, 2, 0.24, 0.3, 0.72, blue, '#ffffff', 1); },
    shop: () => { fill('#ded3c2'); speck(6000, 160, 235, 0.2); windows(4, 1, 0.05, 0.42, 0.95, () => '#7393a6', '#3a3d42', 1); g.fillStyle = 'rgba(0,0,0,.16)'; g.fillRect(0, S * 0.33, S, 9 * k); },
    warehouse: () => { fill('#c3c5c3'); for (let x = 0; x < S; x += 16 * k) { const q = g.createLinearGradient(x, 0, x + 16 * k, 0); q.addColorStop(0, 'rgba(0,0,0,.22)'); q.addColorStop(0.5, 'rgba(255,255,255,.16)'); q.addColorStop(1, 'rgba(0,0,0,.08)'); g.fillStyle = q; g.fillRect(x, 0, 16 * k, S); } blot(8, 'rgba(130,80,46,.2)', 90); },
    parking: () => { fill('#aba79e'); speck(8000, 110, 200, 0.25); for (let j = 0; j < 4; j++) { g.fillStyle = '#16181b'; g.fillRect(0, (j + 0.2) * S / 4, S, S * 0.115); g.fillStyle = '#8c887f'; for (let i = 0; i < 2; i++) g.fillRect(i * S / 2, (j + 0.2) * S / 4, 26 * k, S * 0.115); } },
    civic: () => { fill('#d6d1c6'); speck(7000, 170, 235, 0.2); windows(4, 2, 0.24, 0.12, 0.86, blue, '#8b8577', 1); },
    roof: () => { fill('#b0ada6'); blot(20, 'rgba(80,78,74,.13)', 110); speck(12000 * k * k, 100, 200, 0.28); },
    tile: () => { fill('#b5593a'); for (let y = 0; y < S; y += 20 * k) for (let x = 0; x < S; x += 20 * k) { const q = g.createLinearGradient(x, 0, x + 20 * k, 0), v = R(-14, 14); q.addColorStop(0, `rgb(${120 + v},${50 + v},${32 + v})`); q.addColorStop(0.5, `rgb(${205 + v},${110 + v},${74 + v})`); q.addColorStop(1, `rgb(${130 + v},${56 + v},${36 + v})`); g.fillStyle = q; g.fillRect(x, y, 20 * k, 18 * k); } },
    construct: () => { fill('#8d8a84'); g.fillStyle = '#23211f'; for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) g.fillRect((i + 0.08) * S / 4, (j + 0.12) * S / 4, S * 0.21, S * 0.2); g.fillStyle = 'rgba(226,120,30,.85)'; for (let j = 0; j < 4; j++) g.fillRect(0, (j + 0.72) * S / 4, S, 5 * k); },
    hotel: () => { fill('#f3ece0'); windows(4, 4, 0.1, 0.16, 0.78, () => '#7ba9bd', '#ffffff', 1); g.fillStyle = '#e8a87c'; for (let j = 0; j < 4; j++) g.fillRect(0, (j + 0.9) * S / 4, S, 8 * k); },
    rock: () => { fill('#8f8360'); blot(50, 'rgba(96,88,52,.42)', 70); blot(34, 'rgba(176,152,108,.42)', 90); blot(40, 'rgba(66,76,40,.42)', 34); speck(15000 * k * k, 60, 180, 0.28, 3); },
  };
  LAYERS.forEach((n, i) => {
    gloss.length = 0; g.globalAlpha = 1; paint[n](); const d = g.getImageData(0, 0, S, S).data, o = i * S * S * 4; for (let p = 0; p < d.length; p += 4) { out[o + p] = d[p]; out[o + p + 1] = d[p + 1]; out[o + p + 2] = d[p + 2]; out[o + p + 3] = 0; }
    for (const [x, y, w, h] of gloss) for (let yy = Math.max(0, Math.ceil(y)); yy < Math.min(S, y + h); yy++) for (let xx = Math.max(0, Math.ceil(x)); xx < Math.min(S, x + w); xx++) out[o + (yy * S + xx) * 4 + 3] = 255;
  });
  // canvas rows run top-down; flip so v points up on walls
  const row = new Uint8Array(S * 4); for (let i = 0; i < LAYERS.length; i++) for (let y = 0; y < S / 2; y++) { const a = i * S * S * 4 + y * S * 4, b = i * S * S * 4 + (S - 1 - y) * S * 4; row.set(out.subarray(a, a + S * 4)); out.copyWithin(a, b, b + S * 4); out.set(row, b); }
  const t = new THREE.DataArrayTexture(out, S, S, LAYERS.length); t.format = THREE.RGBAFormat; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true; return t;
}
export function glowTexture() { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d')!, r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,.62)'); r.addColorStop(0.45, 'rgba(255,255,255,.16)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); }

export function drawLogo(g: CanvasRenderingContext2D, id: string, x: number, y: number, s: number, c: string) {
  g.save(); g.translate(x, y); g.scale(s / 100, s / 100); g.fillStyle = g.strokeStyle = c; g.lineWidth = 13; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath();
  switch (id) {
    case 'star': for (let i = 0; i < 10; i++) { const r = i % 2 ? 19 : 46, a = -Math.PI / 2 + i * Math.PI / 5; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } g.fill(); break;
    case 'bolt': g.moveTo(12, -46); g.lineTo(-28, 8); g.lineTo(-3, 8); g.lineTo(-12, 46); g.lineTo(28, -10); g.lineTo(3, -10); g.closePath(); g.fill(); break;
    case 'moon': g.arc(0, 0, 42, 0.6, Math.PI * 2 - 0.6); g.arc(20, 0, 30, Math.PI * 2 - 0.9, 0.9, true); g.closePath(); g.fill(); break;
    case 'crown': g.moveTo(-42, 32); g.lineTo(-46, -24); g.lineTo(-20, 0); g.lineTo(0, -38); g.lineTo(20, 0); g.lineTo(46, -24); g.lineTo(42, 32); g.closePath(); g.fill(); break;
    case 'wave': for (const q of [-18, 16]) { g.moveTo(-42, q + 6); g.bezierCurveTo(-24, q - 26, -14, q + 26, 2, q); g.bezierCurveTo(16, q - 24, 26, q + 22, 44, q - 6); } g.stroke(); break;
    case 'heart': g.moveTo(0, 42); g.bezierCurveTo(-60, 0, -42, -46, -14, -38); g.quadraticCurveTo(-3, -34, 0, -22); g.quadraticCurveTo(3, -34, 14, -38); g.bezierCurveTo(42, -46, 60, 0, 0, 42); g.fill(); break;
    case 'shield': g.moveTo(0, -46); g.lineTo(38, -30); g.quadraticCurveTo(38, 24, 0, 46); g.quadraticCurveTo(-38, 24, -38, -30); g.closePath(); g.fill(); break;
    default: g.arc(0, -32, 9, 0, 7); g.stroke(); g.beginPath(); g.moveTo(0, -22); g.lineTo(0, -4); g.bezierCurveTo(34, 4, 28, 42, 0, 42); g.bezierCurveTo(-18, 42, -28, 30, -26, 14); g.stroke();
  } g.restore();
}
