/** Truck driving model. Runs on the server for truth and on the client for prediction, so it must stay deterministic. */
import { City, WORLD } from './city';
import { clamp, hyp, approach, angDiff } from './math';

export const DT = 1 / 60;
export interface Input { th: number; br: number; st: number; hb: boolean; act: boolean }
export const NO_INPUT: Input = { th: 0, br: 0, st: 0, hb: false, act: false };
export interface Body { x: number; y: number; z: number; h: number; vf: number; vl: number; yaw: number; st: number; vy: number; slip: number; fuel: number; hit: number; surf: number }
export interface Spec { len: number; wid: number; wb: number; mass: number; power: number; top: number; grip: number; steer: number; brake: number; off: number; eff: number; tank: number }
export interface Load { mass: number; len: number; bed: boolean }
export interface Obstacle { id: number; x: number; y: number; z: number; h: number; hl: number; hw: number; v: number; mass: number }
export interface Env { wet: number }

export const newBody = (x: number, y: number, z: number, h: number, fuel: number): Body => ({ x, y, z, h, vf: 0, vl: 0, yaw: 0, st: 0, vy: 0, slip: 0, fuel, hit: 0, surf: 0 });

/** Advance one fixed step. Returns impact speed (m/s) and what was hit, if anything. */
export function stepBody(b: Body, i: Input, sp: Spec, load: Load | null, city: City, env: Env, obstacles: Obstacle[], health = 1): { hit: number; id: number } {
  const dt = DT, total = sp.mass + (load?.mass || 0), mr = sp.mass / total;
  const g = city.ground(b.x, b.z, b.y), onRoad = !!g.road;
  b.surf = onRoad ? 0 : b.x < -800 ? 2 : 1;
  const air = b.y > g.y + 0.35;
  const loose = onRoad ? 1 : 0.5 + sp.off * 0.5, grip = sp.grip * (1 - env.wet * 0.27) * (0.6 + loose * 0.4) * (0.72 + 0.28 * mr) * (air ? 0.05 : 1);
  const ch = Math.cos(b.h), sh = Math.sin(b.h);
  // drive
  const dead = b.fuel <= 0, top = sp.top * (0.55 + 0.45 * health) * (0.7 + 0.3 * mr) * (onRoad ? 1 : 0.42 + sp.off * 0.4) * (dead ? 0.12 : 1);
  let a = 0; const th = clamp(i.th, 0, 1), br = clamp(i.br, 0, 1);
  if (!air) {
    if (th > 0) { if (b.vf < -0.4) a += sp.brake * th; else a += Math.min(8.2 * grip, sp.power * mr * (0.6 + 0.4 * health) * (1 - Math.pow(clamp(b.vf / top, 0, 1.2), 2.2))) * th; }
    if (br > 0) { if (b.vf > 0.5) a -= sp.brake * (0.45 + 0.55 * mr) * Math.min(1, grip) * br; else a -= 3.4 * mr * br * clamp(1 + b.vf / 7.5, 0, 1); }
    if (i.hb) a -= Math.sign(b.vf) * Math.min(Math.abs(b.vf) / dt, 5.4 * grip);
    a -= b.vf * 0.018 + Math.sign(b.vf) * Math.min(Math.abs(b.vf) / dt, (th || br ? 0.12 : 0.75) + (onRoad ? 0 : 1.1 - sp.off * 0.7)) + b.vf * Math.abs(b.vf) * 0.0009;
    const ahead = city.ground(b.x + ch * 2.5, b.z + sh * 2.5, b.y).y, behind = city.ground(b.x - ch * 2.5, b.z - sh * 2.5, b.y).y, slope = clamp((ahead - behind) / 5, -0.4, 0.4);
    if (Math.abs(b.vf) > 0.3 || Math.abs(slope) > 0.22) a -= slope * 9.8 * 0.72;
  }
  b.vf += a * dt;
  if (!th && !br && Math.abs(b.vf) < 0.06) b.vf = 0;
  // steering, limited by available grip
  const sMax = sp.steer / (1 + Math.abs(b.vf) * 0.052); b.st = approach(b.st, clamp(i.st, -1, 1), dt * (Math.abs(i.st) < 0.05 ? 6 : 4.2));
  let yaw = b.vf * Math.tan(b.st * sMax) / sp.wb; const lim = (8.6 * grip) / Math.max(3, Math.abs(b.vf)); const over = Math.abs(yaw) > lim;
  yaw = clamp(yaw, -lim * (i.hb ? 1.5 : 1.08), lim * (i.hb ? 1.5 : 1.08));
  b.yaw += (yaw - b.yaw) * Math.min(1, dt * (air ? 0.5 : 9));
  b.h += b.yaw * dt;
  // body slides outward, tyres pull it back in
  b.vl -= b.yaw * b.vf * dt * (i.hb ? 0.85 : over ? 0.5 : 0.22);
  b.vl -= clamp(b.vl, -1, 1) * Math.min(Math.abs(b.vl) / dt, (i.hb ? 3.6 : 8.5) * grip) * dt; b.vl *= 1 - dt * (i.hb ? 0.7 : 3);
  b.slip = Math.abs(b.vl) + (i.hb && Math.abs(b.vf) > 4 ? 1.5 : 0);
  const nx = b.x + (Math.cos(b.h) * b.vf - Math.sin(b.h) * b.vl) * dt, nz = b.z + (Math.sin(b.h) * b.vf + Math.cos(b.h) * b.vl) * dt;
  // guard rails and embankments
  let impact = 0, id = -1;
  const lead = Math.sign(b.vf) * sp.len * 0.42, px = nx + Math.cos(b.h) * lead, pz = nz + Math.sin(b.h) * lead;
  const deck = b.y > city.terrain(b.x, b.z) + 1.7;
  const blocked = (x: number, z: number) => { const q = city.ground(x, z, b.y + 0.3); return (deck && b.y - q.y > 1.6) || q.wall || q.y - b.y > 1.4 || x < WORLD.sea + 8 || x > WORLD.x1 || z < WORLD.z0 || z > WORLD.z1; };
  if (!air && (blocked(nx, nz) || blocked(px, pz))) {
    // slide along the obstruction if one axis is open, otherwise stop
    impact = Math.abs(b.vf) * 0.35; const e = g.road;
    if (e && Math.abs(b.vf) > 1) { const n = city.nearestEdge(b.x, b.z, b.y), c = city.at(n.e, n.s), d = Math.cos(angDiff(b.h, c.h)) >= 0 ? c.h : c.h + Math.PI; b.h += clamp(angDiff(d, b.h), -0.05, 0.05); const inx = c.x - b.x, inz = c.z - b.z, l = hyp(inx, inz) || 1; b.x += inx / l * 0.09 + Math.cos(d) * Math.abs(b.vf) * dt * Math.sign(b.vf) * 0.8; b.z += inz / l * 0.09 + Math.sin(d) * Math.abs(b.vf) * dt * Math.sign(b.vf) * 0.8; b.vf *= 0.985; b.vl = 0; impact *= Math.abs(Math.sin(angDiff(b.h, c.h))); }
    else { b.vf *= -0.25; b.vl = 0; }
  } else { b.x = nx; b.z = nz; }
  // height
  const ng = city.ground(b.x, b.z, b.y).y;
  if (b.y > ng + 0.02) { b.vy -= 9.8 * dt; b.y = Math.max(ng, b.y + b.vy * dt); if (b.y - ng < 0.25 && b.vy < 0 && b.vy > -4) b.y = ng; if (b.y <= ng) b.vy = 0; }
  else { b.vy = clamp((ng - b.y) / dt, 0, 5); b.y = ng; }
  // solid things: three circles down the chassis
  const r = sp.wid * 0.5, n = Math.max(2, Math.round(sp.len / sp.wid / 0.85));
  for (let k = 0; k < n; k++) {
    const o = (k / (n - 1) - 0.5) * (sp.len - sp.wid); let cx = b.x + Math.cos(b.h) * o, cz = b.z + Math.sin(b.h) * o;
    const push = (dx: number, dz: number, depth: number, ov: number, share: number, oid: number) => {
      const vx = Math.cos(b.h) * b.vf - Math.sin(b.h) * b.vl, vz = Math.sin(b.h) * b.vf + Math.cos(b.h) * b.vl, vn = vx * dx + vz * dz - ov;
      b.x += dx * depth * share; b.z += dz * depth * share; cx += dx * depth * share; cz += dz * depth * share;
      if (vn < 0) { const j = -vn * 1.15 * share, wx = vx + dx * j, wz = vz + dz * j; b.vf = Math.cos(b.h) * wx + Math.sin(b.h) * wz; b.vl = -Math.sin(b.h) * wx + Math.cos(b.h) * wz; b.h += clamp((Math.cos(b.h) * dz - Math.sin(b.h) * dx) * o * j * 0.0016, -0.03, 0.03); if (-vn > impact) { impact = -vn; id = oid; } }
    };
    for (const B of city.boxesNear(cx, cz)) { if (b.y > B.y1 || b.y + 1.5 < B.y0) continue; circleBox(cx, cz, r, B.x, B.z, B.c, B.s, B.hx, B.hz, (dx, dz, dep) => push(dx, dz, dep, 0, 1, -1)); }
    for (const q of obstacles) { if (Math.abs(q.y - b.y) > 2.5 || Math.abs(q.x - cx) + Math.abs(q.z - cz) > 14) continue; const c = Math.cos(q.h), s = Math.sin(q.h); circleBox(cx, cz, r, q.x, q.z, c, s, q.hl, q.hw, (dx, dz, dep) => push(dx, dz, dep, (c * dx + s * dz) * q.v, clamp(q.mass / (q.mass + sp.mass) + 0.25, 0.4, 0.95), q.id)); }
  }
  b.hit = impact;
  if (b.fuel > 0) b.fuel = Math.max(0, b.fuel - (0.0035 + (th * (0.05 + Math.abs(b.vf) * 0.0028)) / sp.eff / mr) * dt);
  return { hit: impact, id };
}
function circleBox(cx: number, cz: number, r: number, bx: number, bz: number, c: number, s: number, hx: number, hz: number, hit: (dx: number, dz: number, depth: number) => void) {
  const dx = cx - bx, dz = cz - bz, u = c * dx + s * dz, v = -s * dx + c * dz; if (Math.abs(u) > hx + r || Math.abs(v) > hz + r) return;
  const qu = clamp(u, -hx, hx), qv = clamp(v, -hz, hz); let nu = u - qu, nv = v - qv, d = hyp(nu, nv), dep: number;
  if (d > r) return; if (d > 1e-5) { nu /= d; nv /= d; dep = r - d; } else { const pu = hx - Math.abs(u), pv = hz - Math.abs(v); if (pu < pv) { nu = Math.sign(u) || 1; nv = 0; dep = pu + r; } else { nu = 0; nv = Math.sign(v) || 1; dep = pv + r; } }
  hit(c * nu - s * nv, s * nu + c * nv, dep);
}
/** Trailing car on a wheel lift: heading relaxes toward the truck as it is pulled. */
export function towPose(b: { x: number; y: number; z: number; h: number; vf: number }, sp: { len: number }, load: Load, th: number, bedX: number): { x: number; y: number; z: number; h: number } {
  if (load.bed) return { x: b.x + Math.cos(b.h) * bedX, y: b.y, z: b.z + Math.sin(b.h) * bedX, h: b.h };
  const hx = b.x - Math.cos(b.h) * (sp.len / 2 + 0.35), hz = b.z - Math.sin(b.h) * (sp.len / 2 + 0.35), L = load.len * 0.8;
  let nh = th + (b.vf / L) * Math.sin(angDiff(b.h, th)) * DT; const d = angDiff(nh, b.h); if (Math.abs(d) > 1.15) nh = b.h + Math.sign(d) * 1.15;
  return { x: hx - Math.cos(nh) * load.len * 0.5, y: b.y, z: hz - Math.sin(nh) * load.len * 0.5, h: nh };
}
