/** Development-only art viewer: window.shot({...}) renders one still. Not part of the shipped game. */
import { getCity } from '../../../shared/city';
import { Engine, Frame, TruckPose } from '../render/engine';
import { D } from './data';
const city = getCity(), eng = new Engine(document.getElementById('gl') as HTMLCanvasElement, city, (new URLSearchParams(location.search).get('q') as 'high') || 'medium');
const w = window as unknown as Record<string, unknown>; w.city = city; w.eng = eng;
eng.init(async () => {}).then(() => { w.ready = true; });
w.shot = (o: Record<string, any>) => {
  const e = city.edges.find(q => q.name.includes(o.road || 'Ocean Drive') && q.len > (o.min || 90) && (!o.nth || true)) as any, es = city.edges.filter(q => q.name.includes(o.road || 'Ocean Drive') && q.len > (o.min || 90)), ed = es[o.nth || 0] || e, p = city.pose(ed, ed.len * (o.t ?? 0.4), o.dir || 1, o.lat ?? 5.2);
  const tr = (type: string, x: number, y: number, z: number, h: number, id: number, over = {}): TruckPose => ({ id, type: type as never, x, y, z, h, v: o.v ?? 0, st: 0, lights: true, op: 0, load: null, paint: '#f2b417', accent: '#20242a', decal: 'slash', name: 'Old Faithful Towing', logo: 'hook', bar: 1, wheels: 0, brake: false, me: true, horn: false, ...over });
  const me = tr(o.type || 'wheel', p.x, p.y, p.z, p.h + (o.turn || 0), 1, { load: o.load || null, op: o.op || 0, paint: o.paint || '#f2b417', accent: o.accent || '#20242a' }), trucks: TruckPose[] = []; const c = Math.cos(p.h), s = Math.sin(p.h);
  if (o.lineup) D.types.forEach((t, i) => { if (t === (o.type || 'wheel')) return; const f = (i % 4) * 7.5 + 2, g = i > 3 ? -15 : -4; trucks.push(tr(t, p.x + c * f - s * g, p.y, p.z + s * f + c * g, p.h + (o.yaw ?? 0.9), 10 + i, { me: false, paint: D.paints[i], accent: D.accents[i] })); });
  const cars: Frame['cars'] = city.parked.filter(q => Math.hypot(q.x - p.x, q.z - p.z) < 170).slice(0, 90).map((q, i) => ({ id: 5000 + i, x: q.x, y: q.y, z: q.z, h: q.h, v: 0, model: [0, 1, 2, 3, 4, 0, 2, 5, 6][q.seed % 9], color: q.seed % 12, brake: false, mode: 'yard' as const }));
  for (let i = 0; i < 16; i++) { const L = city.pose(ed, Math.max(0, Math.min(ed.len, ed.len * (o.t ?? 0.4) + (i - 5) * 13)), i % 2 ? -1 : 1, 1.7); cars.push({ id: i, x: L.x, y: L.y, z: L.z, h: L.h, v: 9, model: i % 9, color: (i * 5) % 12, brake: i % 3 === 0 }); }
  if (o.load) { const T = D.len[o.type || 'wheel'], back = o.load === 'bed' ? 1.55 : T / 2 + 0.35 + 2.3; cars.push({ id: 99, x: p.x - c * back, y: p.y, z: p.z - s * back, h: p.h, v: 0, model: o.car ?? 5, color: 10, brake: false, mode: o.load, th: p.h }); }
  const people: Frame['people'] = []; for (let i = 0; i < 24; i++) { const q = city.pose(ed, (i * 17) % ed.len, 1, (i % 2 ? 1 : -1) * (ed.hw + 1.8)); people.push({ x: q.x, y: 0.17, z: q.z, h: q.h, walk: 1, shirt: D.paints[i % 8], vest: i % 6 === 0, wave: i % 5 === 0, k: i }); }
  const f: Frame = { hour: o.hour ?? 14, wet: o.wet || 0, rain: o.rain || 0, wx: o.wx || 'clear', me: o.free ? null : me, slip: 0, trucks, cars, people, cones: [], marker: o.marker ? { x: p.x + c * 40, y: p.y, z: p.z + s * 40, c: '#ffc629' } : null, guide: null, route: [], cam: o.cam || 0, look: o.look || 0, sig: 5, police: [] };
  eng.sky.fog.far = eng.sky.far * 1.5; for (let i = 0; i < 90; i++) eng.sky.update(f.hour, Math.min(1, f.rain * 1.15), f.wx, 5); (eng as any).envT = 0; (eng as any).camInit = false; eng.time = 3.05; eng.render(f, 0.016); eng.render(f, 0.016);
  if (o.eye) { const q = eng.cam as any; const rc = (eng as any).camera; (eng as any).camera = () => { q.fov = o.fov || 45; q.position.set(p.x + c * o.eye[0] - s * o.eye[2], p.y + o.eye[1], p.z + s * o.eye[0] + c * o.eye[2]); const a = o.aim || [0, 1.2, 0]; q.lookAt(p.x + c * a[0] - s * a[2], p.y + a[1], p.z + s * a[0] + c * a[2]); q.updateProjectionMatrix(); }; eng.render(f, 0.016); (eng as any).camera = rc; }
  const i = eng.r.info.render; return { draws: i.calls, tris: i.triangles };
};
