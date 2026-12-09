// Shared between the tick scripts (Node) and the client (browser).

export const EVENT_TYPES = [
  'model_release',
  'funding',
  'compute',
  'regulation',
  'geopolitics',
  'safety_incident',
  'layoffs',
  'market',
  'other'
] as const;
export type EventType = (typeof EVENT_TYPES)[number];

export interface RegistryEntity {
  id: string;
  parody: string;
  kind: 'lab' | 'chips' | 'bigtech' | 'platform' | 'product' | 'person' | 'state';
  faction: string;
  color?: string;
  org?: string;
  match: string[];
}

/** One real headline, mapped into the fiction. Never stores article text. */
export interface CityEvent {
  id: string;
  date: string; // ISO day
  type: EventType;
  intensity: 1 | 2 | 3;
  impact?: number; // 1..10, how big a deal. Drives building size.
  sentiment: -1 | 0 | 1;
  entities: string[]; // registry ids
  blurb: string; // in-world text, parody names only
  source: { headline: string; link: string; published: string; name: string } | null; // null = filler
}

/** Compact archive row: one per sourced event = one building. Stored in public/data/buildings.json. */
export interface BuildingRecord {
  i: string; // event id
  d: string; // date
  t: EventType;
  m: number; // impact 1..10
  e: string[]; // registry ids
  b: string; // in-world blurb
  u: string; // source link
  h: string; // real headline (shown only as the source label)
  n: string; // source name
}

export interface CityMetrics {
  compute: number; // 0..100
  capital: number;
  hype: number;
  regulation: number;
  tension: number;
  safety: number;
}

/** Atmosphere only. The buildings themselves are the event archive. */
export interface CityState {
  version: 2;
  name: string;
  day: number;
  since: string; // first day of history
  updatedAt: string;
  metrics: CityMetrics;
  drones: number;
  skycars: number;
  smog: number; // 0..1
}
