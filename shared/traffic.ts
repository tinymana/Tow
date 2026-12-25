/**
 * Lane-following traffic. Ambient cars and every AI-driven tow truck use the same agents,
 * so employees really do sit in the same jams and wait at the same lights as everyone else.
 */
import { City, DISTRICTS, RoadEdge } from './city';
import { Rng, clamp, hyp, angDiff, approach } from './math';
import { CAR_MODELS } from './data';

export interface Nav {
  edge: number; dir: 1 | -1; lane: number; s: number; lat: number; v: number;
  path: { e: number; dir: 1 | -1 }[]; pi: number; stopS: number | null; stopLat: number; arrived: boolean;
  cn: null | { x0: number; z0: number; y0: number; x1: number; z1: number; y1: number; cx: number; cz: number; len: number; t: number; s1: number; lat1: number; turn: number };
  wait: number; ghost: number; next: { e: number; dir: 1 | -1 } | null; nlane: number;
}
export interface Agent { id: number; x: number; y: number; z: number; h: number; len: number; nav: Nav; pace: number; accel: number; brake: boolean; truck?: boolean; model: number; color: number; stun: number; bx: number; bz: number; bh: number }
export interface Block { x: number; y: number; z: number; r: number; v: number }

export const newNav = (edge: number, dir: 1 | -1, lane: number, s: number, lat: number): Nav => ({ edge, dir, lane, s, lat, v: 0, path: [], pi: 0, stopS: null, stopLat: 0, arrived: false, cn: null, wait: 0, ghost: 0, next: null, nlane: 0 });
const lk = (e: number, d: number, l: number) => e * 8 + (d > 0 ? 0 : 4) + l;

export class Traffic {
  cars: Agent[] = []; time = 0; private nid = 1; private pool: Agent[] = []; private lanes = new Map<number, Agent[]>(); private used: number[] = [];
  constructor(public city: City, public rng: Rng) {}

  private laneList(k: number) { let l = this.lanes.get(k); if (!l) this.lanes.set(k, l = []); return l; }
  /** Travelled distance along the directed edge. */
  private prog(n: Nav, e: RoadEdge, s = n.s) { return n.dir > 0 ? s : e.len - s; }

  spawnAround(pts: { x: number; y: number; z: number }[], density: number, target: number) {
    for (let i = this.cars.length - 1; i >= 0; i--) {
      const a = this.cars[i]; let near = 1e9; for (const p of pts) near = Math.min(near, hyp(p.x - a.x, p.z - a.z));
      if (near > 430 || (a.nav.wait > 40 && near > 70)) { this.cars.splice(i, 1); this.pool.push(a); }
    }
    for (const p of pts) {
      let n = 0; for (const a of this.cars) if (hyp(a.x - p.x, a.z - p.z) < 400) n++;
      const first = n < 4;
      for (let t = 0; t < (first ? 160 : 14) && n < target * density; t++) {
        const e = this.rng.pick(this.city.edges), s = this.rng.range(e.ra + 4, Math.max(e.ra + 5, e.len - e.rb - 4)), q = this.city.at(e, s), d = hyp(q.x - p.x, q.z - p.z);
        if (d > 390 || d < (first ? 28 : 170)) continue;
        if (!this.rng.chance(DISTRICTS[e.district].traffic * (e.kind === 'freeway' ? 0.95 : e.kind === 'arterial' ? 0.75 : 0.42))) continue;
        const dir: 1 | -1 = e.lanesB && this.rng.chance(0.5) ? -1 : 1, lane = this.rng.int(0, this.city.lanes(e, dir) - 1), pose = this.city.pose(e, s, dir, this.city.laneOffset(e, lane));
        if (this.cars.some(a => hyp(a.x - pose.x, a.z - pose.z) < 11) || pts.some(o => hyp(o.x - pose.x, o.z - pose.z) < 24)) continue;
        const mi = this.rng.int(0, CAR_MODELS.length - 1), m = this.rng.chance(CAR_MODELS[mi].rare) ? 0 : mi, a: Agent = this.pool.pop() || ({} as Agent);
        Object.assign(a, { id: this.nid++, ...pose, len: CAR_MODELS[m].len, nav: newNav(e.id, dir, lane, s, this.city.laneOffset(e, lane)), pace: this.rng.range(0.82, 1.12), accel: this.rng.range(1.7, 2.6), brake: false, model: m, color: this.rng.int(0, 11), stun: 0, bx: 0, bz: 0, bh: 0 });
        a.nav.v = e.speed * 0.6; this.cars.push(a); n++;
      }
    }
  }

