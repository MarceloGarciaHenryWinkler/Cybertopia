// Shared between the tick script (Node) and the client (browser).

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

export type BuildingStyle = 'spire' | 'monolith' | 'block' | 'datacenter' | 'civic' | 'tenement';

export interface RegistryEntity {
  id: string;
  parody: string;
  kind: 'lab' | 'chips' | 'bigtech' | 'platform' | 'product' | 'person' | 'state';
  faction: string;
  color?: string;
  style?: BuildingStyle;
  org?: string;
  match: string[];
}

/** One real headline, mapped into the fiction. Never stores article text. */
export interface CityEvent {
  id: string;
  date: string; // ISO day of the tick
  type: EventType;
  intensity: 1 | 2 | 3;
  sentiment: -1 | 0 | 1; // mostly for market moves
  entities: string[]; // registry ids
  blurb: string; // in-world text, parody names only
  source: { headline: string; link: string; published: string; name: string } | null; // null = filler
}

export interface Building {
  id: string;
  owner: string | null; // registry id, null = civic/tenement
  style: BuildingStyle;
  x: number; // slot in city units, 0..CITY_WIDTH
  w: number;
  h: number;
  seed: number;
  born: string;
  lit: number; // 0..1 fraction of windows lit
  glitchUntil: string | null; // ISO day
  ad: string | null; // holo-ad text (parody brand)
}

export interface CityMetrics {
  compute: number; // 0..100
  capital: number;
  hype: number;
  regulation: number;
  tension: number;
  safety: number; // higher = more incidents recently
}

export interface CityState {
  version: 1;
  name: string;
  day: number;
  updatedAt: string; // ISO timestamp of last tick
  metrics: CityMetrics;
  drones: number;
  skycars: number;
  smog: number; // 0..1
  /** Decaying prominence per registry company id. Drives skyline heights. */
  influence?: Record<string, number>;
  buildings: Building[];
}

export const CITY_WIDTH = 640;
export const MAX_BUILDING_H = 150;
