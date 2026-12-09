// The city diorama. Everything is procedural: no external art assets.
import { Application, Container, Graphics } from 'pixi.js';
import { CITY_WIDTH, type Building, type CityState, type RegistryEntity } from '../../shared/types';
import { hashStr, rng } from '../../shared/city';
import { drawText, textWidth } from './pixelfont';

export const VIEW_H = 270;
const GROUND = 238; // y of street level
const PALETTE = {
  skyTop: 0x07040f,
  skyMid: 0x1a0b2e,
  skyLow: 0x4a1450,
  haze: 0xff3fa4,
  body: [0x0d0a1c, 0x110e24, 0x15112b, 0x0a0816],
  window: [0xffd36b, 0x7ef9ff, 0xff7ad9, 0xfff1c1],
  street: 0x05030a
};

const MAX_ADS = 9;
const hex = (c: string | undefined, fb = 0xff3fa4) => (c ? parseInt(c.replace('#', ''), 16) : fb);

interface Flicker {
  x: number;
  y: number;
  color: number;
}
interface Mover {
  x: number;
  y: number;
  speed: number;
  color: number;
  layer: number;
}
interface Ad {
  c: Container;
  seed: number;
}

export class CityScene {
  readonly root = new Container();
  private sky = new Graphics();
  private far = new Container();
  private mid = new Container();
  private main = new Container();
  private ads: Ad[] = [];
  private glitchy: Container[] = [];
  private flickerG = new Graphics();
  private flickers: Flicker[] = [];
  private movers: Mover[] = [];
  private moverG = new Graphics();
  private droneG = new Graphics();
  private drones: Mover[] = [];
  private rainG = new Graphics();
  private rain: { x: number; y: number; s: number }[] = [];
  private fog = new Graphics();
  private viewW = 480;
  private scale = 2;
  private t = 0;
  private camX = 0;
  private skyExtra = 0;
  private placed: { x: number; y: number; w: number; h: number }[] = [];

  constructor(app: Application) {
    this.root.addChild(this.sky, this.far, this.mid, this.main, this.flickerG, this.moverG, this.droneG, this.fog, this.rainG);
    app.stage.addChild(this.root);
    for (let i = 0; i < 260; i++) this.rain.push({ x: Math.random() * 2000, y: Math.random() * VIEW_H, s: 3 + Math.random() * 3 });
    app.ticker.add((tk) => this.update(tk.deltaMS / 1000));
  }

  resize(w: number, h: number) {
    // Crisp integer scale; narrow (phone) screens zoom out so a few towers stay in view.
    this.scale = Math.max(1, Math.min(Math.floor(h / VIEW_H), Math.floor(w / 180)));
    if (h / VIEW_H < 1) this.scale = h / VIEW_H;
    this.viewW = Math.ceil(w / this.scale);
    this.root.scale.set(this.scale);
    // Anchor the street to the bottom; tall screens just get more sky.
    this.root.y = Math.floor(h - VIEW_H * this.scale);
    this.skyExtra = Math.ceil(this.root.y / this.scale) + 2;
    this.drawSky();
  }

