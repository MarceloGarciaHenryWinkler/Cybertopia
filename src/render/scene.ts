// The city diorama: baked district canvases + live Pixi overlays. All procedural.
import { Application, Container, Graphics, Sprite, Texture } from 'pixi.js';
import { hashStr, rng } from '../../shared/city';
import { DISTRICTS, ownerOf } from '../../shared/districts';
import type { BuildingRecord, CityState, RegistryEntity } from '../../shared/types';
import { layoutCity, MARGIN, type CityLayout, type DistrictLayout, type Placed } from './layout';
import { paintBuilding } from './painter';
import { drawText, textWidth } from './pixelfont';

const STREET = 34; // world px of street below ground
const MAX_SCALE = 4;
const SLOGANS = ['THINK LESS', 'TRUST THE WEIGHTS', 'SCALE IS ALL YOU NEED', 'AGI NEXT QUARTER', 'ALIGNED*', 'MORE GPUS', 'BENCHMARKS DONT LIE', 'YOUR DATA OUR FUTURE'];
const hex = (c: string) => parseInt(c.replace('#', ''), 16);

interface Baked {
  d: DistrictLayout;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  tex: Texture;
  sprite: Sprite;
  dirty: boolean;
}
interface Mover {
  x: number;
  y: number;
  speed: number;
  phase: number;
}

export interface SceneHooks {
  onReplayStep?: (rec: BuildingRecord, revealed: number, total: number) => void;
  onReplayEnd?: () => void;
}

export class CityScene {
  private sky = new Graphics();
  private world = new Container();
  private backdrop = new Graphics();
  private districtsC = new Container();
  private street = new Graphics();
  private overlay = new Container();
  private dyn = new Graphics();
  private labels = new Container();
  private rainG = new Graphics();
  private highlight = new Graphics();
  private baked: Baked[] = [];
  private layout: CityLayout | null = null;
  private registry = new Map<string, RegistryEntity>();
  private ads: { c: Container; seed: number }[] = [];
  private glitch: Placed[] = [];
  private flickers: { x: number; y: number }[] = [];
  private cars: Mover[] = [];
  private drones: Mover[] = [];
  private rain: { x: number; y: number; s: number }[] = [];
  private vw = 800;
  private vh = 600;
  private t = 0;
  private cam = { x: 0, y: 0, s: 1 };
  private target = { x: 0, y: 0, s: 1 };
  private revealed = 0;
  private replay: { start: number; duration: number } | null = null;
  private ambientT = 0;
  private focus = -1;
  private nearest = true;
  private snapT = 0;
  private pan: { x0: number; x1: number; half: number } | null = null;
  hooks: SceneHooks = {};

  constructor(app: Application) {
    this.world.addChild(this.backdrop, this.districtsC, this.street, this.overlay, this.dyn, this.labels, this.highlight);
    app.stage.addChild(this.sky, this.world, this.rainG);
    for (let i = 0; i < 280; i++) this.rain.push({ x: Math.random() * 3000, y: Math.random() * 2000, s: 3 + Math.random() * 3 });
    app.ticker.add((tk) => this.update(Math.min(0.1, tk.deltaMS / 1000)));
  }

  resize(w: number, h: number) {
    this.vw = w;
    this.vh = h;
    this.drawSky(0.2);
  }

  get replaying() {
    return !!this.replay;
  }

