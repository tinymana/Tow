/**
 * Authoritative game simulation. The multiplayer server and offline play both run this exact class.
 * Clients can only send driving input and commands; every dollar, job and vehicle changes here.
 * `s` is plain JSON, so saving a game is JSON.stringify(sim.s).
 */
import { City, DISTRICTS, Poi, getCity } from './city';
import { Rng, clamp, hyp, angDiff, lerp, TAU } from './math';
import { Body, DT, Input, Load, NO_INPUT, Obstacle, Spec, newBody, stepBody, towPose } from './vehicle';
import { Agent, Block, Traffic, newNav } from './traffic';
import * as D from './data';
import type { Cat, Cap, JobType, PropKind, Role, TruckType } from './data';
import type { Cmd, Company, Config, Emp, Job, Listing, Look, Note, Op, Result, Step, Truck, Veh, World, YardRec } from './types';

export const MIN_PER_SEC = 1.5; // game minutes per real second: one day is 16 minutes
export const VERSION = 1;
const DAY = 1440, PAY = 1.8;
const money = (n: number) => (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US');
export const clockText = (c: number) => { const m = Math.floor(c % DAY), h = Math.floor(m / 60); return `${((h + 11) % 12) + 1}:${String(Math.floor(m % 60 / 5) * 5).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
export const cleanName = (s: unknown, n = 26) => String(s ?? '').replace(/[^\p{L}\p{N} '&.,!\-]/gu, '').replace(/\s+/g, ' ').trim().slice(0, n);

/** Truck numbers after upgrades, wear and faults. Shared with the client for prediction. */
export function specOf(t: { type: TruckType; up: Record<string, number>; issue: string | null }, wet: number, loaded: boolean): Spec {
  const b = D.TRUCKS[t.type].spec, u = t.up, e = u.engine || 0, g = u.trans || 0, s = u.susp || 0;
  return { ...b, power: b.power * (1 + e * 0.09) * (loaded ? 1 + g * 0.06 : 1) * (t.issue === 'transmission' ? 0.86 : 1), top: b.top * (1 + e * 0.03 + g * 0.04), grip: b.grip * (1 + s * 0.05) * (t.issue === 'tires' ? 0.88 : 1) * (u.tires ? 1 + wet * 0.17 : 1), brake: b.brake * (t.issue === 'brakes' ? 0.75 : 1), eff: b.eff * (t.issue === 'thirsty' ? 0.7 : 1), tank: b.tank * (1 + (u.tank || 0) * 0.35) };
}
export const ISSUES: Record<string, { name: string; cost: number }> = { transmission: { name: 'Slipping transmission', cost: 1400 }, brakes: { name: 'Worn brakes', cost: 700 }, tires: { name: 'Bald tires', cost: 600 }, thirsty: { name: 'Thirsty engine', cost: 900 }, hydraulics: { name: 'Leaky hydraulics', cost: 1000 } };
export const loadOf = (type: TruckType, model: number, veh: boolean): Load | null => veh ? { mass: D.CAR_MODELS[model].mass, len: D.CAR_MODELS[model].len, bed: D.TRUCKS[type].load === 'bed' } : null;
export const capsOf = (t: { type: TruckType; up: Record<string, number> }): Cap[] => { const c = [...D.TRUCKS[t.type].caps]; if (t.up.kit && !c.includes('service')) c.push('service'); return c; };
export const GOALS: { title: string; text: string; reward: number; test: (s: Sim, c: Company) => boolean }[] = [
  { title: 'Keep the lights on', text: 'Finish 3 jobs', reward: 800, test: (_s, c) => c.done >= 3 },
  { title: 'Word gets around', text: 'Reach 35 reputation', reward: 1200, test: (_s, c) => c.rep >= 35 },
  { title: 'Not alone anymore', text: 'Hire your first driver', reward: 1500, test: (s, c) => s.s.emps.some(e => e.co === c.id && e.role === 'driver' && !e.owner) },
  { title: 'Two of them now', text: 'Own 2 trucks', reward: 2000, test: (s, c) => s.fleet(c).length >= 2 },
  { title: 'Signed and stamped', text: 'Win a service contract', reward: 3000, test: (s, c) => s.s.contracts.some(k => k.holder === c.id) },
  { title: 'Out of the red', text: 'Pay off your starting debt', reward: 3500, test: (_s, c) => !c.loans.some(l => l.label === 'Inherited debt') },
  { title: 'Room to grow', text: 'Buy a second property', reward: 5000, test: (s, c) => Object.values(s.s.props).filter(p => p.co === c.id).length >= 2 },
  { title: 'Heavy hitter', text: 'Own a heavy recovery truck or rotator', reward: 9000, test: (s, c) => s.fleet(c).some(t => t.type === 'heavy' || t.type === 'rotator') },
  { title: 'Commuter hero', text: 'Hold 3 contracts at once', reward: 15000, test: (s, c) => s.s.contracts.filter(k => k.holder === c.id).length >= 3 },
  { title: 'Regional empire', text: 'Reach the Regional Towing Corporation tier', reward: 40000, test: (_s, c) => c.tier >= 5 },
];

export class Sim {
  s: World; city: City; rng: Rng; traffic: Traffic; notes: Note[] = [];
  agents = new Map<number, Agent>(); inputs = new Map<number, { q: { seq: number; i: Input }[]; ack: number; credit: number }>();
  private vmap = new Map<number, Veh>(); private jmap = new Map<number, Job>(); private tmap = new Map<number, Truck>(); private specs = new Map<number, { k: string; s: Spec }>();
  density = 26;

  constructor(cfg?: Partial<Config>, load?: World) {
    this.city = getCity();
    if (load) { this.s = load; this.rng = new Rng(load.rng); }
    else {
      const c: Config = { mode: 'empire', days: 5, rivals: 7, seed: 1, ...cfg }; this.rng = new Rng(c.seed);
      this.s = { v: VERSION, t: 0, tick: 0, clock: 8 * 60, day: 1, cfg: c, rng: c.seed, nid: 1, cos: [], trucks: [], emps: [], jobs: [], vehs: [], contracts: [], stock: [], cands: [], event: null, nextEvent: 8 * 60 + 260, weather: { kind: 'clear', until: 8 * 60 + 400, wet: 0, rain: 0 }, shares: DISTRICTS.map(() => []), props: {}, over: false, news: [] };
      D.CONTRACTS.forEach((d, i) => this.s.contracts.push({ id: d.id, holder: -1, price: 1, ends: 0, done: 0, misses: 0, bids: {}, until: 0, nextJob: 0, opens: 8 * 60 + 90 + i * 170 + d.tier * 400, term: 0 }));
      this.restock(); this.recruit();
    }
    this.traffic = new Traffic(this.city, new Rng(this.rng.int(1, 1e9))); this.traffic.time = this.s.t;
    for (const v of this.s.vehs) this.vmap.set(v.id, v); for (const j of this.s.jobs) this.jmap.set(j.id, j); for (const t of this.s.trucks) { this.tmap.set(t.id, t); if (t.nav) this.agent(t); }
    if (!load) for (let i = 0; i < 7; i++) this.spawnJob();
  }
  private id() { return this.s.nid++; }
  veh(id: number | null) { return id === null ? undefined : this.vmap.get(id); }
  job(id: number | null) { return id === null ? undefined : this.jmap.get(id); }
  truck(id: number | null) { return id === null ? undefined : this.tmap.get(id); }
  co(id: number) { return this.s.cos[id]; }
  fleet(c: Company) { return this.s.trucks.filter(t => t.co === c.id); }
  staff(c: Company, r?: Role) { return this.s.emps.filter(e => e.co === c.id && (!r || e.role === r)); }
  note(co: number, n: Omit<Note, 'co'>) { if (co >= 0 && !this.co(co)?.human) return; this.notes.push({ co, ...n }); }
  news(text: string) { this.s.news.unshift({ t: this.s.clock, text }); this.s.news.length = Math.min(this.s.news.length, 14); }
  record(c: Company, text: string) { c.records.unshift({ t: this.s.clock, text }); c.records.length = Math.min(c.records.length, 30); }
  save(): string { this.s.rng = this.rng.s; return JSON.stringify(this.s); }
  static load(json: string) { const w = JSON.parse(json) as World; if (w.v !== VERSION) throw new Error('This save is from a different version'); for (const c of w.cos) if (c.human) c.online = false; return new Sim(undefined, w); }

  // ================================================================ money: the only place cash changes
  post(c: Company, cat: Cat, amt: number, memo: string) {
    amt = Math.round(amt); if (!Number.isFinite(amt) || amt === 0) return;
    c.cash += amt; let b = c.books[c.books.length - 1]; if (!b || b.day !== this.s.day) { c.books.push(b = { day: this.s.day, cats: {} }); if (c.books.length > 30) { const o = c.books.shift()!; for (const v of Object.values(o.cats)) c.start += v!; } }
    b.cats[cat] = (b.cats[cat] || 0) + amt; c.tx.unshift({ t: this.s.clock, cat, amt, memo }); c.tx.length = Math.min(c.tx.length, 40);
  }
  /** Books must always explain the balance exactly. */
  audit(c: Company) { return c.start + c.books.reduce((a, b) => a + Object.values(b.cats).reduce((x, v) => x + v!, 0), 0) - c.cash; }
  value(t: Truck) { return Math.round(t.price * (0.42 + 0.4 * t.cond / 100) * clamp(1 - t.miles / 900, 0.55, 1) * (t.issue ? 0.92 : 1) + Object.entries(t.up).reduce((a, [k, n]) => a + (D.UPGRADES.find(u => u.id === k)?.price || 0) * n * 0.45, 0)); }
  propValue(poi: number) { const p = this.s.props[poi]; return p ? Math.round(((this.city.pois[poi].price || 9000) + D.PROPS[p.kind].build * 0.6) * 0.8) : 0; }
  worth(c: Company) { let w = c.cash; for (const t of this.fleet(c)) w += this.value(t) - (t.loan?.left || 0); for (const l of c.loans) w -= l.left; for (const [k, p] of Object.entries(this.s.props)) if (p.co === c.id) w += this.propValue(+k); return Math.round(w); }

  // ================================================================ companies
  addCompany(look: Partial<Look>, human: boolean, rival?: (typeof D.RIVALS)[number]): Company {
    const id = this.s.cos.length, used = new Set(Object.keys(this.s.props).map(Number)), yard = this.city.pois.find(p => p.kind === 'yard' && !used.has(p.id));
    if (!yard) throw new Error('The city already has eight companies');
    const career = human && this.s.cfg.mode === 'career', free = this.s.cfg.mode === 'free', cash = free ? 100000 : career ? 2600 : human ? 6500 : 9500;
    const L: Look = { name: cleanName(look.name) || rival?.name || `Tow Co ${id + 1}`, color: /^#[0-9a-f]{6}$/i.test(look.color || '') ? look.color! : rival?.color || '#f2b417', accent: /^#[0-9a-f]{6}$/i.test(look.accent || '') ? look.accent! : rival?.accent || '#1b1f24', logo: D.LOGOS.includes(look.logo as never) ? look.logo! : rival?.logo || 'hook', decal: D.DECALS.includes(look.decal as never) ? look.decal! : 'slash' };
    const c: Company = { id, look: L, human, online: human, style: rival?.style || 'human', boss: rival?.boss || 'You', cash, start: cash, loans: career ? [{ id: this.id(), label: 'Inherited debt', left: 9000, daily: 450 }] : [], rep: career ? 18 : 25, sat: career ? 55 : 70, done: 0, missed: 0, tier: 0, best: 0, books: [{ day: this.s.day, cats: {} }], tx: [], yards: [{ poi: yard.id, lv: 0, sec: 0 }], recs: [], pricing: 1, auto: { on: true, minPay: 0, maxKm: 3, contractsFirst: true }, ptruck: -1, worth: 0, hist: [], chapter: 0, think: 5 + id * 3, autoT: 0, bankrupt: 0, records: [], red: 0, score: 0, share: 0, hq: yard.id, streak: 0 };
    this.s.cos.push(c); this.s.props[yard.id] = { co: id, kind: 'yard' }; for (const d of this.s.shares) d[id] = 0; this.s.shares[yard.district][id] = 2;
    const t = this.addTruck(c, 'wheel', career ? 52 : 78, career ? 240 : 140, null); t.price = 16000; t.name = human ? 'Old Faithful' : 'Unit 1'; c.ptruck = human ? t.id : -1;
    if (!human) { const e = this.person('driver'); Object.assign(e, { co: id, name: rival?.boss || e.name, owner: true, salary: 0, drive: 76, recover: 74, reliab: 85, morale: 90, truck: t.id, shift: 'all' }); this.s.emps.push(e); }
    c.worth = this.worth(c); this.rank(); return c;
  }
  addTruck(c: Company, type: TruckType, cond: number, miles: number, issue: string | null): Truck {
    const home = c.yards[0].poi, n = this.fleet(c).filter(t => t.home === home).length, p = this.slot(this.city.pois[home], n, true), def = D.TRUCKS[type];
    const t: Truck = { id: this.id(), co: c.id, type, name: `Unit ${this.fleet(c).length + 1}`, body: newBody(p.x, p.y, p.z, p.h, def.spec.tank * 0.8), nav: null, home, slot: n, cond, miles, issue, known: !issue, up: {}, paint: c.look.color, accent: c.look.accent, decal: c.look.decal, loan: null, task: null, job: null, veh: null, th: 0, op: null, assist: null, lights: false, horn: 0, actPrev: false, hitCd: 0, hustle: 0, combo: 0, comboT: 0, q: 0, price: def.price };
    this.s.trucks.push(t); this.tmap.set(t.id, t); return t;
  }
  /** Parking spot inside a lot. Trucks line the road side, stored cars fill rows behind. */
  slot(p: Poi, i: number, truck: boolean) {
    const u = truck ? -17 + (i % 6) * 6.6 : -p.w / 2 + 4 + (i % 9) * ((p.w - 8) / 8), v = truck ? 7 + Math.floor(i / 6) * 0.8 : 17 + Math.floor(i / 9) * 5.6 % 16, c = Math.cos(p.rot), s = Math.sin(p.rot), q = v - p.d / 2;
    const x = p.x + c * u - s * q, z = p.z + s * u + c * q; return { x, z, y: this.city.terrain(x, z), h: p.rot - Math.PI / 2 };
  }
  spec(t: Truck) { const k = `${t.type}${JSON.stringify(t.up)}${t.issue}${this.s.weather.wet > 0.4}${t.veh !== null}`; let c = this.specs.get(t.id); if (!c || c.k !== k) this.specs.set(t.id, c = { k, s: specOf(t, this.s.weather.wet > 0.4 ? 1 : 0, t.veh !== null) }); return c.s; }
  private agent(t: Truck): Agent {
    let a = this.agents.get(t.id); if (!a) { a = { id: 1e6 + t.id, x: t.body.x, y: t.body.y, z: t.body.z, h: t.body.h, len: D.TRUCKS[t.type].spec.len, nav: t.nav!, pace: 1, accel: 1.8, brake: false, truck: true, model: 0, color: 0, stun: 0, bx: 0, bz: 0, bh: 0 }; this.agents.set(t.id, a); } a.nav = t.nav!; return a;
  }
  /** Put a truck onto the road network and route it to a curb. */
  private drive(t: Truck, edge: number, s: number, side: 1 | -1) {
    if (!t.nav) {
      const n = this.city.nearestEdge(t.body.x, t.body.z, t.body.y), along = Math.cos(angDiff(t.body.h, this.city.at(n.e, n.s).h)) >= 0 ? 1 : -1, dir: 1 | -1 = n.e.lanesB === 0 ? 1 : n.d > n.e.hw ? (n.side as 1 | -1) : along;
      t.nav = newNav(n.e.id, dir, this.city.lanes(n.e, dir) - 1, clamp(n.s, n.e.ra, Math.max(n.e.ra, n.e.len - n.e.rb)), n.e.hw - 1.6); const a = this.agent(t), p = this.city.pose(n.e, t.nav.s, dir, t.nav.lat);
      a.bx = t.body.x - p.x; a.bz = t.body.z - p.z; a.bh = angDiff(t.body.h, p.h);
    }
    const a = this.agent(t), e = this.activeDriver(t); a.pace = 0.86 + (e ? e.drive : 50) / 330; a.accel = 1.4 + D.TRUCKS[t.type].spec.power * 0.14; return this.traffic.send(a, edge, s, side);
  }
  private park(t: Truck) { this.agents.delete(t.id); t.nav = null; t.task = null; t.body.vf = 0; }
  onShift(e: Emp) { const h = (this.s.clock % DAY) / 60, day = h >= 6 && h < 18; return e.shift === 'all' || (e.shift === 'day') === day; }
  activeDriver(t: Truck): Emp | undefined { let r: Emp | undefined; for (const e of this.s.emps) if (e.truck === t.id && e.role === 'driver' && e.co === t.co) { if (this.onShift(e)) return e; if (t.job !== null) r = e; } return r; }
  isPlayer(t: Truck) { const c = this.co(t.co); return c.human && c.ptruck === t.id && c.online; }

  // ================================================================ main step
  /** One 1/60 s step. */
  step() {
    const s = this.s; if (s.over) return; s.tick++; s.t += DT;
    for (const c of s.cos) if (c.human && c.ptruck >= 0) { const t = this.truck(c.ptruck); if (t && c.online) this.stepPlayer(c, t); }
    if (s.tick % 4 === 0) this.stepRoads(4 * DT);
    if (s.tick % 60 === 0) this.second();
  }
  pushInput(co: number, seq: number, i: Input) { let q = this.inputs.get(co); if (!q) this.inputs.set(co, q = { q: [], ack: 0, credit: 0 }); if (q.q.length < 90 && seq > q.ack) q.q.push({ seq, i }); }
  private stepPlayer(c: Company, t: Truck) {
    let q = this.inputs.get(c.id); if (!q) this.inputs.set(c.id, q = { q: [], ack: 0, credit: 0 });
    q.credit = Math.min(q.credit + 1.02, 20); // real time budget: nobody drives faster by sending more input
    let n = 0; while (q.q.length && q.credit >= 1 && n < 4) { const e = q.q.shift()!; q.ack = e.seq; q.credit--; n++; this.drivePlayer(c, t, e.i); if (q.q.length < 6) break; }
  }
  obstacles(b: { x: number; y: number; z: number }, skip: number, skipVeh: number | null): Obstacle[] {
    const o: Obstacle[] = [], near = (x: number, z: number) => Math.abs(x - b.x) < 26 && Math.abs(z - b.z) < 26;
    for (const a of this.traffic.cars) if (near(a.x, a.z)) { const m = D.CAR_MODELS[a.model]; o.push({ id: a.id, x: a.x, y: a.y, z: a.z, h: a.h, hl: m.len / 2, hw: m.wid / 2, v: a.nav.v, mass: m.mass }); }
    for (const t of this.s.trucks) if (t.id !== skip && near(t.body.x, t.body.z)) { const sp = D.TRUCKS[t.type].spec; o.push({ id: -1000 - t.id, x: t.body.x, y: t.body.y, z: t.body.z, h: t.body.h, hl: sp.len / 2, hw: sp.wid / 2, v: t.body.vf, mass: sp.mass }); }
    for (const v of this.s.vehs) if (v.id !== skipVeh && v.state !== 'gone' && near(v.x, v.z)) { const m = D.CAR_MODELS[v.model]; o.push({ id: -1, x: v.x, y: v.y, z: v.z, h: v.h, hl: m.len / 2, hw: m.wid / 2, v: 0, mass: m.mass * 3 }); }
    return o;
  }
  private drivePlayer(c: Company, t: Truck, raw: Input) {
    const i: Input = { th: clamp(+raw.th || 0, 0, 1), br: clamp(+raw.br || 0, 0, 1), st: clamp(+raw.st || 0, -1, 1), hb: !!raw.hb, act: !!raw.act }, b = t.body;
    const press = i.act && !t.actPrev; t.actPrev = i.act; t.hitCd = Math.max(0, t.hitCd - DT); t.comboT = Math.max(0, t.comboT - DT); if (!t.comboT) t.combo = 0;
    if (t.nav) { t.nav = null; this.agents.delete(t.id); t.task = null; }
    if (t.assist) { const a = t.assist; a.t += DT; const u = clamp(a.t / a.T, 0, 1), e = u * u * (3 - 2 * u); b.x = lerp(a.x0, a.x, e); b.z = lerp(a.z0, a.z, e); b.h = a.h0 + angDiff(a.h, a.h0) * e; b.vf = b.vl = 0; b.y = this.city.ground(b.x, b.z, b.y).y; if (u >= 1) { t.assist = null; const j = this.job(t.job); if (j) this.startOp(c, t, j, true); } return; }
    if (t.op) { stepOp(t.op, i.act, press, DT); if (t.op.i >= t.op.steps.length) this.finishOp(c, t); b.vf *= 0.8; b.vl = 0; return; }
    const v = this.veh(t.veh), load = v ? loadOf(t.type, v.model, true) : null, obs = this.obstacles(b, t.id, t.veh), r = stepBody(b, i, this.spec(t), load, this.city, { wet: this.s.weather.wet }, obs, t.cond / 100);
    t.miles += Math.abs(b.vf) * DT / 1609; t.cond = Math.max(4, t.cond - Math.abs(b.vf) * DT * 0.000022 * (110 - D.TRUCKS[t.type].reliability));
    if (r.hit > 2.4 && t.hitCd <= 0) {
      t.hitCd = 0.6; const dmg = (r.hit - 2) * 0.75 * (t.up.armor ? 0.65 : 1); t.cond = Math.max(4, t.cond - dmg); t.combo = 0;
      if (v) v.cond = Math.max(5, v.cond - (r.hit - 2) * 1.5 * (load!.bed ? 0.6 : 1) * (t.up.soft && D.CAR_MODELS[v.model].cls === 'lux' ? 0.5 : 1));
      this.note(c.id, { k: 'sfx', id: 'crash', data: Math.min(1, r.hit / 14) });
      if (r.id > 0) { const a = this.traffic.cars.find(q => q.id === r.id); if (a) { const d = hyp(a.x - b.x, a.z - b.z) || 1; a.stun = 1.6 + r.hit * 0.1; const k = Math.min(1.7, r.hit * 0.14); a.bx += (a.x - b.x) / d * k; a.bz += (a.z - b.z) / d * k; a.bh += (this.rng.next() - 0.5) * Math.min(0.5, r.hit * 0.04); } }
    }
    if (v) { const p = towPose(b, this.spec(t), load!, t.th, D.TRUCKS[t.type].bedX); t.th = p.h; v.x = p.x; v.y = p.y; v.z = p.z; v.h = p.h + (v.rev ? Math.PI : 0); if (b.slip > 2.4 && !load!.bed) v.cond = Math.max(5, v.cond - DT * 1.2 * (1 - (t.up.susp || 0) * 0.2)); }
    if (t.job !== null && Math.abs(b.vf) > 13 && t.comboT < 2.2) for (const o of obs) if (o.id > 0) { const dx = o.x - b.x, dz = o.z - b.z, f = Math.cos(b.h) * dx + Math.sin(b.h) * dz, l = Math.abs(-Math.sin(b.h) * dx + Math.cos(b.h) * dz) - o.hw - 1.1; if (Math.abs(f) < 2 && l > 0 && l < 1.15) { t.combo++; t.comboT = 3; const add = Math.min(4 + t.combo * 2, 80 - t.hustle); if (add > 0) { t.hustle += add; this.note(c.id, { k: 'sfx', id: 'near', data: t.combo }); } break; } }
    if (press) this.action(c, t);
    if (b.fuel <= 0 && this.s.tick % 240 === 0) this.note(c.id, { k: 'toast', tone: 'bad', text: 'Out of fuel. Order an emergency can from the Fleet tab.' });
  }

  /** What the action button does right now. */
  prompt(c: Company, t: Truck): { k: string; text: string; sub?: string; ok: boolean; hook?: { gap: number; lat: number; ang: number } } | null {
    if (t.op || t.assist) return null; const b = t.body, slow = Math.abs(b.vf) < 1.6, j = this.job(t.job);
    if (j && j.status === 'claimed') { const v = this.veh(j.veh)!, d = hyp(v.x - b.x, v.z - b.z);
      if (d < 34 && Math.abs(v.y - b.y) < 4) {
        if (this.onsite(t, j)) return { k: 'service', ok: d < 13 && slow, text: j.type === 'flat' ? 'Change the tire' : 'Jump the battery', sub: d < 13 ? (slow ? '' : 'Stop first') : 'Pull up close' };
        const h = this.hook(t, v); return { k: 'hook', ok: h.ok && slow, text: 'Hook up', sub: h.ok ? (slow ? '' : 'Stop first') : 'Back up to the vehicle, or let Auto line-up do it', hook: h };
      } }
    if (j && j.status === 'active' && t.veh !== null) { const p = this.city.pois[j.dest]; if (hyp(p.zx - b.x, p.zz - b.z) < 13) return { k: 'drop', ok: slow, text: 'Drop off', sub: slow ? '' : 'Stop in the zone' }; }
    for (const p of this.city.pois) if ((p.kind === 'gas' || p.kind === 'repair') && Math.abs(p.zx - b.x) + Math.abs(p.zz - b.z) < 22 && hyp(p.zx - b.x, p.zz - b.z) < 13) {
      if (p.kind === 'gas') { const need = this.spec(t).tank - b.fuel; if (need > 4) return { k: 'fuel', ok: slow, text: `Fill up ${money(need * 1.6)}`, sub: slow ? '' : 'Stop first' }; }
      else if (t.cond < 96 || t.issue) return { k: 'repair', ok: slow, text: `Repair ${money(this.repairCost(t))}`, sub: slow ? '' : 'Stop first' };
    }
    return null;
  }
  onsite(t: Truck, j: Job) { return j.onsite && capsOf(t).includes('service'); }
  hook(t: Truck, v: Veh) {
    const b = t.body, rx = b.x - Math.cos(b.h) * D.TRUCKS[t.type].spec.len / 2, rz = b.z - Math.sin(b.h) * D.TRUCKS[t.type].spec.len / 2, L = D.CAR_MODELS[v.model].len / 2; let best = { gap: 99, lat: 99, ang: 9, ok: false, rev: false };
    for (const e of [1, -1]) { const ex = v.x + Math.cos(v.h) * L * e, ez = v.z + Math.sin(v.h) * L * e, dx = rx - ex, dz = rz - ez, gap = (Math.cos(v.h) * dx + Math.sin(v.h) * dz) * e, lat = -Math.sin(v.h) * dx + Math.cos(v.h) * dz, ang = Math.abs(angDiff(b.h, v.h + (e < 0 ? Math.PI : 0))); if (Math.abs(gap) + Math.abs(lat) + ang * 4 < Math.abs(best.gap) + Math.abs(best.lat) + best.ang * 4) best = { gap, lat, ang, ok: gap > -1 && gap < 3.8 && Math.abs(lat) < 1.55 && ang < 0.44, rev: e < 0 }; }
    return best;
  }
  private action(c: Company, t: Truck) {
    const p = this.prompt(c, t); if (!p) return; if (!p.ok) { if (p.sub) this.note(c.id, { k: 'toast', tone: 'info', text: p.sub }); return; }
    const j = this.job(t.job);
    if ((p.k === 'hook' || p.k === 'service') && j) this.startOp(c, t, j, false);
    else if (p.k === 'drop' && j) { t.op = newOp(j.id, [{ k: 'taps', label: 'Release the load', n: 1 }], false, true); }
    else if (p.k === 'fuel') this.refuel(c, t); else if (p.k === 'repair') { const r = this.command(c.id, { c: 'repair', truck: t.id }); if (r.msg) this.note(c.id, { k: 'toast', tone: r.ok ? 'good' : 'bad', text: r.msg }); }
  }
  private refuel(c: Company, t: Truck) { const need = this.spec(t).tank - t.body.fuel, cost = Math.round(need * 1.6); if (c.cash < cost && c.human) { const got = Math.max(0, c.cash) / 1.6; if (got < 3) { t.body.fuel = Math.max(t.body.fuel, 12); this.post(c, 'Fuel', -19, 'Fuel on the house tab'); return; } t.body.fuel += got; this.post(c, 'Fuel', -got * 1.6, `Fuel for ${t.name}`); } else { t.body.fuel += need; this.post(c, 'Fuel', -cost, `Fuel for ${t.name}`); } this.note(c.id, { k: 'sfx', id: 'fuel' }); }

  // ================================================================ recovery work
  private startOp(c: Company, t: Truck, j: Job, assisted: boolean) {
    if (j.status !== 'claimed' || j.truck !== t.id) return; if (!j.arriveT) { j.arriveT = this.s.clock; }
    t.op = newOp(j.id, this.steps(t, j), assisted, false); const h = this.hook(t, this.veh(j.veh)!); this.veh(j.veh)!.rev = h.rev; this.note(c.id, { k: 'sfx', id: 'hydraulic' });
  }
  steps(t: Truck, j: Job): Step[] {
    const w = (0.2 - j.diff * 0.013) * (1 + (t.up.hyd || 0) * 0.25) * (t.issue === 'hydraulics' ? 0.75 : 1) * (j.comp === 'tight' || j.comp === 'bentwheel' || j.comp === 'low' ? 0.8 : 1), sp = 0.42 + j.diff * 0.045, c = () => 0.3 + this.rng.next() * 0.48, wn = 1 + (t.up.winch || 0) * 0.18;
    const G = (label: string): Step => ({ k: 'gauge', label, c: c(), w, sp }), H = (label: string): Step => ({ k: 'hold', label, sp: wn }), T = (label: string, n: number): Step => ({ k: 'taps', label, n });
    let r: Step[];
    if (this.onsite(t, j)) return j.type === 'flat' ? [T('Loosen the lug nuts', j.comp === 'stuck lug' ? 6 : 4), G('Torque to spec')] : [G(j.comp === 'corroded' ? 'Clean and clamp the terminals' : 'Clamp the cables'), H('Crank the engine')];
    switch (t.type) {
      case 'hook': r = [T('Set the chains', 3), H('Raise the boom')]; break;
      case 'flatbed': r = [G('Tilt the bed'), H('Winch it aboard'), T('Strap the corners', 4)]; break;
      case 'heavy': r = [G('Set the outriggers'), H('Lift the axle'), T('Cage the brakes', 3)]; break;
      case 'rotator': r = [G('Set the outriggers'), T('Rig the slings', 4), H(j.type === 'overturned' ? 'Bring it upright' : 'Lift the load'), ...(j.type === 'overturned' ? [G('Set it down gently')] : [])]; break;
      case 'wrecker': r = [G('Set the wheel lift'), H('Raise the lift'), T('Safety chains', 2)]; break;
      default: r = [G('Set the wheel lift'), T('Ratchet the straps', 2), H('Raise the lift')];
    }
    if (j.comp === 'mud' || j.comp === 'slope') r.unshift(H(j.comp === 'mud' ? 'Winch it out of the mud' : 'Winch it up the slope'));
    if (j.comp === 'locked' || j.comp === 'flat4' || j.comp === 'rusted') r.unshift(T(j.comp === 'locked' ? 'Slip it out of park' : 'Fit the dollies', 3));
    if (j.comp === 'debris' || j.comp === 'leak') r.unshift(T('Clear the road', 3));
    return r;
  }
  private finishOp(c: Company, t: Truck) {
    const op = t.op!, j = this.job(op.job); t.op = null; if (!j || j.truck !== t.id) return;
    if (op.drop) { this.complete(j, t); return; }
    if (j.status !== 'claimed') return;
    t.q = clamp(op.q / op.steps.length, 0, 1) * (op.assisted ? 0.72 : 1); const v = this.veh(j.veh)!;
    if (t.type === 'hook' && D.CAR_MODELS[v.model].cls === 'lux') v.cond -= 9;
    if (this.onsite(t, j)) { j.status = 'active'; this.complete(j, t); return; }
    this.attach(j, t); this.note(c.id, { k: 'sfx', id: 'clank' });
    const p = this.city.pois[j.dest]; this.note(c.id, { k: 'radio', text: `Loaded. Take it to ${p.name}.` });
  }
  private attach(j: Job, t: Truck) {
    const v = this.veh(j.veh)!; if (v.state !== 'scene') return; j.status = 'active'; j.block = false; v.state = 'towed'; v.flip = false; t.veh = v.id; t.th = t.body.h; j.dest = this.destFor(j, this.co(j.co));
    const p = towPose(t.body, D.TRUCKS[t.type].spec, loadOf(t.type, v.model, true)!, t.th, D.TRUCKS[t.type].bedX); v.x = p.x; v.y = p.y; v.z = p.z; v.h = p.h + (v.rev ? Math.PI : 0);
  }
  yardFree(c: Company, i: number) { return this.yardCap(c.yards[i]) - c.recs.filter(r => r.yard === i).length; }
  yardCap(y: { lv: number }) { return 10 + y.lv * 4; }
  destFor(j: Job, c: Company | null): number {
    const near = (ps: Poi[]) => ps.reduce((a, p) => (hyp(p.x - j.x, p.z - j.z) < hyp(a.x - j.x, a.z - j.z) ? p : a)).id, P = this.city.pois, d = D.JOBS[j.type].dest;
    if (d === 'yard') { if (c) { const free = c.yards.filter((_y, i) => this.yardFree(c, i) > 0); if (free.length) return near(free.map(y => P[y.poi])); } return P.find(p => p.kind === 'cityyard')!.id; }
    if (d === 'police') return near(P.filter(p => p.kind === 'police'));
    if (d === 'cardealer' || d === 'client') return j.dest;
    if (D.CAR_MODELS[this.veh(j.veh)!.model].cls === 'heavy') return P.find(p => p.name.startsWith('Ironworks Truck'))!.id;
    const own = c ? Object.entries(this.s.props).filter(([, p]) => p.co === c.id && p.kind === 'repair').map(([k]) => P[+k]) : []; return near([...P.filter(p => p.kind === 'repair'), ...own]);
  }

  /** The single place a job pays out. A second call for the same job does nothing. */
  complete(j: Job, t: Truck): boolean {
    if (j.paid || j.status !== 'active' || j.truck !== t.id || j.co !== t.co) return false;
    j.paid = true; j.status = 'done'; const c = this.co(j.co), v = this.veh(j.veh)!, def = D.JOBS[j.type], took = j.arriveT - j.claimT, late = clamp((took - j.mins) / j.mins, -1, 1.5), k = j.contract ? this.s.contracts.find(q => q.id === j.contract) : null, who = D.persona(j.who);
    const base = j.pay * (k ? k.price : c.pricing), skill = base * 0.22 * t.q, speed = late < 0 ? base * 0.16 * Math.min(1, -late * 1.6) : -base * 0.3 * Math.min(1, late), dest = this.city.pois[j.dest], city = def.dest === 'yard' && dest.kind === 'cityyard' ? -base * 0.3 : 0, own = this.s.props[j.dest]?.kind === 'repair' && this.s.props[j.dest].co === c.id ? base * 0.2 : 0;
    const dmg = v.cond < 97 ? -Math.min(base * 0.7, (100 - v.cond) / 100 * D.CAR_MODELS[v.model].value * 0.09) : 0, score = clamp(0.62 + t.q * 0.25 - Math.max(0, late) * 0.5 + (late < 0 ? 0.12 : 0) - (100 - v.cond) * 0.012 - (c.pricing - 1) * 0.5 + (t.up.wheels || 0) * 0.02, 0, 1), tip = def.mood === 'none' ? 0 : base * who.tip * (score > 0.6 ? score : 0), hustle = Math.round(t.hustle);
    const total = Math.max(20, Math.round(base + skill + speed + city + own + dmg + tip + j.bonus)) + hustle, e = this.isPlayer(t) ? undefined : this.activeDriver(t);
    this.post(c, k ? 'Contracts' : 'Towing', total, `${def.name}${k ? ' (contract)' : ''}`); c.done++; c.streak = score > 0.7 ? c.streak + 1 : 0;
    c.rep = clamp(c.rep + (score - 0.52) * (2.2 - c.rep / 62), 0, 100); if (def.mood !== 'none') c.sat = clamp(lerp(c.sat, score * 100, 0.07), 0, 100); this.s.shares[j.district][c.id] = (this.s.shares[j.district][c.id] || 0) + 1 + j.diff * 0.15;
    if (k) { k.done++; if (late > 0.12) this.miss(k, c, 'Late arrival'); }
    if (e) { e.jobs++; e.xp += 6 + j.diff * 3; if (e.xp >= 100) { e.xp -= 100; const g = this.rng.int(2, 4); e.drive = Math.min(99, e.drive + g); e.recover = Math.min(99, e.recover + g); e.salary = Math.round(e.salary * 1.05); this.note(c.id, { k: 'toast', tone: 'good', text: `${e.name} gained experience and got better at the job.` }); } }
    t.job = null; t.veh = null; t.q = 0; t.hustle = 0; this.store(j, v, c);
    if (!e || c.human) this.note(c.id, { k: 'pay', title: def.name, data: { total, player: !e, driver: e?.name, rows: [['Base rate', base], ['Skill bonus', skill], [speed >= 0 ? 'Fast response' : 'Late arrival', speed], ['Hustle', hustle], ['Tip', tip], ['Own shop bonus', own], ['Event bonus', j.bonus], ['Yard full, used city lot', city], ['Vehicle damage', dmg]].filter(r => Math.abs(r[1] as number) >= 1), score, say: def.mood === 'none' ? '' : score > 0.55 ? this.rng.pick(who.good) : this.rng.pick(who.bad), who: j.cname, persona: who.id } });
    return true;
  }
  private store(j: Job, v: Veh, c: Company) {
    const yi = c.yards.findIndex(y => y.poi === j.dest);
    if (D.JOBS[j.type].dest === 'yard' && yi >= 0 && this.yardFree(c, yi) > 0) {
      const used = new Set(c.recs.filter(r => r.yard === yi).map(r => r.slot)); let slot = 0; while (used.has(slot)) slot++;
      const p = this.slot(this.city.pois[j.dest], slot, false); Object.assign(v, { ...p, state: 'yard' }); const gone = j.type === 'abandoned' ? this.rng.chance(0.75) : j.type === 'repo' ? this.rng.chance(0.55) : this.rng.chance(0.08), who = this.rng.pick(D.PERSONAS);
      const rec: YardRec = { id: this.id(), veh: v.id, model: v.model, color: v.color, plate: this.plate(), type: j.type, day: this.s.day, t: this.s.clock, rate: Math.round((38 + D.CAR_MODELS[v.model].value * 0.0006) / 2) * 2, owner: gone ? null : `${this.rng.pick(D.FIRST)} ${this.rng.pick(D.LAST)}`, who: who.id, line: '', comeT: this.s.clock + this.rng.range(140, 1500), waiting: 0, yard: yi, slot, titled: false, reserve: 1 };
      c.recs.push(rec); this.record(c, `Intake: ${D.CAR_MODELS[v.model].name}, plate ${rec.plate}, ${D.JOBS[j.type].name}`);
    } else this.drop(v);
  }
  private plate() { return `${this.rng.int(2, 9)}${'ABCDEFGHJKLMNPRSTUVWXYZ'.split('').sort(() => this.rng.next() - 0.5).slice(0, 3).join('')}${this.rng.int(100, 999)}`; }
  private drop(v: Veh) { v.state = 'gone'; this.vmap.delete(v.id); const i = this.s.vehs.indexOf(v); if (i >= 0) this.s.vehs.splice(i, 1); }
  private miss(k: World['contracts'][number], c: Company, why: string) {
    const d = D.CONTRACTS.find(q => q.id === k.id)!; k.misses++; this.post(c, 'Penalties', -d.penalty, `${d.client}: ${why.toLowerCase()}`); c.sat = clamp(c.sat - 1, 0, 100);
    if (k.misses > d.misses) { this.news(`${d.client} dropped ${c.look.name} for missed targets.`); this.note(c.id, { k: 'toast', tone: 'bad', text: `${d.client} cancelled your contract.` }); c.rep = clamp(c.rep - 5, 0, 100); this.reopen(k, 60); } else this.note(c.id, { k: 'toast', tone: 'bad', text: `${d.client}: ${why}. Strike ${k.misses} of ${d.misses + 1}.` });
  }
  private reopen(k: World['contracts'][number], wait: number) { for (const j of this.s.jobs) if (j.contract === k.id && j.status === 'open') this.expire(j, false); k.holder = -1; k.bids = {}; k.until = 0; k.opens = this.s.clock + wait; k.done = k.misses = 0; }

  // ================================================================ dispatch
  tierOk(c: Company, j: Job) { return this.s.cfg.mode === 'free' || c.tier >= D.JOBS[j.type].tier; }
  canDo(t: Truck, j: Job): string | null {
    const def = D.JOBS[j.type], caps = capsOf(t), m = D.CAR_MODELS[this.veh(j.veh)!.model]; if (this.onsite(t, j)) return null;
    if (t.type === 'van') return 'The van cannot tow'; const need: Cap = def.cap === 'light' ? (m.cls === 'lux' ? 'lux' : m.cls === 'heavy' ? 'heavy' : 'light') : def.cap;
    if (need === 'light' && !caps.includes('light')) return `Too big for ${def.name.toLowerCase()} work`;
    if (need === 'lux' && !caps.includes('lux') && !(t.type === 'wheel' && t.up.soft)) return 'Needs a flatbed'; if (need !== 'light' && need !== 'lux' && !caps.includes(need)) return { heavy: 'Needs a wrecker or heavy truck', rotator: 'Needs a rotator', offroad: 'Needs an off-road truck', service: 'Needs a service kit' }[need as 'heavy'];
    if (m.mass > D.TRUCKS[t.type].capacity) return 'Over this truck’s towing capacity'; return null;
  }
  visible(j: Job, c: Company) { return j.only < 0 || j.only === c.id; }
  claim(c: Company, jobId: number, truckId: number): Result {
    const j = this.job(jobId), t = this.truck(truckId); if (!j || !t || t.co !== c.id) return { ok: false, msg: 'That is no longer available.' };
    if (j.status !== 'open' || !this.visible(j, c)) return { ok: false, msg: 'Another company got there first.' };
    if (!this.tierOk(c, j)) return { ok: false, msg: `Unlocks at ${D.TIERS[D.JOBS[j.type].tier].name}.` }; if (t.job !== null) return { ok: false, msg: `${t.name} is already on a job.` };
    const no = this.canDo(t, j); if (no) return { ok: false, msg: no + '.' }; const drv = this.activeDriver(t); if (!this.isPlayer(t) && !drv) return { ok: false, msg: `${t.name} has no driver on shift.` };
    if (!this.isPlayer(t) && t.task?.kind === 'broken') return { ok: false, msg: `${t.name} is broken down.` };
    j.status = 'claimed'; j.co = c.id; j.truck = t.id; j.claimT = this.s.clock; j.arriveT = 0; j.dest = this.destFor(j, c); t.job = j.id; t.hustle = 0; t.q = 0;
    if (!this.isPlayer(t)) { t.task = { kind: 'toJob', t: 0 }; this.drive(t, j.edge, j.s + j.dir * this.reach(t, j), j.side); }
    return { ok: true };
  }
  /** How far past the vehicle a truck stops so its tail meets the bumper. */
  reach(t: Truck, j: Job) { return D.CAR_MODELS[this.veh(j.veh)!.model].len / 2 + 1 + D.TRUCKS[t.type].spec.len / 2; }
  private release(j: Job, why: string, repHit: number) {
    const c = this.co(j.co), t = this.truck(j.truck), v = this.veh(j.veh)!; if (t) { t.job = null; t.op = null; t.assist = null; if (t.veh === v.id) { t.veh = null; } if (t.nav) this.goHome(t); }
    c.rep = clamp(c.rep - repHit, 0, 100); c.missed++; const k = j.contract ? this.s.contracts.find(q => q.id === j.contract && q.holder === c.id) : null;
    if (v.state === 'towed') { j.status = 'expired'; this.drop(v); c.sat = clamp(c.sat - 6, 0, 100); } else { j.status = 'open'; j.co = -1; j.truck = -1; if (!k) j.only = -1; j.exp = Math.max(j.exp, this.s.clock + 90); }
    if (k) this.miss(k, c, why); this.note(c.id, { k: 'toast', tone: 'bad', text: why });
  }
  private expire(j: Job, count = true) {
    if (count && j.contract) { const k = this.s.contracts.find(q => q.id === j.contract); if (k && k.holder >= 0) { this.co(k.holder).missed++; this.miss(k, this.co(k.holder), 'Missed call'); } }
    j.status = 'expired'; const v = this.veh(j.veh); if (v) this.drop(v);
  }
  spawnJob(o: { type?: JobType; district?: number; contract?: string; only?: number; bonus?: number } = {}): Job | null {
    const s = this.s, r = this.rng, ev = s.event ? D.EVENTS.find(e => e.id === s.event!.id) : null, hour = (s.clock % DAY) / 60, night = hour < 6 || hour > 20, top = s.cfg.mode === 'free' ? 9 : Math.max(0, ...s.cos.map(c => c.tier));
    for (let a = 0; a < 30; a++) {
      const type = o.type || r.weighted(D.JOB_TYPES, t => { const d = D.JOBS[t]; return d.tier > top + (t === 'luxury' || t === 'offroad' ? 1 : 0) || t === 'enforcement' ? 0 : d.weight * (night ? d.night || 1 : 1) * (ev?.jobs?.[t] || 1) * (s.weather.wet > 0.4 && (t === 'accident' || t === 'clearance') ? 1.7 : 1); }), def = D.JOBS[type];
      const dist = o.district ?? r.weighted(DISTRICTS, d => d.demand * (d.jobs[type] || 0.7) * (s.event?.district === d.id ? 3 : 1)).id, es = this.city.edges.filter(e => def.edges.includes(e.kind) && e.spots.length && (e.kind === 'freeway' || e.kind === 'mountain' || e.district === dist)); if (!es.length) continue;
      const e = r.weighted(es, q => q.spots.length), sp = r.pick(e.spots), dir: 1 | -1 = e.lanesB ? sp.side : 1, block = type === 'clearance' || type === 'overturned', p = this.city.pose(e, sp.s, dir, e.hw - (block ? 3 : 1.45));
      if (s.jobs.some(j => j.status !== 'done' && j.status !== 'expired' && hyp(j.x - p.x, j.z - p.z) < 45)) continue; if (s.trucks.some(t => hyp(t.body.x - p.x, t.body.z - p.z) < 16)) continue;
      const pool = D.CAR_MODELS.map((m, i) => ({ m, i })).filter(q => def.cls === 'any' ? q.m.cls !== 'heavy' : q.m.cls === def.cls), model = r.weighted(pool, q => (def.cls === 'any' && q.m.cls === 'lux' ? 0.35 : 1)).i;
      const v: Veh = { id: this.id(), job: 0, model, color: r.int(0, 11), x: p.x, y: p.y, z: p.z, h: p.h, cond: type === 'accident' || type === 'clearance' ? 100 : 100, state: 'scene', rev: false, flip: type === 'overturned' };
      const who = r.pick(D.PERSONAS.filter(q => def.mood === 'any' || def.mood === 'none' || q.mood === def.mood || q.mood === 'any')), P = this.city.pois;
      const j: Job = { id: this.id(), type, edge: e.id, s: sp.s, dir, side: sp.side, x: p.x, y: p.y, z: p.z, h: p.h, district: e.kind === 'freeway' ? e.district : dist, veh: v.id, pay: 0, mins: def.mins, exp: s.clock + def.mins * r.range(1.5, 2.4), diff: def.diff, comp: r.pick(def.comps), who: who.id, cname: `${r.pick(D.FIRST)} ${r.pick(D.LAST)}`, line: def.mood === 'none' ? '' : r.pick(who.lines), status: 'open', co: -1, truck: -1, claimT: 0, arriveT: 0, only: o.only ?? -1, onlyUntil: 0, contract: o.contract || null, dest: -1, born: s.t, paid: false, onsite: !!def.onsite, block, bonus: o.bonus || 0 };
      v.job = j.id; this.vmap.set(v.id, v); j.dest = def.dest === 'cardealer' ? r.pick(P.filter(q => q.kind === 'cardealer')).id : def.dest === 'client' ? r.pick(P.filter(q => ['cardealer', 'hotel', 'airport', 'pier', 'stadium'].includes(q.kind))).id : this.destFor(j, null);
      const km = Math.max(0.2, hyp(P[j.dest].x - j.x, P[j.dest].z - j.z) * 1.35 / 1000), k = o.contract ? D.CONTRACTS.find(q => q.id === o.contract)! : null;
      j.pay = Math.round((def.pay + def.perKm * km) * PAY * r.range(0.9, 1.16) * (night ? 1.12 : 1) * (s.weather.kind === 'storm' ? 1.15 : 1) * (k ? k.rate : 1) / 5) * 5; if (k) j.mins = Math.round(k.sla * 1.3);
      s.vehs.push(v); s.jobs.push(j); this.jmap.set(j.id, j); if (r.chance(0.5)) this.notes.push({ co: o.only ?? -1, k: 'radio', text: `${def.name}, ${e.name}, ${DISTRICTS[j.district].name}.`, id: 'chatter' }); return j;
    }
    return null;
  }

  // ================================================================ roads: ambient traffic and employee trucks
  private stepRoads(dt: number) {
    const s = this.s, hour = (s.clock % DAY) / 60, rush = Math.max(Math.exp(-((hour - 8) ** 2) / 2.2), Math.exp(-((hour - 17.5) ** 2) / 3.5)), ev = s.event ? D.EVENTS.find(e => e.id === s.event!.id) : null, dens = (0.34 + 0.36 * Math.exp(-((hour - 13.5) ** 2) / 34) + 0.5 * rush) * (ev?.traffic || 1);
    const pts = s.cos.filter(c => c.human && c.online && c.ptruck >= 0).map(c => this.truck(c.ptruck)!.body);
    if (s.tick % 32 === 0 || !this.traffic.cars.length) this.traffic.spawnAround(pts, dens, this.density);
    const blocks: Block[] = []; for (const j of s.jobs) if (j.block && (j.status === 'open' || j.status === 'claimed')) blocks.push({ x: j.x, y: j.y, z: j.z, r: 1.7, v: 0 });
    for (const t of s.trucks) if (this.isPlayer(t)) { const L = D.TRUCKS[t.type].spec.len, c = Math.cos(t.body.h), q = Math.sin(t.body.h); for (const o of [-0.35, 0, 0.35]) blocks.push({ x: t.body.x + c * L * o, y: t.body.y, z: t.body.z + q * L * o, r: 1.25, v: t.body.vf }); const v = this.veh(t.veh); if (v && D.TRUCKS[t.type].load === 'lift') blocks.push({ x: v.x, y: v.y, z: v.z, r: 1.6, v: t.body.vf }); }
    this.traffic.update(dt, [...this.agents.values()], blocks, { speed: 1 - s.weather.wet * 0.16 });
    for (const t of s.trucks) {
      if (this.isPlayer(t)) continue;
      if (!t.nav) { const p = this.slot(this.city.pois[t.home], t.slot, true), b = t.body; if (t.job === null && !t.op && t.co >= 0 && !(this.co(t.co).ptruck === t.id && this.co(t.co).human)) { const d = hyp(p.x - b.x, p.z - b.z); if (d > 0.1) { const k = Math.min(1, dt * 1.2); b.x += (p.x - b.x) * k; b.z += (p.z - b.z) * k; b.h += angDiff(p.h, b.h) * k; b.y = p.y; } } b.vf = 0; if (t.job !== null) this.stepCrew(t, dt); continue; }
      const a = this.agents.get(t.id)!, b = t.body, moved = a.nav.v * dt; b.x = a.x; b.y = a.y; b.z = a.z; b.h = a.h; b.vf = a.nav.v; b.yaw = 0; b.fuel = Math.max(3, b.fuel - moved * 0.0032 / this.spec(t).eff); t.miles += moved / 1609; t.cond = Math.max(4, t.cond - moved * 0.000022 * (110 - D.TRUCKS[t.type].reliability));
      const v = this.veh(t.veh); if (v) { const l = loadOf(t.type, v.model, true)!; for (let i = 0; i < 4; i++) { const p = towPose(b, D.TRUCKS[t.type].spec, l, t.th, D.TRUCKS[t.type].bedX); t.th = p.h; if (i === 3) { v.x = p.x; v.y = p.y; v.z = p.z; v.h = p.h + (v.rev ? Math.PI : 0); } } }
      this.stepCrew(t, dt);
    }
  }
  private goHome(t: Truck) { const p = this.city.pois[t.home]; t.task = { kind: 'home', t: 0 }; this.drive(t, p.edge, p.s, p.side); }
  /** Employee at the wheel: every stage happens at a real place on the map. */
  private stepCrew(t: Truck, dt: number) {
    const k = t.task, c = this.co(t.co), e = this.activeDriver(t), j = this.job(t.job); if (!k) { if (t.nav) this.goHome(t); return; } k.t += dt; t.lights = k.kind === 'work' || k.kind === 'toDest' || k.kind === 'broken';
    const there = !!t.nav?.arrived;
    if ((k.kind === 'toJob' || k.kind === 'work' || k.kind === 'toDest' || k.kind === 'drop') && !j) { this.goHome(t); return; }
    switch (k.kind) {
      case 'toJob': if (there && j) { j.arriveT = this.s.clock; t.task = { kind: 'work', t: 0 }; } else if (this.rng.chance(dt * (1 - D.TRUCKS[t.type].reliability / 100) * (1.3 - t.cond / 100) * 0.006)) { t.task = { kind: 'broken', t: 0 }; if (j) this.release(j, `${t.name} broke down on the way.`, 0.6); t.task = { kind: 'broken', t: 0 }; t.nav!.path = []; t.nav!.stopS = null; t.nav!.arrived = true; } break;
      case 'work': { const need = (7 + j!.diff * 3.2) * (1.45 - (e ? e.recover : 45) / 130) * (1.5 - D.TRUCKS[t.type].recovery / 160) / (1 + (t.up.winch || 0) * 0.08); if (k.t > need) { t.q = clamp((e ? e.recover : 45) / 110 + this.rng.range(-0.2, 0.15), 0.1, 0.95); const v = this.veh(j!.veh)!; if (this.onsite(t, j!)) { j!.status = 'active'; this.complete(j!, t); this.after(t); return; } if (this.rng.chance(0.16 * (1 - (e ? e.recover : 45) / 105))) v.cond -= this.rng.range(3, 14); this.attach(j!, t); const p = this.city.pois[j!.dest]; t.task = { kind: 'toDest', t: 0 }; this.drive(t, p.edge, p.s, p.side); } break; }
      case 'toDest': if (there) t.task = { kind: 'drop', t: 0 }; break;
      case 'drop': if (k.t > 4) { if (!this.complete(j!, t)) { t.job = null; } this.after(t); } break;
      case 'home': if (there) { this.park(t); t.body.fuel = Math.max(t.body.fuel, 0); } break;
      case 'fuel': if (there) t.task = { kind: 'refuel', t: 0 }; break;
      case 'refuel': if (k.t > 5) { this.refuel(c, t); this.goHome(t); } break;
      case 'broken': if (k.t > 22) { this.post(c, 'Maintenance', -180, `Roadside fix for ${t.name}`); t.cond = Math.max(t.cond, 35); this.goHome(t); } break;
    }
  }
  private after(t: Truck) { t.job = null; this.co(t.co).autoT = Math.min(this.co(t.co).autoT, 1); if (t.body.fuel < this.spec(t).tank * 0.28) { const g = this.city.pois.filter(p => p.kind === 'gas').reduce((a, p) => (hyp(p.x - t.body.x, p.z - t.body.z) < hyp(a.x - t.body.x, a.z - t.body.z) ? p : a)); t.task = { kind: 'fuel', t: 0 }; this.drive(t, g.edge, g.s, g.side); } else this.goHome(t); }

  // ================================================================ once a second
  private second() {
    const s = this.s, r = this.rng; s.clock += MIN_PER_SEC; const free = s.cfg.mode === 'free';
    if (s.clock >= s.day * DAY) this.midnight(); if (s.over) return;
    // weather
    const w = s.weather, heavy = w.kind === 'storm' ? 1 : w.kind === 'rain' ? 0.55 : 0; w.rain += (heavy - w.rain) * 0.12; w.wet = clamp(w.wet + (heavy ? 0.05 : -0.012), 0, heavy ? 1 : w.wet);
    if (s.clock > w.until) { w.kind = r.weighted(['clear', 'clouds', 'fog', 'rain', 'heat'], k => ({ clear: 6, clouds: 2.5, fog: 1, rain: 2, heat: 0.8 })[k]!); w.until = s.clock + r.range(200, 620); }
    // events
    if (s.event && s.clock > s.event.end) { this.note(-1, { k: 'event', title: s.event.name, text: 'It’s over. Traffic is returning to normal.', id: 'end' }); s.event = null; s.nextEvent = s.clock + r.range(260, 620); }
    if (!s.event && s.clock > s.nextEvent) this.startEvent(r.weighted(D.EVENTS, e => e.weight).id);
    // jobs
    const open = s.jobs.filter(j => j.status === 'open' && !j.contract).length, crews = s.trucks.filter(t => this.isPlayer(t) || this.activeDriver(t)).length, ev = s.event ? D.EVENTS.find(e => e.id === s.event!.id) : null, hour = (s.clock % DAY) / 60, dem = (0.7 + 0.5 * Math.exp(-((hour - 14) ** 2) / 40)) * (ev?.demand || 1), want = Math.min(26, (6 + crews * 0.55) * dem);
    if (open < want && r.chance(clamp((want - open) * 0.16, 0.08, 0.95))) { const c = r.chance(0.34) ? r.weighted(s.cos, q => (q.rep / 50 + q.sat / 90) * (1.5 - q.pricing * 0.6) * (1 + this.staff(q, 'sales').length * 0.35 + Object.values(s.props).filter(p => p.co === q.id && p.kind === 'office').length * 0.3)) : null, j = this.spawnJob({ only: c ? c.id : undefined }); if (j && c) { j.onlyUntil = s.clock + 60; if (!this.tierOk(c, j)) j.only = -1; } }
    for (const j of s.jobs) {
      if (j.status === 'open') { if (j.only >= 0 && !j.contract && s.clock > j.onlyUntil) j.only = -1; if (s.clock > j.exp) this.expire(j); }
      else if (j.status === 'claimed' && !j.arriveT && s.clock - j.claimT > j.mins * 2.4 && !this.truck(j.truck)?.op) this.release(j, 'Customer gave up waiting.', 1.6);
      else if (j.status === 'claimed' && j.comp === 'ownerback' && this.isPlayer(this.truck(j.truck)!) && !j.arriveT) { const b = this.truck(j.truck)!.body; if (hyp(b.x - j.x, b.z - j.z) < 26) { j.arriveT = s.clock; this.note(j.co, { k: 'say', title: j.cname, text: 'Wait, wait! I’m moving it! …Where are my keys?', id: j.who }); } }
      else if (j.status === 'claimed' && !j.arriveT && this.isPlayer(this.truck(j.truck)!)) { const b = this.truck(j.truck)!.body; if (hyp(b.x - j.x, b.z - j.z) < 20) { j.arriveT = s.clock; if (j.line) this.note(j.co, { k: 'say', title: j.cname, text: j.line, id: j.who }); } }
    }
    if (s.tick % 600 === 0) for (let i = s.jobs.length - 1; i >= 0; i--) if (s.jobs[i].status === 'done' || s.jobs[i].status === 'expired') { this.jmap.delete(s.jobs[i].id); s.jobs.splice(i, 1); }
    this.stepContracts(); for (const c of s.cos) { this.stepYard(c); this.dispatch(c); if (!c.human) this.think(c); }
    if (s.tick % 300 === 0) { for (const c of s.cos) this.progress(c); this.rank(); }
    if (!free && s.tick % 3600 === 0) for (const c of s.cos) this.mechanics(c);
  }
  startEvent(id: string) {
    const d = D.EVENTS.find(e => e.id === id)!, r = this.rng, st = this.city.pois.find(p => p.kind === 'stadium')!, dist = d.district === 'stadium' || d.district === 'mall' ? st.district : d.district === 'random' ? r.int(0, 10) : -1;
    this.s.event = { id, name: d.name, text: d.text, end: this.s.clock + d.hours * 60, district: dist }; if (d.weather) { this.s.weather.kind = d.weather; this.s.weather.until = this.s.clock + d.hours * 60; }
    for (let i = 0; i < (d.count || 0); i++) this.spawnJob({ type: d.burst, bonus: id === 'celeb' ? 900 : 160 }); this.news(d.name + '. ' + d.text); this.note(-1, { k: 'event', title: d.name, text: d.text, id });
  }
  private rank() {
    const s = this.s, inf = DISTRICTS.map((d, i) => s.cos.map(c => this.influence(c, i)));
    for (const c of s.cos) { let sh = 0, W = 0; DISTRICTS.forEach((d, i) => { const sum = inf[i].reduce((a, b) => a + b, 0); W += d.demand; if (sum > 0) sh += d.demand * inf[i][c.id] / sum; }); c.share = sh / W; c.worth = this.worth(c); c.best = Math.max(c.best, c.worth); }
    const mx = (f: (c: Company) => number) => Math.max(1, ...s.cos.map(f)), prof = (c: Company) => Math.max(0, c.worth - 14000), fl = (c: Company) => this.fleet(c).reduce((a, t) => a + this.value(t), 0), ct = (c: Company) => s.contracts.filter(k => k.holder === c.id).length, a = mx(prof), b = mx(fl), d = mx(ct), e = mx(c => c.share);
    for (const c of s.cos) c.score = Math.round(300 * prof(c) / a + 200 * c.rep / 100 + 170 * fl(c) / b + 150 * ct(c) / d + 180 * c.share / e);
  }
  influence(c: Company, d: number) { let v = (this.s.shares[d][c.id] || 0); for (const [k, p] of Object.entries(this.s.props)) if (p.co === c.id && this.city.pois[+k].district === d) v += p.kind === 'office' ? 4 : 2.5; for (const k of this.s.contracts) if (k.holder === c.id && D.CONTRACTS.find(q => q.id === k.id)!.district === d) v += 3; return v > 0 ? v * (0.6 + c.rep / 125) : 0; }
  private progress(c: Company) {
    while (c.tier < D.TIERS.length - 1) { const n = D.TIERS[c.tier + 1]; if (c.worth >= n.worth && c.done >= n.jobs && c.rep >= n.rep) { c.tier++; this.news(`${c.look.name} is now a ${n.name}.`); this.note(c.id, { k: 'tier', title: n.name, text: n.perk }); } else break; }
    if (c.human && c.chapter < GOALS.length && this.s.cfg.mode !== 'free' && GOALS[c.chapter].test(this, c)) { const g = GOALS[c.chapter++]; this.post(c, 'Contracts', g.reward, `Milestone: ${g.title}`); this.note(c.id, { k: 'goal', title: g.title, text: `${g.text}. Reward ${money(g.reward)}.` }); }
  }
  private midnight() {
    const s = this.s; s.day++;
    for (const c of s.cos) {
      s.day--; // costs belong to the day that just ended
      const fleet = this.fleet(c), staff = this.staff(c), mgr = Math.min(0.3, this.staff(c, 'manager').length * 0.15), pay = staff.reduce((a, e) => a + e.salary * (e.shift === 'all' && !e.owner ? 1.5 : 1), 0), ins = Math.round((35 + fleet.reduce((a, t) => a + this.value(t) * 0.0021, 0)) * (1 - mgr)), prop = Object.entries(s.props).filter(([, p]) => p.co === c.id).reduce((a, [, p]) => a + D.PROPS[p.kind].upkeep, 0) + c.yards.reduce((a, y) => a + y.lv * 8 + y.sec * 10, 0), up = fleet.reduce((a, t) => a + D.TRUCKS[t.type].upkeep, 0);
      if (s.cfg.mode !== 'free') {
        const short = c.cash < pay; this.post(c, 'Payroll', -pay, 'Daily payroll'); this.post(c, 'Insurance', -ins, 'Fleet insurance'); this.post(c, 'Property', -prop, 'Property costs'); this.post(c, 'Maintenance', -up, 'Routine servicing'); this.post(c, 'Overhead', -Math.round((30 + staff.length * 6) * (1 - mgr)), 'Office overhead');
        for (const t of fleet) if (t.loan) { const p = Math.min(t.loan.left, t.loan.daily); this.post(c, 'Truck payments', -p, `${t.name} payment`); t.loan.left -= p; if (t.loan.left <= 0) t.loan = null; }
        for (const l of c.loans) { const p = Math.min(l.left, l.daily); this.post(c, 'Loans', -p, l.label); l.left -= p; } c.loans = c.loans.filter(l => l.left > 0);
        for (const e of [...staff]) { if (e.owner) continue; const t = this.truck(e.truck); e.morale = clamp(e.morale + (short ? -22 : 2) + (e.shift === 'all' ? -6 : 1) + (t && t.cond < 35 ? -7 : 0) + mgr * 14 + (e.role === 'driver' && e.truck === null ? -3 : 0), 0, 100); if (e.morale < 18 && this.rng.chance(0.6)) { this.quit(e); this.note(c.id, { k: 'toast', tone: 'bad', text: `${e.name} quit. Morale had been low for a while.` }); } }
      }
      const book = c.books[c.books.length - 1]; c.hist.push(this.worth(c)); if (c.hist.length > 60) c.hist.shift(); this.note(c.id, { k: 'report', title: `Day ${s.day} report`, data: { day: s.day, cats: { ...book.cats }, cash: c.cash, worth: this.worth(c) } });
      s.day++; c.red = c.cash < 0 ? c.red + 1 : 0; if (c.red === 2) this.note(c.id, { k: 'toast', tone: 'bad', text: 'Two days in the red. Restructure, sell something or take smaller jobs.' });
      if (!c.human && c.red >= 3) this.bankrupt(c);
    }
    for (const d of s.shares) for (let i = 0; i < d.length; i++) d[i] = (d[i] || 0) * 0.8;
    this.restock(); this.recruit(); this.rank();
    if (s.cfg.mode === 'season' && s.day > s.cfg.days) { s.over = true; const rank = [...s.cos].sort((a, b) => b.score - a.score).map(c => ({ id: c.id, name: c.look.name, color: c.look.color, score: c.score, worth: c.worth, share: c.share, rep: c.rep })); this.note(-1, { k: 'over', title: 'Season complete', data: rank }); }
  }
  private bankrupt(c: Company) {
    this.news(`${c.look.name} went bankrupt. Its trucks are on the used lot.`); this.note(-1, { k: 'event', id: 'bankrupt', title: `${c.look.name} is bankrupt`, text: 'Its trucks are being sold off and its contracts are open for bids.' });
    const f = this.fleet(c); for (const t of f.slice(1)) { if (t.job !== null) { const j = this.job(t.job); if (j) this.release(j, 'Company closed', 0); } this.s.stock.push({ id: this.id(), type: t.type, used: true, price: Math.round(this.value(t) * 0.78 / 100) * 100, cond: Math.round(t.cond), miles: Math.round(t.miles), issue: t.issue, seen: [], note: `Bankruptcy sale, ex ${c.look.name}` }); this.scrap(t); }
    for (const e of this.staff(c)) if (!e.owner) this.quit(e); for (const k of this.s.contracts) if (k.holder === c.id) this.reopen(k, 30); for (const [k, p] of Object.entries(this.s.props)) if (p.co === c.id && +k !== c.hq) delete this.s.props[+k]; c.yards = c.yards.slice(0, 1); for (const q of c.recs.filter(q => q.yard > 0)) this.clearRec(c, q); if (f[0]) f[0].loan = null;
    c.loans = []; this.post(c, 'Loans', 5000 - c.cash, 'New investors'); c.rep = 22; c.red = 0; c.bankrupt++;
  }
  private scrap(t: Truck) { this.agents.delete(t.id); this.tmap.delete(t.id); this.s.trucks.splice(this.s.trucks.indexOf(t), 1); for (const e of this.s.emps) if (e.truck === t.id) e.truck = null; }
  private quit(e: Emp) { this.s.emps.splice(this.s.emps.indexOf(e), 1); }
  private mechanics(c: Company) { for (const m of this.staff(c, 'mechanic')) { const t = this.fleet(c).filter(q => !q.nav && q.job === null && (q.cond < 92 || q.issue) && !this.isPlayer(q)).sort((a, b) => a.cond - b.cond)[0]; if (!t) return; const add = Math.min(100 - t.cond, 14 + m.recover * 0.22); t.cond += add; this.post(c, 'Maintenance', -Math.round(add * 6 * D.TRUCKS[t.type].price / 40000 + 10), `Parts for ${t.name}`); if (t.issue && this.rng.chance(m.recover / 160)) { t.issue = null; t.known = true; } m.xp += 4; } }
  repairCost(t: Truck) { const c = this.co(t.co), own = Object.values(this.s.props).some(p => p.co === c.id && p.kind === 'repair') ? 0.5 : 1; return Math.round(((100 - t.cond) * D.TRUCKS[t.type].price * 0.00062 + (t.issue ? ISSUES[t.issue].cost : 0) + 20) * own); }

  // ================================================================ contracts
  private stepContracts() {
    const s = this.s;
    for (const k of s.contracts) {
      const d = D.CONTRACTS.find(q => q.id === k.id)!;
      if (k.holder < 0) {
        if (!k.until && s.clock > k.opens) { if (s.cfg.mode === 'free') continue; if (!s.cos.some(c => c.tier >= d.tier)) { k.opens = s.clock + 240; continue; } k.until = s.clock + 330; k.bids = {}; this.news(`${d.client} is taking bids for towing service.`); for (const c of s.cos) if (c.tier >= d.tier) this.note(c.id, { k: 'toast', tone: 'info', text: `${d.client} is taking contract bids.` }); }
        else if (k.until && s.clock > k.until) {
          let best = -1, top = -1e9; for (const [id, price] of Object.entries(k.bids)) { const q = this.bidScore(this.co(+id), d, price); if (q > top) { top = q; best = +id; } }
          if (best < 0) { this.reopen(k, 200); continue; }
          k.holder = best; k.price = k.bids[best]; k.term = d.days; k.ends = s.clock + d.days * DAY; k.done = k.misses = 0; k.nextJob = s.clock + 20; k.until = 0; const c = this.co(best); this.news(`${c.look.name} won the ${d.client} contract.`);
          for (const id of Object.keys(k.bids)) this.note(+id, { k: 'toast', tone: +id === best ? 'good' : 'bad', text: +id === best ? `You won the ${d.client} contract.` : `${c.look.name} won the ${d.client} contract.` }); k.bids = {};
        }
      } else {
        const c = this.co(k.holder);
        if (s.clock > k.nextJob) { const live = s.jobs.filter(j => j.contract === k.id && (j.status === 'open' || j.status === 'claimed')).length; k.nextJob = s.clock + DAY / d.perDay * this.rng.range(0.7, 1.3); if (live < 2 && (c.online || !c.human)) { const ty = this.rng.pick(d.jobs), j = this.spawnJob({ type: ty, district: d.district >= 0 && !['clearance', 'offroad'].includes(ty) ? d.district : undefined, contract: k.id, only: c.id }); if (j) { j.exp = s.clock + d.sla * 1.9; this.note(c.id, { k: 'toast', tone: 'info', text: `Contract call: ${D.JOBS[j.type].name} for ${d.client}.` }); } } }
        if (Math.floor(s.clock / DAY) !== Math.floor((s.clock - MIN_PER_SEC) / DAY)) this.post(c, 'Contracts', d.retainer, `${d.client} retainer`);
        if (s.clock > k.ends) { const tot = k.done + k.misses, good = tot === 0 || k.done / tot >= 0.75; if (good) { k.ends = s.clock + d.days * DAY; k.price = Math.min(1.3, k.price * 1.03); k.done = k.misses = 0; this.note(c.id, { k: 'toast', tone: 'good', text: `${d.client} renewed at a better rate.` }); } else { this.note(c.id, { k: 'toast', tone: 'bad', text: `${d.client} chose not to renew.` }); this.reopen(k, 60); } }
      }
    }
  }
  bidScore(c: Company, d: D.ContractDef, price: number) { const dist = d.district >= 0 ? this.influence(c, d.district) / (1 + Math.max(...this.s.cos.map(q => this.influence(q, d.district)))) : c.share * 2; return c.rep * 0.6 + c.sat * 0.25 + dist * 16 + this.staff(c, 'sales').length * 5 + this.fleet(c).filter(t => capsOf(t).includes(d.need)).length * 2 - (price - 1) * 95; }
  canBid(c: Company, d: D.ContractDef): string | null { if (c.tier < d.tier) return `Unlocks at ${D.TIERS[d.tier].name}`; if (!this.fleet(c).some(t => capsOf(t).includes(d.need))) return d.need === 'lux' ? 'Needs a flatbed in your fleet' : 'Needs a heavy-capable truck in your fleet'; return null; }

  // ================================================================ impound yard
  yardFee(r: YardRec) { return 60 + r.rate * Math.max(1, Math.ceil((this.s.clock - r.t) / DAY)); }
  private stepYard(c: Company) {
    const s = this.s;
    for (const r of [...c.recs]) {
      if (r.owner && !r.waiting && s.clock > r.comeT) { const h = (s.clock % DAY) / 60; if (h > 7 && h < 21) { r.waiting = s.t; r.line = this.rng.pick(D.persona(r.who).claim); this.note(c.id, { k: 'say', title: `${r.owner} is at your yard`, text: r.line, id: r.who, data: { rec: r.id } }); } }
      if (r.waiting) { const at = this.staff(c, 'attendant')[0]; if ((at && s.t - r.waiting > 14) || (!c.human && s.t - r.waiting > 20)) this.settle(c, r, at && at.service < 55 ? 'firm' : 'fair', at?.name); else if (s.t - r.waiting > 150) { r.waiting = 0; r.comeT = s.clock + this.rng.range(300, 900); c.sat = clamp(c.sat - 2, 0, 100); this.note(c.id, { k: 'toast', tone: 'bad', text: `${r.owner} got tired of waiting at the yard.` }); } }
      if (!r.owner && !r.titled && s.clock - r.t > DAY * 1.5 && (!c.human || this.staff(c, 'manager').length)) this.command(c.id, { c: 'title', rec: r.id });
      if (r.titled && s.clock > r.comeT) { const v = this.veh(r.veh), base = D.CAR_MODELS[r.model].value * 0.095 * (v ? v.cond / 100 : 0.8), bid = base * this.rng.range(0.6, 1.45); if (bid >= base * r.reserve * 0.95) { this.post(c, 'Auctions', bid, `Auctioned ${D.CAR_MODELS[r.model].name}`); this.record(c, `Lien sale: ${r.plate} sold for ${money(bid)}`); this.note(c.id, { k: 'toast', tone: 'good', text: `${D.CAR_MODELS[r.model].name} sold at auction for ${money(bid)}.` }); this.clearRec(c, r); } else { r.comeT = s.clock + 480; this.note(c.id, { k: 'toast', tone: 'info', text: `${D.CAR_MODELS[r.model].name} missed its reserve. Relisted for later today.` }); } }
      const y = c.yards[r.yard]; if (y && !r.titled && this.rng.chance(0.0000035 * (3 - y.sec) * c.recs.length * MIN_PER_SEC)) { this.note(c.id, { k: 'toast', tone: 'bad', text: `Someone cut the fence and drove off in a ${D.CAR_MODELS[r.model].name}. Security would help.` }); this.record(c, `Theft: ${r.plate}`); this.post(c, 'Penalties', -260, 'Stolen vehicle claim'); this.clearRec(c, r); }
    }
  }
  private clearRec(c: Company, r: YardRec) { const i = c.recs.indexOf(r); if (i >= 0) c.recs.splice(i, 1); const v = this.veh(r.veh); if (v) this.drop(v); }
  private settle(c: Company, r: YardRec, how: string, by?: string) {
    const fee = this.yardFee(r), p = D.persona(r.who), m = how === 'firm' ? 1 : how === 'fair' ? 0.8 : 0.35, angry = how === 'firm' && this.rng.chance(0.5 / p.patience); const got = Math.round(fee * m * (angry ? 0.9 : 1));
    this.post(c, 'Yard fees', got, `Released ${D.CAR_MODELS[r.model].name}`); c.sat = clamp(c.sat + (how === 'firm' ? (angry ? -2.6 : -0.6) : how === 'fair' ? 0.8 : 2.4), 0, 100); this.record(c, `Released ${r.plate} to ${r.owner}, ${money(got)}${by ? `, handled by ${by}` : ''}`); this.clearRec(c, r); return got;
  }

  // ================================================================ markets
  private restock() {
    const r = this.rng, list: Listing[] = this.s.stock.filter(q => q.used && r.chance(0.35)); const issues = Object.keys(ISSUES);
    while (list.length < 7) { const type = r.weighted(D.TRUCK_TYPES, t => ({ wheel: 4, hook: 3, van: 3, flatbed: 3, offroad: 2, wrecker: 2, heavy: 1, rotator: 0.4 })[t]), cond = r.int(28, 88), miles = r.int(60, 420), issue = r.chance(0.5 - cond / 320) ? r.pick(issues) : null; list.push({ id: this.id(), type, used: true, price: Math.round(D.TRUCKS[type].price * (0.36 + 0.34 * cond / 100) * clamp(1 - miles / 1400, 0.65, 1) / 100) * 100, cond, miles, issue, seen: [], note: r.pick(['One careful owner, six careless ones', 'Runs great, says Rhonda', 'Smells faintly of tacos', 'Cosmetic damage only, allegedly', 'Former movie extra', 'Sold as seen, seen as sold', 'New floor mats']) }); }
    this.s.stock = list;
  }
  person(role: Role): Emp { const r = this.rng, q = () => Math.round(clamp(r.range(28, 74) + r.range(-6, 14), 20, 92)), e: Emp = { id: this.id(), co: -1, name: `${r.pick(D.FIRST)} ${r.pick(D.LAST)}`, role, drive: q(), recover: q(), reliab: q(), service: q(), xp: 0, salary: 0, morale: r.int(68, 88), truck: null, shift: 'day', zone: -1, cat: 'any', trait: r.pick(D.TRAITS), jobs: 0, since: this.s?.day || 1 }; const key = role === 'driver' ? (e.drive + e.recover) / 2 : role === 'mechanic' ? e.recover : e.service; e.salary = Math.round(D.ROLES[role].base * (0.6 + key / 115) / 5) * 5; return e; }
  private recruit() { const keep = this.s.cands.filter(() => this.rng.chance(0.4)); const roles: Role[] = ['driver', 'driver', 'driver', 'driver', 'mechanic', 'attendant', 'dispatcher', 'sales', 'manager', 'driver']; for (const r of roles) if (keep.filter(k => k.role === r).length < (r === 'driver' ? 5 : 2)) keep.push(this.person(r)); this.s.cands = keep.slice(0, 14); }

  // ================================================================ automatic dispatch and rival brains
  private dispatch(c: Company) {
    if (!c.auto.on && c.human) return; if (--c.autoT > 0) return; const disp = this.staff(c, 'dispatcher').length, center = Object.values(this.s.props).some(p => p.co === c.id && p.kind === 'dispatch'); c.autoT = Math.round((disp ? 3 : 8) * (center ? 0.6 : 1));
    let cap = c.human ? 2 + disp * 6 : 30; const f = this.fleet(c); cap -= f.filter(t => t.job !== null && !this.isPlayer(t)).length;
    for (const t of f) {
      if (cap <= 0) break; if (t.job !== null || this.isPlayer(t) || (t.task && t.task.kind !== 'home') || (c.human && c.ptruck === t.id && !this.activeDriver(t))) continue; const e = this.activeDriver(t); if (!e) continue; if (t.cond < 18 && !t.nav) { if (c.cash > this.repairCost(t)) this.command(c.id, { c: 'repair', truck: t.id }); continue; }
      let best: Job | null = null, top = 0; const age = c.human ? 2 : c.style === 'aggressive' ? 4 : 7;
      for (const j of this.s.jobs) { if (j.status !== 'open' || !this.visible(j, c) || this.s.t - j.born < (j.only === c.id ? 1 : age + (t.id * 7 % 6)) || !this.tierOk(c, j) || this.canDo(t, j)) continue; const d = hyp(j.x - t.body.x, j.z - t.body.z) / 1000; if (!j.contract && (j.pay < c.auto.minPay || d > c.auto.maxKm)) continue; if (e.zone >= 0 && j.district !== e.zone) continue; if (e.cat === 'contract' ? !j.contract : e.cat !== 'any' && D.JOBS[j.type].cap !== e.cat) continue; const q = j.pay / (0.55 + d * 1.6) * (j.contract && c.auto.contractsFirst ? 3 : 1) * (j.exp - this.s.clock < 40 ? 0.5 : 1); if (q > top) { top = q; best = j; } }
      if (best && this.claim(c, best.id, t.id).ok) { cap--; if (c.human) this.note(c.id, { k: 'radio', text: `${e.name.split(' ')[0]} is rolling to a ${D.JOBS[best.type].name.toLowerCase()} in ${DISTRICTS[best.district].name}.` }); }
    }
  }
  private think(c: Company) {
    if (--c.think > 0) return; c.think = 18 + this.rng.int(0, 10); const s = this.s, f = this.fleet(c), cap = D.TIERS[c.tier].fleet, day = s.clock / DAY; const cushion = 1200 + f.length * 450;
    for (const t of f) if (t.job === null && !t.nav && t.cond < 45 && c.cash > this.repairCost(t) + 400) this.command(c.id, { c: 'repair', truck: t.id });
    for (const k of s.contracts) if (k.until && !(c.id in k.bids)) { const d = D.CONTRACTS.find(q => q.id === k.id)!; if (!this.canBid(c, d) && s.contracts.filter(q => q.holder === c.id).length < 1 + f.length / 2 && this.rng.chance(0.5)) this.command(c.id, { c: 'bid', id: k.id, price: c.style === 'cheap' ? this.rng.range(0.8, 0.95) : c.style === 'premium' ? this.rng.range(1, 1.15) : this.rng.range(0.88, 1.08) }); }
    const idle = f.filter(t => !s.emps.some(e => e.truck === t.id)); for (const t of idle) { const p = s.cands.filter(e => e.role === 'driver').sort((a, b) => b.drive + b.recover - a.drive - a.recover)[0]; if (p && c.cash > 700) { this.command(c.id, { c: 'hire', emp: p.id }); const e = s.emps.find(q => q.id === p.id); if (e) { e.truck = t.id; e.shift = this.rng.chance(0.55) ? 'all' : this.rng.chance(0.75) ? 'day' : 'night'; } } }
    if (f.length < cap && day > 0.5 && !idle.length && this.rng.chance(0.6)) {
      const want: TruckType[] = c.style === 'heavy' ? ['wrecker', 'heavy', 'rotator', 'flatbed', 'wheel'] : c.style === 'premium' ? ['flatbed', 'rotator', 'wheel'] : c.style === 'cheap' ? ['hook', 'wheel', 'van'] : ['wheel', 'flatbed', 'wrecker', 'offroad', 'heavy', 'van', 'rotator'], ty = this.rng.pick(want.filter(t => D.TRUCKS[t].tier <= c.tier)); if (ty) { const u = s.stock.find(q => q.type === ty && q.cond > 45), pr = D.TRUCKS[ty].price; if (u && c.cash > u.price + cushion) this.command(c.id, { c: 'buy', id: u.id }); else if (c.cash > pr * 0.2 + cushion + pr * 0.06) this.command(c.id, { c: 'buynew', type: ty, finance: true }); }
    } else if (c.cash > 26000 && this.rng.chance(0.25)) { const lots = this.city.pois.filter(p => p.kind === 'lot' && !s.props[p.id] && (p.price! + 12000) < c.cash * 0.7); if (lots.length) this.command(c.id, { c: 'buylot', poi: this.rng.pick(lots).id, kind: this.rng.pick(['yard', 'office', 'garage', 'repair', 'dispatch'] as PropKind[]) }); }
    else if (f.length > 3 && c.cash > 4000 && this.rng.chance(0.3)) { const need: Role = !this.staff(c, 'mechanic').length ? 'mechanic' : !this.staff(c, 'attendant').length ? 'attendant' : !this.staff(c, 'sales').length ? 'sales' : 'manager', p = s.cands.find(e => e.role === need); if (p && this.staff(c, need).length < 1) this.command(c.id, { c: 'hire', emp: p.id }); }
    for (const e of this.staff(c)) if (!e.owner && e.morale < 38 && c.cash > 1500) this.command(c.id, { c: 'raise', emp: e.id });
    const t = this.rng.pick(f); if (t && c.cash > 9000 && this.rng.chance(0.2)) this.command(c.id, { c: 'upgrade', truck: t.id, id: this.rng.pick(['engine', 'winch', 'trans', 'susp', 'kit']) });
  }

  // ================================================================ commands: everything a client may ask for
  command(coId: number, m: Cmd): Result {
    const c = this.co(coId), s = this.s; if (!c) return { ok: false, msg: 'No company.' }; if (s.over && m.c !== 'look') return { ok: false, msg: 'The season is over.' };
    const no = (msg: string): Result => ({ ok: false, msg }), yes = (msg?: string): Result => ({ ok: true, msg }), free = s.cfg.mode === 'free', T = () => { const t = this.truck(Number(m.truck)); return t && t.co === c.id ? t : null; }, pay = (n: number) => c.cash >= n;
    switch (m.c) {
      case 'claim': return this.claim(c, Number(m.job), m.truck === undefined ? c.ptruck : Number(m.truck));
      case 'abandon': { const t = T() || this.truck(c.ptruck); const j = this.job(t?.job ?? null); if (!j || !t || t.co !== c.id) return no('No job to cancel.'); this.release(j, 'Job cancelled.', 1.5); return yes(); }
      case 'assist': { const t = this.truck(c.ptruck), j = this.job(t?.job ?? null); if (!t || !j || j.status !== 'claimed' || t.op || t.assist || this.onsite(t, j)) return no('Nothing to line up with.'); const v = this.veh(j.veh)!, b = t.body, d = hyp(v.x - b.x, v.z - b.z); if (d > 32 || Math.abs(v.y - b.y) > 4) return no('Get closer first.'); if (Math.abs(b.vf) > 5) return no('Slow down first.'); const r = this.reach(t, j); t.assist = { x: v.x + Math.cos(v.h) * r, z: v.z + Math.sin(v.h) * r, h: b.h + angDiff(v.h, b.h), t: 0, T: clamp(d * 0.16, 1.4, 3.6), x0: b.x, z0: b.z, h0: b.h }; return yes(); }
      case 'lights': { const t = this.truck(c.ptruck); if (t) t.lights = !!m.on; return yes(); }
      case 'horn': { const t = this.truck(c.ptruck); if (t) { t.horn = s.t; for (const a of this.traffic.cars) if (hyp(a.x - t.body.x, a.z - t.body.z) < 30 && a.nav.lane === 0 && !a.nav.cn) { const e = this.city.edges[a.nav.edge]; if (this.city.lanes(e, a.nav.dir) > 1) a.nav.lane = 1; } } return yes(); }
      case 'unstuck': { const t = this.truck(c.ptruck); if (!t || t.op) return no('Finish what you are doing first.'); const n = this.city.nearestEdge(t.body.x, t.body.z, t.body.y), along: 1 | -1 = n.e.lanesB === 0 || Math.cos(angDiff(t.body.h, this.city.at(n.e, n.s).h)) >= 0 ? 1 : -1; let p = this.city.pose(n.e, n.s, along, this.city.laneOffset(n.e, 0)); for (let q = 0; q < 12; q++) { p = this.city.pose(n.e, clamp(n.s + (q % 2 ? 1 : -1) * Math.ceil(q / 2) * 9, 3, n.e.len - 3), along, this.city.laneOffset(n.e, 0)); if (!this.obstacles(p, t.id, t.veh).some(o => hyp(o.x - p.x, o.z - p.z) < 8)) break; } Object.assign(t.body, { ...p, vf: 0, vl: 0, yaw: 0, vy: 0 }); t.th = p.h; if (!free) this.post(c, 'Maintenance', -25, 'Pulled back onto the road'); return yes('Back on the road.'); }
      case 'emergencyfuel': { const t = T() || this.truck(c.ptruck)!; if (t.body.fuel > 8) return no('There is still fuel in the tank.'); this.post(c, 'Fuel', -95, 'Emergency fuel can'); t.body.fuel += 25; return yes('A fuel can arrived.'); }
      case 'take': { const t = T(); if (!t) return no('Not your truck.'); if (t.id === c.ptruck) return no('You are already driving it.'); const o = this.truck(c.ptruck); if (o && o.job !== null) return no('Finish or cancel your current job first.'); if (t.job !== null) return no(`${t.name} is out on a job.`); const same = o && hyp(o.body.x - t.body.x, o.body.z - t.body.z) < 60; if (o) { o.op = null; o.assist = null; if (this.activeDriver(o)) { c.ptruck = t.id; this.goHome(o); } else if (!same) { const p = this.slot(this.city.pois[o.home], o.slot, true); Object.assign(o.body, { ...p, vf: 0, vl: 0 }); } } c.ptruck = t.id; t.nav = null; t.task = null; this.agents.delete(t.id); const n = this.city.ground(t.body.x, t.body.z, t.body.y); t.body.y = n.y; return yes(`You are driving ${t.name}.`); }
      case 'hire': { const e = s.cands.find(q => q.id === Number(m.emp)); if (!e) return no('They took another job.'); if (c.tier < D.ROLES[e.role].tier) return no(`Unlocks at ${D.TIERS[D.ROLES[e.role].tier].name}.`); const fee = e.salary; if (!pay(fee)) return no(`Signing costs ${money(fee)}.`); this.post(c, 'Payroll', -fee, `Signed ${e.name}`); s.cands.splice(s.cands.indexOf(e), 1); e.co = c.id; e.since = s.day; s.emps.push(e); if (e.role === 'driver') { const t = this.fleet(c).find(q => q.id !== c.ptruck && !s.emps.some(o => o.truck === q.id)); if (t) e.truck = t.id; } return yes(`${e.name} joined the company.`); }
      case 'fire': { const e = s.emps.find(q => q.id === Number(m.emp) && q.co === c.id && !q.owner); if (!e) return no('Not on your staff.'); const t = this.truck(e.truck); if (t && t.job !== null && this.activeDriver(t) === e) return no('They are on a job. Wait until it is done.'); this.quit(e); return yes(`${e.name} left the company.`); }
      case 'assign': { const e = s.emps.find(q => q.id === Number(m.emp) && q.co === c.id); if (!e) return no('Not on your staff.'); if ('truckId' in m) { const o = this.truck(e.truck); if (o && o.job !== null && this.activeDriver(o) === e) return no('They are on a job right now.'); const id = m.truckId === null ? null : Number(m.truckId); if (id !== null && this.truck(id)?.co !== c.id) return no('Not your truck.'); if (id !== null) for (const q of s.emps) if (q.truck === id && q.id !== e.id && (q.shift === e.shift || q.shift === 'all' || e.shift === 'all')) q.truck = null; e.truck = id; } if (m.shift === 'day' || m.shift === 'night' || m.shift === 'all') e.shift = m.shift; if (Number.isInteger(m.zone)) e.zone = clamp(m.zone as number, -1, DISTRICTS.length - 1); if (['any', 'light', 'lux', 'heavy', 'contract'].includes(m.cat as string)) e.cat = m.cat as Emp['cat']; return yes(); }
      case 'raise': { const e = s.emps.find(q => q.id === Number(m.emp) && q.co === c.id); if (!e) return no('Not on your staff.'); e.salary = Math.round(e.salary * 1.1); e.morale = clamp(e.morale + 15, 0, 100); return yes(`${e.name} appreciates the raise.`); }
      case 'inspect': { const l = s.stock.find(q => q.id === Number(m.id)); if (!l) return no('Already sold.'); if (!pay(120)) return no('An inspection costs $120.'); if (!l.seen.includes(c.id)) { this.post(c, 'Trucks', -120, 'Used truck inspection'); l.seen.push(c.id); } return yes(l.issue ? `Found: ${ISSUES[l.issue].name}. About ${money(ISSUES[l.issue].cost)} to fix.` : 'Clean. No hidden problems.'); }
      case 'buy': case 'buynew': {
        const l = m.c === 'buy' ? s.stock.find(q => q.id === Number(m.id)) : null; if (m.c === 'buy' && !l) return no('Another company bought it.'); const type = (l ? l.type : m.type) as TruckType, def = D.TRUCKS[type]; if (!def) return no('Unknown truck.'); if (!free && c.tier < def.tier) return no(`Unlocks at ${D.TIERS[def.tier].name}.`); if (this.fleet(c).length >= D.TIERS[c.tier].fleet && !free) return no(`Your tier allows ${D.TIERS[c.tier].fleet} trucks.`);
        const price = free ? 0 : l ? l.price : def.price, fin = !!m.finance && !free, down = fin ? Math.round(price * 0.2) : price; if (!pay(down)) return no(`You need ${money(down)}${fin ? ' down' : ''}.`); if (fin && c.rep < 20) return no('Your reputation is too low for financing.'); if (down) this.post(c, 'Trucks', -down, `${fin ? 'Deposit on' : 'Bought'} ${def.name}`);
        const t = this.addTruck(c, type, l ? l.cond : 100, l ? l.miles : 0, l ? l.issue : null); t.price = l ? Math.round(l.price / (0.42 + 0.4 * l.cond / 100) / clamp(1 - l.miles / 900, 0.55, 1)) : def.price; t.known = !l || !l.issue || l.seen.includes(c.id); if (fin) { const left = Math.round((price - down) * 1.12); t.loan = { left, daily: Math.ceil(left / 24) }; } if (l) s.stock.splice(s.stock.indexOf(l), 1); return yes(`${def.name} is at your yard.`);
      }
      case 'sell': { const t = T(); if (!t) return no('Not your truck.'); if (t.id === c.ptruck) return no('You are driving it.'); if (t.job !== null || t.nav) return no('It has to be parked at the yard.'); const v = Math.round(this.value(t) * 0.9), owe = t.loan?.left || 0; this.post(c, 'Asset sales', v, `Sold ${t.name}`); if (owe) this.post(c, 'Truck payments', -owe, `Paid off ${t.name}`); s.stock.push({ id: this.id(), type: t.type, used: true, price: Math.round(this.value(t) * 1.12 / 100) * 100, cond: Math.round(t.cond), miles: Math.round(t.miles), issue: t.issue, seen: [], note: `Traded in by ${c.look.name}` }); this.scrap(t); return yes(`Sold for ${money(v - owe)} after the loan.`.replace(owe ? '' : ' after the loan', '')); }
      case 'repair': { const t = T() || this.truck(c.ptruck)!; if (t.cond > 97 && !t.issue) return no('It is in good shape.'); const shop = this.city.pois.some(p => (p.kind === 'repair' || p.id === c.hq || this.s.props[p.id]?.co === c.id) && hyp(p.x - t.body.x, p.z - t.body.z) < 42), cost = Math.round(this.repairCost(t) * (shop ? 1 : 1.4)); if (t.op) return no('Finish the recovery first.'); if (!pay(cost)) return no(`Repairs cost ${money(cost)}.`); this.post(c, 'Maintenance', -cost, `Repaired ${t.name}${shop ? '' : ' (mobile call-out)'}`); t.cond = 100; t.issue = null; t.known = true; return yes(`${t.name} is fixed. ${money(cost)}${shop ? '' : ' including call-out'}.`); }
      case 'upgrade': { const t = T(), u = D.UPGRADES.find(q => q.id === m.id); if (!t || !u) return no('Unknown upgrade.'); const lv = t.up[u.id] || 0; if (u.types && !u.types.includes(t.type)) return no('Does not fit this truck.'); if (t.type === 'van' && (u.id === 'winch' || u.id === 'kit')) return no('Does not fit the van.'); if (lv >= u.max) return no('Fully upgraded.'); if (c.tier < u.tier && !free) return no(`Unlocks at ${D.TIERS[u.tier].name}.`); const cost = free ? 0 : Math.round(u.price * (1 + lv * 0.7) * Math.max(1, D.TRUCKS[t.type].price / 60000)); if (!pay(cost)) return no(`You need ${money(cost)}.`); if (cost) this.post(c, 'Upgrades', -cost, `${u.name} for ${t.name}`); t.up[u.id] = lv + 1; return yes(`${u.name} fitted.`); }
      case 'paint': { const t = T(); if (!t) return no('Not your truck.'); if (/^#[0-9a-f]{6}$/i.test(String(m.paint))) t.paint = String(m.paint); if (/^#[0-9a-f]{6}$/i.test(String(m.accent))) t.accent = String(m.accent); if (D.DECALS.includes(m.decal as never)) t.decal = m.decal as string; if (m.name) t.name = cleanName(m.name, 18) || t.name; return yes(); }
      case 'look': { const L = (m.look || {}) as Partial<Look>; if (L.name) c.look.name = cleanName(L.name) || c.look.name; if (/^#[0-9a-f]{6}$/i.test(L.color || '')) c.look.color = L.color!; if (/^#[0-9a-f]{6}$/i.test(L.accent || '')) c.look.accent = L.accent!; if (D.LOGOS.includes(L.logo as never)) c.look.logo = L.logo!; if (D.DECALS.includes(L.decal as never)) c.look.decal = L.decal!; if (m.all) for (const t of this.fleet(c)) { t.paint = c.look.color; t.accent = c.look.accent; t.decal = c.look.decal; } return yes('Company identity updated.'); }
      case 'buylot': { const p = this.city.pois[Number(m.poi)], k = m.kind as PropKind; if (!p || p.kind !== 'lot' || !D.PROPS[k]) return no('Not for sale.'); if (s.props[p.id]) return no('Already owned.'); const cost = p.price! + D.PROPS[k].build; if (!pay(cost)) return no(`You need ${money(cost)}.`); this.post(c, 'Property', -cost, `${D.PROPS[k].name}, ${p.name}`); s.props[p.id] = { co: c.id, kind: k }; if (k === 'yard') c.yards.push({ poi: p.id, lv: 0, sec: 0 }); this.news(`${c.look.name} opened a ${D.PROPS[k].name.toLowerCase()} in ${DISTRICTS[p.district].name}.`); return yes(`${D.PROPS[k].name} opened.`); }
      case 'selllot': { const id = Number(m.poi), p = s.props[id]; if (!p || p.co !== c.id || id === c.hq) return no('You cannot sell that.'); if (this.fleet(c).some(t => t.home === id)) return no('Move the trucks based there first.'); if (p.kind === 'yard') { const i = c.yards.findIndex(y => y.poi === id); if (c.recs.some(r => r.yard === i)) return no('Clear the vehicles stored there first.'); c.yards.splice(i, 1); for (const r of c.recs) if (r.yard > i) r.yard--; } const v = this.propValue(id); this.post(c, 'Asset sales', v, `Sold ${this.city.pois[id].name}`); delete s.props[id]; return yes(`Sold for ${money(v)}.`); }
      case 'base': { const t = T(), id = Number(m.poi); if (!t || s.props[id]?.co !== c.id) return no('Not your property.'); t.home = id; t.slot = this.fleet(c).filter(q => q.home === id && q !== t).length; if (!t.nav && t.job === null && !this.isPlayer(t) && this.activeDriver(t)) this.goHome(t); return yes(`${t.name} is now based at ${this.city.pois[id].name}.`); }
      case 'yardup': { const y = c.yards[Number(m.yard) || 0]; if (!y) return no('No such yard.'); const sec = m.what === 'sec', lv = sec ? y.sec : y.lv; if (lv >= (sec ? 3 : 2)) return no('Fully upgraded.'); const cost = (sec ? 2600 : 5200) * (lv + 1); if (!pay(cost)) return no(`You need ${money(cost)}.`); this.post(c, 'Property', -cost, sec ? 'Yard security' : 'Yard expansion'); if (sec) y.sec++; else y.lv++; return yes(sec ? 'Security improved.' : 'Four more spaces ready.'); }
      case 'release': { const r = c.recs.find(q => q.id === Number(m.rec)); if (!r || !r.waiting) return no('Nobody is waiting for that vehicle.'); const how = String(m.how), got = this.settle(c, r, ['firm', 'fair', 'waive'].includes(how) ? how : 'fair'); return yes(`Released. Collected ${money(got)}.`); }
      case 'title': { const r = c.recs.find(q => q.id === Number(m.rec)); if (!r || r.titled) return no('Already processed.'); if (r.owner) return no('Someone still plans to collect this one.'); if (s.clock - r.t < DAY) return no('City rules: hold unclaimed vehicles one full day first.'); if (!pay(40)) return no('Title paperwork costs $40.'); this.post(c, 'Overhead', -40, 'Title paperwork'); r.titled = true; r.reserve = clamp(Number(m.reserve) || 1, 0.6, 1.3); r.comeT = s.clock + this.rng.range(180, 420); this.record(c, `Lien filed: ${r.plate}`); return yes('Listed for the next lien sale.'); }
      case 'bid': { const k = s.contracts.find(q => q.id === m.id), d = D.CONTRACTS.find(q => q.id === m.id); if (!k || !d || !k.until) return no('Bidding is closed.'); const w = this.canBid(c, d); if (w) return no(w + '.'); const p = Number(m.price); if (!(p >= 0.7 && p <= 1.3)) return no('Bids run from 70% to 130% of the standard rate.'); k.bids[c.id] = Math.round(p * 100) / 100; return yes(`Bid submitted at ${Math.round(p * 100)}% of the standard rate.`); }
      case 'dropcontract': { const k = s.contracts.find(q => q.id === m.id && q.holder === c.id); if (!k) return no('Not your contract.'); c.rep = clamp(c.rep - 4, 0, 100); this.reopen(k, 30); return yes('Contract ended early.'); }
      case 'pricing': { const p = Number(m.v); if (!(p >= 0.75 && p <= 1.35)) return no('Prices run from 75% to 135%.'); c.pricing = Math.round(p * 100) / 100; return yes(); }
      case 'auto': { if ('on' in m) c.auto.on = !!m.on; if ('minPay' in m) c.auto.minPay = clamp(Number(m.minPay) || 0, 0, 2000); if ('maxKm' in m) c.auto.maxKm = clamp(Number(m.maxKm) || 3, 0.3, 3); if ('contractsFirst' in m) c.auto.contractsFirst = !!m.contractsFirst; return yes(); }
      case 'loan': { const a = Number(m.amount); if (![5000, 15000, 40000].includes(a)) return no('Unknown loan.'); if (c.loans.reduce((q, l) => q + l.left, 0) + a > Math.max(12000, c.worth * 0.8)) return no('The bank wants to see a stronger company first.'); this.post(c, 'Loans', a, 'Bank loan'); const left = Math.round(a * 1.14); c.loans.push({ id: this.id(), label: 'Bank loan', left, daily: Math.ceil(left / 12) }); return yes(`${money(a)} deposited.`); }
      case 'payloan': { const l = c.loans.find(q => q.id === Number(m.id)); if (!l) return no('No such loan.'); if (!pay(l.left)) return no(`You need ${money(l.left)}.`); this.post(c, 'Loans', -l.left, `Paid off ${l.label.toLowerCase()}`); c.loans.splice(c.loans.indexOf(l), 1); return yes('Paid in full.'); }
      case 'restructure': { if (c.cash >= 0) return no('Restructuring is only for companies in the red.'); const debt = -c.cash + 2500; this.post(c, 'Loans', debt, 'Restructuring'); const all = c.loans.reduce((a, l) => a + l.left, 0) + Math.round(debt * 1.2); c.loans = [{ id: this.id(), label: 'Restructured debt', left: all, daily: Math.ceil(all / 24) }]; c.rep = clamp(c.rep - 8, 0, 100); c.red = 0; return yes('Debts rolled into one long, low payment. You have working cash again.'); }
    }
    return no('Unknown command.');
  }

  // ================================================================ human connections
  setOnline(co: number, on: boolean) {
    const c = this.co(co); if (!c?.human) return; c.online = on; const t = this.truck(c.ptruck); this.inputs.delete(co); if (t && !on) { t.op = null; t.assist = null; t.body.vf = t.body.vl = 0; const j = this.job(t.job); if (j) { j.claimT += 0; } }
  }

  // ================================================================ views sent to clients
  snap(co: number) {
    const c = this.co(co), t = this.truck(c.ptruck), s = this.s, px = t?.body.x || 0, pz = t?.body.z || 0, r2 = (n: number) => Math.round(n * 100) / 100, near = (x: number, z: number, d: number) => Math.abs(x - px) < d && Math.abs(z - pz) < d;
    const cars: number[][] = []; for (const a of this.traffic.cars) if (near(a.x, a.z, 340)) cars.push([a.id, r2(a.x), r2(a.y), r2(a.z), r2(a.h), r2(a.nav.v), a.model, a.color, a.brake ? 1 : 0]);
    const trucks: (number | string)[][] = []; for (const q of s.trucks) if (q.id === t?.id || near(q.body.x, q.body.z, 420)) { const b = q.body, op = q.op || (q.task?.kind === 'work' ? 1 : 0); trucks.push([q.id, r2(b.x), r2(b.y), r2(b.z), r2(b.h), r2(b.vf), r2(b.st), q.lights || op ? 1 : 0, op ? 1 : 0, q.veh ?? -1, s.t - q.horn < 0.6 ? 1 : 0]); }
    const vehs: number[][] = []; for (const v of s.vehs) if (near(v.x, v.z, 300)) vehs.push([v.id, r2(v.x), r2(v.y), r2(v.z), r2(v.h), v.model, v.color, v.state === 'scene' ? 0 : v.state === 'towed' ? 1 : 2, v.rev ? 1 : 0, v.flip ? 1 : 0, Math.round(v.cond)]);
    return { t: s.t, clock: s.clock, wet: r2(s.weather.wet), rain: r2(s.weather.rain), wx: s.weather.kind, cars, trucks, vehs, me: t ? { id: t.id, type: t.type, up: t.up, issue: t.known ? t.issue : null, cond: Math.round(t.cond), body: { ...t.body }, th: t.th, load: t.veh !== null ? this.veh(t.veh)!.model : -1, veh: t.veh, vcond: t.veh !== null ? Math.round(this.veh(t.veh)!.cond) : 100, op: t.op, assist: !!t.assist, prompt: this.prompt(c, t), job: t.job, hustle: t.hustle, combo: t.combo, lights: t.lights, ack: this.inputs.get(co)?.ack || 0, tank: this.spec(t).tank } : null };
  }
  /** Slow-changing business data, split into sections so the server only resends what moved. */
  view(co: number) {
    const c = this.co(co), s = this.s;
    return {
      me: { id: c.id, look: c.look, cash: c.cash, loans: c.loans, rep: Math.round(c.rep), sat: Math.round(c.sat), done: c.done, missed: c.missed, tier: c.tier, worth: c.worth, share: c.share, pricing: c.pricing, auto: c.auto, ptruck: c.ptruck, hq: c.hq, chapter: c.chapter, red: c.red, yards: c.yards.map((y, i) => ({ ...y, cap: this.yardCap(y), used: c.recs.filter(r => r.yard === i).length })) },
      books: { books: c.books, tx: c.tx, hist: c.hist, records: c.records },
      recs: c.recs.map(r => ({ id: r.id, model: r.model, color: r.color, plate: r.plate, type: r.type, days: Math.max(0, Math.floor((s.clock - r.t) / DAY)), fee: this.yardFee(r), owner: r.owner, who: r.who, line: r.line, waiting: r.waiting ? 1 : 0, titled: r.titled, ready: s.clock - r.t >= DAY, yard: r.yard })),
      fleet: this.fleet(c).map(t => ({ id: t.id, type: t.type, name: t.name, cond: Math.round(t.cond), miles: Math.round(t.miles), fuel: Math.round(t.body.fuel / this.spec(t).tank * 100), issue: t.known ? t.issue : null, hidden: !t.known, up: t.up, paint: t.paint, accent: t.accent, decal: t.decal, loan: t.loan, value: this.value(t), fix: this.repairCost(t), home: t.home, job: t.job, x: Math.round(t.body.x), z: Math.round(t.body.z), status: this.isPlayer(t) ? 'You are driving' : t.job !== null ? ({ toJob: 'Heading to call', work: 'Hooking up', toDest: 'Delivering', drop: 'Unloading' } as Record<string, string>)[t.task?.kind || ''] || 'On a job' : t.task?.kind === 'broken' ? 'Broken down' : t.task?.kind === 'fuel' || t.task?.kind === 'refuel' ? 'Getting fuel' : t.nav ? 'Returning to base' : this.activeDriver(t) ? 'Ready' : s.emps.some(e => e.truck === t.id) ? 'Driver off shift' : 'No driver' })),
      paints: s.trucks.map(t => [t.id, t.type, t.paint, t.accent, t.decal, t.co, t.up.bar || 0, t.up.wheels || 0]),
      crew: this.staff(c).map(e => ({ ...e, on: this.onShift(e) })), cands: s.cands,
      jobs: s.jobs.filter(j => (j.status === 'open' && this.visible(j, c)) || j.co === c.id && (j.status === 'claimed' || j.status === 'active')).map(j => ({ id: j.id, type: j.type, x: Math.round(j.x), z: Math.round(j.z), y: Math.round(j.y), edge: j.edge, s: Math.round(j.s), dir: j.dir, side: j.side, district: j.district, model: this.veh(j.veh)!.model, color: this.veh(j.veh)!.color, veh: j.veh, pay: Math.round(j.pay * (j.contract ? s.contracts.find(k => k.id === j.contract)!.price : c.pricing)) + j.bonus, mins: j.mins, exp: Math.round(j.exp), diff: j.diff, comp: j.comp, who: j.who, cname: j.cname, line: j.line, status: j.status, truck: j.truck, claimT: j.claimT, arriveT: j.arriveT, only: j.only === c.id && !j.contract, contract: j.contract, dest: j.dest, onsite: j.onsite, bonus: j.bonus })),
      contracts: s.contracts.map(k => ({ id: k.id, holder: k.holder, price: k.price, ends: k.ends, done: k.done, misses: k.misses, mine: k.bids[c.id] ?? null, bids: Object.keys(k.bids).length, until: k.until, opens: k.opens })),
      stock: s.stock.map(l => ({ ...l, issue: l.seen.includes(c.id) ? l.issue : undefined, seen: l.seen.includes(c.id) })),
      world: { day: s.day, mode: s.cfg.mode, days: s.cfg.days, event: s.event, weather: s.weather.kind, news: s.news, props: s.props, over: s.over },
      ranks: s.cos.map(q => ({ id: q.id, name: q.look.name, color: q.look.color, accent: q.look.accent, logo: q.look.logo, boss: q.human ? '' : q.boss, human: q.human, online: q.online, tier: q.tier, worth: Math.round(q.worth / 100) * 100, rep: Math.round(q.rep), share: q.share, score: q.score, trucks: this.fleet(q).length, contracts: s.contracts.filter(k => k.holder === q.id).length })),
      map: { rivals: s.trucks.filter(t => t.co !== c.id && (t.nav || this.isPlayer(t))).map(t => [t.co, Math.round(t.body.x), Math.round(t.body.z)]), shares: DISTRICTS.map((_d, i) => s.cos.map(q => Math.round(this.influence(q, i) * 10) / 10)) },
    };
  }
}
export type Snap = ReturnType<Sim['snap']>;
export type View = ReturnType<Sim['view']>;

export const newOp = (job: number, steps: Step[], assisted: boolean, drop: boolean): Op => ({ job, steps, i: 0, t: 0, p: 0, ten: 0.35, q: 0, cd: 0.35, assisted, drop, flash: 0 });
export const needle = (st: Step, t: number) => 0.5 - 0.5 * Math.cos(t * (st.sp || 0.5) * TAU);
/** Recovery mini-steps advance with the player's own input stream, so connection lag never costs them a bonus. */
export function stepOp(o: Op, act: boolean, press: boolean, dt: number) {
  o.cd = Math.max(0, o.cd - dt); o.flash = Math.max(0, o.flash - dt); if (o.cd > 0) return; const st = o.steps[o.i]; if (!st) return; o.t += dt;
  const next = (q: number) => { o.q += q; o.i++; o.t = 0; o.p = 0; o.ten = 0.35; o.cd = 0.45; o.flash = q > 0.9 ? 0.45 : 0; };
  if (st.k === 'gauge') { if (press) { const d = Math.abs(needle(st, o.t) - st.c!); next(d < st.w! / 2 ? 1 : d < st.w! ? 0.6 : 0.25); } }
  else if (st.k === 'taps') { if (press) { o.p += 1 / st.n!; if (o.p > 0.999) next(1); } }
  else { o.ten = clamp(o.ten + (act ? 0.62 : -0.95) * dt, 0, 1); if (act) o.p += (o.ten > 0.45 && o.ten < 0.92 ? 0.62 : 0.26) * (st.sp || 1) * dt; if (o.ten >= 1) { o.ten = 0.3; o.p = Math.max(0, o.p - 0.08); o.q -= 0.2; o.cd = 0.4; } if (o.p >= 1) next(1); }
}
export { NO_INPUT, money };
export type { Body };
