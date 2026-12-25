/**
 * The city of Costa Brava: one deterministic map shared by server, offline play and renderer.
 * Roads are laid out on a grid, then bent by `warp` so nothing looks like graph paper.
 * x = east, z = south, y = up. Heading h points along (cos h, sin h) in (x, z).
 */
import { Rng, clamp, hyp, lerp, smooth, TAU } from './math';

export type RoadKind = 'arterial' | 'street' | 'freeway' | 'ramp' | 'mountain';
export interface RoadNode { id: number; x: number; y: number; z: number; edges: number[]; signal: boolean; r: number; axis: Record<number, number>; phase: number }
export interface RoadEdge {
  id: number; a: number; b: number; kind: RoadKind; name: string; hw: number; lanesF: number; lanesB: number; lw: number; speed: number;
  px: number[]; py: number[]; pz: number[]; cum: number[]; len: number; ra: number; rb: number; district: number;
  spots: { s: number; side: 1 | -1 }[];
}
export interface District { id: number; name: string; style: string; demand: number; traffic: number; value: number; blurb: string; color: string; jobs: Record<string, number>; cx: number; cz: number }
export type PoiKind = 'yard' | 'repair' | 'cardealer' | 'truckdealer' | 'police' | 'gas' | 'parking' | 'mall' | 'airport' | 'stadium' | 'construction' | 'apartments' | 'hotel' | 'pier' | 'summit' | 'cityyard' | 'scrap' | 'office' | 'fleet' | 'lot';
export interface Poi { id: number; kind: PoiKind; name: string; district: number; x: number; z: number; y: number; rot: number; w: number; d: number; edge: number; s: number; side: 1 | -1; zx: number; zz: number; starter?: number; price?: number }
export interface Building { x: number; z: number; y: number; rot: number; w: number; d: number; h: number; style: string; seed: number; poi?: number }
export interface Parked { x: number; z: number; y: number; h: number; seed: number }
export interface Box { x: number; z: number; c: number; s: number; hx: number; hz: number; y0: number; y1: number }

export const DISTRICTS: District[] = [
  ['Downtown', 'downtown', 1.5, 1.35, 2.2, 'Towers, garages, meters. Everyone parks badly here.', '#6ea8ff', { illegal: 3, police: 1.4, accident: 1.2, enforcement: 2.2, luxury: 1.3 }],
  ['Playa Dorada', 'beach', 1.15, 1.1, 1.7, 'Beachfront road, pier and permanently full parking.', '#ffd166', { illegal: 2.4, luxury: 1.5, battery: 1.2, offroad: 0.8 }],
  ['Palisade Heights', 'luxury', 0.7, 0.6, 2.0, 'Gated driveways and cars worth more than your company.', '#c39bff', { luxury: 4, battery: 1.4, repo: 1.6 }],
  ['Mercado Row', 'shops', 1.2, 1.15, 1.3, 'Strip malls, taquerias and double-parked delivery vans.', '#ff8c69', { illegal: 2, accident: 1.4, flat: 1.4, enforcement: 1.4 }],
  ['Arroyo Flats', 'homes', 1.0, 0.8, 0.9, 'Quiet streets with old cars that do not start.', '#8bd17c', { breakdown: 1.8, battery: 2.2, flat: 1.4, abandoned: 1.6, repo: 1.6 }],
  ['Fairmont Plaza', 'mall', 1.1, 1.2, 1.5, 'The mall, the stadium and an ocean of parking.', '#ff6fa3', { illegal: 2, battery: 2, breakdown: 1.2 }],
  ['The Terraces', 'apartments', 1.15, 0.95, 1.1, 'Apartment blocks with strict numbered parking.', '#5bd6c5', { enforcement: 2.6, illegal: 2, abandoned: 1.8, repo: 1.6 }],
  ['Ironworks', 'industrial', 0.95, 0.85, 0.7, 'Warehouses, freight and heavy recoveries.', '#b0a08a', { commercial: 3, overturned: 1.6, abandoned: 1.8, breakdown: 1.2 }],
  ['SkyHarbor', 'airport', 0.9, 1.0, 1.0, 'Airport long-term parking. Emphasis on long.', '#9fb4c7', { abandoned: 2.4, battery: 2, illegal: 1.8, commercial: 1.2 }],
  ['Auto Mile', 'automile', 0.95, 0.95, 1.0, 'Dealerships as far as the balloons can see.', '#f2c14e', { dealer: 4, luxury: 1.4, repo: 1.4 }],
  ['New Vista', 'construction', 0.8, 0.8, 0.8, 'Half built. Cranes, dirt and nails in every tire.', '#e88b3a', { flat: 3, commercial: 1.8, overturned: 1.6, offroad: 1.2 }],
  ['Canyon Ridge', 'mountain', 0.55, 0.4, 0.8, 'Switchbacks above the city. Bring a winch.', '#7f9a65', { offroad: 5, accident: 1.6, breakdown: 1.6 }],
].map((d, id) => ({ id, name: d[0], style: d[1], demand: d[2], traffic: d[3], value: d[4], blurb: d[5], color: d[6], jobs: d[7], cx: 0, cz: 0 }) as District);

const XS = [-760, -620, -470, -310, -150, 0, 150, 310, 470, 640, 800];
const ZS = [-420, -280, -140, 0, 150, 300, 450, 600];
const XN = ['Ocean Drive', 'Marlin Street', 'La Brisa Avenue', 'Juniper Street', 'Spence Street', 'Grand Central Avenue', 'Alder Street', 'Orange Grove Avenue', 'Pepper Street', 'Eastgate Boulevard', 'Foundry Road'];
const ZN = ['Foothill Boulevard', 'Sycamore Street', 'Mercado Boulevard', 'Olivera Street', 'Seventh Street', 'Imperia Boulevard', 'Cannery Street', 'Harbor Boulevard'];
const DIST_GRID = [ // rows of blocks, north to south
  [2, 2, 2, 3, 6, 6, 6, 5, 10, 10],
  [2, 2, 3, 3, 0, 0, 6, 5, 5, 5],
  [1, 1, 3, 3, 0, 0, 0, 5, 5, 10],
  [1, 1, 3, 0, 0, 0, 0, 6, 9, 9],
  [1, 1, 4, 4, 0, 0, 7, 6, 9, 9],
  [1, 4, 4, 4, 7, 7, 7, 8, 8, 9],
  [1, 4, 4, 4, 7, 7, 7, 8, 8, 8],
];
export const FWY_EW = 'Pacifica Freeway', FWY_NS = 'Santa Rosalia Freeway';
export const WORLD = { x0: -930, x1: 930, z0: -860, z1: 820, sea: -838 };

