// Deterministic world rules: (state, events, day) -> new state.
// Pure functions so the tick and tests produce identical cities from identical input.
import {
  CITY_WIDTH,
  MAX_BUILDING_H,
  type Building,
  type BuildingStyle,
  type CityEvent,
  type CityMetrics,
  type CityState,
  type RegistryEntity
} from './types';

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

export const MAX_BUILDINGS = 96;

const SLOGANS = [
  'THINK LESS',
  'NOW WITH MORE PARAMETERS',
  'TRUST THE WEIGHTS',
  'YOUR DATA, OUR FUTURE',
  'ALIGNED* (*TERMS APPLY)',
  'SCALE IS ALL YOU NEED',
  'AGI NEXT QUARTER',
  'BENCHMARKS DONT LIE',
  'MORE GPUS MORE GLORY',
  'SAFETY FIRST(ISH)'
];

export function seedCity(day: string): CityState {
  const r = rng(hashStr('cybertopia-genesis'));
  const buildings: Building[] = [];
  // Genesis: a low sprawl of tenements and civic blocks. Corporations grow from news.
  for (let i = 0; i < 28; i++) {
    const w = 10 + Math.floor(r() * 14);
    buildings.push({
      id: `g${i}`,
      owner: null,
      style: r() < 0.2 ? 'civic' : 'tenement',
      x: Math.floor(r() * (CITY_WIDTH - w)),
      w,
      h: 14 + Math.floor(r() * 26),
      seed: Math.floor(r() * 1e9),
      born: day,
      lit: 0.35 + r() * 0.4,
      glitchUntil: null,
      ad: null
    });
  }
  return {
    version: 1,
    name: 'Cybertopia',
    day: 0,
    updatedAt: day + 'T00:00:00Z',
    metrics: { compute: 20, capital: 20, hype: 20, regulation: 20, tension: 20, safety: 10 },
    drones: 2,
    skycars: 4,
    smog: 0.2,
    buildings
  };
}

/** Company that "owns" an event: first company entity, else a person's org. */
export function eventOwner(ev: CityEvent, reg: Map<string, RegistryEntity>): RegistryEntity | null {
  for (const id of ev.entities) {
    const e = reg.get(id);
    if (e && e.kind !== 'person' && e.kind !== 'product' && e.kind !== 'state') return e;
  }
  for (const id of ev.entities) {
    const e = reg.get(id);
    if ((e?.kind === 'person' || e?.kind === 'product') && e.org && reg.get(e.org)) return reg.get(e.org)!;
  }
  return null;
}

function spawn(
  s: CityState,
  r: () => number,
  day: string,
  owner: RegistryEntity | null,
  style: BuildingStyle,
  h: number,
  w: number
): Building {
  const b: Building = {
    id: `b${s.day}-${s.buildings.length}-${Math.floor(r() * 1e6)}`,
    owner: owner?.id ?? null,
    style,
    x: Math.floor(r() * (CITY_WIDTH - w)),
    w,
    h: clamp(Math.round(h), 8, MAX_BUILDING_H),
    seed: Math.floor(r() * 1e9),
    born: day,
    lit: 0.6 + r() * 0.35,
    glitchUntil: null,
    ad: owner && r() < 0.6 ? `${owner.parody.toUpperCase()}: ${SLOGANS[Math.floor(r() * SLOGANS.length)]}` : null
  };
  s.buildings.push(b);
  return b;
}

const owned = (s: CityState, id: string) => s.buildings.filter((b) => b.owner === id);
const tallest = (bs: Building[]) => bs.reduce<Building | null>((a, b) => (!a || b.h > a.h ? b : a), null);

function bump(m: CityMetrics, k: keyof CityMetrics, d: number) {
  m[k] = clamp(m[k] + d, 0, 100);
}