  build(city: CityState, registry: RegistryEntity[]) {
    const reg = new Map(registry.map((e) => [e.id, e]));
    for (const c of [this.far, this.mid, this.main]) c.removeChildren().forEach((ch) => ch.destroy({ children: true }));
    this.ads = [];
    this.placed = [];
    this.glitchy = [];
    this.flickers = [];
    this.drawSky(city.smog);
    this.drawBackdrop(this.far, 0x120a22, 70, 0.18, 'far');
    this.drawBackdrop(this.mid, 0x1a0f30, 105, 0.35, 'mid');

    const today = new Date().toISOString().slice(0, 10);
    // Tall buildings at the back, short in front: reads as depth.
    const sorted = [...city.buildings].sort((a, b) => b.h - a.h);
    for (const b of sorted) {
      const owner = b.owner ? reg.get(b.owner) : undefined;
      const c = this.drawBuilding(b, hex(owner?.color, 0x6a5acd));
      this.main.addChild(c);
      if (b.glitchUntil && b.glitchUntil >= today) this.glitchy.push(c);
    }
    // Holo-ads: tallest advertisers first, capped and never overlapping, so the skyline stays readable.
    const advertised = new Set<string | null>();
    for (const b of sorted.filter((b) => b.ad)) {
      if (this.ads.length >= MAX_ADS) break;
      if (advertised.has(b.owner)) continue; // one sign per brand
      advertised.add(b.owner);
      this.addAd(b, hex(b.owner ? reg.get(b.owner)?.color : undefined));
    }
    const street = new Graphics();
    street.rect(-100, GROUND, CITY_WIDTH + 200, VIEW_H - GROUND).fill(PALETTE.street);
    // Wet-street reflections of the neon above.
    for (const b of city.buildings.filter((b) => b.owner)) {
      const col = hex(reg.get(b.owner!)?.color);
      street.rect(b.x + 2, GROUND + 2, Math.max(1, b.w - 4), 3 + (b.seed % 10)).fill({ color: col, alpha: 0.12 });
    }
    street.rect(-100, GROUND, CITY_WIDTH + 200, 1).fill({ color: 0xff3fa4, alpha: 0.35 });
    this.main.addChild(street);

    this.movers = [];
    const r = rng(hashStr('movers' + city.day));
    for (let i = 0; i < city.skycars; i++)
      this.movers.push({
        x: r() * CITY_WIDTH,
        y: 60 + r() * 140,
        speed: (r() < 0.5 ? -1 : 1) * (14 + r() * 30),
        color: r() < 0.5 ? 0xfff1c1 : 0xff3355,
        layer: r()
      });
    this.drones = [];
    for (let i = 0; i < city.drones; i++)
      this.drones.push({ x: r() * CITY_WIDTH, y: 40 + r() * 80, speed: 4 + r() * 6, color: 0xff2030, layer: r() * 6.28 });
    this.drawFog(city.smog);
  }

