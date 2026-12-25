import type { Spec } from './vehicle';

// ---------------------------------------------------------------- customer vehicles (all fictional)
export interface CarModel { name: string; body: 'sedan' | 'hatch' | 'suv' | 'pickup' | 'van' | 'sport' | 'muscle' | 'box' | 'semi'; len: number; wid: number; mass: number; value: number; rare: number; cls: 'light' | 'lux' | 'heavy' }
export const CAR_MODELS: CarModel[] = [
  { name: 'Marlo Civet', body: 'sedan', len: 4.6, wid: 1.82, mass: 1450, value: 9000, rare: 0, cls: 'light' },
  { name: 'Pico Hatchling', body: 'hatch', len: 4.0, wid: 1.74, mass: 1150, value: 6500, rare: 0, cls: 'light' },
  { name: 'Granada Trailhead', body: 'suv', len: 4.85, wid: 1.95, mass: 2050, value: 21000, rare: 0, cls: 'light' },
  { name: 'Brawler 150', body: 'pickup', len: 5.5, wid: 2.0, mass: 2250, value: 24000, rare: 0.1, cls: 'light' },
  { name: 'Hauly Cargo', body: 'van', len: 5.4, wid: 2.0, mass: 2400, value: 17000, rare: 0.3, cls: 'light' },
  { name: 'Vespera GTX', body: 'sport', len: 4.45, wid: 1.96, mass: 1500, value: 185000, rare: 0.86, cls: 'lux' },
  { name: '’69 Stallion', body: 'muscle', len: 4.9, wid: 1.9, mass: 1650, value: 52000, rare: 0.8, cls: 'lux' },
  { name: 'QuikDash Box Truck', body: 'box', len: 7.4, wid: 2.3, mass: 6200, value: 38000, rare: 0.75, cls: 'heavy' },
  { name: 'Longhorn Semi', body: 'semi', len: 8.6, wid: 2.5, mass: 11500, value: 98000, rare: 0.88, cls: 'heavy' },
];
export const CAR_COLORS = ['#d9dde0', '#1d2126', '#8d949b', '#b3202a', '#1f4f9c', '#f2f0e9', '#3d5a45', '#6d2f3a', '#c7a35a', '#2f6f7e', '#e2b31b', '#5b4636'];

