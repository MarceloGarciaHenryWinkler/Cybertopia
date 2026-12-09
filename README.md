# Cybertopia

An ambient, observer-only cyberpunk city that grows itself from real AI news. You watch; once a day the city rebuilds itself from the headlines.

**Satire.** Every real company and person appears under a thin-disguise parody name (ClosedAI, Envydia, Jacket Hwang...). No real names, logos or likenesses are rendered in-world, no quotes are invented, and every in-world event links back to the real headline that caused it.

## How it works

```
RSS feeds ──> scripts/tick.ts ──> public/data/*.json ──> static PWA (PixiJS)
              (daily Action)      (committed to git)      (GitHub Pages)
```

1. **Daily tick** (`.github/workflows/tick.yml`, 06:17 UTC): pulls the feeds in [`config/sources.json`](config/sources.json), dedupes by canonical link and fuzzy title, then classifies the whole batch with **one** Gemini call into event types (`model_release`, `funding`, `compute`, `regulation`, `geopolitics`, `safety_incident`, `layoffs`, `market`, `other`). No key, or Gemini down? It falls back to a keyword classifier, so the city never stalls.
2. **World rules** (`shared/city.ts`) map events to the city. Each company accrues decaying *influence* (half-life ~140 days) and its towers ease toward heights set by its share, so the skyline shows who matters now. Funding raises towers, compute builds datacenters, regulation adds drones and civic blocks, safety incidents make buildings glitch, layoffs turn lights off. Metrics decay toward baseline and filler street events keep slow days alive. Same input, same city: the rules are deterministic.
3. **Parody registry** ([`config/parody-registry.json`](config/parody-registry.json)) is the single source of real entity -> parody name, faction, colour and building style. All in-world text passes through it, and the self-test fails if a real name leaks.
4. **Client** reads only static JSON. One canonical city, shared by every visitor. "While you were away" progress is computed from timestamps in the browser.

All art (procedural pixel skyline, 3x5 pixel font, icons) and audio (Web Audio synth pad, rain, hum) are generated in code. See [CREDITS.md](CREDITS.md).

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

`Actions -> Backfill history -> Run workflow` rebuilds the city day by day from ChatGPT's launch (2022-11-30) to yesterday, so the skyline carries four years of the boom. Headlines come from the public Hacker News archive (top AI stories per day by points, settings in [`config/backfill.json`](config/backfill.json)), classified in batches of 120 (~35 Gemini calls for the full range). Live ticks after the window are re-applied on top. Monthly snapshots land in `public/data/history/` for a future time-lapse. Re-running is safe: it rebuilds from scratch.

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
