import type { Body } from './vehicle';
import type { Nav } from './traffic';
import type { Cat, JobType, PropKind, Role, TruckType } from './data';

export type Mode = 'empire' | 'season' | 'career' | 'free';
export interface Look { name: string; color: string; accent: string; logo: string; decal: string }
export interface Config { mode: Mode; days: number; rivals: number; seed: number }
export interface Step { k: 'gauge' | 'hold' | 'taps'; label: string; c?: number; w?: number; sp?: number; n?: number }
export interface Op { job: number; steps: Step[]; i: number; t: number; p: number; ten: number; q: number; cd: number; assisted: boolean; drop: boolean; flash: number }
export interface Task { kind: 'toJob' | 'work' | 'toDest' | 'drop' | 'home' | 'fuel' | 'refuel' | 'broken'; t: number }
export interface Truck {
  id: number; co: number; type: TruckType; name: string; body: Body; nav: Nav | null; home: number; slot: number; cond: number; miles: number; issue: string | null; known: boolean;
  up: Record<string, number>; paint: string; accent: string; decal: string; loan: { left: number; daily: number } | null; task: Task | null; job: number | null; veh: number | null; th: number;
  op: Op | null; assist: null | { x: number; z: number; h: number; t: number; T: number; x0: number; z0: number; h0: number }; lights: boolean; horn: number; actPrev: boolean; hitCd: number; hustle: number; combo: number; comboT: number; q: number; price: number;
}
export interface Emp { id: number; co: number; name: string; role: Role; drive: number; recover: number; reliab: number; service: number; xp: number; salary: number; morale: number; truck: number | null; shift: 'day' | 'night' | 'all'; zone: number; cat: 'any' | 'light' | 'lux' | 'heavy' | 'contract'; trait: string; owner?: boolean; jobs: number; since: number }
export interface Job {
  id: number; type: JobType; edge: number; s: number; dir: 1 | -1; side: 1 | -1; x: number; y: number; z: number; h: number; district: number; veh: number; pay: number; mins: number; exp: number; diff: number; comp: string; who: string; cname: string; line: string;
  status: 'open' | 'claimed' | 'active' | 'done' | 'expired'; co: number; truck: number; claimT: number; arriveT: number; only: number; onlyUntil: number; contract: string | null; dest: number; born: number; paid: boolean; onsite: boolean; block: boolean; bonus: number;
}
export interface Veh { id: number; job: number; model: number; color: number; x: number; y: number; z: number; h: number; cond: number; state: 'scene' | 'towed' | 'yard' | 'gone'; rev: boolean; flip: boolean }
export interface YardRec { id: number; veh: number; model: number; color: number; plate: string; type: JobType; day: number; t: number; rate: number; owner: string | null; who: string; line: string; comeT: number; waiting: number; yard: number; slot: number; titled: boolean; reserve: number }
export interface DayBook { day: number; cats: Partial<Record<Cat, number>> }
export interface Loan { id: number; label: string; left: number; daily: number }
export interface Company {
  id: number; look: Look; human: boolean; online: boolean; style: string; boss: string; cash: number; start: number; loans: Loan[]; rep: number; sat: number; done: number; missed: number; tier: number; best: number; books: DayBook[]; tx: { t: number; cat: Cat; amt: number; memo: string }[];
  yards: { poi: number; lv: number; sec: number }[]; recs: YardRec[]; pricing: number; auto: { on: boolean; minPay: number; maxKm: number; contractsFirst: boolean }; ptruck: number; worth: number; hist: number[]; chapter: number; think: number; autoT: number; bankrupt: number; records: { t: number; text: string }[]; red: number; score: number; share: number; hq: number; streak: number;
}
export interface ContractState { id: string; holder: number; price: number; ends: number; done: number; misses: number; bids: Record<number, number>; until: number; nextJob: number; opens: number; term: number }
export interface Listing { id: number; type: TruckType; used: boolean; price: number; cond: number; miles: number; issue: string | null; seen: number[]; note: string }
export interface CityEvent { id: string; name: string; text: string; end: number; district: number }
export interface World {
  v: number; t: number; tick: number; clock: number; day: number; cfg: Config; rng: number; nid: number; cos: Company[]; trucks: Truck[]; emps: Emp[]; jobs: Job[]; vehs: Veh[]; contracts: ContractState[]; stock: Listing[]; cands: Emp[]; event: CityEvent | null; nextEvent: number; weather: { kind: string; until: number; wet: number; rain: number }; shares: number[][]; props: Record<number, { co: number; kind: PropKind }>; over: boolean; news: { t: number; text: string }[];
}
/** Messages the simulation pushes to a company (or everyone when co is -1). */
export interface Note { co: number; k: 'toast' | 'say' | 'radio' | 'pay' | 'event' | 'report' | 'sfx' | 'over' | 'tier' | 'goal'; text?: string; title?: string; tone?: 'good' | 'bad' | 'info'; id?: string; data?: unknown; x?: number; z?: number }
export type Cmd = { c: string; [k: string]: unknown };
export interface Result { ok: boolean; msg?: string }
