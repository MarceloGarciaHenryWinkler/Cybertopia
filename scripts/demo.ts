// Simulates N days of fake news into .fixture-data/ so you can see a grown city locally:
//   npm run demo && cp .fixture-data/*.json public/data/   (don't commit the result)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { advanceCity, hashStr, rng, seedCity, toRecord } from '../shared/city';
import { EVENT_TYPES, type CityEvent, type RegistryEntity } from '../shared/types';

const days = Number(process.argv[2] ?? 1470);
const { entities } = JSON.parse(readFileSync('config/parody-registry.json', 'utf8')) as { entities: RegistryEntity[] };
const companies = entities.filter((e) => !['person', 'state', 'product'].includes(e.kind));
const r = rng(hashStr('demo'));
const start = new Date(Date.now() - days * 86400_000);
let city = seedCity(start.toISOString().slice(0, 10));
const all: CityEvent[] = [];
for (let d = 0; d < days; d++) {
  const day = new Date(start.getTime() + d * 86400_000).toISOString().slice(0, 10);
  const evs: CityEvent[] = Array.from({ length: 1 + Math.floor(r() * 3.5) }, (_, i) => {
    const type = EVENT_TYPES[Math.floor(r() * EVENT_TYPES.length)];
    const co = companies[Math.floor(Math.pow(r(), 2.5) * companies.length)]; // a few players dominate
    const impact = Math.max(1, Math.min(10, Math.round(1 + Math.pow(r(), 3) * 9.4)));
    return {
      id: `demo-${d}-${i}`,
      date: day,
      type,
      intensity: (impact > 7 ? 3 : impact > 3 ? 2 : 1) as 1 | 2 | 3,
      impact,
      sentiment: (Math.floor(r() * 3) - 1) as -1 | 0 | 1,
      entities: r() < 0.12 ? [] : [co.id],
      blurb: `DEMO: ${co.parody} ${type.replace('_', ' ')} rumour, day ${d}.`,
      source: { headline: 'Demo event (not real news)', link: 'https://example.com/demo', published: day, name: 'Demo' }
    };
  });
  city = advanceCity(city, evs, new Date(day + 'T06:00:00Z').toISOString());
  all.push(...evs);
}
mkdirSync('.fixture-data', { recursive: true });
writeFileSync('.fixture-data/city.json', JSON.stringify(city));
writeFileSync('.fixture-data/events.json', JSON.stringify(all.slice(-60).reverse()));
writeFileSync('.fixture-data/buildings.json', JSON.stringify(all.map(toRecord)));
console.log(`demo: ${all.length} buildings over ${days} days`);
