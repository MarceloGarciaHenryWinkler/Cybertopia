// Fast sanity checks: npm test. Runs the full pipeline on fixtures into a temp dir.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeParodizer } from '../shared/parody';
import { similar } from './feeds';
import type { CityEvent, CityState, RegistryEntity } from '../shared/types';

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
assert.ok(city.buildings.some((b) => b.owner === 'misanthropic'), 'funding should spawn a tower');
// idempotent per day
execFileSync('npx', ['tsx', 'scripts/tick.ts', '--fixtures', '--mock', '--out', out], { stdio: 'pipe' });
assert.equal((JSON.parse(readFileSync(join(out, 'city.json'), 'utf8')) as CityState).day, 1);
console.log('selftest OK');
