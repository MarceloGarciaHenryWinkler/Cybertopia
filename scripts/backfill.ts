// Replays history: one building per real headline from `start` (ChatGPT's launch) to yesterday,
// from the Hacker News archive, then keeps any live ticks on top.
//   tsx scripts/backfill.ts                 HN + Gemini (if GEMINI_API_KEY), writes public/data
//   --mock                                  keyword classifier only
//   --hn-file F                             read HN hits from a JSON file instead of the network
//   --from YYYY-MM-DD --to YYYY-MM-DD       override the range
//   --out DIR                               write elsewhere (tests)
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { advanceCity, hashStr, seedCity, toRecord } from '../shared/city';
import { makeParodizer } from '../shared/parody';
import type { BuildingRecord, CityEvent, CityState, RegistryEntity } from '../shared/types';
import { geminiClassify, heuristicClassify, type Classified } from './classify';
import { canonicalLink, dedupe, type RawItem, type SourcesConfig } from './feeds';
import { hnWeek, topPerDay, type HnHit } from './hn';

const argv = process.argv.slice(2);
const flag = (n: string) => argv.includes(n);
const opt = (n: string) => (argv.includes(n) ? argv[argv.indexOf(n) + 1] : undefined);
const OUT = opt('--out') ?? 'public/data';
const STATE_DIR = opt('--out') ? `${OUT}/state` : 'state';
const MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
const KEEP_EVENTS = 150;

interface BackfillCfg {
  start: string;
  query: string;
  minPoints: number;
  perDay: number;
  classifyBatch: number;
  pauseBetweenCallsMs: number;
}

const readJson = async <T>(p: string, fb: T): Promise<T> => (existsSync(p) ? (JSON.parse(await readFile(p, 'utf8')) as T) : fb);
const writeJson = (p: string, v: unknown) => writeFile(p, JSON.stringify(v) + '\n');
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const dayAdd = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);

async function main() {
  const cfg = await readJson<BackfillCfg>('config/backfill.json', null as never);
  const src = await readJson<SourcesConfig>('config/sources.json', null as never);
  const { entities: registry } = await readJson<{ entities: RegistryEntity[] }>('config/parody-registry.json', { entities: [] });
  const p = makeParodizer(registry);
  const today = new Date().toISOString().slice(0, 10);
  const from = opt('--from') ?? cfg.start;
  const to = opt('--to') ?? dayAdd(today, -1);
  console.log(`Backfill ${from} .. ${to}`);

  // 1. Pull HN week by week.
  let hits: HnHit[] = [];
  const hnFile = opt('--hn-file');
  if (hnFile) hits = await readJson<HnHit[]>(hnFile, []);
  else {
    for (let d = from; d <= to; d = dayAdd(d, 7)) {
      const a = Date.parse(d + 'T00:00:00Z') / 1000;
      const b = Math.min(a + 7 * 86400, Date.parse(dayAdd(to, 1) + 'T00:00:00Z') / 1000);
      const week = await hnWeek(a, b, cfg.query, cfg.minPoints, src.userAgent);
      hits.push(...week);
      console.log(`hn ${d}: ${week.length} hits`);
      await sleep(250);
    }
  }
  const perDay = topPerDay(hits, cfg.perDay);

  // 2. Dedupe across days (same story posted twice, follow-ups with near-identical titles).
  const days: string[] = [];
  for (let d = from; d <= to; d = dayAdd(d, 1)) days.push(d);
  const seen = new Set<string>();
  const recent: string[] = [];
  const items: { day: string; item: RawItem }[] = [];
  for (const d of days) {
    for (const it of dedupe(perDay.get(d) ?? [], seen, recent.slice(-60))) {
      seen.add(canonicalLink(it.link));
      recent.push(it.headline);
      items.push({ day: d, item: it });
    }
  }
  console.log(`${items.length} headlines across ${days.length} days`);

  // 3. Classify in batches: ~${items/batch} Gemini calls total, keyword fallback per batch.
  const classified: Classified[] = [];
  const key = process.env.GEMINI_API_KEY;
  let geminiBatches = 0;
  for (let i = 0; i < items.length; i += cfg.classifyBatch) {
    const batch = items.slice(i, i + cfg.classifyBatch).map((x) => x.item);
    let out: Classified[] | null = null;
    if (key && !flag('--mock')) {
      try {
        out = await geminiClassify(batch, registry, p, key, MODEL);
        geminiBatches++;
      } catch (e) {
        console.warn(`batch ${i}: Gemini failed (${(e as Error).message.slice(0, 200)}), keyword fallback`);
      }
      await sleep(cfg.pauseBetweenCallsMs);
    }
    classified.push(...(out ?? heuristicClassify(batch, p)));
  }
  console.log(`classified: ${geminiBatches} Gemini batches, ${Math.ceil(items.length / cfg.classifyBatch) - geminiBatches} keyword batches`);

  const events: CityEvent[] = items.map(({ day, item }, i) => ({
    id: hashStr(item.link).toString(36),
    date: day,
    ...classified[i],
    source: { headline: item.headline, link: item.link, published: item.published, name: item.sourceName }
  }));
  const byDay = new Map<string, CityEvent[]>();
  for (const e of events) (byDay.get(e.date) ?? byDay.set(e.date, []).get(e.date)!).push(e);

  // 4. Atmosphere replay day by day (buildings are the events themselves).
  await mkdir(STATE_DIR, { recursive: true });
  await rm(`${OUT}/history`, { recursive: true, force: true }); // superseded by buildings.json
  let city: CityState = seedCity(from);
  for (const d of days) city = advanceCity(city, byDay.get(d) ?? [], `${d}T06:17:00Z`);

  // 5. Keep live ticks after the window: re-apply their atmosphere and keep their buildings.
  const live = (await readJson<CityEvent[]>(`${OUT}/events.json`, [])).filter((e) => e.date > to);
  const liveDays = [...new Set(live.map((e) => e.date))].sort();
  for (const d of liveDays) city = advanceCity(city, live.filter((e) => e.date === d), `${d}T06:17:00Z`);
  city.updatedAt = new Date().toISOString();
  const oldBuildings = await readJson<BuildingRecord[]>(`${OUT}/buildings.json`, []);
  const liveRecords = oldBuildings.filter((b) => b.d > to);
  const records = [...events.map(toRecord).filter((b): b is BuildingRecord => !!b), ...liveRecords];
  const seenIds = new Set<string>();
  const unique = records.filter((b) => !seenIds.has(b.i) && seenIds.add(b.i));

  // 6. Write.
  await writeJson(`${OUT}/city.json`, city);
  await writeJson(`${OUT}/buildings.json`, unique);
  await writeJson(`${OUT}/events.json`, [...live, ...events.slice().reverse()].slice(0, KEEP_EVENTS));
  const seenFile = await readJson<{ links: string[] }>(`${STATE_DIR}/seen.json`, { links: [] });
  await writeJson(`${STATE_DIR}/seen.json`, { links: [...new Set([...seenFile.links, ...events.map((e) => e.source!.link)])].slice(0, 12000) });
  console.log(`Done: ${unique.length} buildings, city day ${city.day}.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