// ---------------------------------------------------------------- trucks
export type TruckType = 'wheel' | 'hook' | 'flatbed' | 'wrecker' | 'heavy' | 'rotator' | 'offroad' | 'van';
export type Cap = 'light' | 'lux' | 'heavy' | 'rotator' | 'offroad' | 'service';
export interface TruckDef { name: string; make: string; price: number; capacity: number; caps: Cap[]; reliability: number; handling: number; recovery: number; upkeep: number; tier: number; load: 'lift' | 'bed' | 'none'; bedX: number; blurb: string; equip: string[]; spec: Spec }
const sp = (len: number, wid: number, wb: number, mass: number, power: number, top: number, grip: number, steer: number, brake: number, off: number, eff: number, tank: number): Spec => ({ len, wid, wb, mass, power, top, grip, steer, brake, off, eff, tank });
export const TRUCKS: Record<TruckType, TruckDef> = {
  wheel: { name: 'Workhorse 350 Wheel-Lift', make: 'Brawnley', price: 24000, capacity: 3400, caps: ['light'], reliability: 72, handling: 78, recovery: 74, upkeep: 26, tier: 0, load: 'lift', bedX: 0, blurb: 'Honest, quick and slightly dented. Everyone starts here.', equip: ['kit', 'winch', 'dollies'], spec: sp(6.6, 2.15, 3.9, 3400, 5.6, 33, 0.92, 0.62, 9.5, 0.3, 1, 90) },
  hook: { name: 'Old Reliable Hook & Chain', make: 'Kessler', price: 15000, capacity: 4200, caps: ['light'], reliability: 60, handling: 68, recovery: 66, upkeep: 20, tier: 0, load: 'lift', bedX: 0, blurb: 'Cheap and strong. Scratches nice cars, so do not send it to one.', equip: ['kit', 'winch'], spec: sp(6.4, 2.15, 3.8, 3300, 5.0, 30, 0.86, 0.6, 8.6, 0.35, 0.9, 85) },
  flatbed: { name: 'Glide 26 Rollback', make: 'Brawnley', price: 46000, capacity: 5200, caps: ['light', 'lux'], reliability: 80, handling: 62, recovery: 70, upkeep: 40, tier: 1, load: 'bed', bedX: -1.55, blurb: 'All four wheels off the road. Exotics and dealers insist on it.', equip: ['kit', 'winch', 'dollies', 'soft'], spec: sp(8.6, 2.35, 5.2, 6200, 4.9, 31, 0.88, 0.6, 8.8, 0.15, 0.85, 130) },
  wrecker: { name: 'Titan 450 Integrated Wrecker', make: 'Ox & Daughters', price: 68000, capacity: 7600, caps: ['light', 'heavy'], reliability: 82, handling: 66, recovery: 86, upkeep: 52, tier: 2, load: 'lift', bedX: 0, blurb: 'Boom and wheel-lift in one. Handles box trucks without complaint.', equip: ['kit', 'winch', 'dollies', 'boom'], spec: sp(7.6, 2.3, 4.5, 6800, 5.3, 32, 0.9, 0.58, 9, 0.35, 0.8, 140) },
  heavy: { name: 'Goliath 70 Heavy Recovery', make: 'Ox & Daughters', price: 145000, capacity: 18000, caps: ['heavy'], reliability: 86, handling: 48, recovery: 80, upkeep: 95, tier: 3, load: 'lift', bedX: 0, blurb: 'Tows semis. Parallel parking is somebody else’s problem.', equip: ['winch', 'boom', 'rigging'], spec: sp(9.6, 2.55, 5.8, 14500, 4.3, 29, 0.86, 0.6, 7.8, 0.3, 0.55, 260) },
  rotator: { name: 'Atlas 1100 Rotator', make: 'Ox & Daughters', price: 295000, capacity: 26000, caps: ['heavy', 'rotator', 'lux'], reliability: 90, handling: 44, recovery: 96, upkeep: 150, tier: 4, load: 'lift', bedX: 0, blurb: 'A crane with a licence plate. Rights overturned trucks for a living.', equip: ['winch', 'boom', 'rigging'], spec: sp(10.4, 2.55, 6.4, 18500, 4.3, 28, 0.88, 0.62, 7.8, 0.3, 0.5, 300) },
  offroad: { name: 'Mudlark 4x4 Recovery', make: 'Kessler', price: 54000, capacity: 4200, caps: ['light', 'offroad'], reliability: 78, handling: 74, recovery: 78, upkeep: 42, tier: 1, load: 'lift', bedX: 0, blurb: 'Lifted, locked and louder than it needs to be.', equip: ['kit', 'winch', 'snorkel'], spec: sp(6.3, 2.25, 3.7, 3900, 5.9, 30, 0.95, 0.64, 9.2, 1, 0.8, 110) },
  van: { name: 'Handy Roadside Van', make: 'Pico', price: 21000, capacity: 0, caps: ['service'], reliability: 84, handling: 86, recovery: 90, upkeep: 18, tier: 0, load: 'none', bedX: 0, blurb: 'Jump starts and tire changes at speed. Cannot tow a shopping cart.', equip: ['kit'], spec: sp(5.6, 2.0, 3.3, 2400, 6.4, 36, 0.98, 0.62, 10, 0.2, 1.5, 75) },
};
export const TRUCK_TYPES = Object.keys(TRUCKS) as TruckType[];

