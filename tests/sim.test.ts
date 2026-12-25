import { describe, expect, it } from 'vitest';
import { DISTRICTS, getCity } from '../shared/city';
import { Sim, needle } from '../shared/sim';
import * as D from '../shared/data';
import { NO_INPUT, type Input } from '../shared/vehicle';
import type { Company, Config } from '../shared/types';

const city = getCity();
const world = (cfg: Partial<Config> = {}, rivals = 7) => { const s = new Sim({ mode: 'empire', seed: 11, ...cfg }); s.addCompany({ name: 'Player One' }, true); for (const r of D.RIVALS.slice(0, rivals)) s.addCompany({}, false, r); return s; };
const run = (s: Sim, sec: number, each?: () => void) => { for (let i = 0; i < sec * 60; i++) { s.step(); if (each && i % 30 === 0) each(); } };
const until = (s: Sim, ok: () => boolean, max: number) => { for (let i = 0; i < max * 60; i++) { if (ok()) return i / 60; s.step(); } return ok() ? max : -1; };
let seq = 0;
/** Plays the recovery steps perfectly through the input stream. */
const workOp = (s: Sim, co: number) => { const t = s.truck(s.co(co).ptruck)!; let tog = false; for (let i = 0; i < 6000 && t.op; i++) { const o = t.op, st = o.steps[o.i]; let act = false; if (st && o.cd <= 0) { if (st.k === 'gauge') act = Math.abs(needle(st, o.t + 1 / 60) - st.c!) < st.w! * 0.3; else if (st.k === 'taps') act = tog = !tog; else act = o.ten < 0.86; } s.pushInput(co, ++seq, { ...NO_INPUT, act }); s.step(); } };
const place = (s: Sim, co: number, x: number, y: number, z: number, h: number) => Object.assign(s.truck(s.co(co).ptruck)!.body, { x, y, z, h, vf: 0, vl: 0, yaw: 0 });
const press = (s: Sim, co: number) => { for (const act of [false, true, false]) { s.pushInput(co, ++seq, { ...NO_INPUT, act }); s.step(); } };
/** Full job for a player-driven truck, with the driving replaced by a teleport. */
const playJob = (s: Sim, co: number, id: number) => { const c = s.co(co), t = s.truck(c.ptruck)!, j = s.job(id)!, v = s.veh(j.veh)!, r = s.reach(t, j); place(s, co, v.x + Math.cos(v.h) * r, v.y, v.z + Math.sin(v.h) * r, v.h); press(s, co); workOp(s, co); if (j.status === 'done') return; const p = city.pois[j.dest]; place(s, co, p.zx, p.y, p.zz, p.rot); press(s, co); workOp(s, co); };

describe('city', () => {
  it('can be driven from every road to every other road without U-turns', () => {
    const dirs = city.edges.flatMap(e => (e.lanesB ? [[e.id, 1], [e.id, -1]] : [[e.id, 1]]) as [number, 1 | -1][]); let bad = 0;
    for (let i = 0; i < dirs.length; i += 3) for (let j = 0; j < dirs.length; j += 2) if (!city.route(dirs[i][0], dirs[i][1], 1, dirs[j][0], 10, dirs[j][1])) bad++; expect(bad).toBe(0);
  });
  it('has reachable lots, eight starter yards and every required place', () => {
    for (const p of city.pois) expect(city.route(0, 1, 5, p.edge, p.s, p.side), p.name).not.toBeNull(); expect(city.pois.filter(p => p.kind === 'yard')).toHaveLength(8);
    for (const k of ['police', 'repair', 'cardealer', 'airport', 'construction', 'parking', 'mall', 'apartments', 'gas', 'lot']) expect(city.pois.some(p => p.kind === k), k).toBe(true); expect(new Set(city.edges.map(e => e.kind))).toEqual(new Set(['arterial', 'street', 'freeway', 'ramp', 'mountain'])); expect(DISTRICTS).toHaveLength(12);
  });
  it('separates freeway decks from the streets below', () => { const e = city.edges.find(q => q.kind === 'freeway' && city.at(q, q.len / 2).y > 6)!, p = city.at(e, e.len / 2); expect(city.ground(p.x, p.z, p.y).y).toBeCloseTo(p.y, 0); expect(city.ground(p.x, p.z, 0).y).toBeLessThan(0.5); });
});

