import './style.css';
import { Application, TextureStyle } from 'pixi.js';
import { registerSW } from 'virtual:pwa-register';
import registryJson from '../config/parody-registry.json';
import type { CityEvent, CityState, RegistryEntity } from '../shared/types';
import { CityScene } from './render/scene';
import { mountTicker } from './ui/ticker';
import { awayReport, renderHud } from './ui/hud';
import { Soundscape } from './audio/synth';

const registry = (registryJson as { entities: RegistryEntity[] }).entities;
const DATA = `${import.meta.env.BASE_URL}data/`;
const REFRESH_MS = 30 * 60 * 1000;

async function load<T>(file: string): Promise<T> {
  const res = await fetch(DATA + file, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`${file}: ${res.status}`);
  return res.json() as Promise<T>;
}

async function boot() {
  TextureStyle.defaultOptions.scaleMode = 'nearest';
  const app = new Application();
  const stage = document.getElementById('stage')!;
  await app.init({ resizeTo: window, background: 0x07040f, antialias: false, roundPixels: true, resolution: 1 });
  stage.appendChild(app.canvas);

  const scene = new CityScene(app);
  const fit = () => scene.resize(app.screen.width, app.screen.height - 34);
  window.addEventListener('resize', fit);
  fit();

  let lastUpdated = '';
  const refresh = async () => {
    try {
      const [city, events] = await Promise.all([load<CityState>('city.json'), load<CityEvent[]>('events.json')]);
      renderHud(document.getElementById('hud')!, city);
      if (city.updatedAt === lastUpdated) return;
      lastUpdated = city.updatedAt;
      scene.build(city, registry);
      mountTicker(document.getElementById('ticker')!, events);
      const away = awayReport(city);
      const el = document.getElementById('away')!;
      if (away) {
        el.textContent = away;
        el.hidden = false;
        el.onclick = () => (el.hidden = true);
        setTimeout(() => (el.hidden = true), 12000);
      }
    } catch (e) {
      console.warn('city data unavailable', e);
      document.getElementById('ticker')!.textContent = 'SIGNAL LOST. RETRYING...';
    }
  };
  await refresh();
  setInterval(refresh, REFRESH_MS);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && refresh());

  // Sound is opt-in (browsers block autoplay anyway).
  const sound = new Soundscape();
  const btn = document.getElementById('sound') as HTMLButtonElement;
  let on = false;
  btn.onclick = async () => {
    on = !on;
    if (on) await sound.start();
    else sound.stop();
    btn.textContent = `SOUND: ${on ? 'ON' : 'OFF'}`;
    btn.setAttribute('aria-pressed', String(on));
  };

  const aboutBtn = document.getElementById('about-btn')!;
  const about = document.getElementById('about')!;
  aboutBtn.onclick = () => {
    about.hidden = !about.hidden;
    aboutBtn.setAttribute('aria-expanded', String(!about.hidden));
  };
}

registerSW({ immediate: true });
boot();
