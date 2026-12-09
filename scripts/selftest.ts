// Fast sanity checks: npm test. Runs the full pipeline on fixtures into a temp dir.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeParodizer } from '../shared/parody';
import { similar } from './feeds';
import type { BuildingRecord, CityEvent, CityState, RegistryEntity } from '../shared/types';
import { layoutCity } from '../src/render/layout';
import { districtOf } from '../shared/districts';

const { entities } = JSON.parse(readFileSync('config/parody-registry.json', 'utf8')) as { entities: RegistryEntity[] };
const p = makeParodizer(entities);

// registry sanity
const ids = new Set<string>();
for (const e of entities) {
  assert.ok(!ids.has(e.id), `duplicate id ${e.id}`);
  ids.add(e.id);
  if (e.org) assert.ok(entities.some((x) => x.id === e.org), `${e.id} org missing`);
}
// parody names must not themselves contain real match terms
for (const e of entities) assert.deepEqual(p.leaks(e.parody), [], `parody ${e.parody} leaks a real name`);
// parody rewriting
assert.equal(p.rewrite('Sam Altman says OpenAI will beat Google'), 'Sam Alt-Man says ClosedAI will beat Gaggle DeepMine');
assert.equal(p.rewrite('Artificial intelligence and metadata'), 'Artificial intelligence and metadata'); // no false hits
assert.deepEqual(p.leaks(p.rewrite('Nvidia and AMD and Intel chips')), []);
assert.ok(similar('Google unveils Gemini preview', 'Google unveils a Gemini preview!'));

// full pipeline on fixtures
const out = mkdtempSync(join(tmpdir(), 'ct-'));
execFileSync('npx', ['tsx', 'scripts/tick.ts', '--fixtures', '--mock', '--out', out], { stdio: 'inherit' });
const city = JSON.parse(readFileSync(join(out, 'city.json'), 'utf8')) as CityState;
const events = JSON.parse(readFileSync(join(out, 'events.json'), 'utf8')) as CityEvent[];
assert.equal(city.day, 1);
assert.equal(events.length, 8, 'near-duplicate fixture should be deduped (9 -> 8)');
for (const ev of events) assert.deepEqual(p.leaks(ev.blurb), [], `real name leaked: ${ev.blurb}`);
const bl = JSON.parse(readFileSync(join(out, 'buildings.json'), 'utf8')) as BuildingRecord[];
assert.equal(bl.length, 8, 'one building per sourced event');
assert.ok(bl.every((b) => b.m >= 1 && b.m <= 10 && b.u.startsWith('https://')));
// idempotent per day
execFileSync('npx', ['tsx', 'scripts/tick.ts', '--fixtures', '--mock', '--out', out], { stdio: 'pipe' });
assert.equal((JSON.parse(readFileSync(join(out, 'city.json'), 'utf8')) as CityState).day, 1);

// backfill replay on fixtures: 12 hits -> drop non-AI titles (Rust, Meta layoffs), no-link (Ask HN), near-dup -> 8 events over 5 days
const bf = mkdtempSync(join(tmpdir(), 'ct-bf-'));
execFileSync('npx', ['tsx', 'scripts/backfill.ts', '--mock', '--hn-file', 'fixtures/hn.json', '--from', '2026-01-01', '--to', '2026-01-05', '--out', bf], { stdio: 'pipe' });
const bcity = JSON.parse(readFileSync(join(bf, 'city.json'), 'utf8')) as CityState;
const bev = JSON.parse(readFileSync(join(bf, 'events.json'), 'utf8')) as CityEvent[];
assert.equal(bcity.day, 5);
assert.equal(bev.length, 8, `backfill events: ${bev.map((e) => e.source?.headline).join(' | ')}`);
for (const ev of bev) assert.deepEqual(p.leaks(ev.blurb), [], `real name leaked: ${ev.blurb}`);
const bb = JSON.parse(readFileSync(join(bf, 'buildings.json'), 'utf8')) as BuildingRecord[];
assert.equal(bb.length, 8);
assert.ok(bb.some((b) => b.m >= 4), 'HN points should lift impact');

// districts + layout
const regMap = new Map(entities.map((e) => [e.id, e]));
assert.equal(districtOf(['x-chadgpt'], 'model_release', regMap), 'closedai');
assert.equal(districtOf(['p-amodei'], 'funding', regMap), 'misanthropic');
assert.equal(districtOf(['g-eu'], 'regulation', regMap), 'civic');
assert.equal(districtOf(['teasmc'], 'compute', regMap), 'compute');
assert.equal(districtOf([], 'other', regMap), 'sprawl');
const lay = layoutCity(bb, entities);
assert.equal(lay.all.length, bb.length, 'every event gets exactly one building');
for (const d of lay.districts) for (let i = 1; i < d.buildings.length; i++) assert.ok(d.buildings[i].rec.d >= d.buildings[i - 1].rec.d, 'date order within district');
console.log('selftest OK');