export interface Upgrade { id: string; name: string; group: string; price: number; max: number; tier: number; text: string; types?: TruckType[]; caps?: Cap }
export const UPGRADES: Upgrade[] = [
  { id: 'engine', name: 'Engine tune', group: 'Performance', price: 2600, max: 3, tier: 0, text: '+9% power and +3% top speed per level' },
  { id: 'trans', name: 'Transmission', group: 'Performance', price: 2100, max: 3, tier: 0, text: '+6% pull while loaded, +4% top speed per level' },
  { id: 'susp', name: 'Suspension', group: 'Performance', price: 1800, max: 3, tier: 0, text: '+5% grip, loads shift less in corners' },
  { id: 'tank', name: 'Long-range tank', group: 'Performance', price: 900, max: 2, tier: 0, text: '+35% fuel capacity per level' },
  { id: 'tires', name: 'Wet-weather tires', group: 'Performance', price: 1200, max: 1, tier: 0, text: 'Halves the grip lost in rain' },
  { id: 'winch', name: 'Fast winch', group: 'Recovery', price: 1900, max: 3, tier: 0, text: 'Winching is 18% faster per level' },
  { id: 'hyd', name: 'Hydraulic assist', group: 'Recovery', price: 2400, max: 2, tier: 1, text: 'Wider target zones when setting equipment' },
  { id: 'kit', name: 'Roadside service kit', group: 'Recovery', price: 1400, max: 1, tier: 0, text: 'Fix flats and dead batteries on the spot', caps: 'service' },
  { id: 'soft', name: 'Soft-strap set', group: 'Recovery', price: 1600, max: 1, tier: 1, text: 'Halves load damage on luxury vehicles', types: ['flatbed', 'rotator'] },
  { id: 'armor', name: 'Push bumper', group: 'Recovery', price: 1500, max: 1, tier: 0, text: 'Your truck takes 35% less collision damage' },
  { id: 'bar', name: 'LED light bar', group: 'Style', price: 700, max: 3, tier: 0, text: 'Brighter bar. Traffic gives you more room' },
  { id: 'wheels', name: 'Polished wheels', group: 'Style', price: 800, max: 2, tier: 0, text: 'Looks sharp. +2% customer satisfaction' },
];

// ---------------------------------------------------------------- progression
export const TIERS = [
  { name: 'Independent Owner-Operator', worth: 0, jobs: 0, rep: 0, fleet: 2, perk: 'One truck and a dream' },
  { name: 'Neighborhood Towing Company', worth: 32000, jobs: 10, rep: 30, fleet: 4, perk: 'Flatbeds, off-road trucks, private contracts' },
  { name: 'Established Local Business', worth: 60000, jobs: 26, rep: 40, fleet: 6, perk: 'Integrated wreckers, commercial vehicle work' },
  { name: 'Citywide Recovery Service', worth: 120000, jobs: 55, rep: 50, fleet: 9, perk: 'Heavy trucks, police and highway contracts' },
  { name: 'Commercial Towing Specialist', worth: 260000, jobs: 110, rep: 56, fleet: 12, perk: 'Rotators, overturned truck recoveries' },
  { name: 'Regional Towing Corporation', worth: 600000, jobs: 220, rep: 62, fleet: 16, perk: 'Municipal contracts, bigger fleet' },
  { name: 'Towing Empire', worth: 1400000, jobs: 420, rep: 70, fleet: 24, perk: 'The city knows your number by heart' },
];