  private choose(a: Agent, e: RoadEdge) {
    const n = a.nav, node = this.city.nodes[n.dir > 0 ? e.b : e.a];
    if (n.path.length) { const q = n.path[n.pi + 1]; n.next = q || null; }
    else {
      const opts: { e: number; dir: 1 | -1; w: number }[] = [], h0 = this.city.pose(e, n.dir > 0 ? e.len : 0, n.dir, 0).h;
      for (const o of node.edges) { if (o === e.id) continue; const q = this.city.edges[o], d: 1 | -1 = q.a === node.id ? 1 : -1; if (!this.city.lanes(q, d)) continue; const h1 = this.city.pose(q, d > 0 ? 3 : q.len - 3, d, 0).h, t = Math.abs(angDiff(h1, h0)); opts.push({ e: o, dir: d, w: (t < 0.6 ? 3 : 1) * (q.kind === 'ramp' && e.kind !== 'ramp' ? 0.6 : 1) * (q.kind === 'mountain' ? 0.4 : 1) }); }
      n.next = opts.length ? this.rng.weighted(opts, o => o.w) : null;
    }
    if (n.next) { // pick the lane that suits the turn
      const q = this.city.edges[n.next.e], L = this.city.lanes(q, n.next.dir), mine = this.city.lanes(e, n.dir), h0 = this.city.pose(e, n.dir > 0 ? e.len : 0, n.dir, 0).h, h1 = this.city.pose(q, n.next.dir > 0 ? 3 : q.len - 3, n.next.dir, 0).h, t = angDiff(h1, h0);
      const want = q.kind === 'ramp' || t > 0.6 ? mine - 1 : t < -0.6 ? 0 : clamp(n.lane, 0, mine - 1);
      if (this.city.edges[n.edge].kind !== 'freeway' || q.kind === 'ramp') n.lane = want;
      n.nlane = e.kind === 'ramp' && q.kind === 'freeway' ? L - 1 : t > 0.6 ? L - 1 : t < -0.6 ? 0 : clamp(n.lane, 0, L - 1);
    }
  }