describe('jobs and money', () => {
  it('gives a public job to one company only', () => {
    const s = new Sim({ seed: 3 }); s.addCompany({ name: 'A' }, true); s.addCompany({ name: 'B' }, true); const j = s.spawnJob({ type: 'illegal' })!; expect(s.command(0, { c: 'claim', job: j.id }).ok).toBe(true); expect(s.command(1, { c: 'claim', job: j.id }).ok).toBe(false); expect(j.co).toBe(0); expect(s.truck(s.co(1).ptruck)!.job).toBeNull();
  });
  it('pays exactly once, whoever asks and however often', () => {
    const s = new Sim({ seed: 3 }); s.addCompany({ name: 'A' }, true); s.addCompany({ name: 'B' }, true); const j = s.spawnJob({ type: 'illegal' })!; s.command(0, { c: 'claim', job: j.id }); const a = s.co(0), b = s.co(1), t = s.truck(a.ptruck)!, a0 = a.cash, b0 = b.cash; expect(s.complete(j, t)).toBe(false); playJob(s, 0, j.id); expect(j.status).toBe('done'); const paid = a.cash - a0; expect(paid).toBeGreaterThan(100);
    expect(s.complete(j, t)).toBe(false); expect(s.complete(j, s.truck(b.ptruck)!)).toBe(false); expect(a.cash - a0).toBe(paid); expect(b.cash).toBe(b0);
  });
  it('every job type can be claimed, hooked and delivered by a suitable truck', () => {
    const truckFor: Record<string, D.TruckType> = { light: 'wheel', lux: 'flatbed', heavy: 'heavy', rotator: 'rotator', offroad: 'offroad' };
    for (const type of D.JOB_TYPES) { const s = new Sim({ seed: 40, mode: 'free' }); s.addCompany({ name: 'A' }, true); const c = s.co(0), j = s.spawnJob({ type })!; expect(j, type).toBeTruthy(); const cls = D.CAR_MODELS[s.veh(j.veh)!.model].cls, cap = D.JOBS[type].cap; s.command(0, { c: 'buynew', type: truckFor[cap === 'light' ? cls : cap] }); s.command(0, { c: 'take', truck: s.fleet(c)[1].id }); const r = s.command(0, { c: 'claim', job: j.id }); expect(r.ok, `${type}: ${r.msg}`).toBe(true); playJob(s, 0, j.id); expect(j.status, type).toBe('done'); }
  });
  it('fixes a flat on the spot with a service van', () => { const s = new Sim({ seed: 9, mode: 'free' }); s.addCompany({ name: 'A' }, true); s.command(0, { c: 'buynew', type: 'van' }); s.command(0, { c: 'take', truck: s.fleet(s.co(0))[1].id }); const j = s.spawnJob({ type: 'flat' })!; expect(s.command(0, { c: 'claim', job: j.id }).ok).toBe(true); playJob(s, 0, j.id); expect(j.status).toBe('done'); });
  it('rejects forged and malformed commands without moving money', () => {
    const s = world(), c = s.co(0), cash = c.cash, theirs = s.fleet(s.co(1))[0].id; const bad = [{ c: 'sell', truck: theirs }, { c: 'claim', job: 99999 }, { c: 'claim', job: s.s.jobs[0].id, truck: theirs }, { c: 'loan', amount: 1e9 }, { c: 'loan', amount: NaN }, { c: 'pricing', v: 50 }, { c: 'pricing', v: 'x' }, { c: 'bid', id: 'chp', price: -4 }, { c: 'buynew', type: 'rotator' }, { c: 'buynew', type: '__proto__' }, { c: 'upgrade', truck: theirs, id: 'engine' }, { c: 'buylot', poi: -1, kind: 'yard' }, { c: 'selllot', poi: c.hq }, { c: 'release', rec: 1, how: 'firm' }, { c: 'paint', truck: theirs, paint: '#000000' }, { c: 'complete' }, { c: 'cash', amount: 5 }, { c: 'restructure' }];
    for (const m of bad) expect(s.command(0, m).ok, JSON.stringify(m)).toBe(false); expect(c.cash).toBe(cash);
  });
});