// ---------------------------------------------------------------- jobs
export type JobType = 'breakdown' | 'flat' | 'battery' | 'accident' | 'illegal' | 'abandoned' | 'police' | 'repo' | 'luxury' | 'dealer' | 'offroad' | 'overturned' | 'commercial' | 'enforcement' | 'clearance';
export type Dest = 'repair' | 'yard' | 'cardealer' | 'police' | 'onsite' | 'client';
export interface JobDef { name: string; cap: Cap; dest: Dest; pay: number; perKm: number; mins: number; weight: number; diff: number; tier: number; cls: 'light' | 'lux' | 'heavy' | 'any'; edges: string[]; mood: string; night?: number; onsite?: boolean; comps: string[]; icon: string }
const ST = ['street', 'arterial'];
export const JOBS: Record<JobType, JobDef> = {
  breakdown: { name: 'Vehicle Breakdown', cap: 'light', dest: 'repair', pay: 165, perKm: 95, mins: 210, weight: 10, diff: 1, tier: 0, cls: 'light', edges: [...ST, 'freeway', 'mountain'], mood: 'any', comps: ['none', 'none', 'locked', 'lowbattery'], icon: '🔧' },
  flat: { name: 'Flat Tire', cap: 'light', dest: 'repair', pay: 130, perKm: 70, mins: 200, weight: 7, diff: 1, tier: 0, cls: 'light', edges: [...ST, 'freeway'], mood: 'any', onsite: true, comps: ['none', 'none', 'stuck lug'], icon: '🛞' },
  battery: { name: 'Dead Battery', cap: 'light', dest: 'repair', pay: 120, perKm: 65, mins: 200, weight: 7, diff: 1, tier: 0, cls: 'light', edges: ST, mood: 'any', onsite: true, comps: ['none', 'none', 'corroded'], icon: '🔋' },
  accident: { name: 'Traffic Accident', cap: 'light', dest: 'repair', pay: 270, perKm: 105, mins: 150, weight: 5, diff: 2, tier: 0, cls: 'light', edges: [...ST, 'freeway'], mood: 'any', comps: ['none', 'debris', 'bentwheel'], icon: '💥' },
  illegal: { name: 'Illegal Parking', cap: 'light', dest: 'yard', pay: 150, perKm: 55, mins: 240, weight: 9, diff: 1, tier: 0, cls: 'light', edges: ST, mood: 'any', comps: ['none', 'tight', 'ownerback'], icon: '🅿️' },
  abandoned: { name: 'Abandoned Vehicle', cap: 'light', dest: 'yard', pay: 125, perKm: 50, mins: 420, weight: 5, diff: 1, tier: 0, cls: 'light', edges: [...ST, 'mountain'], mood: 'none', comps: ['none', 'rusted', 'flat4'], icon: '🕸️' },
  police: { name: 'Police Impound', cap: 'light', dest: 'police', pay: 255, perKm: 90, mins: 150, weight: 3.5, diff: 2, tier: 0, cls: 'light', edges: [...ST, 'freeway'], mood: 'none', comps: ['none', 'locked', 'debris'], icon: '🚔' },
  repo: { name: 'Vehicle Repossession', cap: 'light', dest: 'yard', pay: 320, perKm: 80, mins: 260, weight: 3, diff: 3, tier: 0, cls: 'any', edges: ST, mood: 'none', night: 1.8, comps: ['none', 'ownerback', 'locked', 'tight'], icon: '📄' },
  luxury: { name: 'Luxury Transport', cap: 'lux', dest: 'client', pay: 540, perKm: 170, mins: 260, weight: 3, diff: 3, tier: 1, cls: 'lux', edges: ST, mood: 'fussy', comps: ['none', 'low', 'watcher'], icon: '💎' },
  dealer: { name: 'Dealership Transfer', cap: 'light', dest: 'cardealer', pay: 240, perKm: 110, mins: 360, weight: 3, diff: 1, tier: 0, cls: 'any', edges: ST, mood: 'calm', comps: ['none', 'none', 'low'], icon: '🎈' },
  offroad: { name: 'Off-Road Recovery', cap: 'offroad', dest: 'repair', pay: 520, perKm: 140, mins: 260, weight: 2.5, diff: 4, tier: 1, cls: 'light', edges: ['mountain'], mood: 'any', comps: ['mud', 'slope', 'none'], icon: '⛰️' },
  overturned: { name: 'Overturned Truck', cap: 'rotator', dest: 'repair', pay: 4200, perKm: 420, mins: 200, weight: 1.4, diff: 5, tier: 4, cls: 'heavy', edges: ['freeway', 'arterial'], mood: 'calm', comps: ['debris', 'cargo', 'leak'], icon: '🚛' },
  commercial: { name: 'Commercial Recovery', cap: 'heavy', dest: 'repair', pay: 900, perKm: 230, mins: 220, weight: 3, diff: 3, tier: 2, cls: 'heavy', edges: [...ST, 'freeway'], mood: 'calm', comps: ['none', 'cargo', 'airbrakes'], icon: '🚚' },
  enforcement: { name: 'Parking Enforcement', cap: 'light', dest: 'yard', pay: 165, perKm: 55, mins: 220, weight: 4, diff: 1, tier: 0, cls: 'light', edges: ST, mood: 'any', comps: ['none', 'tight', 'ownerback'], icon: '🚫' },
  clearance: { name: 'Freeway Clearance', cap: 'light', dest: 'repair', pay: 390, perKm: 120, mins: 90, weight: 3, diff: 3, tier: 0, cls: 'light', edges: ['freeway'], mood: 'any', comps: ['debris', 'none', 'bentwheel'], icon: '🚨' },
};
export const JOB_TYPES = Object.keys(JOBS) as JobType[];
export const COMPLICATIONS: Record<string, string> = {
  none: '', locked: 'Wheels locked in park', lowbattery: 'Electronic brake is dead', 'stuck lug': 'One lug nut is fused on', corroded: 'Terminals look like coral', debris: 'Debris on the road', bentwheel: 'Bent wheel, tight tolerance', tight: 'Boxed in at the curb', ownerback: 'Owner may come back', rusted: 'Rusted to the ground', flat4: 'Four flat tires', low: 'Very low front bumper', watcher: 'Owner is filming you', mud: 'Buried in mud', slope: 'Nose down on a slope', cargo: 'Cargo shifted', leak: 'Fluid on the road', airbrakes: 'Air brakes locked',
};