  update(dt: number, trucks: Agent[], blocks: Block[], opts: { speed: number }) {
    this.time += dt; const city = this.city, all = trucks.length ? this.cars.concat(trucks) : this.cars;
    for (const k of this.used) this.lanes.get(k)!.length = 0; this.used.length = 0;
    const put = (k: number, a: Agent) => { const l = this.laneList(k); if (!l.length) this.used.push(k); l.push(a); };
    for (const a of all) { const n = a.nav; if (n.cn && n.next) put(lk(n.next.e, n.next.dir, n.nlane), a); else if (!n.arrived || !a.truck) put(lk(n.edge, n.dir, n.lane), a); }
    const pos = (a: Agent, k: number) => { const n = a.nav; if (n.cn && n.next && lk(n.next.e, n.next.dir, n.nlane) === k) { const q = city.edges[n.next.e]; return (n.next.dir > 0 ? q.ra : q.rb) - (n.cn.len - n.cn.t); } return this.prog(n, city.edges[n.edge]); };
    for (const k of this.used) { const l = this.lanes.get(k)!; if (l.length > 1) l.sort((p, q) => pos(p, k) - pos(q, k)); }

    for (const a of all) {
      const n = a.nav, e = city.edges[n.edge];
      if (a.truck && n.arrived) { n.v = 0; a.brake = true; continue; }
      if (a.stun > 0) { a.stun -= dt; n.v = 0; a.brake = true; this.settle(a, dt); continue; }
      const endR = n.dir > 0 ? e.rb : e.ra, pr = this.prog(n, e), rem = n.cn ? 0 : e.len - endR - pr, node = city.nodes[n.dir > 0 ? e.b : e.a];
      if (!n.next && !n.cn) this.choose(a, e);
      let v0 = e.speed * a.pace * opts.speed, gap = 1e9, lv = 0;
      if (e.kind === 'mountain') v0 *= 0.85;
      // vehicle ahead, in this lane or the one we are about to enter
      if (n.ghost <= 0) {
        if (!n.cn) { const k = lk(n.edge, n.dir, n.lane), l = this.lanes.get(k); if (l) for (const o of l) { if (o === a) continue; const d = pos(o, k) - pr; if (d > 0.01 || (d === 0 && o.id > a.id)) { const g = d - (o.len + a.len) / 2; if (g < gap) { gap = g; lv = o.nav.v; } break; } } }
        if (n.next && (n.cn || rem < 60)) { const k = lk(n.next.e, n.next.dir, n.nlane), l = this.lanes.get(k), q = city.edges[n.next.e], me = n.cn ? pos(a, k) : (n.next.dir > 0 ? q.ra : q.rb) - rem - 10; if (l) for (const o of l) { if (o === a) continue; const d = pos(o, k) - me; if (d > 0.01) { const g = d - (o.len + a.len) / 2; if (g < gap) { gap = g; lv = o.nav.v; } break; } } }
        const ch = Math.cos(a.h), sh = Math.sin(a.h);
        for (const b of blocks) { const dx = b.x - a.x, dz = b.z - a.z; if (Math.abs(dx) + Math.abs(dz) > 50 || Math.abs(b.y - a.y) > 3) continue; const f = ch * dx + sh * dz, r = -sh * dx + ch * dz; if (f > 0 && f < 36 && Math.abs(r) < b.r + 0.75) { const g = f - b.r - a.len / 2 - 0.6; if (g < gap) { gap = g; lv = Math.max(0, b.v); } } }
      }
      // signals and turning speed
      if (!n.cn && n.next) {
        const sig = city.signal(node, e.id, this.time), can = (n.v * n.v) / 7;
        if ((sig === 2 || (sig === 1 && rem > can)) && rem > -0.5 && rem < 70) { const g = rem - a.len / 2 + 0.6; if (g < gap && g > -1.5) { gap = Math.max(0.1, g); lv = 0; } }
        const q = city.edges[n.next.e];
        if (rem < 60 && (e.kind !== 'freeway' || q.kind !== 'freeway')) {
          const turn = Math.abs(angDiff(city.pose(q, n.next.dir > 0 ? 4 : q.len - 4, n.next.dir, 0).h, city.pose(e, n.dir > 0 ? e.len - 4 : 4, n.dir, 0).h));
          if (turn > 0.5) v0 = Math.min(v0, Math.sqrt(49 + 2 * 2.6 * Math.max(0, rem)));
          else if (q.speed < e.speed) v0 = Math.min(v0, Math.sqrt(q.speed * q.speed + 2 * 2.4 * Math.max(0, rem)));
          if (turn > 0.6 && node.signal && n.nlane === 0 && rem < 8 && rem > -1 && angDiff(city.pose(q, n.next.dir > 0 ? 4 : q.len - 4, n.next.dir, 0).h, a.h) < 0 && n.wait < 12) { // left turn: give way
            for (const o of node.edges) { if (o === e.id || node.axis[o] !== node.axis[e.id]) continue; const oe = city.edges[o], od: 1 | -1 = oe.b === node.id ? 1 : -1; for (let l = 0; l < city.lanes(oe, od); l++) for (const c of this.lanes.get(lk(o, od, l)) || []) { const r2 = oe.len - (od > 0 ? oe.rb : oe.ra) - this.prog(c.nav, oe); if (!c.nav.cn && r2 > -2 && r2 < 26 && c.nav.v > 3) { gap = Math.min(gap, Math.max(0.2, rem)); lv = 0; } } }
          }
        }
      }
      if (n.cn && Math.abs(n.cn.turn) > 0.5) v0 = Math.min(v0, 7.5);
      if (n.stopS !== null && n.pi >= n.path.length - 1 && !n.cn) { const d = (n.stopS - n.s) * n.dir; if (d < 0.7 && n.v < 2.5) { n.arrived = true; n.v = 0; continue; } if (d < 45) { v0 = Math.min(v0, Math.sqrt(0.6 + 2 * 1.9 * Math.max(0, d))); } }
      // intelligent driver model
      const s0 = 2.2 + Math.max(0, n.v * 1.15 + (n.v * (n.v - lv)) / (2 * Math.sqrt(a.accel * 3))); let acc = a.accel * (1 - Math.pow(n.v / Math.max(0.5, v0), 4) - (gap < 200 ? Math.pow(s0 / Math.max(0.4, gap), 2) : 0));
      acc = clamp(acc, -9, a.accel); a.brake = acc < -0.8 || n.v < 0.3; n.v = Math.max(0, n.v + acc * dt); if (gap < 0.3) n.v = 0;
      // stuck handling and overtaking
      if (n.v < 0.4) n.wait += dt; else n.wait = Math.max(0, n.wait - dt * 3);
      n.ghost = Math.max(0, n.ghost - dt); if (a.truck && n.wait > 25) { n.ghost = 4; n.wait = 0; }
      const L = city.lanes(e, n.dir);
      if (L > 1 && !n.cn && rem > (e.kind === 'freeway' ? 60 : 38) && gap < 16 && lv < v0 * 0.55 && this.rng.chance(dt * 1.2)) { const nl = n.lane + (n.lane === 0 ? 1 : n.lane === L - 1 ? -1 : this.rng.chance(0.5) ? 1 : -1), l = this.lanes.get(lk(n.edge, n.dir, nl)); if (!l || !l.some(o => Math.abs(this.prog(o.nav, e) - pr) < 11)) n.lane = nl; }
      this.advance(a, n.v * dt); this.settle(a, dt);
    }
  }
  private advance(a: Agent, d: number) {
    const n = a.nav, city = this.city;
    for (let guard = 0; d > 0 && guard < 4; guard++) {
      if (n.cn) { const r = n.cn.len - n.cn.t; if (d < r) { n.cn.t += d; return; } d -= r; const q = n.next!; n.edge = q.e; n.dir = q.dir; n.s = n.cn.s1; n.lat = n.cn.lat1; n.lane = n.nlane; n.cn = null; n.next = null; if (n.path.length) n.pi++; continue; }
      const e = city.edges[n.edge], end = n.dir > 0 ? e.len - e.rb : e.ra, r = (end - n.s) * n.dir;
      if (d < r) { n.s += d * n.dir; return; }
      if (!n.next) { this.choose(a, e); if (!n.next) { if (a.truck) { n.v = 0; n.arrived = true; } else { n.dir = -n.dir as 1 | -1; n.v = 0; } return; } }
      n.s = end; d -= Math.max(0, r); const q = city.edges[n.next.e], s1 = n.next.dir > 0 ? q.ra : q.len - q.rb, lat1 = city.laneOffset(q, n.nlane), p = city.pose(e, end, n.dir, n.lat), w = city.pose(q, s1, n.next.dir, lat1), t = angDiff(w.h, p.h);
      // control point where the two headings meet
      const den = Math.cos(p.h) * Math.sin(w.h) - Math.sin(p.h) * Math.cos(w.h), D = hyp(w.x - p.x, w.z - p.z); let cx = (p.x + w.x) / 2, cz = (p.z + w.z) / 2;
      if (Math.abs(den) > 0.2) { const u = ((w.x - p.x) * Math.sin(w.h) - (w.z - p.z) * Math.cos(w.h)) / den; if (u > 0 && u < D * 1.5) { cx = p.x + Math.cos(p.h) * u; cz = p.z + Math.sin(p.h) * u; } }
      if (D < 0.6) { n.edge = n.next.e; n.dir = n.next.dir; n.s = s1; n.lane = n.nlane; n.lat = lat1; n.next = null; if (n.path.length) n.pi++; continue; }
      n.cn = { x0: p.x, z0: p.z, y0: p.y, x1: w.x, z1: w.z, y1: w.y, cx, cz, len: D * (1 + 0.1 * t * t / 2.4), t: 0, s1, lat1, turn: t };
    }
  }
  private settle(a: Agent, dt: number) {
    const n = a.nav, city = this.city; let p;
    if (n.cn) { const c = n.cn, t = clamp(c.t / c.len, 0, 1), q = 1 - t; const dx = 2 * q * (c.cx - c.x0) + 2 * t * (c.x1 - c.cx), dz = 2 * q * (c.cz - c.z0) + 2 * t * (c.z1 - c.cz); p = { x: q * q * c.x0 + 2 * q * t * c.cx + t * t * c.x1, z: q * q * c.z0 + 2 * q * t * c.cz + t * t * c.z1, y: c.y0 + (c.y1 - c.y0) * t, h: Math.atan2(dz, dx) }; }
    else {
      const e = city.edges[n.edge]; let want = city.laneOffset(e, n.lane);
      if (n.stopS !== null && n.pi >= n.path.length - 1 && Math.abs(n.stopS - n.s) < 26) want = n.stopLat;
      const o = n.lat; n.lat = approach(n.lat, want, dt * Math.min(3, 0.12 + n.v * 0.28)); p = city.pose(e, n.s, n.dir, n.lat); if (n.v > 1) p.h += Math.atan2((n.lat - o) / dt, n.v) * 0.8;
    }
    a.bx *= 1 - dt * 0.6; a.bz *= 1 - dt * 0.6; a.bh *= 1 - dt * 0.6;
    a.x = p.x + a.bx; a.y = p.y; a.z = p.z + a.bz; a.h = p.h + a.bh;
  }
  /** Send an agent somewhere. side is the curb (relative to a→b) it must stop at. */
  send(a: Agent, tEdge: number, tS: number, side: 1 | -1) {
    const n = a.nav, e = this.city.edges[tEdge], tdir: 1 | -1 = e.lanesB ? side : 1;
    if (n.cn && n.next) { const q = n.next; n.edge = q.e; n.dir = q.dir; n.s = n.cn.s1; n.lat = n.cn.lat1; n.lane = n.nlane; n.cn = null; n.next = null; }
    const r = this.city.route(n.edge, n.dir, n.s, tEdge, tS, tdir); if (!r) return false;
    n.path = r; n.pi = 0; n.stopS = tS; n.stopLat = e.hw - 1.6; n.arrived = false; n.next = null; n.wait = 0; n.lane = clamp(n.lane, 0, this.city.lanes(this.city.edges[n.edge], n.dir) - 1); return true;
  }
}