describe('a living city with eight companies', () => {
  const s = world({ mode: 'season', days: 99 }), seen: string[] = []; const idle: Record<number, number> = {}; let worst = 0; let done = 0;
  it('runs three days with sound books, unique vehicles and no stuck trucks', () => {
    const c = s.co(0); s.post(c, 'Loans', 60000, 'test float'); s.command(0, { c: 'buynew', type: 'wheel' }); const e = s.s.cands.find(q => q.role === 'driver')!; s.command(0, { c: 'hire', emp: e.id }); s.command(0, { c: 'assign', emp: e.id, shift: 'all' });
    const check = () => { for (const q of s.s.cos) if (s.audit(q) !== 0) seen.push(`books ${q.id}`); const ids = s.s.vehs.map(v => v.id); if (new Set(ids).size !== ids.length) seen.push('duplicate vehicle'); const tow = s.s.trucks.filter(t => t.veh !== null).map(t => t.veh); if (new Set(tow).size !== tow.length) seen.push('vehicle on two trucks'); for (const r of s.s.cos.flatMap(q => q.recs)) if (tow.includes(r.veh)) seen.push('vehicle in yard and on truck'); const jobs = s.s.trucks.filter(t => t.job !== null).map(t => t.job); if (new Set(jobs).size !== jobs.length) seen.push('job on two trucks'); for (const q of s.s.cos) for (let i = 0; i < q.yards.length; i++) if (s.yardFree(q, i) < 0) seen.push('yard over capacity');
      for (const t of s.s.trucks) { const a = s.agents.get(t.id); if (a && !a.nav.arrived && a.nav.v < 0.3) { idle[t.id] = (idle[t.id] || 0) + 0.5; worst = Math.max(worst, idle[t.id]); } else idle[t.id] = 0; if (a) { const n = city.nearestEdge(t.body.x, t.body.z, t.body.y); if (n.d > n.e.hw + 16) seen.push(`truck ${t.id} off road ${n.d.toFixed(0)}`); } } };
    run(s, 960 * 3, check); expect([...new Set(seen)]).toEqual([]); expect(worst).toBeLessThan(75);
  }, 240000);
  it('has employees and rivals finishing real jobs', () => { done = s.s.cos.reduce((a, c) => a + c.done, 0); expect(done).toBeGreaterThan(40); expect(s.co(0).done).toBeGreaterThan(2); expect(s.s.emps.find(e => e.co === 0)!.jobs).toBeGreaterThan(2); expect(s.s.cos.slice(1).every(c => c.done > 2)).toBe(true); });
  it('stays fast with every company running a full fleet', () => {
    for (const c of s.s.cos) { while (s.fleet(c).length < 9) { const t = s.addTruck(c, 'wheel', 90, 10, null), e = s.person('driver'); e.co = c.id; e.truck = t.id; e.shift = 'all'; s.s.emps.push(e); } } expect(s.s.trucks.length).toBeGreaterThanOrEqual(72); run(s, 40); const t0 = performance.now(); run(s, 20); const ms = (performance.now() - t0) / 1200; expect(s.agents.size).toBeGreaterThan(20); expect(ms).toBeLessThan(2.5);
  }, 60000);
  it('saves and reloads to the same business', () => {
    const j = s.save(), r = Sim.load(j); for (const c of s.s.cos) { const q = r.co(c.id); expect(q.cash).toBe(c.cash); expect(r.fleet(q).length).toBe(s.fleet(c).length); expect(r.staff(q).length).toBe(s.staff(c).length); expect(q.recs).toEqual(c.recs); expect(r.audit(q)).toBe(0); } expect(r.s.contracts).toEqual(s.s.contracts); const before = r.s.cos.reduce((a, c) => a + c.done, 0); r.setOnline(0, true); run(r, 240); expect(r.s.cos.reduce((a, c) => a + c.done, 0)).toBeGreaterThan(before); expect(() => Sim.load('{"v":0}')).toThrow();
  }, 60000);
});