  build(records: BuildingRecord[], city: CityState, registry: RegistryEntity[], opts: { replay: boolean }) {
    this.registry = new Map(registry.map((e) => [e.id, e]));
    for (const b of this.baked) {
      b.sprite.destroy();
      b.tex.destroy(true);
    }
    this.baked = [];
    this.overlay.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.labels.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.ads = [];
    const L = (this.layout = layoutCity(records, registry));

    for (const d of L.districts) {
      const canvas = document.createElement('canvas');
      canvas.width = d.width + MARGIN * 2;
      canvas.height = d.height + MARGIN * 2;
      const ctx = canvas.getContext('2d')!;
      const tex = Texture.from(canvas);
      tex.source.scaleMode = 'nearest';
      const sprite = new Sprite(tex);
      sprite.position.set(d.x0 - MARGIN, -d.height - MARGIN);
      this.districtsC.addChild(sprite);
      this.baked.push({ d, canvas, ctx, tex, sprite, dirty: false });
      this.addLabel(d);
    }
    this.drawSky(city.smog);
    this.drawBackdrop(L);
    this.drawStreet(L);
    this.revealed = 0;
    this.flickers = [];
    if (opts.replay && L.all.length > 1) {
      this.replay = { start: this.t, duration: Math.min(70, 25 + L.all.length / 60) };
      const first = L.all[0];
      this.cam = { x: first.x + first.w / 2, y: -40, s: MAX_SCALE };
      this.target = { ...this.cam };
    } else {
      this.reveal(L.all.length);
      this.replay = null;
      this.overview(true);
    }
    this.setupMovers(city, L);
    this.setupAds(L);
    this.overlay.visible = !this.replay;
  }

  skipReplay() {
    if (!this.replay || !this.layout) return;
    this.reveal(this.layout.all.length);
    this.endReplay();
  }

  private endReplay() {
    this.replay = null;
    this.overlay.visible = true;
    this.snapT = 3;
    this.hooks.onReplayEnd?.();
    this.overview(false);
  }

  /** Building under a screen point, front-most first. */
  pick(sx: number, sy: number): Placed | null {
    if (!this.layout) return null;
    const wx = (sx - this.world.x) / this.cam.s;
    const wy = (sy - this.world.y) / this.cam.s;
    const all = this.layout.all;
    let best: Placed | null = null;
    for (let i = 0; i < this.revealed; i++) {
      const p = all[i];
      if (wx >= p.x && wx < p.x + p.w && wy <= p.base && wy >= p.base - p.h) {
        // Later in the same district = further front. Across districts there is no overlap.
        if (!best || p.depth <= best.depth) best = p;
      }
    }
    return best;
  }

  setHighlight(p: Placed | null) {
    const g = this.highlight.clear();
    if (!p) return;
    const col = hex(DISTRICTS[p.district].color);
    const lw = Math.max(1, 1.5 / this.cam.s);
    g.rect(p.x - lw, p.base - p.h - lw, p.w + 2 * lw, p.h + 2 * lw).stroke({ color: col, width: lw, alpha: 0.95 });
  }

  // ---------- building the static parts ----------

  private reveal(n: number) {
    if (!this.layout) return;
    const all = this.layout.all;
    for (let i = this.revealed; i < n && i < all.length; i++) {
      const p = all[i];
      const b = this.baked.find((x) => x.d.index === p.district)!;
      paintBuilding(b.ctx, p, MARGIN - b.d.x0, b.d.height + MARGIN, DISTRICTS[p.district].color);
      b.dirty = true;
      if (p.depth < 0.25 && (p.seed & 63) < 3) this.flickers.push({ x: p.x + 2 + (p.seed % Math.max(1, p.w - 4)), y: p.base - 4 - (p.seed % Math.max(1, p.h - 8)) });
      const recent = Date.now() - Date.parse(p.rec.d) < 4 * 86400_000;
      if (p.rec.t === 'safety_incident' && recent) this.glitch.push(p);
    }
    this.revealed = Math.min(n, all.length);
    for (const b of this.baked) if (b.dirty) (b.tex.source.update(), (b.dirty = false));
  }

  private addLabel(d: DistrictLayout) {
    const name = DISTRICTS[d.index].name;
    const g = new Graphics();
    const w = textWidth(name) + 6;
    g.rect(0, 0, w, 9).fill({ color: 0x000000, alpha: 0.6 }).rect(0, 0, w, 9).stroke({ color: hex(DISTRICTS[d.index].color), width: 1, alpha: 0.8 });
    drawText(g, name, 3, 2, hex(DISTRICTS[d.index].color));
    const c = new Container();
    c.addChild(g);
    g.x = -w / 2;
    c.position.set(d.x0 + d.width / 2, 8);
    this.labels.addChild(c);
  }