// ---------------------------------------------------------------- people
export interface Persona { id: string; name: string; patience: number; tip: number; mood: string; lines: string[]; good: string[]; bad: string[]; claim: string[] }
export const PERSONAS: Persona[] = [
  { id: 'thirty', name: 'Thirty-Second Parker', patience: 0.7, tip: 0.02, mood: 'any', lines: ['I was parked there for thirty seconds. Thirty. I counted.', 'The red curb is more of a suggestion, right?', 'My hazards were on. That makes it legal.'], good: ['Fine. That was quick. Annoyingly quick.'], bad: ['I’m telling my group chat about this.'], claim: ['It was thirty seconds! I went in for one burrito!', 'The sign said no parking. It did not say no pausing.'] },
  { id: 'garage', name: 'Lost-in-Garage Larry', patience: 1.3, tip: 0.1, mood: 'any', lines: ['I’m on level four. Or level B. There’s a pillar here?', 'It’s me again. Same garage. Different pillar.', 'I took a photo of my spot. It’s a photo of my thumb.'], good: ['You found it! Third time this week, you’re a legend.'], bad: ['I could have lost it faster myself.'], claim: ['Is my car here? I’ve been to four garages and a zoo.', 'I didn’t know it was towed. I assumed I’d lost it. Again.'] },
  { id: 'influencer', name: 'Influencer', patience: 0.6, tip: 0.18, mood: 'fussy', lines: ['Not. A single. Scratch. My followers will know.', 'Can you tow it slower? For the video?', 'Wrap it in something. Do you have cashmere?'], good: ['Obsessed. Tagging you. Maybe.'], bad: ['This is going in a very long video.'], claim: ['Do you validate? With exposure?', 'I’ll need this whole lot moved. It’s ruining the light.'] },
  { id: 'astro', name: 'Astrology Driver', patience: 1.2, tip: 0.08, mood: 'any', lines: ['Mercury is in retrograde. The alternator never had a chance.', 'My chart said avoid left turns. I made a left turn.', 'You’re a Capricorn truck. I can feel it.'], good: ['The universe sent you. And you were on time.'], bad: ['Your aura is running late too.'], claim: ['The stars told me it would be here. So did the sign.', 'I can’t sign anything until Thursday. Moon stuff.'] },
  { id: 'lawyer', name: 'Sidewalk Attorney', patience: 0.5, tip: 0, mood: 'any', lines: ['Under maritime law you can’t touch that bumper.', 'I know my rights. I skimmed them.', 'You should pay my ticket. You benefited from it.'], good: ['I will be waiving my right to complain. Today.'], bad: ['You’ll hear from my cousin. He almost passed the bar.'], claim: ['The ticket should be paid by you. You had the car last.', 'I contest the concept of a tow yard.'] },
  { id: 'sweet', name: 'Sweet Grandma', patience: 1.6, tip: 0.2, mood: 'calm', lines: ['Take your time, dear. I brought lemon bars.', 'It made a noise like my late husband’s accordion.', 'You drive that big thing all by yourself?'], good: ['You’re a good egg. Here, two lemon bars.'], bad: ['Oh. Well. I’m sure you tried, dear.'], claim: ['I’m here for the beige one, sweetheart.', 'I parked by the hydrant so I’d remember where it was.'] },
  { id: 'exec', name: 'Very Busy Executive', patience: 0.4, tip: 0.15, mood: 'fussy', lines: ['I have a hard stop in four minutes.', 'Can we circle back on why you’re not here yet?', 'My time is billed in six-second increments.'], good: ['Efficient. I may acquire you.'], bad: ['Per my last voicemail: unacceptable.'], claim: ['Send the invoice to my assistant’s assistant.', 'Let’s align on a number that is lower than that number.'] },
  { id: 'gearhead', name: 'Backseat Mechanic', patience: 1, tip: 0.06, mood: 'any', lines: ['It’s the flux coupling. I watched a video.', 'I’d fix it myself, but my good wrench is in the car.', 'You’re hooking it wrong. No, that’s right. Carry on.'], good: ['Clean hookup. I’d have done it the same way.'], bad: ['I’ve seen forklifts with more finesse.'], claim: ['Did anyone start it? It needs a warm-up. Emotionally.', 'I can hear it from here. It missed me.'] },
  { id: 'dad', name: 'Road-Trip Dad', patience: 1.1, tip: 0.1, mood: 'any', lines: ['Kids, wave to the nice tow person!', 'We’re making excellent time. We were.', 'Guess we’re TIRED. Get it? Tire? Hello?'], good: ['Back on schedule! Well. Back on a schedule.'], bad: ['I’m not mad. I’m just disappointed.'], claim: ['We were gone twenty minutes. Someone needed churros.', 'Is there a family discount? There are six of us.'] },
  { id: 'chill', name: 'Beach Philosopher', patience: 1.8, tip: 0.05, mood: 'calm', lines: ['Nobody really owns a car, man. Mine’s dead though.', 'It stopped. I respected its decision.', 'No rush. The ocean isn’t going anywhere.'], good: ['Smooth. Like a longboard with paperwork.'], bad: ['Heavy vibes. Literally.'], claim: ['Was it illegally parked, or was it freely parked?', 'I’ll trade you a surf lesson for it.'] },
];
export const persona = (id: string) => PERSONAS.find(p => p.id === id)!;