export function applyEvent(s: CityState, ev: CityEvent, reg: Map<string, RegistryEntity>, day: string, r: () => number) {
  const i = ev.intensity;
  const owner = eventOwner(ev, reg);
  const style: BuildingStyle = owner?.style ?? 'block';
  const m = s.metrics;
  switch (ev.type) {
    case 'model_release': {
      bump(m, 'hype', 4 * i);
      if (!owner) break;
      const t = tallest(owned(s, owner.id));
      if (t) {
        t.h = clamp(t.h + 8 * i, 8, MAX_BUILDING_H);
        t.lit = clamp(t.lit + 0.1, 0, 1);
        t.ad = `${owner.parody.toUpperCase()}: ${SLOGANS[Math.floor(r() * SLOGANS.length)]}`;
      } else spawn(s, r, day, owner, style, 40 + 14 * i, 14 + Math.floor(r() * 8));
      break;
    }
    case 'funding':
      bump(m, 'capital', 5 * i);
      spawn(s, r, day, owner, style, 30 + 15 * i + r() * 10, 12 + Math.floor(r() * 10));
      break;
    case 'compute':
      bump(m, 'compute', 5 * i);
      spawn(s, r, day, owner ?? reg.get('envydia') ?? null, 'datacenter', 14 + 6 * i, 26 + Math.floor(r() * 18));
      break;
    case 'regulation':
      bump(m, 'regulation', 5 * i);
      bump(m, 'hype', -2 * i);
      s.drones = clamp(s.drones + i, 0, 24);
      if (r() < 0.5) spawn(s, r, day, null, 'civic', 20 + 6 * i, 14);
      break;
    case 'geopolitics':
      bump(m, 'tension', 5 * i);
      s.smog = clamp(s.smog + 0.05 * i, 0, 1);
      s.drones = clamp(s.drones + 1, 0, 24);
      break;
    case 'safety_incident': {
      bump(m, 'safety', 6 * i);
      const until = addDays(day, 1 + i);
      const targets = owner ? owned(s, owner.id) : [s.buildings[Math.floor(r() * s.buildings.length)]];
      for (const b of targets) if (b) b.glitchUntil = until;
      break;
    }
    case 'layoffs':
      // Lights go out. No jokes at workers' expense: the city just gets darker.
      if (owner) for (const b of owned(s, owner.id)) b.lit = clamp(b.lit - 0.1 * i, 0.12, 1);
      else for (const b of s.buildings) b.lit = clamp(b.lit - 0.02 * i, 0.12, 1);
      break;
    case 'market':
      bump(m, 'hype', 3 * i * ev.sentiment);
      bump(m, 'capital', 3 * i * ev.sentiment);
      if (owner && ev.sentiment !== 0) {
        const t = tallest(owned(s, owner.id));
        if (t) t.h = clamp(t.h + 3 * i * ev.sentiment, 8, MAX_BUILDING_H);
      }
      break;
    case 'other':
      s.skycars = clamp(s.skycars + 1, 0, 30);
      break;
  }
}

/** Slow drift back to baseline so the city breathes on quiet days. */
export function decay(s: CityState, day: string) {
  const m = s.metrics;
  for (const k of Object.keys(m) as (keyof CityMetrics)[]) {
    const base = k === 'safety' ? 10 : 20;
    m[k] = Math.round((m[k] + (base - m[k]) * 0.08) * 10) / 10;
  }
  s.smog = Math.round((s.smog + (0.2 - s.smog) * 0.1) * 1000) / 1000;
  if (s.drones > 2 && m.regulation < 40) s.drones -= 1;
  for (const b of s.buildings) {
    b.lit = Math.round(clamp(b.lit + (0.75 - b.lit) * 0.05, 0, 1) * 1000) / 1000;
    if (b.glitchUntil && b.glitchUntil < day) b.glitchUntil = null;
  }
  // Overcrowding: the oldest small unowned blocks get demolished first.
  while (s.buildings.length > MAX_BUILDINGS) {
    const victims = s.buildings.filter((b) => !b.owner);
    const pool = victims.length ? victims : s.buildings;
    const v = pool.reduce((a, b) => (b.h < a.h ? b : a));
    s.buildings.splice(s.buildings.indexOf(v), 1);
  }
}

const FILLER = [
  'Acid rain advisory extended over the lower sectors. Umbrellas up.',
  'A stray maintenance drone circles Sector 7, looking for a purpose.',
  'Neon outage on Route 9. Nobody notices for an hour.',
  'Street vendors report record noodle sales under the overpass.',
  'The smog layer thickens. Billboards glow brighter to compensate.',
  'Night market opens early. Bootleg GPUs on every third table.',
  'A holo-ad loops the same slogan 40,000 times. Still unconvinced.',
  'Power grid hum shifts half a tone lower. Engineers shrug.'
];

export function fillerEvents(day: string, count: number): CityEvent[] {
  const r = rng(hashStr('filler-' + day));
  const out: CityEvent[] = [];
  for (let i = 0; i < count; i++) {
    out.push({
      id: `filler-${day}-${i}`,
      date: day,
      type: 'other',
      intensity: 1,
      sentiment: 0,
      entities: [],
      blurb: FILLER[Math.floor(r() * FILLER.length)],
      source: null
    });
  }
  return out;
}

export function advanceCity(
  prev: CityState,
  events: CityEvent[],
  registry: RegistryEntity[],
  day: string,
  nowIso: string
): CityState {
  const s: CityState = structuredClone(prev);
  const reg = new Map(registry.map((e) => [e.id, e]));
  const r = rng(hashStr('tick-' + day));
  s.day += 1;
  s.updatedAt = nowIso;
  for (const ev of events) applyEvent(s, ev, reg, day, r);
  decay(s, day);
  return s;
}