const dispX = (x: number, z: number) => 26 * Math.sin(z / 175 + 0.6) + 9 * Math.sin(x / 210);
const dispZ = (x: number, z: number) => 19 * Math.sin(x / 195) + 7 * Math.sin(z / 150);
export const warp = (x: number, z: number): [number, number] => [x + dispX(x, z), z + dispZ(x, z)];
export const unwarp = (x: number, z: number): [number, number] => {
  let u = x, v = z; for (let i = 0; i < 6; i++) { const nu = x - dispX(u, v), nv = z - dispZ(u, v); u = nu; v = nv; } return [u, v];
};
export function districtAt(x: number, z: number): number {
  const [u, v] = unwarp(x, z);
  if (v < ZS[0] - 14) return 11;
  let i = 0, j = 0; while (i < 9 && u > XS[i + 1]) i++; while (j < 6 && v > ZS[j + 1]) j++;
  return DIST_GRID[j][i];
}
/** Bare land height, before roads are cut into it. */
export function landHeight(x: number, z: number): number {
  const [u, v] = unwarp(x, z);
  let h = 0;
  const m = smooth(-455, -730, v);
  if (m > 0) h += m * (62 + 20 * Math.sin(u / 120) + 13 * Math.sin(u / 51 + v / 70) + 9 * Math.sin(v / 38 + u / 90)) * smooth(-900, -640, u + v * 0.12);
  h += smooth(-745, -1250, v) * (150 + 55 * Math.sin(u / 170 + 1) + 22 * Math.sin(u / 60)) * smooth(-950, -520, u);
  h += smooth(845, 1250, u) * (70 + 30 * Math.sin(v / 120)) * smooth(780, 500, v);
  if (u < -782) h -= smooth(-782, -870, u) * 5.2;
  return h;
}

export const KINDS: Record<RoadKind, { hw: number; f: number; b: number; lw: number; speed: number }> = {
  arterial: { hw: 9.8, f: 2, b: 2, lw: 3.5, speed: 17 },
  street: { hw: 6.8, f: 1, b: 1, lw: 3.6, speed: 12.5 },
  freeway: { hw: 7.6, f: 3, b: 0, lw: 3.6, speed: 29 },
  ramp: { hw: 3.7, f: 1, b: 0, lw: 3.8, speed: 15 },
  mountain: { hw: 6.2, f: 1, b: 1, lw: 3.5, speed: 13 },
};
const CELL = 40;
const key = (cx: number, cz: number) => (cx + 200) * 1000 + (cz + 200);

export class City {
  nodes: RoadNode[] = []; edges: RoadEdge[] = []; pois: Poi[] = []; buildings: Building[] = []; parked: Parked[] = [];
  trees: { x: number; z: number; y: number; k: 'palm' | 'tree' | 'pine'; s: number }[] = [];
  pillars: { x: number; z: number; h: number }[] = [];
  private segs = new Map<number, number[]>();
  private boxes = new Map<number, Box[]>();
  private rng = new Rng(88117);

  constructor() {
    this.roads(); this.index(); this.lots(); this.fill(); this.dress();
    for (const d of DISTRICTS) { let n = 0; d.cx = d.cz = 0; for (const e of this.edges) if (e.district === d.id && e.kind !== 'freeway') { const p = this.at(e, e.len / 2); d.cx += p.x; d.cz += p.z; n++; } d.cx /= n || 1; d.cz /= n || 1; }
  }