  private drawSky(smog = 0.2) {
    const g = this.sky.clear();
    const w = Math.max(this.viewW, CITY_WIDTH) + 200;
    const bands = 18;
    const ext = this.skyExtra;
    g.rect(-100, -ext, w, ext + 1).fill(PALETTE.skyTop);
    const lerp = (a: number, b: number, t: number) => {
      const ar = a >> 16, ag = (a >> 8) & 255, ab = a & 255;
      const br = b >> 16, bg = (b >> 8) & 255, bb = b & 255;
      return (Math.round(ar + (br - ar) * t) << 16) | (Math.round(ag + (bg - ag) * t) << 8) | Math.round(ab + (bb - ab) * t);
    };
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      const col = t < 0.6 ? lerp(PALETTE.skyTop, PALETTE.skyMid, t / 0.6) : lerp(PALETTE.skyMid, PALETTE.skyLow, (t - 0.6) / 0.4);
      const y0 = Math.floor((i * GROUND) / bands);
      g.rect(-100, y0, w, Math.ceil(GROUND / bands) + 1).fill(col);
      // Dither seam between bands, for that hand-pixelled look.
      if (i > 0) for (let x = -100 + (i % 2); x < w; x += 2) g.rect(x, y0, 1, 1);
      if (i > 0) g.fill(lerp(col, PALETTE.skyTop, 0.15));
    }
    const r = rng(42);
    for (let i = 0; i < 70 + ext / 2; i++) g.rect(Math.floor(r() * w) - 100, Math.floor(r() * (90 + ext)) - ext, 1, 1);
    g.fill({ color: 0xffffff, alpha: Math.max(0.15, 0.7 - smog) });
  }

  private drawBackdrop(layer: Container, color: number, maxH: number, lightRate: number, key: string) {
    const g = new Graphics();
    const r = rng(hashStr(key));
    const span = CITY_WIDTH + 300;
    let x = -150;
    const lights: [number, number][] = [];
    while (x < span) {
      const w = 8 + Math.floor(r() * 22);
      const h = 20 + Math.floor(r() * maxH);
      g.rect(x, GROUND - h, w, h);
      if (r() < 0.3) g.rect(x + Math.floor(w / 2), GROUND - h - 6, 1, 6); // antenna
      for (let wy = GROUND - h + 3; wy < GROUND - 4; wy += 4)
        for (let wx = x + 2; wx < x + w - 2; wx += 3) if (r() < lightRate * 0.3) lights.push([wx, wy]);
      x += w - Math.floor(r() * 4);
    }
    g.fill(color);
    for (const [lx, ly] of lights) g.rect(lx, ly, 1, 1);
    g.fill({ color: 0xffc0f0, alpha: 0.35 });
    layer.addChild(g);
  }

  private drawBuilding(b: Building, neon: number): Container {
    const c = new Container();
    const g = new Graphics();
    const r = rng(b.seed);
    const top = GROUND - b.h;
    const body = PALETTE.body[b.seed % PALETTE.body.length];
    c.x = b.x;

    // Silhouette by style.
    switch (b.style) {
      case 'spire': {
        const taper = Math.max(2, Math.floor(b.w / 4));
        g.rect(0, top + 10, b.w, b.h - 10).rect(taper, top + 4, b.w - taper * 2, 6);
        g.rect(Math.floor(b.w / 2) - 1, top - 8, 2, 12).fill(body);
        g.rect(Math.floor(b.w / 2), top - 14, 1, 6).fill({ color: neon, alpha: 0.9 });
        break;
      }
      case 'monolith':
        g.rect(0, top, b.w, b.h).fill(body);
        g.rect(Math.floor(b.w / 2), top + 2, 1, b.h - 4).fill({ color: neon, alpha: 0.7 });
        break;
      case 'datacenter':
        g.rect(0, top, b.w, b.h).fill(body);
        for (let y = top + 3; y < GROUND - 2; y += 4) g.rect(2, y, b.w - 4, 1);
        g.fill({ color: neon, alpha: 0.45 });
        for (let x = 3; x < b.w - 4; x += 7) g.rect(x, top - 3, 4, 3); // cooling units
        g.fill(0x1d1836);
        break;
      case 'civic':
        g.rect(0, top + 4, b.w, b.h - 4).rect(2, top, b.w - 4, 4).fill(body);
        g.rect(Math.floor(b.w / 2), top - 2, 1, 2).fill(0xff2030);
        break;
      case 'tenement':
        g.rect(0, top, b.w, b.h).fill(body);
        for (let y = top + 6; y < GROUND - 6; y += 9) if (r() < 0.5) g.rect(b.w - 1, y, 2, 2); // AC units
        g.fill(0x2a2440);
        break;
      default: {
        const step = Math.floor(b.w / 3);
        g.rect(0, top + 8, b.w, b.h - 8).rect(step, top, b.w - step * 2, 8).fill(body);
      }
    }
    // Neon edge on owned buildings.
    if (b.owner) g.rect(0, top + 10, 1, b.h - 10).fill({ color: neon, alpha: 0.8 });

    // Windows: lit fraction from city state.
    const winTop = top + (b.style === 'spire' ? 12 : 4);
    for (let y = winTop; y < GROUND - 3; y += 4) {
      for (let x = 2; x < b.w - 2; x += 3) {
        const v = r();
        if (v < b.lit) {
          const col = PALETTE.window[Math.floor(r() * PALETTE.window.length)];
          g.rect(x, y, 1, 2).fill({ color: col, alpha: 0.55 + r() * 0.45 });
          if (v < 0.03) this.flickers.push({ x: b.x + x, y, color: col });
        } else g.rect(x, y, 1, 2).fill({ color: 0x000000, alpha: 0.35 });
      }
    }
    c.addChild(g);
    return c;
  }

  private addAd(b: Building, color: number) {
    const [brand, slogan = ''] = b.ad!.split(': ');
    const top = GROUND - b.h;
    const g = new Graphics();
    let x: number, y: number, w: number, h: number;
    if (b.h > 60 && brand.length * 6 + 4 < b.h - 20) {
      // Vertical blade sign hugging the tower.
      w = 7;
      h = brand.length * 6 + 4;
      x = b.x + b.w - 1;
      y = top + 12;
      g.rect(0, 0, w, h).fill({ color: 0x000000, alpha: 0.6 }).rect(0, 0, w, h).stroke({ color, width: 1, alpha: 0.9 });
      [...brand].forEach((ch, i) => drawText(g, ch, 2, 2 + i * 6, color));
    } else {
      // Rooftop billboard: slogan only if it stays compact.
      const text = textWidth(b.ad!) <= 96 ? b.ad! : textWidth(slogan) <= 96 && slogan ? slogan : brand;
      w = textWidth(text) + 6;
      h = 9;
      x = Math.round(b.x + b.w / 2 - w / 2);
      y = top - 12;
      g.rect(0, 0, w, h).fill({ color: 0x000000, alpha: 0.55 }).rect(0, 0, w, h).stroke({ color, width: 1, alpha: 0.8 });
      drawText(g, text, 3, 2, color);
      g.rect(Math.floor(w / 2), h, 1, 3).fill(0x2a2440); // pole
    }
    const hit = this.placed.some((p) => x < p.x + p.w + 2 && x + w + 2 > p.x && y < p.y + p.h + 2 && y + h + 2 > p.y);
    if (hit) {
      g.destroy();
      return;
    }
    this.placed.push({ x, y, w, h });
    const c = new Container();
    c.position.set(x, y);
    c.addChild(g);
    this.main.addChild(c);
    this.ads.push({ c, seed: b.seed });
  }

  private drawFog(smog: number) {
    const g = this.fog.clear();
    for (let i = 0; i < 6; i++) g.rect(-100, GROUND - 30 - i * 10, CITY_WIDTH + 300, 10).fill({ color: PALETTE.haze, alpha: 0.02 + smog * 0.03 });
  }

  private update(dt: number) {
    this.t += dt;
    // Camera: slow ambient pan when the city is wider than the screen.
    const overflow = CITY_WIDTH - this.viewW;
    const target = overflow > 0 ? -((Math.sin(this.t * 0.02) + 1) / 2) * overflow : Math.floor(-overflow / 2);
    this.camX = target;
    const px = (layer: Container, f: number) => (layer.x = Math.round(this.camX * f));
    px(this.far, 0.3);
    px(this.mid, 0.6);
    px(this.main, 1);
    this.flickerG.x = this.moverG.x = this.droneG.x = Math.round(this.camX);

    // Holo-ad flicker.
    for (const a of this.ads) {
      const n = Math.sin(this.t * 3 + a.seed) + Math.sin(this.t * 17 + a.seed * 3);
      a.c.alpha = n > 1.7 ? 0.25 : 0.85 + 0.15 * Math.sin(this.t * 2 + a.seed);
    }
    // Safety-incident buildings glitch.
    for (const c of this.glitchy) {
      const on = Math.sin(this.t * 23 + c.x) > 0.92;
      c.alpha = on ? 0.6 : 1;
      c.pivot.x = on ? (Math.random() < 0.5 ? -1 : 1) : 0;
    }
    // Window flicker.
    const fg = this.flickerG.clear();
    for (const f of this.flickers) if (Math.sin(this.t * 5 + f.x * 13 + f.y) > 0.6) fg.rect(f.x, f.y, 1, 2);
    fg.fill(0x000000);

    // Skycars and drones.
    const mg = this.moverG.clear();
    for (const m of this.movers) {
      m.x += m.speed * dt;
      if (m.x > CITY_WIDTH + 40) m.x = -40;
      if (m.x < -40) m.x = CITY_WIDTH + 40;
      mg.rect(Math.round(m.x), Math.round(m.y), 3, 1).fill(0x2a2440);
      mg.rect(Math.round(m.x) + (m.speed > 0 ? 3 : -1), Math.round(m.y), 1, 1).fill(m.speed > 0 ? 0xfff1c1 : 0xff3355);
    }
    const dg = this.droneG.clear();
    for (const d of this.drones) {
      d.x += d.speed * dt;
      if (d.x > CITY_WIDTH + 20) d.x = -20;
      const y = d.y + Math.sin(this.t + d.layer) * 4;
      dg.rect(Math.round(d.x), Math.round(y), 2, 1).fill(0x3a3456);
      if (Math.sin(this.t * 4 + d.layer) > 0.3) dg.rect(Math.round(d.x), Math.round(y) + 1, 1, 1).fill(d.color);
    }

    // Rain in screen space (no parallax), slanted.
    const rg = this.rainG.clear();
    for (const d of this.rain) {
      d.y += d.s * 60 * dt;
      d.x -= d.s * 12 * dt;
      if (d.y > VIEW_H) {
        d.y = -4;
        d.x = Math.random() * (this.viewW + 60);
      }
      if (d.x < -10) d.x += this.viewW + 60;
      rg.rect(Math.round(d.x), Math.round(d.y), 1, 3);
    }
    rg.fill({ color: 0x9fb8ff, alpha: 0.35 });
  }
}
