/**
 * The game client talks to a Session and never cares which kind it has.
 * LocalSession runs the full simulation in the browser. RemoteSession predicts your truck and trusts the server for the rest.
 */
import { Sim, Snap, View, specOf, loadOf, stepOp } from '../../shared/sim';
import { D } from './gamedata';
import { DT, Body, Input, NO_INPUT, Obstacle, newBody, stepBody, towPose } from '../../shared/vehicle';
import { angDiff, hyp } from '../../shared/math';
import type { Cmd, Config, Look, Note, Op, Result, Truck } from '../../shared/types';
import { getCity } from '../../shared/city';

export type AnyView = View;
export interface Session {
  kind: 'local' | 'remote'; co: number; snaps: Snap[]; view: AnyView | null; notes: Note[]; ping: number; online: boolean; code: string; reason: string;
  /** Your truck, right now, with no interpolation delay. */
  body: Body | null; op: Op | null; th: number;
  tick(dt: number, input: Input): void; command(c: Cmd): Promise<Result>; pause(on: boolean): void; close(): void; time(): number; lag(): number;
}
export const SAVE_KEY = 'ttt-save-v1';
/** IndexedDB with a graceful fallback: some embedded browsers block storage entirely. */
const db = () => new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open('tow-truck-tycoon', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export async function store(key: string, val: string | null): Promise<boolean> { try { const d = await db(); await new Promise<void>((ok, no) => { const t = d.transaction('kv', 'readwrite'); if (val === null) t.objectStore('kv').delete(key); else t.objectStore('kv').put(val, key); t.oncomplete = () => ok(); t.onerror = () => no(t.error); }); d.close(); return true; } catch { return false; } }
export async function fetchKey(key: string): Promise<string | null> { try { const d = await db(); const v = await new Promise<string | null>((ok, no) => { const r = d.transaction('kv').objectStore('kv').get(key); r.onsuccess = () => ok((r.result as string) ?? null); r.onerror = () => no(r.error); }); d.close(); return v; } catch { return null; } }

export class LocalSession implements Session {
  kind = 'local' as const; co = 0; snaps: Snap[] = []; view: AnyView | null = null; notes: Note[] = []; ping = 0; online = true; code = ''; reason = ''; body: Body | null = null; op: Op | null = null; th = 0; sim: Sim; private acc = 0; private seq = 0; private paused = false; private vt = 0; private st = 0; private saveT = 45; saved = 0;
  constructor(sim: Sim) { this.sim = sim; sim.setOnline(0, true); this.seq = 0; this.push(); this.view = sim.view(0); }
  static start(cfg: Partial<Config>, look: Look, density: number) { const s = new Sim(cfg); s.density = density; s.addCompany(look, true); for (const r of D.RIVALS.slice(0, cfg.rivals ?? 7)) s.addCompany({}, false, r); return new LocalSession(s); }
  private push() { this.snaps.push(this.sim.snap(0)); if (this.snaps.length > 6) this.snaps.shift(); const t = this.sim.truck(this.sim.co(0).ptruck); this.body = t?.body || null; this.op = t?.op || null; this.th = t?.th || 0; }
  time() { return this.sim.s.t; } lag() { return this.paused ? 0 : this.acc; }
  tick(dt: number, input: Input) {
    if (this.paused) return; this.acc = Math.min(this.acc + dt, 0.1); let n = 0; while (this.acc >= DT && n < 7) { this.acc -= DT; n++; this.sim.pushInput(0, ++this.seq, input); this.sim.step(); if (this.sim.s.tick % 4 === 0) this.push(); } const t = this.sim.truck(this.sim.co(0).ptruck); this.body = t?.body || null; this.op = t?.op || null; this.th = t?.th || 0;
    if (this.sim.notes.length) { for (const q of this.sim.notes) if (q.co === 0 || q.co === -1) this.notes.push(q); this.sim.notes.length = 0; }
    this.vt -= dt; if (this.vt <= 0) { this.vt = 0.5; this.view = this.sim.view(0); } this.st += dt; if (this.st > this.saveT) { this.st = 0; void this.save(); }
  }
  async save() { const ok = await store(SAVE_KEY, this.sim.save()); if (ok) this.saved = Date.now(); return ok; }
  async command(c: Cmd) { const r = this.sim.command(0, c); this.view = this.sim.view(0); this.push(); return r; }
  pause(on: boolean) { this.paused = on; if (on) void this.save(); } close() { void this.save(); }
}

export interface JoinOpts { url: string; look: Look; room?: string; create?: Partial<Config> & { public: boolean }; quick?: boolean; token?: string }
export class RemoteSession implements Session {
  kind = 'remote' as const; co = -1; snaps: Snap[] = []; view: AnyView | null = null; notes: Note[] = []; ping = 0; online = false; code = ''; reason = ''; body: Body | null = null; op: Op | null = null; th = 0; private ws!: WebSocket; private acc = 0; private seq = 0; private pend: { seq: number; i: Input }[] = []; private out: [number, Input][] = []; private sendT = 0; private waits = new Map<number, (r: Result) => void>(); private cid = 1; private offset = 0; private act = false; private closed = false; private tries = 0; private err = { x: 0, z: 0, h: 0 }; private sim: Body | null = null; private city = getCity(); private pt = 0;
  constructor(private o: JoinOpts, private onJoin: (ok: boolean, msg?: string) => void) { this.connect(); }
  private connect() {
    let ws: WebSocket; try { ws = new WebSocket(this.o.url); } catch { this.onJoin(false, 'That server address does not look right.'); return; } this.ws = ws;
    ws.onopen = () => ws.send(JSON.stringify({ t: 'join', look: this.o.look, room: this.code || this.o.room, create: this.code ? undefined : this.o.create, quick: this.code ? undefined : this.o.quick, token: this.o.token }));
    ws.onmessage = e => this.recv(JSON.parse(e.data as string)); ws.onerror = () => { if (this.co < 0) this.onJoin(false, 'Could not reach the multiplayer server.'); };
    ws.onclose = () => { this.online = false; if (this.closed || this.co < 0) return; this.reason = 'Reconnecting'; if (this.tries++ < 30) setTimeout(() => this.connect(), Math.min(5000, 500 * this.tries)); else this.reason = 'Connection lost'; };
  }
  private recv(m: { t: string; [k: string]: unknown }) {
    if (m.t === 'joined') { this.co = m.co as number; this.code = m.room as string; this.o.token = m.token as string; this.online = true; this.tries = 0; this.reason = ''; this.pend = []; this.seq = m.ack as number || 0; this.sim = null; this.view = null; this.sections = {}; try { localStorage.setItem('ttt-token', JSON.stringify({ url: this.o.url, room: this.code, token: this.o.token })); } catch { /* storage may be blocked */ } this.onJoin(true); }
    else if (m.t === 'refused') { this.closed = true; this.onJoin(false, m.msg as string); this.ws.close(); }
    else if (m.t === 'snap') { const s = m.s as Snap; this.snaps.push(s); if (this.snaps.length > 12) this.snaps.shift(); const now = performance.now() / 1000, off = s.t - now; this.offset = this.offset === 0 || Math.abs(off - this.offset) > 1 ? off : this.offset + (off - this.offset) * 0.05; this.reconcile(s); }
    else if (m.t === 'view') { Object.assign(this.sections, m.v as object); if ('me' in this.sections && 'jobs' in this.sections) this.view = { ...this.sections } as unknown as AnyView; } else if (m.t === 'note') this.notes.push(m.n as Note); else if (m.t === 'res') { this.waits.get(m.id as number)?.(m.r as Result); this.waits.delete(m.id as number); } else if (m.t === 'pong') this.ping = Math.round(performance.now() - (m.at as number));
  }
  private sections: Record<string, unknown> = {};
  time() { return performance.now() / 1000 + this.offset; } lag() { return this.acc; }
  private predict(b: Body, i: Input, s: Snap) { const me = s.me!; if (me.assist || this.op) return; const obs: Obstacle[] = []; for (const c of s.cars) if (Math.abs(c[1] - b.x) < 24 && Math.abs(c[3] - b.z) < 24) { const M = D.CAR_MODELS[c[6]]; obs.push({ id: c[0], x: c[1], y: c[2], z: c[3], h: c[4], hl: M.len / 2, hw: M.wid / 2, v: c[5], mass: M.mass }); } for (const t of s.trucks) if (t[0] !== me.id && Math.abs((t[1] as number) - b.x) < 24 && Math.abs((t[3] as number) - b.z) < 24) obs.push({ id: -5, x: t[1] as number, y: t[2] as number, z: t[3] as number, h: t[4] as number, hl: 3.6, hw: 1.15, v: t[5] as number, mass: 5000 }); for (const v of s.vehs) if (v[0] !== me.veh && Math.abs(v[1] - b.x) < 24 && Math.abs(v[3] - b.z) < 24) { const M = D.CAR_MODELS[v[5]]; obs.push({ id: -1, x: v[1], y: v[2], z: v[3], h: v[4], hl: M.len / 2, hw: M.wid / 2, v: 0, mass: M.mass * 3 }); } const load = loadOf(me.type, Math.max(0, me.load), me.load >= 0), sp = specOf(me as unknown as Truck, s.wet > 0.4 ? 1 : 0, me.load >= 0); stepBody(b, i, sp, load, this.city, { wet: s.wet }, obs, me.cond / 100); if (load) this.th = towPose(b, sp, load, this.th, D.TRUCKS[me.type].bedX).h; }
  private runOp(i: Input) { if (!this.op) { this.act = i.act; return; } const press = i.act && !this.act; this.act = i.act; stepOp(this.op, i.act, press, DT); }
  /** Rewind to the server's truth, replay unacknowledged input, and smooth away whatever is left. */
  private reconcile(s: Snap) {
    const me = s.me; if (!me) { this.sim = null; this.body = null; return; } this.pend = this.pend.filter(p => p.seq > me.ack); const old = this.sim, b = { ...me.body }; this.op = me.op ? JSON.parse(JSON.stringify(me.op)) : null; this.th = me.th; const act = this.act; this.act = this.lastAct(me.ack); for (const p of this.pend) { this.runOp(p.i); this.predict(b, p.i, s); } if (!this.pend.length) this.act = act;
    if (old) { const dx = old.x + this.err.x - b.x, dz = old.z + this.err.z - b.z; if (hyp(dx, dz) < 6) { this.err.x = dx; this.err.z = dz; this.err.h = angDiff(old.h + this.err.h, b.h); } else this.err = { x: 0, z: 0, h: 0 }; } this.sim = b;
  }
  private hist: { seq: number; act: boolean }[] = []; private lastAct(seq: number) { let r = false; for (const h of this.hist) if (h.seq <= seq) r = h.act; return r; }
  tick(dt: number, input: Input) {
    this.acc = Math.min(this.acc + dt, 0.1); const s = this.snaps[this.snaps.length - 1];
    while (this.acc >= DT) { this.acc -= DT; if (!this.online || !s) continue; const i = { ...input, th: Math.round(input.th * 100) / 100, br: Math.round(input.br * 100) / 100, st: Math.round(input.st * 100) / 100 }; this.seq++; this.pend.push({ seq: this.seq, i }); if (this.pend.length > 120) this.pend.shift(); this.hist.push({ seq: this.seq, act: i.act }); if (this.hist.length > 200) this.hist.shift(); this.out.push([this.seq, i]); this.runOp(i); if (this.sim) this.predict(this.sim, i, s); }
    this.sendT += dt; if (this.sendT > 0.033 && this.out.length && this.ws.readyState === 1) { this.sendT = 0; this.ws.send(JSON.stringify({ t: 'in', q: this.out.map(([q, i]) => [q, i.th, i.br, i.st, (i.hb ? 1 : 0) | (i.act ? 2 : 0)]) })); this.out = []; }
    const k = Math.exp(-dt * 9); this.err.x *= k; this.err.z *= k; this.err.h *= k; this.body = this.sim ? { ...this.sim, x: this.sim.x + this.err.x, z: this.sim.z + this.err.z, h: this.sim.h + this.err.h } : null; this.pt += dt; if (this.pt > 3 && this.ws.readyState === 1) { this.pt = 0; this.ws.send(JSON.stringify({ t: 'ping', at: performance.now() })); }
  }
  command(c: Cmd) { return new Promise<Result>(ok => { if (this.ws.readyState !== 1) { ok({ ok: false, msg: 'Not connected.' }); return; } const id = this.cid++; this.waits.set(id, ok); this.ws.send(JSON.stringify({ t: 'cmd', id, c })); setTimeout(() => { if (this.waits.delete(id)) ok({ ok: false, msg: 'The server did not answer.' }); }, 6000); }); }
  pause() { /* the city does not wait for you online */ } close() { this.closed = true; this.ws.close(); }
}
export { NO_INPUT, newBody };