describe('contracts, yard and business rules', () => {
  const rich = (s: Sim, c: Company) => { s.post(c, 'Loans', 400000, 'float'); c.tier = 5; c.rep = 90; };
  it('awards a bid, sends exclusive calls and pays the contract rate', () => {
    const s = world({}, 2), c = s.co(0); rich(s, c); const k = s.s.contracts.find(q => q.id === 'arroyo')!; k.opens = 0; run(s, 2); expect(k.until).toBeGreaterThan(0); expect(s.command(0, { c: 'bid', id: 'arroyo', price: 0.8 }).ok).toBe(true); expect(until(s, () => k.holder >= 0, 300)).toBeGreaterThan(0); expect(k.holder).toBe(0); s.co(0).auto.on = false;
    expect(until(s, () => s.s.jobs.some(j => j.contract === 'arroyo' && j.status === 'open'), 400)).toBeGreaterThanOrEqual(0); const j = s.s.jobs.find(q => q.contract === 'arroyo' && q.status === 'open')!; expect(s.command(1, { c: 'claim', job: j.id, truck: s.fleet(s.co(1))[0].id }).ok).toBe(false); expect(s.command(0, { c: 'claim', job: j.id }).ok).toBe(true); playJob(s, 0, j.id); expect(j.status).toBe('done'); expect(k.done).toBe(1); expect(c.books.some(b => (b.cats.Contracts || 0) > 0)).toBe(true);
  }, 60000);
  it('takes a contract away after repeated misses', () => { const s = world({}, 1), c = s.co(0); rich(s, c); c.auto.on = false; const k = s.s.contracts.find(q => q.id === 'pd')!; k.holder = 0; k.ends = 1e9; k.nextJob = 0; expect(until(s, () => k.holder !== 0, 2400)).toBeGreaterThan(0); expect(c.books.some(b => (b.cats.Penalties || 0) < 0)).toBe(true); }, 60000);
  it('runs the impound yard from intake to release and auction', () => {
    const s = world({}, 0), c = s.co(0); s.post(c, 'Loans', 5000, 'float'); for (let i = 0; i < 6; i++) { const j = s.spawnJob({ type: i % 2 ? 'abandoned' : 'illegal' })!; expect(s.command(0, { c: 'claim', job: j.id }).ok).toBe(true); playJob(s, 0, j.id); expect(j.status).toBe('done'); } expect(c.recs).toHaveLength(6); expect(new Set(c.recs.map(r => r.slot)).size).toBe(6); const r = c.recs[0]; r.owner = 'Test Owner'; r.comeT = 0; s.s.clock = 24 * 60 * 1 + 600; expect(until(s, () => r.waiting > 0, 20)).toBeGreaterThanOrEqual(0); const cash = c.cash; expect(s.command(0, { c: 'release', rec: r.id, how: 'fair' }).ok).toBe(true); expect(c.cash).toBeGreaterThan(cash); expect(s.command(0, { c: 'release', rec: r.id, how: 'fair' }).ok).toBe(false);
    const u = c.recs[0]; u.owner = null; u.t = s.s.clock; expect(s.command(0, { c: 'title', rec: u.id }).ok).toBe(false); u.t -= 1500; expect(s.command(0, { c: 'title', rec: u.id, reserve: 0.6 }).ok).toBe(true); expect(until(s, () => !c.recs.includes(u), 900)).toBeGreaterThan(0); expect(c.books.some(b => (b.cats.Auctions || 0) > 0)).toBe(true); expect(s.audit(c)).toBe(0);
  }, 60000);
  it('buys, finances, upgrades, repairs, repaints and sells trucks', () => { const s = world({}, 0), c = s.co(0); rich(s, c); expect(s.command(0, { c: 'buynew', type: 'flatbed', finance: true }).ok).toBe(true); const t = s.fleet(c)[1]; expect(t.loan!.left).toBeGreaterThan(0); const p = s.spec(t).power; expect(s.command(0, { c: 'upgrade', truck: t.id, id: 'engine' }).ok).toBe(true); expect(s.spec(t).power).toBeGreaterThan(p); t.cond = 40; expect(s.command(0, { c: 'repair', truck: t.id }).ok).toBe(true); expect(t.cond).toBe(100); s.command(0, { c: 'paint', truck: t.id, paint: '#123456' }); expect(t.paint).toBe('#123456'); expect(s.command(0, { c: 'sell', truck: t.id }).ok).toBe(true); expect(s.fleet(c)).toHaveLength(1); expect(s.audit(c)).toBe(0); });
  it('lets a company in the red restructure and carry on', () => { const s = world({}, 0), c = s.co(0); s.post(c, 'Overhead', -20000, 'disaster'); expect(s.command(0, { c: 'restructure' }).ok).toBe(true); expect(c.cash).toBeGreaterThan(0); expect(c.loans).toHaveLength(1); });
  it('ends a season on time with a full ranking', () => { const s = world({ mode: 'season', days: 1 }); run(s, 700); expect(s.s.over).toBe(true); const n = s.notes.find(q => q.k === 'over')!; expect((n.data as unknown[]).length).toBe(8); }, 60000);
});

