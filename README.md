# Cybertopia

An ambient, observer-only cyberpunk city that grows itself from real AI news. You watch; once a day the city rebuilds itself from the headlines.

**Satire.** Every real company and person appears under a thin-disguise parody name (ClosedAI, Envydia, Jacket Hwang...). No real names, logos or likenesses are rendered in-world, no quotes are invented, and every in-world event links back to the real headline that caused it.

## How it works

```
RSS feeds / HN archive ──> scripts/tick.ts, backfill.ts ──> public/data/*.json ──> static PWA (PixiJS)
                           (daily + one-off Actions)        (committed to git)      (GitHub Pages)
```

- **Every building is one real headline.** Its size comes from an impact score (1-10) that Gemini assigns, nudged up by Hacker News votes. A 10 is a ChatGPT-launch-sized moment and towers over everything; a 2 is a squat block. Its shape comes from the event type: spires for model releases, gold-crowned towers for funding, datacenters for compute, civic halls for regulation, dark towers for layoffs, red-lit towers for safety incidents.
- **Districts.** Each major lab has its own district (ClosedAI Citadel, Misanthropic Arcology, Gaggle DeepMine Campus, DeepSneak Ward, Meh-ta Stacks, Ex-AI Compound, Mystral Quarter, MegaSoft Park, Envydia Foundry). Everyone else goes into a shared quarter (Silicon Row, Open Weights Market, Startup Alley, Corporate Heights, Civic Center, The Sprawl). See `shared/districts.ts`.
- **The city deepens and zooms out as it grows.** Inside a district, buildings fill rows from back to front in date order, so the newest headlines stand at street level and old giants still poke above. The camera fits the whole city, so more history means a wider shot. A first visit plays the history back from ChatGPT's launch while the camera pulls out; **REPLAY HISTORY** plays it again.
- **Hover or tap any building** to see its in-world blurb, date, impact and a link to the real source.
- **Daily tick** (`.github/workflows/tick.yml`, 06:17 UTC): pulls [`config/sources.json`](config/sources.json), dedupes, classifies the batch with **one** Gemini call (keyword fallback without a key), then appends buildings to `public/data/buildings.json`. City metrics (hype, compute, tension...) drive the atmosphere: drones, skycars, smog.
- **Parody registry** ([`config/parody-registry.json`](config/parody-registry.json)) maps every real entity to its parody name. All in-world text passes through it, and the self-test fails if a real name leaks.

All art (pixel skyline, 3x5 pixel font, icons) and audio (Web Audio synth) are generated in code. See [CREDITS.md](CREDITS.md).

## Develop

```bash
npm install
npm run dev          # http://localhost:5173
npm test             # registry + parody + full offline tick on fixtures
npm run tick:mock    # offline tick from fixtures/ into .fixture-data/
npm run demo         # simulate 45 days of fake news into .fixture-data/
cp .fixture-data/*.json public/data/   # view the grown demo city (don't commit it)
git checkout public/data               # back to the real city
```

`npm run tick` runs the real pipeline locally (uses `GEMINI_API_KEY` from your environment if set).

## History backfill

`Actions -> Backfill history -> Run workflow` rebuilds the city day by day from ChatGPT's launch (2022-11-30) to yesterday, with one building per headline. Headlines come from the public Hacker News archive (top 3 AI stories per day with 200+ points, settings in [`config/backfill.json`](config/backfill.json)), classified in batches of 120 (~30 Gemini calls for the full range). Buildings from live ticks after the window are kept. Re-running is safe: it rebuilds from scratch.

Locally: `npm run backfill -- --mock --hn-file fixtures/hn.json --from 2026-01-01 --to 2026-01-05 --out .fixture-data`.

## Setup (one time)

1. **Pages:** Settings -> Pages -> Build and deployment -> Source: **GitHub Actions**.
2. **Gemini key:** Settings -> Secrets and variables -> Actions -> New repository secret, name `GEMINI_API_KEY`. Optional: a repository *variable* `GEMINI_MODEL` to override the default `gemini-3.5-flash-lite`.
3. Run **Actions -> Daily world tick -> Run workflow** once to seed the city with today's news.

Cost: one batched Flash-Lite call per day (~40 headlines, a few thousand tokens).

## Roadmap hooks

- Market data feed (stock moves -> `market` events)
- Districts per faction, day/night cycle, more building styles
- Optional interactivity (inspect a tower, follow a faction)
- Desktop (Tauri) and mobile (Capacitor) wrappers from the same build

## Legal

Code: MIT. Headlines and linked articles belong to their publishers; only headline, link, date and source name are stored. Parody names are satire and imply no affiliation or endorsement.
