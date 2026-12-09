// Deterministic world rules. Buildings = events (see districts.ts); this file only evolves atmosphere.
import type { BuildingRecord, CityEvent, CityMetrics, CityState } from './types';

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

export function seedCity(day: string): CityState {
  return {
    version: 2,
    name: 'Cybertopia',
    day: 0,
    since: day,
    updatedAt: day + 'T00:00:00Z',
    metrics: { compute: 20, capital: 20, hype: 20, regulation: 20, tension: 20, safety: 10 },
    drones: 2,
    skycars: 4,
    smog: 0.2
  };
}

/** Impact 1..10. Prefer the classifier's score; fall back to intensity. */
export const impactOf = (ev: CityEvent) => clamp(Math.round(ev.impact ?? ev.intensity * 3), 1, 10);

export function toRecord(ev: CityEvent): BuildingRecord | null {
  if (!ev.source) return null;
  return {
    i: ev.id,
    d: ev.date,
    t: ev.type,
    m: impactOf(ev),
    e: ev.entities,
    b: ev.blurb,
    u: ev.source.link,
    h: ev.source.headline,
    n: ev.source.name
  };
}

function bump(m: CityMetrics, k: keyof CityMetrics, d: number) {
  m[k] = clamp(m[k] + d, 0, 100);
}

export function applyEvent(s: CityState, ev: CityEvent) {
  const i = ev.intensity;
  const m = s.metrics;
  switch (ev.type) {
    case 'model_release':
      bump(m, 'hype', 3 * i);
      break;
    case 'funding':
      bump(m, 'capital', 4 * i);
      break;
    case 'compute':
      bump(m, 'compute', 4 * i);
      break;
    case 'regulation':
      bump(m, 'regulation', 4 * i);
      bump(m, 'hype', -i);
      s.drones = clamp(s.drones + 1, 0, 24);
      break;
    case 'geopolitics':
      bump(m, 'tension', 4 * i);
      s.smog = clamp(s.smog + 0.04 * i, 0, 1);
      s.drones = clamp(s.drones + 1, 0, 24);
      break;
    case 'safety_incident':
      bump(m, 'safety', 5 * i);
      break;
    case 'layoffs':
      bump(m, 'capital', i);
      break;
    case 'market':
      bump(m, 'hype', 2 * i * ev.sentiment);
      bump(m, 'capital', 2 * i * ev.sentiment);
      break;
    case 'other':
      s.skycars = clamp(s.skycars + 1, 0, 30);
      break;
  }
}

/** Slow drift back to baseline so the city breathes on quiet days. */
export function decay(s: CityState) {
  const m = s.metrics;
  for (const k of Object.keys(m) as (keyof CityMetrics)[]) {
    const base = k === 'safety' ? 10 : 20;
    m[k] = Math.round((m[k] + (base - m[k]) * 0.06) * 10) / 10;
  }
  s.smog = Math.round((s.smog + (0.2 - s.smog) * 0.08) * 1000) / 1000;
  if (s.drones > 2 && m.regulation < 40) s.drones -= 1;
  s.skycars = Math.round(s.skycars + (4 + m.hype / 6 - s.skycars) * 0.1);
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
  return Array.from({ length: count }, (_, i) => ({
    id: `filler-${day}-${i}`,
    date: day,
    type: 'other' as const,
    intensity: 1 as const,
    impact: 1,
    sentiment: 0 as const,
    entities: [],
    blurb: FILLER[Math.floor(r() * FILLER.length)],
    source: null
  }));
}

export function advanceCity(prev: CityState, events: CityEvent[], nowIso: string): CityState {
  const s: CityState = structuredClone(prev);
  s.day += 1;
  s.updatedAt = nowIso;
  for (const ev of events) applyEvent(s, ev);
  decay(s);
  return s;
}