  private drawSky(smog: number) {
    const g = this.sky.clear();
    const bands = 20;
    const stops = [0x07040f, 0x1a0b2e, 0x4a1450];
    const lerp = (a: number, b: number, t: number) => {
      const ar = a >> 16, ag = (a >> 8) & 255, ab = a & 255;
      return (Math.round(ar + ((b >> 16) - ar) * t) << 16) | (Math.round(ag + (((b >> 8) & 255) - ag) * t) << 8) | Math.round(ab + ((b & 255) - ab) * t);
    };
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      const col = t < 0.6 ? lerp(stops[0], stops[1], t / 0.6) : lerp(stops[1], stops[2], (t - 0.6) / 0.4);
      g.rect(0, Math.floor((i * this.vh) / bands), this.vw, Math.ceil(this.vh / bands) + 1).fill(col);
    }
    const r = rng(42);
    for (let i = 0; i < 120; i++) g.rect(Math.floor(r() * this.vw), Math.floor(r() * this.vh * 0.5), 1, 1);
    g.fill({ color: 0xffffff, alpha: Math.max(0.15, 0.7 - smog) });
  }

  private drawBackdrop(L: CityLayout) {
    const g = this.backdrop.clear();
    const r = rng(hashStr('backdrop'));
    const maxH = Math.max(60, L.height * 0.7);
    for (const [color, f, alpha] of [
      [0x120a22, 1, 1],
      [0x1a0f30, 0.6, 1]
    ] as const) {
      let x = -200;
      while (x < L.width + 200) {
        const w = 10 + Math.floor(r() * 30);
        const h = 15 + Math.floor(r() * maxH * f);
        g.rect(x, -h - 6 * f, w, h + 6);
        x += w - Math.floor(r() * 5);
      }
      g.fill({ color, alpha });
    }
  }

  private drawStreet(L: CityLayout) {
    const g = this.street.clear();
    g.rect(-400, 0, L.width + 800, STREET + 400).fill(0x05030a);
    g.rect(-400, 0, L.width + 800, 1).fill({ color: 0xff3fa4, alpha: 0.4 });
    for (const d of L.districts) g.rect(d.x0, 2, d.width, 4 + d.rows).fill({ color: hex(DISTRICTS[d.index].color), alpha: 0.1 });
  }

  private setupMovers(city: CityState, L: CityLayout) {
    const r = rng(hashStr('movers' + city.day));
    const n = Math.round(city.skycars * Math.max(1, L.width / 500));
    this.cars = Array.from({ length: n }, () => ({ x: r() * L.width, y: -20 - r() * Math.max(60, L.height * 0.8), speed: (r() < 0.5 ? -1 : 1) * (14 + r() * 30), phase: r() * 6 }));
    this.drones = Array.from({ length: city.drones }, () => ({ x: r() * L.width, y: -40 - r() * Math.max(40, L.height * 0.6), speed: 4 + r() * 6, phase: r() * 6 }));
  }

  private setupAds(L: CityLayout) {
    // Holo-ads on the biggest recent landmarks, one per brand.
    const cutoff = Date.now() - 120 * 86400_000;
    let pool = L.all.filter((p) => Date.parse(p.rec.d) > cutoff);
    if (pool.length < 6) pool = L.all;
    const seen = new Set<string>();
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    for (const p of [...pool].sort((a, b) => b.rec.m - a.rec.m || a.depth - b.depth)) {
      if (this.ads.length >= 10) break;
      const owner = ownerOf(p.rec.e, this.registry);
      if (!owner || seen.has(owner.id) || p.h < 30) continue;
      const brand = owner.parody.toUpperCase();
      const col = hex(owner.color ?? DISTRICTS[p.district].color);
      const g = new Graphics();
      let x: number, y: number, w: number, h: number;
      if (brand.length * 6 + 4 < p.h - 14) {
        w = 7;
        h = brand.length * 6 + 4;
        x = p.x + p.w - 1;
        y = p.base - p.h + 10;
        g.rect(0, 0, w, h).fill({ color: 0, alpha: 0.6 }).rect(0, 0, w, h).stroke({ color: col, width: 1, alpha: 0.9 });
        [...brand].forEach((ch, i) => drawText(g, ch, 2, 2 + i * 6, col));
      } else {
        const text = `${brand}: ${SLOGANS[p.seed % SLOGANS.length]}`;
        w = textWidth(text) + 6;
        h = 9;
        x = Math.round(p.x + p.w / 2 - w / 2);
        y = p.base - p.h - 13;
        g.rect(0, 0, w, h).fill({ color: 0, alpha: 0.55 }).rect(0, 0, w, h).stroke({ color: col, width: 1, alpha: 0.8 });
        drawText(g, text, 3, 2, col);
      }
      if (placed.some((q) => x < q.x + q.w + 2 && x + w + 2 > q.x && y < q.y + q.h + 2 && y + h + 2 > q.y)) {
        g.destroy();
        continue;
      }
      seen.add(owner.id);
      placed.push({ x, y, w, h });
      const c = new Container();
      c.position.set(x, y);
      c.addChild(g);
      this.overlay.addChild(c);
      this.ads.push({ c, seed: p.seed });
    }
  }

  // ---------- camera ----------

  private fitBox(x0: number, x1: number, top: number, instant: boolean) {
    const w = Math.max(80, x1 - x0) + 40;
    const h = Math.max(50, top) + STREET + 30;
    let s = Math.min(MAX_SCALE, this.vw / w, (this.vh * 0.92) / h);
    // Portrait / narrow screens: don't shrink to a sliver; fill ~half the height and pan instead.
    const minS = Math.min(MAX_SCALE, (this.vh * 0.5) / h);
    this.pan = s < minS ? { x0, x1, half: this.vw / 2 / minS } : null;
    s = Math.max(s, minS);
    this.target = { x: (x0 + x1) / 2, y: 0, s };
    if (instant) this.cam = { ...this.target };
  }

  private overview(instant: boolean) {
    if (!this.layout) return;
    this.fitBox(0, this.layout.width, this.layout.height, instant);
    this.focus = -1;
    this.ambientT = 0;
  }

  private applyCamera() {
    const s = this.cam.s;
    this.world.scale.set(s);
    this.world.x = Math.round(this.vw / 2 - this.cam.x * s);
    this.world.y = Math.round(this.vh - (STREET + 6) * s);
    const wantNearest = s >= 1;
    if (wantNearest !== this.nearest) {
      this.nearest = wantNearest;
      for (const b of this.baked) b.tex.source.scaleMode = wantNearest ? 'nearest' : 'linear';
    }
    // Keep district signs readable when zoomed far out.
    const ls = Math.max(1, 1 / s);
    this.labels.children.forEach((c, i) => {
      c.scale.set(ls);
      const d = this.layout!.districts[i];
      c.visible = d.width * s > (textWidth(DISTRICTS[d.index].name) + 6) * ls * s * 0.95;
    });
  }

  // ---------- frame ----------

  private update(dt: number) {
    this.t += dt;
    const L = this.layout;
    if (!L) return;

    if (this.replay) {
      const k = Math.min(1, (this.t - this.replay.start) / this.replay.duration);
      const eased = k * k * (3 - 2 * k) * 0.35 + k * 0.65;
      const n = Math.max(1, Math.floor(eased * L.all.length));
      if (n > this.revealed) {
        this.reveal(n);
        const last = L.all[n - 1];
        this.hooks.onReplayStep?.(last.rec, n, L.all.length);
      }
      // Cinematic pull-back: from the very first building out to the whole city.
      const first = L.all[0];
      const endS = Math.min(MAX_SCALE, this.vw / (L.width + 40), (this.vh * 0.92) / (L.height + STREET + 30));
      const zk = Math.pow(k, 0.6);
      this.target = {
        x: first.x + first.w / 2 + (L.width / 2 - (first.x + first.w / 2)) * zk,
        y: 0,
        s: MAX_SCALE * Math.pow(endS / MAX_SCALE, zk)
      };
      if (k >= 1) this.endReplay();
    } else {
      // Ambient: overview, then drift in on a district, then back out.
      this.ambientT += dt;
      if (this.focus < 0 && this.ambientT > 22 && L.districts.length > 1) {
        const d = L.districts[Math.floor(Math.random() * L.districts.length)];
        this.fitBox(d.x0, d.x0 + d.width, d.height, false);
        this.focus = d.index;
        this.ambientT = 0;
      } else if (this.focus >= 0 && this.ambientT > 18) this.overview(false);
    }
    if (this.pan && !this.replay) {
      const { x0, x1, half } = this.pan;
      const lo = x0 + half, hi = Math.max(lo, x1 - half);
      this.target.x = lo + (hi - lo) * (0.5 - 0.5 * Math.cos(this.t * 0.03));
    }
    this.snapT = Math.max(0, this.snapT - dt);
    const ease = this.replay || this.snapT > 0 ? 0.06 : 0.012;
    this.cam.x += (this.target.x - this.cam.x) * ease;
    this.cam.s *= Math.pow(this.target.s / this.cam.s, ease);
    this.applyCamera();

    for (const a of this.ads) {
      const n = Math.sin(this.t * 3 + a.seed) + Math.sin(this.t * 17 + a.seed * 3);
      a.c.alpha = n > 1.7 ? 0.25 : 0.85 + 0.15 * Math.sin(this.t * 2 + a.seed);
    }

    const g = this.dyn.clear();
    for (const f of this.flickers) if (Math.sin(this.t * 5 + f.x * 13 + f.y) > 0.6) g.rect(f.x, f.y, 1, 2);
    g.fill(0x000000);
    for (const p of this.glitch) {
      if (Math.sin(this.t * 23 + p.x) > 0.9) g.rect(p.x + (Math.random() < 0.5 ? -1 : 1), p.base - p.h, p.w, p.h).fill({ color: 0xff2040, alpha: 0.35 });
    }
    for (const m of this.cars) {
      m.x += m.speed * dt;
      if (m.x > L.width + 60) m.x = -60;
      if (m.x < -60) m.x = L.width + 60;
      g.rect(Math.round(m.x), Math.round(m.y), 3, 1).fill(0x2a2440);
      g.rect(Math.round(m.x) + (m.speed > 0 ? 3 : -1), Math.round(m.y), 1, 1).fill(m.speed > 0 ? 0xfff1c1 : 0xff3355);
    }
    for (const d of this.drones) {
      d.x += d.speed * dt;
      if (d.x > L.width + 30) d.x = -30;
      const y = d.y + Math.sin(this.t + d.phase) * 4;
      g.rect(Math.round(d.x), Math.round(y), 2, 1).fill(0x3a3456);
      if (Math.sin(this.t * 4 + d.phase) > 0.3) g.rect(Math.round(d.x), Math.round(y) + 1, 1, 1).fill(0xff2030);
    }

    // Rain in screen space, 2px drops so it reads at any zoom.
    const rg = this.rainG.clear();
    for (const d of this.rain) {
      d.y += d.s * 110 * dt;
      d.x -= d.s * 20 * dt;
      if (d.y > this.vh) {
        d.y = -6;
        d.x = Math.random() * (this.vw + 80);
      }
      if (d.x < -10) d.x += this.vw + 80;
      rg.rect(Math.round(d.x), Math.round(d.y), 1, 5);
    }
    rg.fill({ color: 0x9fb8ff, alpha: 0.3 });
  }
}