export type Role = 'driver' | 'dispatcher' | 'mechanic' | 'attendant' | 'manager' | 'sales';
export const ROLES: Record<Role, { name: string; base: number; tier: number; text: string }> = {
  driver: { name: 'Tow Truck Driver', base: 135, tier: 0, text: 'Drives a truck and runs jobs on the real streets' },
  dispatcher: { name: 'Dispatcher', base: 150, tier: 1, text: 'Sends drivers automatically and faster' },
  mechanic: { name: 'Mechanic', base: 160, tier: 0, text: 'Repairs parked trucks every hour for parts cost' },
  attendant: { name: 'Yard Attendant', base: 105, tier: 0, text: 'Handles vehicle releases at your yard' },
  manager: { name: 'Office Manager', base: 190, tier: 2, text: 'Cuts overhead and keeps staff happier' },
  sales: { name: 'Sales Representative', base: 170, tier: 1, text: 'Improves contract bids and brings private calls' },
};
export const FIRST = 'Marisol,Dwayne,Priya,Hector,Tasha,Gus,Lena,Omari,Bea,Kenji,Rosa,Travis,Nadia,Earl,Xiomara,Cole,Fatima,Rudy,June,Malik,Inez,Boone,Yuki,Desmond,Carla,Otis,Renata,Shane,Winnie,Arturo'.split(',');
export const LAST = 'Vega,Holloway,Nair,Quintero,Banks,Pruitt,Sorensen,Adeyemi,Marsh,Okada,Delgado,Whitlock,Haddad,Tuttle,Reyes,Barlow,Siddiqui,Montoya,Fairweather,Greer,Castillo,Ledbetter,Mori,Pope,Espinoza,Finch,Duarte,Gallagher,Oyelaran,Cruz'.split(',');
export const TRAITS = ['Early riser', 'Knows every shortcut', 'Sings on the radio', 'Never spills coffee', 'Calls everyone boss', 'Allergic to paperwork', 'Former demolition derby champ', 'Collects traffic cones', 'Night owl', 'Extremely punctual', 'Talks to trucks', 'Keeps receipts'];