  // ---------------------------------------------------------------- roads
  private node(u: number, v: number, y = 0) { const [x, z] = warp(u, v); this.nodes.push({ id: this.nodes.length, x, y, z, edges: [], signal: false, r: 0, axis: {}, phase: 0 }); return this.nodes.length - 1; }
  /** pts are [u, v, y] control points in grid space, strictly between the end nodes. */
  private edge(a: number, b: number, kind: RoadKind, name: string, raw: [number, number, number][], curved = false) {
    const k = KINDS[kind]; const px: number[] = [], py: number[] = [], pz: number[] = [];
    let P = raw;
    if (curved) {
      const out: [number, number, number][] = [];
      for (let i = 0; i < raw.length - 1; i++) {
        const p0 = raw[Math.max(0, i - 1)], p1 = raw[i], p2 = raw[i + 1], p3 = raw[Math.min(raw.length - 1, i + 2)];
        const n = Math.max(2, Math.ceil(hyp(p2[0] - p1[0], p2[1] - p1[1]) / 9));
        for (let q = 0; q < n; q++) {
          const t = q / n, t2 = t * t, t3 = t2 * t;
          const f = (A: number, B: number, C: number, D: number) => 0.5 * (2 * B + (C - A) * t + (2 * A - 5 * B + 4 * C - D) * t2 + (3 * B - A - 3 * C + D) * t3);
          out.push([f(p0[0], p1[0], p2[0], p3[0]), f(p0[1], p1[1], p2[1], p3[1]), f(p0[2], p1[2], p2[2], p3[2])]);
        }
      }
      out.push(raw[raw.length - 1]); P = out;
    }
    for (let i = 0; i < P.length; i++) {
      if (i > 0 && !curved) {
        const q = P[i - 1], p = P[i], n = Math.ceil(hyp(p[0] - q[0], p[1] - q[1]) / 18);
        for (let j = 1; j < n; j++) { const t = j / n; const [x, z] = warp(lerp(q[0], p[0], t), lerp(q[1], p[1], t)); px.push(x); pz.push(z); py.push(lerp(q[2], p[2], t)); }
      }
      const [x, z] = warp(P[i][0], P[i][1]); px.push(x); pz.push(z); py.push(P[i][2]);
    }
    const cum = [0]; for (let i = 1; i < px.length; i++) cum.push(cum[i - 1] + hyp(px[i] - px[i - 1], pz[i] - pz[i - 1]));
    if (kind === 'mountain') { // steady grade with a little of the hillside left in
      const e0 = this.nodes[a].y, e1 = this.nodes[b].y, L = cum[cum.length - 1];
      for (let i = 0; i < px.length; i++) { const t = cum[i] / L, line = lerp(e0, e1, a === this.nodes.length - 1 ? smooth(0, 1, t) * 0.4 + t * 0.6 : t); py[i] = line + Math.sin(t * Math.PI) * 2.2 * Math.sin(cum[i] / 55); }
    }
    const id = this.edges.length;
    this.edges.push({ id, a, b, kind, name, hw: k.hw, lanesF: k.f, lanesB: k.b, lw: k.lw, speed: k.speed, px, py, pz, cum, len: cum[cum.length - 1], ra: 0, rb: 0, district: 0, spots: [] });
    this.nodes[a].edges.push(id); this.nodes[b].edges.push(id);
    return id;
  }
  private roads() {
    const FZ = 75, FX = 230, H = 7, RO = 22, SP = 115;
    const diaX = [2, 5, 9], diaZ = [2, 5];
    const grid = ZS.map(z => XS.map(x => this.node(x, z)));
    const cut = new Set(['v8:1', 'v9:1', 'v9:6', 'v3:5']); // mega-blocks: mall, stadium, airport, park
    // ramp terminals on surface streets
    const termEW: Record<number, [number, number]> = {}, termNS: Record<number, [number, number]> = {};
    for (const i of diaX) termEW[i] = [this.node(XS[i], FZ - RO), this.node(XS[i], FZ + RO)];
    for (const j of diaZ) termNS[j] = [this.node(FX - RO, ZS[j]), this.node(FX + RO, ZS[j])];
    const wEnd = this.node(XS[0], FZ), eEnd = this.node(XS[10], FZ), nEnd = this.node(FX, ZS[0]), sEnd = this.node(FX, ZS[7]);
    const link = (ns: number[], kind: RoadKind, name: string, uv: [number, number][]) => { for (let i = 0; i < ns.length - 1; i++) this.edge(ns[i], ns[i + 1], kind, name, [[...uv[i], 0], [...uv[i + 1], 0]]); };
    for (let i = 0; i < XS.length; i++) for (let j = 0; j < ZS.length - 1; j++) {
      if (cut.has(`v${i}:${j}`)) continue;
      const kind: RoadKind = [0, 2, 5, 7, 9].includes(i) ? 'arterial' : 'street', x = XS[i];
      const A = grid[j][i], B = grid[j + 1][i];
      if (j === 3 && termEW[i]) link([A, ...termEW[i], B], kind, XN[i], [[x, ZS[j]], [x, FZ - RO], [x, FZ + RO], [x, ZS[j + 1]]]);
      else if (j === 3 && (i === 0 || i === 10)) link([A, i ? eEnd : wEnd, B], kind, XN[i], [[x, ZS[j]], [x, FZ], [x, ZS[j + 1]]]);
      else link([A, B], kind, XN[i], [[x, ZS[j]], [x, ZS[j + 1]]]);
    }
    for (let j = 0; j < ZS.length; j++) for (let i = 0; i < XS.length - 1; i++) {
      const kind: RoadKind = [0, 2, 5, 7].includes(j) ? 'arterial' : 'street', z = ZS[j];
      const A = grid[j][i], B = grid[j][i + 1];
      if (i === 6 && termNS[j]) link([A, ...termNS[j], B], kind, ZN[j], [[XS[i], z], [FX - RO, z], [FX + RO, z], [XS[i + 1], z]]);
      else if (i === 6 && (j === 0 || j === 7)) link([A, j ? sEnd : nEnd, B], kind, ZN[j], [[XS[i], z], [FX, z], [XS[i + 1], z]]);
      else link([A, B], kind, ZN[j], [[XS[i], z], [XS[i + 1], z]]);
    }
    // Freeways: four one-way carriageways with nodes where ramps and connectors join.
    type Stop = { p: number; n: number; y: number };
    const nsY = (v: number) => H + 7 * smooth(88, 30, Math.abs(v - FZ));
    const carriage = (name: string, dir: 1 | -1, axis: 'x' | 'z', stops: number[], start: number, end: number, sPos: number, ePos: number) => {
      const off = axis === 'x' ? 9 * dir : -9 * dir; // right-hand side of travel
      const base = axis === 'x' ? FZ : FX;
      const mk = (p: number, o: number, y: number): [number, number, number] => axis === 'x' ? [p, base + o, y] : [base + o, p, y];
      const yy = (p: number) => axis === 'x' ? H : nsY(p);
      const list: Stop[] = stops.map(p => ({ p, n: this.node(axis === 'x' ? p : base + off, axis === 'x' ? base + off : p, yy(p)), y: yy(p) }));
      const sg = Math.sign(ePos - sPos);
      const pts0: [number, number, number][] = [mk(sPos, 0, 0), mk(sPos + sg * 15, off * 0.75, 0.05), mk(sPos + sg * 30, off, 0.6), mk(sPos + sg * 100, off, H - 0.3), mk(sPos + sg * 112, off, H)];
      const last = list[list.length - 1];
      this.edge(start, list[0].n, 'freeway', name, [...pts0, mk(list[0].p, off, list[0].y)]);
      for (let i = 0; i < list.length - 1; i++) {
        const a = list[i], b = list[i + 1], pts: [number, number, number][] = [mk(a.p, off, a.y)];
        const n = Math.max(1, Math.round(Math.abs(b.p - a.p) / 14)); for (let q = 1; q < n; q++) { const p = lerp(a.p, b.p, q / n); pts.push(mk(p, off, yy(p))); }
        pts.push(mk(b.p, off, b.y)); this.edge(a.n, b.n, 'freeway', name, pts);
      }
      const pe = pts0.map((q, i) => mk(ePos - sg * [0, 15, 30, 100, 112][i], [0, off * 0.75, off, off, off][i], q[2])).reverse();
      this.edge(last.n, end, 'freeway', name, [mk(last.p, off, last.y), ...pe]);
      return Object.fromEntries(list.map(s => [s.p, s.n])) as Record<number, number>;
    };
    const ewStops = [...diaX.flatMap(i => [XS[i] - SP, XS[i] + SP]), 145, 315].sort((a, b) => a - b);
    const nsStops = [...diaZ.flatMap(j => [ZS[j] - SP, ZS[j] + SP]), -12, 162].sort((a, b) => a - b);
    const EB = carriage(FWY_EW + ' East', 1, 'x', ewStops, wEnd, eEnd, XS[0], XS[10]);
    const WB = carriage(FWY_EW + ' West', -1, 'x', [...ewStops].reverse(), eEnd, wEnd, XS[10], XS[0]);
    const SB = carriage(FWY_NS + ' South', 1, 'z', nsStops, nEnd, sEnd, ZS[0], ZS[7]);
    const NB = carriage(FWY_NS + ' North', -1, 'z', [...nsStops].reverse(), sEnd, nEnd, ZS[7], ZS[0]);
    // diamond ramps. t = signed distance from the cross street, o = offset from freeway centre
    const prof: [number, number, number][] = [[SP, 9, H], [96, 13.5, H], [80, 20, H - 0.7], [58, 23, H - 2.9], [34, 22.5, 1.9], [18, RO, 0.35], [0, RO, 0]];
    for (const i of diaX) {
      const X = XS[i], [N, S] = termEW[i];
      this.edge(EB[X - SP], S, 'ramp', `Exit ${XN[i]}`, prof.map(p => [X - p[0], FZ + p[1], p[2]]), true);
      this.edge(S, EB[X + SP], 'ramp', `${FWY_EW} East on-ramp`, prof.map(p => [X + p[0], FZ + p[1], p[2]] as [number, number, number]).reverse(), true);
      this.edge(WB[X + SP], N, 'ramp', `Exit ${XN[i]}`, prof.map(p => [X + p[0], FZ - p[1], p[2]]), true);
      this.edge(N, WB[X - SP], 'ramp', `${FWY_EW} West on-ramp`, prof.map(p => [X - p[0], FZ - p[1], p[2]] as [number, number, number]).reverse(), true);
    }
    for (const j of diaZ) {
      const Z = ZS[j], [W, E] = termNS[j];
      this.edge(SB[Z - SP], W, 'ramp', `Exit ${ZN[j]}`, prof.map(p => [FX - p[1], Z - p[0], p[2]]), true);
      this.edge(W, SB[Z + SP], 'ramp', `${FWY_NS} South on-ramp`, prof.map(p => [FX - p[1], Z + p[0], p[2]] as [number, number, number]).reverse(), true);
      this.edge(NB[Z + SP], E, 'ramp', `Exit ${ZN[j]}`, prof.map(p => [FX + p[1], Z + p[0], p[2]]), true);
      this.edge(E, NB[Z - SP], 'ramp', `${FWY_NS} North on-ramp`, prof.map(p => [FX + p[1], Z - p[0], p[2]] as [number, number, number]).reverse(), true);
    }
    const bend = (a: number, b: number, name: string, p0: number[], c: number[], p1: number[]) => {
      const pts: [number, number, number][] = []; for (let i = 0; i <= 12; i++) { const t = i / 12, q = 1 - t; pts.push([q * q * p0[0] + 2 * q * t * c[0] + t * t * p1[0], q * q * p0[1] + 2 * q * t * c[1] + t * t * p1[1], H]); }
      this.edge(a, b, 'ramp', name, pts);
    };
    bend(EB[145], SB[162], `${FWY_NS} South`, [145, 84], [221, 84], [221, 162]);
    bend(SB[-12], WB[145], `${FWY_EW} West`, [221, -12], [221, 66], [145, 66]);
    bend(WB[315], NB[-12], `${FWY_NS} North`, [315, 66], [239, 66], [239, -12]);
    bend(NB[162], EB[315], `${FWY_EW} East`, [239, 162], [239, 84], [315, 84]);
    // Canyon road
    const up: [number, number][] = [[-150, -420], [-172, -478], [-120, -530], [-196, -575], [-150, -632], [-60, -628], [-40, -690], [60, -735]];
    const dn: [number, number][] = [[60, -735], [160, -742], [215, -690], [160, -640], [225, -588], [330, -620], [390, -560], [430, -500], [470, -420]];
    const [sx, sz] = warp(60, -735); const top = this.node(60, -735, landHeight(sx, sz));
    this.edge(grid[0][4], top, 'mountain', 'Canyon Ridge Road', up.map(p => [p[0], p[1], 0]), true);
    this.edge(top, grid[0][8], 'mountain', 'Canyon Ridge Road', dn.map(p => [p[0], p[1], 0]), true);

    for (const n of this.nodes) {
      const surf = n.edges.map(i => this.edges[i]);
      const flat = surf.filter(e => e.kind === 'arterial' || e.kind === 'street');
      n.signal = flat.length >= 2 && surf.length >= 3;
      n.phase = (n.id * 7.3) % 36;
      if (flat.length >= 2) n.r = Math.max(...flat.map(e => e.hw)) + 3.5;
      let first: number | null = null;
      for (const e of surf) {
        const fromA = e.a === n.id, L = Math.min(e.len, 24), p = this.at(e, fromA ? L : e.len - L), ang = Math.atan2(p.z - n.z, p.x - n.x);
        if (first === null) first = ang; n.axis[e.id] = Math.abs(Math.cos(ang - first)) > 0.7 ? 0 : 1;
        if (fromA) e.ra = n.r; else e.rb = n.r;
      }
    }
    for (const e of this.edges) { const p = this.at(e, e.len / 2), h = p.h; e.district = districtAt(p.x - Math.sin(h) * 25, p.z + Math.cos(h) * 25); }
  }

