import './style.css';
import { Application, TextureStyle } from 'pixi.js';
import { registerSW } from 'virtual:pwa-register';
import registryJson from '../config/parody-registry.json';
import type { BuildingRecord, CityEvent, CityState, RegistryEntity } from '../shared/types';
import { CityScene } from './render/scene';
import { mountTicker, TAG } from './ui/ticker';
import { awayReport, renderHud } from './ui/hud';
import { showTip } from './ui/tooltip';
import { Soundscape } from './audio/synth';

const registry = (registryJson as { entities: RegistryEntity[] }).entities;
const DATA = `${import.meta.env.BASE_URL}data/`;
const REFRESH_MS = 30 * 60 * 1000;
const TICKER_H = 34;
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

async function load<T>(file: string, fallback?: T): Promise<T> {
  const res = await fetch(DATA + file, { cache: 'no-cache' });
  if (!res.ok) {
    if (fallback !== undefined) return fallback;
    throw new Error(`${file}: ${res.status}`);
  }
  return res.json() as Promise<T>;
}

async function boot() {
  TextureStyle.defaultOptions.scaleMode = 'nearest';
  const app = new Application();
  await app.init({ resizeTo: window, background: 0x07040f, antialias: false, roundPixels: true, resolution: 1 });
  $('stage').appendChild(app.canvas);

  const scene = new CityScene(app);
  const fit = () => scene.resize(app.screen.width, app.screen.height - TICKER_H);
  window.addEventListener('resize', fit);
  fit();

  let city: CityState | null = null;
  let records: BuildingRecord[] = [];
  let lastUpdated = '';
  const headline = $('headline');
  let headlineTimer = 0;

  scene.hooks = {
    onReplayStep: (rec) => {
      if (city) renderHud($('hud'), city, records.length, rec.d);
      if (rec.m >= 8) {
        headline.innerHTML = `<small>${rec.d} // ${TAG[rec.t]}</small>${rec.b.replace(/[<>&]/g, '')}`;
        headline.style.opacity = '1';
        clearTimeout(headlineTimer);
        headlineTimer = window.setTimeout(() => (headline.style.opacity = '0'), 2600);
      }
    },
    onReplayEnd: () => {
      $('replay-bar').hidden = true;
      headline.style.opacity = '0';
      if (city) renderHud($('hud'), city, records.length);
    }
  };

  const startReplay = () => {
    if (!city) return;
    scene.build(records, city, registry, { replay: true });
    $('replay-bar').hidden = false;
  };

  const refresh = async () => {
    try {
      const [c, events, b] = await Promise.all([
        load<CityState>('city.json'),
        load<CityEvent[]>('events.json'),
        load<BuildingRecord[]>('buildings.json', [])
      ]);
      city = c;
      records = b;
      if (!scene.replaying) renderHud($('hud'), city, records.length);
      if (city.updatedAt === lastUpdated) return;
      const firstLoad = !lastUpdated;
      lastUpdated = city.updatedAt;
      mountTicker($('ticker'), events);
      const away = awayReport(city, records.length);
      // First visit: play the whole history once. Later: straight to now (replay button available).
      if (firstLoad && away.firstVisit && records.length > 20) startReplay();
      else scene.build(records, city, registry, { replay: false });
      if (away.text) {
        const el = $('away');
        el.textContent = away.text;
        el.hidden = false;
        el.onclick = () => (el.hidden = true);
        setTimeout(() => (el.hidden = true), 12000);
      }
    } catch (e) {
      console.warn('city data unavailable', e);
      $('ticker').textContent = 'SIGNAL LOST. RETRYING...';
    }
  };
  await refresh();
  setInterval(() => !scene.replaying && refresh(), REFRESH_MS);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && !scene.replaying && refresh());

  $('history').onclick = startReplay;
  $('skip').onclick = () => scene.skipReplay();

  // Inspect: hover (desktop) or tap (touch). Clicking pins the card so its link is clickable.
  const tip = $('tip');
  let pinned = false;
  const canvas = app.canvas;
  canvas.addEventListener('pointermove', (e) => {
    if (pinned || e.pointerType === 'touch') return;
    const p = scene.pick(e.offsetX, e.offsetY);
    scene.setHighlight(p);
    if (p) showTip(tip, p, e.clientX, e.clientY);
    else tip.hidden = true;
  });
  canvas.addEventListener('pointerdown', (e) => {
    const p = scene.pick(e.offsetX, e.offsetY);
    scene.setHighlight(p);
    pinned = !!p;
    if (p) showTip(tip, p, e.clientX, e.clientY);
    else tip.hidden = true;
  });
  canvas.addEventListener('pointerleave', () => !pinned && ((tip.hidden = true), scene.setHighlight(null)));

  const sound = new Soundscape();
  const btn = $<HTMLButtonElement>('sound');
  let on = false;
  btn.onclick = async () => {
    on = !on;
    if (on) await sound.start();
    else sound.stop();
    btn.textContent = `SOUND: ${on ? 'ON' : 'OFF'}`;
    btn.setAttribute('aria-pressed', String(on));
  };

  const aboutBtn = $('about-btn');
  const about = $('about');
  aboutBtn.onclick = () => {
    about.hidden = !about.hidden;
    aboutBtn.setAttribute('aria-expanded', String(!about.hidden));
  };
}

registerSW({ immediate: true });
boot();