export const RIVALS = [
  { name: 'Hook, Line & Sinker', color: '#c8322b', accent: '#ffffff', logo: 'hook', style: 'aggressive', boss: 'Dale "Hooks" Mankowski' },
  { name: 'Golden State Recovery', color: '#e0a100', accent: '#1b1b1b', logo: 'star', style: 'corporate', boss: 'Vivian Sterling' },
  { name: 'Tow-Tally Awesome', color: '#7b3fe4', accent: '#ffe14d', logo: 'bolt', style: 'cheap', boss: 'Kip Rainwater' },
  { name: 'Night Owl Towing', color: '#1f2a44', accent: '#7fd1ff', logo: 'moon', style: 'steady', boss: 'Imani Brooks' },
  { name: 'Big Bertha & Co.', color: '#1f7a4d', accent: '#f2f2f2', logo: 'crown', style: 'heavy', boss: 'Bertha Lindqvist' },
  { name: 'Coastline Haulers', color: '#1583a8', accent: '#ffffff', logo: 'wave', style: 'premium', boss: 'Reef Calloway' },
  { name: 'Second Chance Towing', color: '#e3672b', accent: '#20242b', logo: 'heart', style: 'steady', boss: 'Mercy Alvarado' },
];
export const LOGOS = ['hook', 'star', 'bolt', 'moon', 'crown', 'wave', 'heart', 'shield'] as const;
export const DECALS = ['none', 'stripe', 'slash', 'checker', 'flames'] as const;