  /** Point on an edge's centreline. h is the a→b heading. */
  at(e: RoadEdge, s: number) {
    s = clamp(s, 0, e.len); let lo = 0, hi = e.cum.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (e.cum[m] <= s) lo = m; else hi = m; }
    const t = (s - e.cum[lo]) / (e.cum[hi] - e.cum[lo] || 1), dx = e.px[hi] - e.px[lo], dz = e.pz[hi] - e.pz[lo];
    return { x: e.px[lo] + dx * t, y: lerp(e.py[lo], e.py[hi], t), z: e.pz[lo] + dz * t, h: Math.atan2(dz, dx), i: lo, t };
  }
  /** Same, with headings blended between segments so vehicles turn smoothly. dir -1 travels b→a, lat is metres right of travel. */
  pose(e: RoadEdge, s: number, dir: 1 | -1, lat: number) {
    const p = this.at(e, s), n = e.px.length;
    const hAt = (i: number) => { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1); return [e.px[b] - e.px[a], e.pz[b] - e.pz[a]]; };
    const u = hAt(p.i), v = hAt(p.i + 1), lu = hyp(u[0], u[1]), lv = hyp(v[0], v[1]);
    let hx = lerp(u[0] / lu, v[0] / lv, p.t), hz = lerp(u[1] / lu, v[1] / lv, p.t); const l = hyp(hx, hz); hx = hx / l * dir; hz = hz / l * dir;
    return { x: p.x - hz * lat, y: p.y, z: p.z + hx * lat, h: Math.atan2(hz, hx) };
  }
  laneOffset(e: RoadEdge, lane: number) { return e.lanesB === 0 ? (lane - (e.lanesF - 1) / 2) * e.lw : (lane + 0.5) * e.lw - (e.kind === 'arterial' ? 0 : 0.1); }
  lanes(e: RoadEdge, dir: 1 | -1) { return dir === 1 ? e.lanesF : e.lanesB; }

  private index() {
    for (const e of this.edges) for (let i = 0; i < e.px.length - 1; i++) {
      const pad = e.hw + (e.kind === 'mountain' ? 32 : 16);
      const x0 = Math.min(e.px[i], e.px[i + 1]) - pad, x1 = Math.max(e.px[i], e.px[i + 1]) + pad, z0 = Math.min(e.pz[i], e.pz[i + 1]) - pad, z1 = Math.max(e.pz[i], e.pz[i + 1]) + pad;
      for (let a = Math.floor(x0 / CELL); a <= Math.floor(x1 / CELL); a++) for (let b = Math.floor(z0 / CELL); b <= Math.floor(z1 / CELL); b++) { const k = key(a, b); let l = this.segs.get(k); if (!l) this.segs.set(k, l = []); l.push(e.id * 256 + i); }
    }
  }
  /** Road segments near a point: calls fn(edge, distance from centreline, road y, s). */
  near(x: number, z: number, fn: (e: RoadEdge, d: number, y: number, s: number, side: number) => void) {
    const l = this.segs.get(key(Math.floor(x / CELL), Math.floor(z / CELL))); if (!l) return;
    for (const k of l) {
      const e = this.edges[k >> 8], i = k & 255, ax = e.px[i], az = e.pz[i], dx = e.px[i + 1] - ax, dz = e.pz[i + 1] - az, L2 = dx * dx + dz * dz;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / L2, 0, 1), qx = x - ax - dx * t, qz = z - az - dz * t;
      fn(e, hyp(qx, qz), lerp(e.py[i], e.py[i + 1], t), lerp(e.cum[i], e.cum[i + 1], t), dx * qz - dz * qx >= 0 ? 1 : -1);
    }
  }
  /** Land height with road cuttings and shoulders blended in (no elevated decks). */
  terrain(x: number, z: number) {
    const base = landHeight(x, z); let best = 1e9, y = base, w = 0;
    if (base < 0.02 && z > -500 && x > -800) return base;
    this.near(x, z, (e, d, ry) => { if (e.kind === 'freeway' || e.kind === 'ramp') return; const q = d - e.hw - 1.5; if (q < best) { best = q; y = ry; w = 1 - smooth(0, e.kind === 'mountain' ? 28 : 13, q); } });
    return w > 0 ? lerp(base, y, w) : base;
  }
  /**
   * Drivable surface under a vehicle at height yRef. Decks count only when the vehicle is level with them,
   * so the same x,z can be a street below and a freeway above. `wall` marks the side of an embankment.
   */
  ground(x: number, z: number, yRef: number): { y: number; road: RoadEdge | null; wall: boolean } {
    let y = -1e9, road: RoadEdge | null = null, wall = false, dmin = 1e9;
    this.near(x, z, (e, d, ry) => {
      if (d > e.hw + 0.4) return;
      if (ry <= yRef + 1.5) { if (ry > y + 0.3 || (Math.abs(ry - y) <= 0.3 && d < dmin)) { y = Math.max(y, ry); road = e; dmin = d; } }
      else if (ry < yRef + 4.2) wall = true;
    });
    const t = this.terrain(x, z);
    if (t > y + 0.01 && t <= yRef + 3) { if (t > y + 0.3) road = null; y = t; }
    if (y < -1e8) y = t;
    return { y, road, wall: wall && !(road && Math.abs(y - yRef) < 1.2) };
  }
  nearestEdge(x: number, z: number, y = 0, filter?: (e: RoadEdge) => boolean) {
    let best: { e: RoadEdge; s: number; d: number; side: number; y: number } | null = null;
    const scan = (list: Iterable<RoadEdge>) => { for (const e of list) { if (filter && !filter(e)) continue; for (let i = 0; i < e.px.length - 1; i++) {
      const ax = e.px[i], az = e.pz[i], dx = e.px[i + 1] - ax, dz = e.pz[i + 1] - az, t = clamp(((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz), 0, 1);
      const qx = x - ax - dx * t, qz = z - az - dz * t, ey = lerp(e.py[i], e.py[i + 1], t), d = hyp(qx, qz) + Math.abs(ey - y) * 4;
      if (!best || d < best.d) best = { e, s: lerp(e.cum[i], e.cum[i + 1], t), d, side: dx * qz - dz * qx >= 0 ? 1 : -1, y: ey };
    } } };
    const ids = new Set<RoadEdge>(); this.near(x, z, e => { ids.add(e); }); if (ids.size) scan(ids); if (!best || (best as { d: number }).d > 30) scan(this.edges);
    return best! as { e: RoadEdge; s: number; d: number; side: number; y: number };
  }

  // ---------------------------------------------------------------- lots and buildings
  addBox(x: number, z: number, rot: number, w: number, d: number, y0: number, y1: number) {
    const b: Box = { x, z, c: Math.cos(rot), s: Math.sin(rot), hx: w / 2, hz: d / 2, y0, y1 }, r = hyp(w, d) / 2;
    for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) for (let q = Math.floor((z - r) / CELL); q <= Math.floor((z + r) / CELL); q++) { const k = key(a, q); let l = this.boxes.get(k); if (!l) this.boxes.set(k, l = []); l.push(b); }
  }
  boxesNear(x: number, z: number): Box[] { return this.boxes.get(key(Math.floor(x / CELL), Math.floor(z / CELL))) || []; }
  private taken = new Map<number, { x: number; z: number; c: number; s: number; hx: number; hz: number }[]>();
  private free(x: number, z: number, rot: number, w: number, d: number, gap: number) {
    const c = Math.cos(rot), s = Math.sin(rot), hx = w / 2, hz = d / 2;
    const n = Math.max(2, Math.ceil(w / 9)), m = Math.max(2, Math.ceil(d / 9));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= m; j++) {
      const u = (i / n - 0.5) * w, v = (j / m - 0.5) * d, px = x + c * u - s * v, pz = z + s * u + c * v; let ok = true;
      this.near(px, pz, (e, dist) => { if (dist < e.hw + (e.kind === 'freeway' || e.kind === 'ramp' ? 2.5 : 3.6)) ok = false; });
      if (!ok) return false;
    }
    const A = { x, z, c, s, hx: hx + gap, hz: hz + gap }, r = hyp(w, d) / 2 + gap;
    for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) for (let q = Math.floor((z - r) / CELL); q <= Math.floor((z + r) / CELL); q++)
      for (const B of this.taken.get(key(a, q)) || []) if (obb(A, B)) return false;
    return true;
  }
  private take(x: number, z: number, rot: number, w: number, d: number) {
    const o = { x, z, c: Math.cos(rot), s: Math.sin(rot), hx: w / 2, hz: d / 2 }, r = hyp(w, d) / 2;
    for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) for (let q = Math.floor((z - r) / CELL); q <= Math.floor((z + r) / CELL); q++) { const k = key(a, q); let l = this.taken.get(k); if (!l) this.taken.set(k, l = []); l.push(o); }
  }
  /** Building local axes: +u runs along the road, -v faces the road. */
  private build(x: number, z: number, rot: number, w: number, d: number, h: number, style: string, poi?: number) {
    const y = this.terrain(x, z); this.buildings.push({ x, z, y, rot, w, d, h, style, seed: Math.floor(this.rng.next() * 1e6), poi });
    if (h > 1.2 && style !== 'canopy') this.addBox(x, z, rot, w, d, y - 5, y + h);
  }
  private lot(kind: PoiKind, name: string, district: number, w: number, d: number, extra: Partial<Poi> = {}, edgeOk?: (e: RoadEdge) => boolean): Poi {
    const cand = this.edges.filter(e => (e.kind === 'arterial' || e.kind === 'street' || (district === 11 && e.kind === 'mountain')) && (!edgeOk || edgeOk(e)));
    for (let tries = 0; tries < 6000; tries++) {
      const e = this.rng.pick(cand), side: 1 | -1 = this.rng.chance(0.5) ? 1 : -1, m = Math.max(e.ra, e.rb, 14) + w / 2; if (e.len < m * 2 + 1) { if (tries < 3000 || e.len < w + 24) continue; }
      const s = this.rng.range(Math.min(m, e.len / 2), Math.max(e.len - m, e.len / 2)), off = e.hw + 4 + d / 2, p = this.pose(e, s, side, off);
      if (districtAt(p.x, p.z) !== district || !this.free(p.x, p.z, p.h, w - 1, d - 1, 1.5)) continue;
      const v = this.pose(e, s, side, e.hw + 4 + Math.min(d * 0.32, 11));
      const poi: Poi = { id: this.pois.length, kind, name, district, x: p.x, z: p.z, y: this.terrain(p.x, p.z), rot: p.h, w, d, edge: e.id, s, side, zx: v.x, zz: v.z, ...extra };
      this.pois.push(poi); this.take(p.x, p.z, p.h, w, d); return poi;
    }
    throw new Error(`No room for ${name} in district ${district}`);
  }
  private inLot(p: Poi, u: number, v: number, w: number, d: number, h: number, style: string) {
    // v: distance from the road-side front edge of the lot to the building centre
    const c = Math.cos(p.rot), s = Math.sin(p.rot), q = v - p.d / 2;
    this.build(p.x + c * u - s * q, p.z + s * u + c * q, p.rot, w, d, h, style, p.id);
  }
  private lots() {
    const L = this.lot.bind(this);
    const mall = L('mall', 'Fairmont Plaza Mall', 5, 118, 92); this.inLot(mall, 0, 66, 104, 44, 15, 'mall');
    const st = L('stadium', 'Mana Field', 5, 112, 104); this.inLot(st, 0, 62, 92, 76, 24, 'stadium');
    const air = L('airport', 'SkyHarbor Terminal', 8, 112, 62); this.inLot(air, 0, 44, 104, 24, 15, 'terminal');
    const pier = L('pier', 'Dorada Pier', 1, 46, 26, {}, e => e.name === 'Ocean Drive'); this.inLot(pier, 12, 19, 16, 10, 5, 'shop');
    const tops = this.edges.filter(e => e.kind === 'mountain');
    { const e = tops[1], s = 30, side = 1 as const, p = this.pose(e, s, side, e.hw + 14), v = this.pose(e, s, side, e.hw + 2);
      this.pois.push({ id: this.pois.length, kind: 'summit', name: 'Ridge Dome Observatory', district: 11, x: p.x, z: p.z, y: this.terrain(p.x, p.z), rot: p.h, w: 26, d: 20, edge: e.id, s, side, zx: v.x, zz: v.z }); }
    for (const [n, d] of [['Central Police Station', 0], ['Beach Patrol Station', 1], ['Eastside Police Station', 9]] as const) { const p = L('police', n, d, 44, 40); this.inLot(p, 0, 29, 36, 16, 11, 'civic'); }
    for (const [n, d] of [['Gus & Sons Auto Repair', 3], ['Wrench & Prayer Garage', 4], ['Downtown Motorworks', 0], ['Beachside Auto Clinic', 1], ['Ironworks Truck & Diesel', 7], ['Terrace Auto Care', 6], ['Mile One Service Center', 9]] as const) { const p = L('repair', n, d, 38, 34); this.inLot(p, 0, 25, 32, 15, 6.5, 'garage'); }
    for (const [n, d] of [['Sunny Sal’s Pre-Owned', 9], ['Eastgate Imports', 9], ['Palisade Exotics', 2]] as const) { const p = L('cardealer', n, d, 58, 42); this.inLot(p, 0, 32, 40, 16, 8, 'showroom'); }
    { const p = L('truckdealer', 'Big Rig Rhonda’s Truck Center', 7, 62, 46); this.inLot(p, 0, 35, 44, 18, 9, 'showroom'); }
    { const p = L('cityyard', 'Municipal Impound Lot', 7, 60, 44); this.inLot(p, 19, 35, 16, 10, 5, 'office'); }
    { const p = L('scrap', 'Last Chance Salvage', 10, 48, 40); this.inLot(p, 12, 30, 16, 12, 7, 'warehouse'); }
    for (const [n, d] of [['Dorada Fuel', 1], ['Mercado Gas', 3], ['Pump & Pray', 7], ['Eastgate Fuel Stop', 9], ['Grand Avenue Gas', 0], ['Foothill Fuel', 6], ['Flats Gas & Snacks', 4]] as const) { const p = L('gas', n, d, 34, 30); this.inLot(p, 0, 24, 18, 8, 4.4, 'shop'); this.inLot(p, 0, 9, 18, 8, 5.4, 'canopy'); }
    for (const [n, d] of [['Fifth & Spence Garage', 0], ['Skyline Parking Tower', 0], ['Plaza Parking Structure', 5]] as const) { const p = L('parking', n, d, 46, 48); this.inLot(p, 0, 29, 44, 34, 18, 'parking'); }
    for (const [n, d] of [['Terrace View Apartments', 6], ['Casa Buena Apartments', 6], ['Arroyo Arms', 4]] as const) { const p = L('apartments', n, d, 48, 40); this.inLot(p, 0, 28, 42, 18, 16, 'apartment'); }
    { const p = L('hotel', 'Hotel Dorada', 1, 40, 38); this.inLot(p, 0, 26, 34, 18, 34, 'hotel'); }
    for (const [n, d] of [['New Vista Phase One', 10], ['New Vista Phase Two', 10]] as const) { const p = L('construction', n, d, 50, 46); this.inLot(p, 6, 30, 28, 22, 22, 'frame'); }
    { const p = L('office', 'Costa Brava City Hall', 0, 48, 44); this.inLot(p, 0, 31, 40, 20, 26, 'civic'); }
    { const p = L('fleet', 'QuikDash Delivery Depot', 7, 58, 44); this.inLot(p, 0, 34, 50, 18, 9, 'warehouse'); }
    // Company starter yards, then commercial lots for sale
    ([[4, 'Arroyo Flats Yard'], [3, 'Mercado Row Yard'], [7, 'Ironworks Yard'], [6, 'Terraces Yard'], [1, 'Playa Dorada Yard'], [9, 'Auto Mile Yard'], [5, 'Fairmont Yard'], [8, 'SkyHarbor Yard']] as const).forEach(([d, n], i) => {
      const p = L('yard', n, d, 46, 40, { starter: i }); this.inLot(p, -14, 33, 14, 9, 5, 'office'); this.inLot(p, 10, 33, 20, 11, 6.5, 'garage');
    });
    for (const d of [0, 0, 1, 2, 3, 3, 4, 4, 5, 6, 6, 7, 7, 7, 8, 8, 9, 10, 10]) {
      const p = L('lot', `${DISTRICTS[d].name} Lot`, d, 44, 38); p.price = Math.round(17000 * DISTRICTS[d].value * this.rng.range(0.85, 1.2) / 500) * 500; p.name = `${Math.floor(100 + this.rng.next() * 8800)} ${this.edges[p.edge].name}`;
    }
  }
  private fill() {
    const r = this.rng;
    const style = (d: number, depth: number): [string, number, number, number, number] | null => { // style, w, d, h, gap
      switch (DISTRICTS[d].style) {
        case 'downtown': { const t = r.next(); return t < 0.52 ? ['tower', r.range(24, 38), r.range(24, 34), r.range(48, 150) * (depth ? 1.1 : 1), 3] : t < 0.8 ? ['glass', r.range(24, 36), r.range(22, 32), r.range(36, 120), 3] : ['midrise', r.range(18, 30), r.range(16, 24), r.range(14, 30), 1]; }
        case 'beach': return r.chance(0.3) ? ['apartment', r.range(18, 28), r.range(14, 18), r.range(10, 19), 2] : r.chance(0.5) ? ['shop', r.range(12, 22), r.range(12, 16), r.range(5, 8), 0.5] : ['house', r.range(9, 13), r.range(10, 13), r.range(6, 9), 2];
        case 'luxury': return ['villa', r.range(18, 26), r.range(13, 18), r.range(6, 9), 9];
        case 'shops': return r.chance(0.22) ? ['midrise', r.range(16, 26), r.range(14, 20), r.range(12, 22), 1] : ['shop', r.range(12, 26), r.range(13, 19), r.range(5, 9), 0.4];
        case 'homes': return ['house', r.range(10, 14), r.range(9, 12), r.range(4.5, 7.5), 4];
        case 'mall': return ['shop', r.range(20, 36), r.range(16, 24), r.range(6, 10), 6];
        case 'apartments': return ['apartment', r.range(22, 36), r.range(14, 19), r.range(11, 26), 3];
        case 'industrial': return ['warehouse', r.range(26, 44), r.range(20, 32), r.range(7, 12), 4];
        case 'airport': return r.chance(0.5) ? ['warehouse', r.range(28, 44), r.range(18, 28), r.range(8, 13), 6] : ['hotel', r.range(24, 34), r.range(14, 18), r.range(18, 34), 8];
        case 'automile': return r.chance(0.5) ? ['showroom', r.range(24, 34), r.range(14, 18), r.range(6, 9), 8] : ['shop', r.range(16, 26), r.range(14, 18), r.range(5, 8), 3];
        case 'construction': return r.chance(0.35) ? ['frame', r.range(18, 28), r.range(16, 22), r.range(12, 30), 8] : r.chance(0.5) ? ['warehouse', r.range(20, 30), r.range(14, 20), r.range(6, 9), 8] : null;
        default: return r.chance(0.25) ? ['villa', r.range(14, 20), r.range(10, 13), r.range(5, 8), 22] : null;
      }
    };
    for (const e of this.edges) {
      if (e.kind === 'freeway' || e.kind === 'ramp') continue;
      for (const side of [1, -1] as const) for (let s = e.ra + 6; s < e.len - e.rb - 6;) {
        const q0 = this.pose(e, s, side, e.hw + 14), t = style(districtAt(q0.x, q0.z), 0); if (!t) { s += 26; continue; }
        const [st, w, d, h, gap] = t, set = st === 'house' ? 7.5 : st === 'villa' ? 10 : st === 'warehouse' || st === 'showroom' ? 9 : st === 'shop' && DISTRICTS[districtAt(q0.x, q0.z)].style !== 'beach' ? 4.3 : 4.2;
        const p = this.pose(e, s + w / 2, side, e.hw + set + d / 2);
        if (p.x < WORLD.sea + 66 || e.kind === 'mountain' && Math.abs(this.terrain(p.x, p.z) - p.y) > 2) { s += 12; continue; }
        if (this.free(p.x, p.z, p.h, w, d, gap / 2)) { this.take(p.x, p.z, p.h, w, d); this.build(p.x, p.z, p.h, w, d, h, st); s += w + gap; } else s += 7;
      }
    }
    for (let u = -745; u < 790; u += 25) for (let v = -410; v < 590; v += 25) { // block interiors
      const [x, z] = warp(u + r.range(-7, 7), v + r.range(-7, 7)), d = districtAt(x, z); if (d === 11 || r.chance(0.12)) continue;
      const t = style(d, 1); if (!t) continue; const [st, w, dd, h, gap] = t, rot = this.nearestEdge(x, z).e, near = this.at(rot, rot.len / 2).h + (r.chance(0.5) ? Math.PI : 0);
      if (this.free(x, z, near, w, dd, gap / 2 + 1)) { this.take(x, z, near, w, dd); this.build(x, z, near, w, dd, h, st); }
    }
  }
  /** Curb-side job spots, parked cars, trees and freeway pillars. */
  private dress() {
    const r = this.rng;
    for (const e of this.edges) {
      if (e.kind === 'ramp') continue;
      const sides: (1 | -1)[] = e.kind === 'freeway' ? [1] : [1, -1], lots = this.pois.filter(p => p.edge === e.id);
      for (const side of sides) {
        const a = e.ra + 10, b = e.len - e.rb - 22; if (b < a) { if (e.kind !== 'freeway' && e.len - e.ra - e.rb > 34) e.spots.push({ s: e.len / 2, side }); }
        else for (let s = a + r.range(0, 14); s < b; s += r.range(38, 62)) {
          if (e.kind === 'freeway') { const y = this.at(e, s).y; if (y < 0.4 && this.at(e, s + 14).y < 0.4) continue; }
          if (!lots.some(p => p.side === side && Math.abs(p.s - s) < p.w / 2 + 6)) e.spots.push({ s, side });
        }
        if (e.kind !== 'street' && e.kind !== 'arterial') continue;
        const dst = DISTRICTS[districtAt(this.pose(e, e.len / 2, side, 25).x, this.pose(e, e.len / 2, side, 25).z)], dens = ({ downtown: 0.62, beach: 0.7, homes: 0.42, apartments: 0.66, shops: 0.55, luxury: 0.14 } as Record<string, number>)[dst.style] ?? 0.24;
        for (let s = e.ra + 6; s < e.len - e.rb - 6; s += 6.6) {
          const trav = side === 1 ? 1 : -1;
          if (!r.chance(dens) || e.spots.some(q => q.side === side && (s - q.s) * trav > -8 && (s - q.s) * trav < 21) || lots.some(p => p.side === side && Math.abs(p.s - s) < p.w / 2 + 3)) continue;
          const p = this.pose(e, s, side, e.hw - 1.25); this.parked.push({ x: p.x, z: p.z, y: p.y, h: p.h, seed: Math.floor(r.next() * 1e6) }); this.addBox(p.x, p.z, p.h, 4.5, 1.9, p.y - 1, p.y + 1.5);
        }
        const palm = ['downtown', 'beach', 'shops', 'airport', 'automile', 'mall'].includes(dst.style) || e.kind === 'arterial';
        for (let s = e.ra + 5; s < e.len - e.rb - 4; s += palm ? 23 : 17) {
          if (dst.style === 'industrial' && r.chance(0.7) || lots.some(p => p.side === side && Math.abs(p.s - s) < p.w / 2)) continue;
          const p = this.pose(e, s, side, e.hw + 1.5); this.tree(p.x, p.z, p.y, palm ? 'palm' : 'tree', r.range(0.85, 1.25));
        }
      }
      if (e.kind === 'freeway') for (let s = 20; s < e.len; s += 30) { const p = this.at(e, s); if (p.y < 4.5) continue; let ok = true; this.near(p.x, p.z, (o, d, y) => { if (o !== e && y < p.y - 3 && d < o.hw + 1.6) ok = false; }); if (ok) { this.pillars.push({ x: p.x, z: p.z, h: p.y }); this.addBox(p.x, p.z, 0, 1.8, 1.8, -1, p.y - 1.5); } }
    }
    for (let i = 0; i < 1500; i++) { // yards, parks, hillsides, beach
      const [x, z] = warp(r.range(-770, 880), r.range(-900, 640)), d = districtAt(x, z), st = DISTRICTS[d].style;
      if (['downtown', 'industrial', 'airport', 'automile', 'construction', 'shops'].includes(st) && r.chance(0.85)) continue;
      let bad = false; this.near(x, z, (e, q) => { if (q < e.hw + (d === 11 ? 5 : 3)) bad = true; }); if (bad || !this.free(x, z, 0, 3, 3, 0.6)) continue;
      this.tree(x, z, this.terrain(x, z), d === 11 ? (r.chance(0.7) ? 'pine' : 'tree') : r.chance(0.3) ? 'palm' : 'tree', r.range(0.8, 1.5));
    }
    this.taken.clear();
  }
  private tree(x: number, z: number, y: number, k: 'palm' | 'tree' | 'pine', s: number) { this.trees.push({ x, z, y, k, s }); this.addBox(x, z, 0, 0.4, 0.4, y - 1, y + 4); }

  // ---------------------------------------------------------------- signals and routing
  /** 0 green, 1 yellow, 2 red for traffic arriving at a node along an edge. */
  signal(n: RoadNode, edge: number, t: number): 0 | 1 | 2 {
    if (!n.signal) return 0; const c = (t + n.phase) % 36, g = n.axis[edge] === 0 ? c : (c + 18) % 36; return g < 13.5 ? 0 : g < 16.5 ? 1 : 2;
  }
  private routeCost = (e: RoadEdge) => e.len / e.speed + (e.kind === 'street' || e.kind === 'arterial' ? 5 : 0);
  /**
   * Quickest legal route as directed edges, starting with the one the vehicle is on. No U-turns.
   * tdir 0 means either direction is fine.
   */
  route(edge: number, dir: 1 | -1, s: number, tEdge: number, tS: number, tdir: 1 | -1 | 0): { e: number; dir: 1 | -1 }[] | null {
    if (edge === tEdge && (tdir === 0 || tdir === dir) && (tS - s) * dir >= -1) return [{ e: edge, dir }];
    const id = (e: number, d: number) => e * 2 + (d > 0 ? 0 : 1), N = this.edges.length * 2, cost = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    const heap: [number, number][] = [];
    const push = (c: number, k: number) => { heap.push([c, k]); let i = heap.length - 1; while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const t = heap[0], l = heap.pop()!; if (heap.length) { heap[0] = l; let i = 0; for (;;) { let m = i; const a = 2 * i + 1, b = a + 1; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (b < heap.length && heap[b][0] < heap[m][0]) m = b; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
    const expand = (k: number, c: number) => {
      const e = this.edges[k >> 1], d = k & 1 ? -1 : 1, n = this.nodes[d > 0 ? e.b : e.a];
      for (const o of n.edges) { if (o === e.id) continue; const q = this.edges[o], od: 1 | -1 = q.a === n.id ? 1 : -1; if (!this.lanes(q, od)) continue; const kk = id(o, od), nc = c + this.routeCost(q); if (nc < cost[kk]) { cost[kk] = nc; prev[kk] = k; push(nc, kk); } }
    };
    const start = id(edge, dir); prev[start] = -2; expand(start, 0);
    let goal = -1;
    while (heap.length) { const [c, k] = pop(); if (done[k]) continue; done[k] = 1; if (k >> 1 === tEdge && (tdir === 0 || (k & 1 ? -1 : 1) === tdir)) { goal = k; break; } expand(k, c); }
    if (goal < 0) return null;
    const out: { e: number; dir: 1 | -1 }[] = []; let k = goal; let guard = 0;
    do { out.push({ e: k >> 1, dir: k & 1 ? -1 : 1 }); k = prev[k]; } while (k >= 0 && k !== start && guard++ < 999);
    out.push({ e: edge, dir }); return out.reverse();
  }
  routeLength(r: { e: number; dir: 1 | -1 }[], s: number, tS: number) { if (r.length === 1) return Math.abs(tS - s); let L = 0; r.forEach((q, i) => { const e = this.edges[q.e]; L += i === 0 ? (q.dir > 0 ? e.len - s : s) : i === r.length - 1 ? (q.dir > 0 ? tS : e.len - tS) : e.len; }); return L; }
}

function obb(A: { x: number; z: number; c: number; s: number; hx: number; hz: number }, B: typeof A) {
  const dx = B.x - A.x, dz = B.z - A.z;
  for (const [ax, az] of [[A.c, A.s], [-A.s, A.c], [B.c, B.s], [-B.s, B.c]]) {
    const ra = A.hx * Math.abs(A.c * ax + A.s * az) + A.hz * Math.abs(-A.s * ax + A.c * az), rb = B.hx * Math.abs(B.c * ax + B.s * az) + B.hz * Math.abs(-B.s * ax + B.c * az);
    if (Math.abs(dx * ax + dz * az) > ra + rb) return false;
  }
  return true;
}
let shared: City | null = null;
export const getCity = () => (shared ??= new City());
export { TAU };
