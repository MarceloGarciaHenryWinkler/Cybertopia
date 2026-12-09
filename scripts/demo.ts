// Simulates N days of random (fake) news into .fixture-data/ so you can see a grown city locally:
//   npm run demo && cp .fixture-data/*.json public/data/   (don't commit the result)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { advanceCity, hashStr, rng, seedCity } from '../shared/city';
import { EVENT_TYPES, type CityEvent, type RegistryEntity } from '../shared/types';

const days = Number(process.argv[2] ?? 45);
const { entities } = JSON.parse(readFileSync('config/parody-registry.json', 'utf8')) as { entities: RegistryEntity[] };
const companies = entities.filter((e) => !['person', 'state', 'product'].includes(e.kind));
const r = rng(hashStr('demo'));
const start = new Date(Date.now() - days * 86400_000);
let city = seedCity(start.toISOString().slice(0, 10));
let all: CityEvent[] = [];
for (let d = 0; d < days; d++) {
  const day = new Date(start.getTime() + d * 86400_000).toISOString().slice(0, 10);
  const evs: CityEvent[] = Array.from({ length: 2 + Math.floor(r() * 5) }, (_, i) => {
    const type = EVENT_TYPES[Math.floor(r() * EVENT_TYPES.length)];
    const co = companies[Math.floor(Math.pow(r(), 2.5) * companies.length)]; // skewed: a few players dominate, like real news
    return {
      id: `demo-${d}-${i}`,
      date: day,
      type,
      intensity: (1 + Math.floor(r() * 3)) as 1 | 2 | 3,
      sentiment: (Math.floor(r() * 3) - 1) as -1 | 0 | 1,
      entities: [co.id],
      blurb: `DEMO: ${co.parody} ${type.replace('_', ' ')} rumour on day ${d}.`,
      source: { headline: 'Demo event (not real news)', link: 'https://example.com/demo', published: day, name: 'Demo' }
    };
  });
  city = advanceCity(city, evs, entities, day, new Date(day + 'T06:00:00Z').toISOString());
  all = [...evs, ...all];
}
mkdirSync('.fixture-data', { recursive: true });
writeFileSync('.fixture-data/city.json', JSON.stringify(city, null, 1));
writeFileSync('.fixture-data/events.json', JSON.stringify(all.slice(0, 60), null, 1));
console.log(`demo: day ${city.day}, ${city.buildings.length} buildings`);
