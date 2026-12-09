// Replays history: rebuilds the city day by day from `start` (ChatGPT's launch) to yesterday,
// using real dated headlines from the Hacker News archive, then re-applies any live ticks on top.
//   tsx scripts/backfill.ts                 HN + Gemini (if GEMINI_API_KEY), writes public/data
//   --mock                                  keyword classifier only
//   --hn-file F                             read HN hits from a JSON file instead of the network
//   --from YYYY-MM-DD --to YYYY-MM-DD       override the range
//   --out DIR                               write elsewhere (tests)
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { advanceCity, hashStr, seedCity } from '../shared/city';
import { makeParodizer } from '../shared/parody';
import type { CityEvent, CityState, RegistryEntity } from '../shared/types';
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

  // 4. Replay day by day. Monthly snapshots let a future time-lapse scrub through history.
  await rm(`${OUT}/history`, { recursive: true, force: true });
  await mkdir(`${OUT}/history`, { recursive: true });
  await mkdir(STATE_DIR, { recursive: true });
  let city: CityState = seedCity(from);
  const index: { month: string; day: number; events: number; buildings: number; metrics: CityState['metrics'] }[] = [];
  let monthEvents: CityEvent[] = [];
  const flushMonth = async (month: string) => {
    await writeJson(`${OUT}/history/${month}.json`, { month, events: monthEvents, snapshot: city });
    index.push({ month, day: city.day, events: monthEvents.length, buildings: city.buildings.length, metrics: city.metrics });
    monthEvents = [];
  };
  for (const d of days) {
    const evs = byDay.get(d) ?? [];
    city = advanceCity(city, evs, registry, d, `${d}T06:17:00Z`);
    monthEvents.push(...evs);
    if (d === to || dayAdd(d, 1).slice(0, 7) !== d.slice(0, 7)) await flushMonth(d.slice(0, 7));
  }
  await writeJson(`${OUT}/history/index.json`, { from, to, source: 'Hacker News (hn.algolia.com)', months: index });

  // 5. Re-apply live ticks that happened after the backfill window, in order.
  const live = (await readJson<CityEvent[]>(`${OUT}/events.json`, [])).filter((e) => e.date > to);
  const liveDays = [...new Set(live.map((e) => e.date))].sort();
  for (const d of liveDays) city = advanceCity(city, live.filter((e) => e.date === d), registry, d, `${d}T06:17:00Z`);
  city.updatedAt = new Date().toISOString();

  // 6. Write.
  await writeJson(`${OUT}/city.json`, city);
  await writeJson(`${OUT}/events.json`, [...live, ...events.slice().reverse()].slice(0, KEEP_EVENTS));
  const seenFile = await readJson<{ links: string[] }>(`${STATE_DIR}/seen.json`, { links: [] });
  await writeJson(`${STATE_DIR}/seen.json`, { links: [...new Set([...seenFile.links, ...events.map((e) => e.source!.link)])].slice(0, 12000) });
  console.log(`Done: city day ${city.day}, ${city.buildings.length} buildings, ${events.length} historical events, ${index.length} months.`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
