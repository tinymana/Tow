/**
 * Multiplayer server. Each room owns one authoritative Sim; clients send steering and requests, never results.
 * Rooms are saved to SQLite so companies survive disconnects and restarts.
 */
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { WebSocketServer, WebSocket } from 'ws';
import { Sim } from '../shared/sim';
import { RIVALS } from '../shared/data';
import type { Cmd, Config, Look, Mode } from '../shared/types';

const PORT = Number(process.env.PORT || 8080), DB = process.env.DATABASE_FILE || 'tow.db', DIST = resolve(process.env.STATIC_DIR || 'dist'), ORIGINS = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean), MAX_ROOMS = Number(process.env.MAX_ROOMS || 24);
const db = new DatabaseSync(DB); db.exec('PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS rooms (code TEXT PRIMARY KEY, public INTEGER, world TEXT NOT NULL, seats TEXT NOT NULL, updated INTEGER NOT NULL)');
const putRoom = db.prepare('INSERT INTO rooms (code, public, world, seats, updated) VALUES (?,?,?,?,?) ON CONFLICT(code) DO UPDATE SET world=excluded.world, seats=excluded.seats, updated=excluded.updated'), getRoom = db.prepare('SELECT * FROM rooms WHERE code=?');

interface Client { ws: WebSocket; co: number; sent: Record<string, string>; room: Room; budget: number; alive: boolean }
class Room {
  clients = new Map<number, Client>(); last = performance.now(); acc = 0; empty = Date.now(); frame = 0; saveT = 0;
  constructor(public code: string, public sim: Sim, public open: boolean, public seats: Record<string, number>) {}
  get humans() { return this.sim.s.cos.filter(c => c.human).length; }
  step(now: number) {
    if (!this.clients.size) { this.last = now; return; } this.acc = Math.min(this.acc + (now - this.last) / 1000, 0.25); this.last = now; while (this.acc >= 1 / 60) { this.acc -= 1 / 60; this.sim.step(); }
    for (const n of this.sim.notes) for (const c of this.clients.values()) if (n.co === -1 || n.co === c.co) send(c.ws, { t: 'note', n }); this.sim.notes.length = 0; this.frame++;
    if (this.frame % 2 === 0) for (const c of this.clients.values()) if (c.ws.bufferedAmount < 200000) send(c.ws, { t: 'snap', s: this.sim.snap(c.co) }); // 15 per second
    if (this.frame % 20 === 0) for (const c of this.clients.values()) this.view(c); this.saveT++; if (this.saveT > 30 * 30) this.save();
  }
  /** Only sections that changed go over the wire. */
  view(c: Client) { const v = this.sim.view(c.co) as Record<string, unknown>, d: Record<string, unknown> = {}; let n = 0; for (const k of Object.keys(v)) { const j = JSON.stringify(v[k]); if (c.sent[k] !== j) { c.sent[k] = j; d[k] = v[k]; n++; } } if (n) send(c.ws, { t: 'view', v: d }); }
  save() { this.saveT = 0; putRoom.run(this.code, this.open ? 1 : 0, this.sim.save(), JSON.stringify(this.seats), Date.now()); }
  leave(c: Client) { if (this.clients.get(c.co) !== c) return; this.clients.delete(c.co); this.sim.setOnline(c.co, false); if (!this.clients.size) { this.empty = Date.now(); this.save(); } }
}
const rooms = new Map<string, Room>(), send = (ws: WebSocket, m: unknown) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const code = () => { const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; let s = ''; do { s = Array.from(randomBytes(5), b => A[b % A.length]).join(''); } while (rooms.has(s) || getRoom.get(s)); return s; };
function openRoom(cfg: Partial<Config> & { public?: boolean }): Room | string {
  if (rooms.size >= MAX_ROOMS) return 'The server is full. Try again in a few minutes.'; const mode: Mode = cfg.mode === 'season' ? 'season' : 'empire', days = Math.min(30, Math.max(1, Math.round(Number(cfg.days) || 5))), rivals = Math.min(7, Math.max(0, Math.round(Number(cfg.rivals ?? 7))));
  const sim = new Sim({ mode, days, rivals, seed: randomBytes(4).readUInt32LE() }); sim.density = 24; const r = new Room(code(), sim, !!cfg.public, {}); rooms.set(r.code, r); return r;
}
function findRoom(c: string): Room | null { const k = c.toUpperCase().trim(), r = rooms.get(k); if (r) return r; const row = getRoom.get(k) as { world: string; seats: string; public: number } | undefined; if (!row || rooms.size >= MAX_ROOMS) return null; try { const q = new Room(k, Sim.load(row.world), !!row.public, JSON.parse(row.seats)); rooms.set(k, q); return q; } catch (e) { console.error('Could not restore room', k, e); return null; } }
/** AI companies fill empty seats once the first player is in, and hand a seat over when a person joins a full city. */
function seat(r: Room, look: Partial<Look>): number | null {
  const s = r.sim; if (s.s.cos.length < 8 && !(s.s.cos.length > 0 && s.s.cos.length >= 1 + s.s.cfg.rivals + 0)) return s.addCompany(look, true).id; if (s.s.cos.length < 8) return s.addCompany(look, true).id;
  const bots = s.s.cos.filter(c => !c.human).sort((a, b) => a.worth - b.worth); if (!bots.length) return null; const c = bots[0]; c.human = true; c.boss = 'You'; for (const e of s.s.emps) if (e.co === c.id && e.owner) { e.owner = false; e.salary = 140; } s.command(c.id, { c: 'look', look: { name: look.name || c.look.name, color: look.color, accent: look.accent, logo: look.logo, decal: look.decal } as unknown as Record<string, unknown>, all: true }); const t = s.fleet(c).find(q => q.job === null) || s.fleet(c)[0]; c.ptruck = t.id; for (const e of s.s.emps) if (e.truck === t.id) e.truck = null; if (t.nav && t.job === null) { t.nav = null; t.task = null; s.agents.delete(t.id); } return c.id;
}

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.webp': 'image/webp', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.json': 'application/json' };
const http = createServer((q, a) => {
  const url = new URL(q.url || '/', 'http://x'); a.setHeader('Access-Control-Allow-Origin', '*'); a.setHeader('X-Content-Type-Options', 'nosniff'); if (url.pathname === '/health') { a.setHeader('content-type', 'application/json'); a.end(JSON.stringify({ ok: true, rooms: rooms.size, players: [...rooms.values()].reduce((n, r) => n + r.clients.size, 0) })); return; }
  if (url.pathname === '/rooms') { a.setHeader('content-type', 'application/json'); a.end(JSON.stringify([...rooms.values()].filter(r => r.open && r.clients.size && r.humans < 8 && !r.sim.s.over).map(r => ({ code: r.code, players: r.clients.size, mode: r.sim.s.cfg.mode, day: r.sim.s.day, days: r.sim.s.cfg.days })))); return; }
  let path: string; try { path = normalize(decodeURIComponent(url.pathname)); } catch { a.statusCode = 400; a.end(); return; } let f = join(DIST, path); if (!f.startsWith(DIST)) { a.statusCode = 403; a.end(); return; } if (!existsSync(f) || statSync(f).isDirectory()) f = join(DIST, 'index.html'); if (!existsSync(f)) { a.statusCode = 404; a.end('Tow Truck Tycoon server is running. Build the client with "npm run build" to serve it here.'); return; } a.setHeader('content-type', TYPES[extname(f)] || 'application/octet-stream'); if (f.includes('assets')) a.setHeader('cache-control', 'public,max-age=31536000,immutable'); a.end(readFileSync(f));
});
const wss = new WebSocketServer({ server: http, maxPayload: 16384, verifyClient: ({ origin }: { origin: string }) => !ORIGINS.length || ORIGINS.includes(origin) });
wss.on('connection', ws => {
  let me: Client | null = null; const timer = setTimeout(() => { if (!me) ws.close(); }, 10000);
  ws.on('message', raw => {
    let m: Record<string, unknown>; try { m = JSON.parse(raw.toString()); } catch { ws.close(); return; } if (!m || typeof m !== 'object') return;
    if (!me) {
      if (m.t !== 'join') return; const look = (typeof m.look === 'object' && m.look ? m.look : {}) as Partial<Look>, refuse = (msg: string) => { send(ws, { t: 'refused', msg }); setTimeout(() => ws.close(), 200); }; let r: Room | null | string = null;
      if (m.create && typeof m.create === 'object') r = openRoom(m.create as Partial<Config>); else if (m.quick) r = [...rooms.values()].filter(q => q.open && q.clients.size && q.humans < 8 && !q.sim.s.over).sort((a, b) => b.clients.size - a.clients.size)[0] || openRoom({ mode: 'empire', rivals: 7, public: true }); else if (typeof m.room === 'string') r = findRoom(m.room); if (!r) return refuse('No room with that code.'); if (typeof r === 'string') return refuse(r);
      let token = typeof m.token === 'string' ? m.token : '', co: number | null = token && token in r.seats ? r.seats[token] : null; const fresh = !r.sim.s.cos.length; if (co === null) { co = seat(r, look); if (co === null) return refuse('All eight seats in that room are taken.'); token = randomBytes(18).toString('hex'); r.seats[token] = co; } if (fresh) for (const q of RIVALS.slice(0, r.sim.s.cfg.rivals)) r.sim.addCompany({}, false, q);
      const old = r.clients.get(co); if (old) { r.clients.delete(co); old.ws.close(); } me = { ws, co, sent: {}, room: r, budget: 40, alive: true }; r.clients.set(co, me); r.sim.setOnline(co, true); send(ws, { t: 'joined', co, room: r.code, token, ack: 0 }); send(ws, { t: 'snap', s: r.sim.snap(co) }); r.view(me); r.save(); return;
    }
    const s = me.room.sim; if (m.t === 'in' && Array.isArray(m.q)) { for (const q of m.q.slice(0, 40)) if (Array.isArray(q) && Number.isSafeInteger(q[0])) s.pushInput(me.co, q[0], { th: +q[1] || 0, br: +q[2] || 0, st: +q[3] || 0, hb: !!(q[4] & 1), act: !!(q[4] & 2) }); }
    else if (m.t === 'cmd' && m.c && typeof m.c === 'object') { if (me.budget <= 0) { send(ws, { t: 'res', id: m.id, r: { ok: false, msg: 'Slow down a moment.' } }); return; } me.budget--; let r; try { r = s.command(me.co, m.c as Cmd); } catch (e) { console.error(e); r = { ok: false, msg: 'That did not work.' }; } send(ws, { t: 'res', id: m.id, r }); me.room.view(me); } else if (m.t === 'ping') send(ws, { t: 'pong', at: m.at });
  });
  ws.on('pong', () => { if (me) me.alive = true; }); ws.on('close', () => { clearTimeout(timer); if (me) me.room.leave(me); }); ws.on('error', () => ws.close());
});
setInterval(() => { const now = performance.now(); for (const r of rooms.values()) try { r.step(now); } catch (e) { console.error('Room', r.code, e); } }, 1000 / 30);
setInterval(() => { for (const [k, r] of rooms) { for (const c of r.clients.values()) c.budget = Math.min(40, c.budget + 12); if (!r.clients.size && Date.now() - r.empty > 120000) { r.save(); rooms.delete(k); } } }, 1000);
setInterval(() => { for (const r of rooms.values()) for (const c of r.clients.values()) { if (!c.alive) { c.ws.terminate(); continue; } c.alive = false; c.ws.ping(); } }, 15000);
const stop = () => { for (const r of rooms.values()) r.save(); db.close(); process.exit(0); }; process.on('SIGTERM', stop); process.on('SIGINT', stop);
http.listen(PORT, () => console.log(`Tow Truck Tycoon server on :${PORT}`));
