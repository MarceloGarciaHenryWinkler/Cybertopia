// Daily world tick. Usage:
//   tsx scripts/tick.ts              real feeds, Gemini if GEMINI_API_KEY is set, else keyword classifier
//   tsx scripts/tick.ts --mock       never call Gemini
//   tsx scripts/tick.ts --fixtures   read feeds from fixtures/*.xml instead of the network
//   tsx scripts/tick.ts --force      tick even if today already ticked
//   tsx scripts/tick.ts --out DIR    write to DIR instead of public/data (state/ stays alongside)
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { advanceCity, fillerEvents, hashStr, seedCity, toRecord } from '../shared/city';
import { makeParodizer } from '../shared/parody';
import type { BuildingRecord, CityEvent, CityState, RegistryEntity } from '../shared/types';
import { canonicalLink, dedupe, loadFeed, type RawItem, type SourcesConfig } from './feeds';
import { geminiClassify, heuristicClassify, type Classified } from './classify';

const args = new Set(process.argv.slice(2));
const outIdx = process.argv.indexOf('--out');
const OUT = outIdx > 0 ? process.argv[outIdx + 1] : 'public/data';
const STATE_DIR = outIdx > 0 ? `${OUT}/state` : 'state';
const MOCK = args.has('--mock');
const FIXTURES = args.has('--fixtures') ? 'fixtures' : undefined;
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const MIN_EVENTS = 3;
const KEEP_EVENTS = 150;
const KEEP_SEEN = 3000;

const readJson = async <T>(p: string, fallback: T): Promise<T> =>
  existsSync(p) ? (JSON.parse(await readFile(p, 'utf8')) as T) : fallback;
const writeJson = (p: string, v: unknown) => writeFile(p, JSON.stringify(v, null, 1) + '\n');

async function main() {
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const cfg = await readJson<SourcesConfig>('config/sources.json', null as never);
  const { entities: registry } = await readJson<{ entities: RegistryEntity[] }>('config/parody-registry.json', { entities: [] });
  const p = makeParodizer(registry);

  await mkdir(`${OUT}/ticks`, { recursive: true });
  await mkdir(STATE_DIR, { recursive: true });
  const loaded = await readJson<CityState | null>(`${OUT}/city.json`, null);
  const city: CityState = loaded?.version === 2 ? loaded : { ...seedCity(day), day: loaded?.day ?? 0, updatedAt: loaded?.updatedAt ?? day };
  // v1 -> v2 migration: seed the building archive from past sourced events.
  const buildings = await readJson<BuildingRecord[]>(
    `${OUT}/buildings.json`,
    (await readJson<CityEvent[]>(`${OUT}/events.json`, [])).map(toRecord).filter((b): b is BuildingRecord => !!b).reverse()
  );
  const events = await readJson<CityEvent[]>(`${OUT}/events.json`, []);
  const seen = await readJson<{ links: string[] }>(`${STATE_DIR}/seen.json`, { links: [] });

  if (city.updatedAt.slice(0, 10) === day && city.day > 0 && !args.has('--force')) {
    console.log(`Already ticked today (${day}). Use --force to tick again.`);
    return;
  }

  // 1. Pull feeds. One failing feed never kills the tick.
  const cutoff = now.getTime() - cfg.maxAgeHours * 3600_000;
  const pulled: RawItem[] = [];
  for (const src of cfg.sources.filter((s) => s.enabled)) {
    try {
      const items = await loadFeed(src, cfg, FIXTURES);
      const fresh = FIXTURES ? items : items.filter((i) => new Date(i.published).getTime() >= cutoff);
      console.log(`feed ${src.id}: ${items.length} items, ${fresh.length} fresh`);
      pulled.push(...fresh);
    } catch (e) {
      console.warn(`feed ${src.id} failed: ${(e as Error).message}`);
    }
  }

  // 2. Dedupe against history and within the batch, newest first.
  pulled.sort((a, b) => b.published.localeCompare(a.published));
  const recentTitles = events.filter((e) => e.source).slice(0, 300).map((e) => e.source!.headline);
  const items = dedupe(pulled, new Set(seen.links), recentTitles).slice(0, cfg.maxItemsPerTick);
  console.log(`${pulled.length} pulled, ${items.length} new after dedupe`);

  // 3. Classify: one batched Gemini call, keyword fallback otherwise.
  let classified: Classified[] = [];
  let classifier = 'none';
  if (items.length) {
    const key = process.env.GEMINI_API_KEY;
    if (key && !MOCK) {
      try {
        classified = await geminiClassify(items, registry, p, key, MODEL);
        classifier = MODEL;
      } catch (e) {
        console.warn(`Gemini failed, using keyword classifier: ${(e as Error).message}`);
      }
    }
    if (!classified.length) {
      classified = heuristicClassify(items, p);
      classifier = 'keywords';
    }
  }

  // 4. Map to in-world events.
  const newEvents: CityEvent[] = items.map((it, i) => ({
    id: hashStr(it.link).toString(36),
    date: day,
    ...classified[i],
    source: { headline: it.headline, link: it.link, published: it.published, name: it.sourceName }
  }));
  if (newEvents.length < MIN_EVENTS) newEvents.push(...fillerEvents(day, MIN_EVENTS - newEvents.length));

  // 5. Advance the city and write static files.
  const next = advanceCity(city, newEvents, now.toISOString());
  const known = new Set(buildings.map((b) => b.i));
  const added = newEvents.map(toRecord).filter((b): b is BuildingRecord => !!b && !known.has(b.i));
  await writeJson(`${OUT}/city.json`, next);
  await writeFile(`${OUT}/buildings.json`, JSON.stringify([...buildings, ...added]) + '\n');
  await writeJson(`${OUT}/events.json`, [...newEvents, ...events].slice(0, KEEP_EVENTS));
  await writeJson(`${OUT}/ticks/${day}.json`, { day, cityDay: next.day, classifier, events: newEvents });
  await writeJson(`${STATE_DIR}/seen.json`, {
    links: [...items.map((i) => canonicalLink(i.link)), ...seen.links].slice(0, KEEP_SEEN)
  });
  console.log(`Tick ${next.day} (${day}): ${newEvents.length} events via ${classifier}, ${buildings.length + added.length} buildings.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
