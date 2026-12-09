// Which neighbourhood an event's building goes up in. Major labs get their own district;
// everyone else shares a quarter by faction. Order here = left-to-right order in the city.
import type { RegistryEntity } from './types';

export interface District {
  id: string;
  name: string; // in-world, parody only
  color: string;
}

export const DISTRICTS: District[] = [
  { id: 'civic', name: 'CIVIC CENTER', color: '#ff4040' },
  { id: 'gaggle', name: 'GAGGLE DEEPMINE CAMPUS', color: '#4d8bff' },
  { id: 'megasoft', name: 'MEGASOFT PARK', color: '#38c8ff' },
  { id: 'closedai', name: 'CLOSEDAI CITADEL', color: '#36f2c4' },
  { id: 'misanthropic', name: 'MISANTHROPIC ARCOLOGY', color: '#ff9a5c' },
  { id: 'envydia', name: 'ENVYDIA FOUNDRY', color: '#7dff3c' },
  { id: 'compute', name: 'SILICON ROW', color: '#c03cff' },
  { id: 'mehta', name: 'MEH-TA STACKS', color: '#5a6bff' },
  { id: 'exai', name: 'EX-AI COMPOUND', color: '#e8e8ff' },
  { id: 'deepsneak', name: 'DEEPSNEAK WARD', color: '#5ab0ff' },
  { id: 'mystral', name: 'MYSTRAL QUARTER', color: '#ff6a00' },
  { id: 'openweights', name: 'OPEN WEIGHTS MARKET', color: '#ffd21e' },
  { id: 'frontier', name: 'STARTUP ALLEY', color: '#20c0b0' },
  { id: 'megacorp', name: 'CORPORATE HEIGHTS', color: '#ffb000' },
  { id: 'sprawl', name: 'THE SPRAWL', color: '#ff3fa4' }
];
const OWN = new Set(['gaggle', 'megasoft', 'closedai', 'misanthropic', 'envydia', 'mehta', 'exai', 'deepsneak', 'mystral']);
const BY_FACTION: Record<string, string> = { compute: 'compute', openweights: 'openweights', frontier: 'frontier', megacorp: 'megacorp', state: 'civic' };

/** The company an event is "about": first company entity, else the org of a person/product. */
export function ownerOf(entities: string[], reg: Map<string, RegistryEntity>): RegistryEntity | null {
  for (const id of entities) {
    const e = reg.get(id);
    if (e && !['person', 'product', 'state'].includes(e.kind)) return e;
  }
  for (const id of entities) {
    const e = reg.get(id);
    const org = e && (e.kind === 'person' || e.kind === 'product') && e.org ? reg.get(e.org) : undefined;
    if (org && org.kind !== 'state') return org;
  }
  return null;
}

export function districtOf(entities: string[], type: string, reg: Map<string, RegistryEntity>): string {
  const o = ownerOf(entities, reg);
  if (o) return OWN.has(o.id) ? o.id : (BY_FACTION[o.faction] ?? 'sprawl');
  if (entities.some((id) => reg.get(id)?.kind === 'state' || reg.get(reg.get(id)?.org ?? '')?.kind === 'state')) return 'civic';
  if (type === 'regulation' || type === 'geopolitics') return 'civic';
  if (type === 'compute') return 'compute';
  return 'sprawl';
}