describe('driving', () => {
  it('accelerates, stops, reverses and burns fuel', () => { const s = world({}, 0), t = s.truck(s.co(0).ptruck)!, e = city.edges.find(q => q.name === 'Harbor Boulevard' && q.len > 130)!, p = city.pose(e, 20, 1, 1.75); s.traffic.spawnAround = () => {}; s.traffic.cars.length = 0; place(s, 0, p.x, p.y, p.z, p.h); const go = (i: Partial<Input>, sec: number) => { for (let k = 0; k < sec * 60; k++) { s.pushInput(0, ++seq, { ...NO_INPUT, ...i }); s.step(); } }; const f = t.body.fuel; go({ th: 1 }, 3); const v = t.body.vf; expect(v).toBeGreaterThan(8); expect(t.body.fuel).toBeLessThan(f); go({ br: 1 }, 1.4); expect(t.body.vf).toBeLessThan(v / 2); go({ br: 1 }, 3); expect(t.body.vf).toBeLessThan(-1); });
  it('cannot be sped up by flooding the server with input', () => { const s = world({}, 0), t = s.truck(s.co(0).ptruck)!, e = city.edges.find(q => q.name === 'Harbor Boulevard' && q.len > 130)!, p = city.pose(e, 20, 1, 1.75); place(s, 0, p.x, p.y, p.z, p.h); for (let k = 0; k < 120; k++) { for (let q = 0; q < 20; q++) s.pushInput(0, ++seq, { ...NO_INPUT, th: 99 }); s.step(); } expect(t.body.vf).toBeLessThan(14); expect(Math.hypot(t.body.x - p.x, t.body.z - p.z)).toBeLessThan(26); });
  it('frees a truck wedged into a building', () => { const s = world({}, 0), b = city.buildings.find(q => q.style === 'tower')!; place(s, 0, b.x, 0, b.z, 0); expect(s.command(0, { c: 'unstuck' }).ok).toBe(true); const t = s.truck(s.co(0).ptruck)!, n = city.nearestEdge(t.body.x, t.body.z, t.body.y); expect(n.d).toBeLessThan(n.e.hw); });
  it('keeps trucks on elevated freeways', () => { const s = world({}, 0), t = s.truck(s.co(0).ptruck)!, e = city.edges.find(q => q.kind === 'freeway' && q.len > 100 && city.at(q, q.len / 2).y > 6)!, p = city.pose(e, e.len / 2, 1, 0); s.traffic.spawnAround = () => {}; place(s, 0, p.x, p.y, p.z, p.h + 0.9); let low = 99; for (let k = 0; k < 240; k++) { s.pushInput(0, ++seq, { ...NO_INPUT, th: 1 }); s.step(); low = Math.min(low, t.body.y); } expect(low).toBeGreaterThan(4); });
});