// ---------------------------------------------------------------- contracts, property, events
export interface ContractDef { id: string; client: string; kind: string; jobs: JobType[]; district: number; rate: number; sla: number; perDay: number; retainer: number; penalty: number; misses: number; days: number; tier: number; need: Cap }
export const CONTRACTS: ContractDef[] = [
  { id: 'terrace', client: 'Terrace View Apartments', kind: 'Apartment complex', jobs: ['enforcement', 'abandoned'], district: 6, rate: 1.15, sla: 190, perDay: 5, retainer: 90, penalty: 70, misses: 4, days: 5, tier: 0, need: 'light' },
  { id: 'arroyo', client: 'Arroyo Arms Apartments', kind: 'Apartment complex', jobs: ['enforcement', 'battery'], district: 4, rate: 1.1, sla: 200, perDay: 4, retainer: 70, penalty: 60, misses: 4, days: 5, tier: 0, need: 'light' },
  { id: 'mall', client: 'Fairmont Plaza Mall', kind: 'Shopping mall', jobs: ['illegal', 'battery', 'enforcement'], district: 5, rate: 1.2, sla: 170, perDay: 6, retainer: 140, penalty: 100, misses: 4, days: 6, tier: 1, need: 'light' },
  { id: 'garage', client: 'Skyline Parking Group', kind: 'Parking garages', jobs: ['illegal', 'enforcement', 'battery'], district: 0, rate: 1.25, sla: 160, perDay: 6, retainer: 160, penalty: 110, misses: 4, days: 6, tier: 1, need: 'light' },
  { id: 'insure', client: 'Pelican Mutual Insurance', kind: 'Insurance company', jobs: ['accident', 'breakdown'], district: -1, rate: 1.2, sla: 170, perDay: 7, retainer: 180, penalty: 130, misses: 5, days: 6, tier: 1, need: 'light' },
  { id: 'automile', client: 'Auto Mile Dealers Association', kind: 'Auto dealerships', jobs: ['dealer', 'luxury'], district: 9, rate: 1.25, sla: 260, perDay: 5, retainer: 150, penalty: 120, misses: 3, days: 6, tier: 1, need: 'lux' },
  { id: 'fleet', client: 'QuikDash Delivery', kind: 'Commercial fleet', jobs: ['commercial', 'flat'], district: -1, rate: 1.2, sla: 190, perDay: 5, retainer: 260, penalty: 220, misses: 3, days: 6, tier: 2, need: 'heavy' },
  { id: 'pd', client: 'Costa Brava Police Department', kind: 'Police department', jobs: ['police', 'accident', 'abandoned'], district: -1, rate: 1.3, sla: 140, perDay: 8, retainer: 320, penalty: 200, misses: 4, days: 7, tier: 2, need: 'light' },
  { id: 'chp', client: 'State Highway Patrol', kind: 'Highway patrol', jobs: ['clearance', 'accident', 'commercial'], district: -1, rate: 1.35, sla: 120, perDay: 7, retainer: 420, penalty: 260, misses: 4, days: 7, tier: 3, need: 'heavy' },
  { id: 'city', client: 'City of Costa Brava', kind: 'Municipal government', jobs: ['enforcement', 'abandoned', 'clearance'], district: -1, rate: 1.3, sla: 170, perDay: 9, retainer: 520, penalty: 260, misses: 5, days: 8, tier: 4, need: 'light' },
];
export type PropKind = 'yard' | 'garage' | 'office' | 'repair' | 'dispatch';
export const PROPS: Record<PropKind, { name: string; build: number; upkeep: number; text: string; slots: number }> = {
  yard: { name: 'Impound Yard', build: 9000, upkeep: 45, text: '10 storage spaces and a truck base', slots: 10 },
  garage: { name: 'Garage', build: 12000, upkeep: 50, text: 'Trucks based here wear 25% less', slots: 0 },
  office: { name: 'Sales Office', build: 14000, upkeep: 60, text: 'More private calls and stronger local share', slots: 0 },
  repair: { name: 'Repair Facility', build: 22000, upkeep: 85, text: 'Your own repair drop-off: +20% on repair jobs, half-price truck repairs', slots: 0 },
  dispatch: { name: 'Dispatch Center', build: 26000, upkeep: 95, text: 'Drivers respond 20% sooner across the city', slots: 0 },
};
export interface CityEventDef { id: string; name: string; text: string; hours: number; weight: number; demand?: number; jobs?: Partial<Record<JobType, number>>; traffic?: number; weather?: string; district?: 'stadium' | 'mall' | 'random' | 'freeway'; burst?: JobType; count?: number }
export const EVENTS: CityEventDef[] = [
  { id: 'pileup', name: 'Freeway Pileup', text: 'Multiple vehicles down on the freeway. Clear them fast for bonus pay.', hours: 3, weight: 3, burst: 'clearance', count: 4, traffic: 1.25, district: 'freeway' },
  { id: 'storm', name: 'Severe Rainstorm', text: 'Slick roads, dead engines, very brave sandals.', hours: 6, weight: 3, weather: 'storm', demand: 1.35, jobs: { accident: 2.5, breakdown: 1.5 } },
  { id: 'holiday', name: 'Holiday Shopping Rush', text: 'Every parking space at Fairmont Plaza is taken twice.', hours: 7, weight: 2, district: 'mall', traffic: 1.3, jobs: { illegal: 2.2, battery: 1.8 } },
  { id: 'game', name: 'Game Night at Mana Field', text: 'Sold-out stadium. Creative parking expected.', hours: 5, weight: 2.4, district: 'stadium', traffic: 1.3, jobs: { illegal: 2.6 } },
  { id: 'concert', name: 'Stadium Concert', text: 'Fifty thousand fans, nine thousand parking spots.', hours: 5, weight: 2, district: 'stadium', traffic: 1.25, jobs: { illegal: 2.2, battery: 1.8 } },
  { id: 'enforce', name: 'Citywide Parking Crackdown', text: 'The city is ticketing everything that stands still.', hours: 6, weight: 2, jobs: { illegal: 3, enforcement: 2.5 }, demand: 1.2 },
  { id: 'heat', name: 'Heatwave', text: 'Radiators are quitting across the city.', hours: 9, weight: 2.4, weather: 'heat', demand: 1.3, jobs: { breakdown: 3, battery: 1.8, flat: 1.6 } },
  { id: 'recall', name: 'Marlo Civet Recall', text: 'All Marlo Civets are to stop driving immediately. Dealers are paying extra.', hours: 8, weight: 1.6, jobs: { dealer: 4, breakdown: 1.6 } },
  { id: 'roadwork', name: 'Surprise Roadwork', text: 'New lane closures. Nobody told the lanes.', hours: 8, weight: 1.8, traffic: 1.35, jobs: { flat: 2.2, accident: 1.4 }, district: 'random' },
  { id: 'celeb', name: 'Celebrity Recovery', text: 'A film star’s Vespera has stopped in public. Cameras are on the way.', hours: 4, weight: 1.6, burst: 'luxury', count: 1 },
];
export const CATS = ['Towing', 'Contracts', 'Yard fees', 'Auctions', 'Asset sales', 'Loans', 'Fuel', 'Payroll', 'Maintenance', 'Insurance', 'Property', 'Truck payments', 'Trucks', 'Upgrades', 'Penalties', 'Overhead'] as const;
export type Cat = (typeof CATS)[number];
export const INCOME: Cat[] = ['Towing', 'Contracts', 'Yard fees', 'Auctions'];
export const OPEX: Cat[] = ['Fuel', 'Payroll', 'Maintenance', 'Insurance', 'Property', 'Penalties', 'Overhead'];
