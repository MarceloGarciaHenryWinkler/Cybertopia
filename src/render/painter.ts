// Bakes buildings into a 2D canvas (fast for tens of thousands of window pixels).
import { rng } from '../../shared/city';
import type { Placed } from './layout';

const BODY = ['#0d0a1c', '#110e24', '#15112b', '#0b0918'];
const WIN = ['#ffd36b', '#7ef9ff', '#ff7ad9', '#fff1c1'];
const FOG = [44, 20, 70]; // purple haze for depth

function mix(hex: string, rgb: number[], t: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v, i) => Math.round(v + (rgb[i] - v) * t));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

/** Draw one building at canvas coords: (ox, oy) = canvas position of world (0,0). */
export function paintBuilding(ctx: CanvasRenderingContext2D, p: Placed, ox: number, oy: number, neon: string) {
  const r = rng(p.seed);
  const x = Math.round(p.x + ox);
  const foot = Math.round(p.base + oy);
  const top = foot - p.h;
  const fog = p.depth * 0.45;
  const body = mix(BODY[p.seed % BODY.length], FOG, fog);
  const t = p.rec.t;
  const big = p.rec.m >= 8;
  ctx.fillStyle = body;

  // Silhouette by event type.
  let winTop = top + 3;
  let lit = 0.5;
  let winColors = WIN;
  switch (t) {
    case 'model_release': {
      const taper = Math.max(1, Math.floor(p.w / 4));
      ctx.fillRect(x, top + 8, p.w, p.h - 8);
      ctx.fillRect(x + taper, top + 3, p.w - taper * 2, 6);
      ctx.fillRect(x + Math.floor(p.w / 2), top - 4 - Math.floor(p.h / 12), 1, 6 + Math.floor(p.h / 12));
      winTop = top + 10;
      lit = 0.65;
      break;
    }
    case 'funding':
      ctx.fillRect(x, top, p.w, p.h);
      ctx.fillStyle = mix('#ffb000', FOG, fog);
      ctx.fillRect(x, top, p.w, 2); // gold crown
      winTop = top + 4;
      lit = 0.6;
      break;
    case 'compute':
      ctx.fillRect(x, top, p.w, p.h);
      ctx.fillStyle = mix(neon, FOG, fog + 0.2);
      for (let y = top + 3; y < foot - 2; y += 4) ctx.fillRect(x + 1, y, p.w - 2, 1);
      lit = 0;
      break;
    case 'regulation':
      ctx.fillRect(x, top + 3, p.w, p.h - 3);
      ctx.fillRect(x + 1, top, p.w - 2, 3);
      ctx.fillStyle = '#ff2030';
      ctx.fillRect(x + Math.floor(p.w / 2), top - 2, 1, 2);
      lit = 0.4;
      winColors = ['#fff1c1'];
      break;
    case 'geopolitics':
      ctx.fillRect(x, top + 2, p.w, p.h - 2);
      ctx.fillRect(x + 2, top, p.w - 4, 2);
      ctx.fillStyle = mix('#ff3030', FOG, fog);
      ctx.fillRect(x, top + Math.floor(p.h / 3), p.w, 1);
      lit = 0.25;
      winColors = ['#ff6040', '#ffd36b'];
      break;
    case 'safety_incident':
      ctx.fillRect(x, top, p.w, p.h);
      lit = 0.55;
      winColors = ['#ff3040', '#ff7ad9', '#ffd36b'];
      break;
    case 'layoffs':
      ctx.fillRect(x, top, p.w, p.h);
      lit = 0.08; // the lights went out
      break;
    case 'market':
      ctx.fillRect(x, top, p.w, p.h);
      ctx.fillStyle = mix('#36f2c4', FOG, fog);
      ctx.fillRect(x, top + 4, p.w, 2); // ticker band
      winTop = top + 8;
      lit = 0.5;
      break;
    default: {
      const step = Math.max(1, Math.floor(p.w / 3));
      ctx.fillRect(x, top + 5, p.w, p.h - 5);
      ctx.fillRect(x + step, top, p.w - step * 2, 5);
      winTop = top + 7;
      lit = 0.45;
    }
  }
  // Neon edge in the district's colour; landmarks get a beacon.
  if (p.depth < 0.5 || big) {
    ctx.fillStyle = mix(neon, FOG, fog);
    ctx.fillRect(x, top + 6, 1, Math.max(1, p.h - 6));
  }
  if (big) {
    ctx.fillStyle = neon;
    ctx.fillRect(x + Math.floor(p.w / 2) - 1, top - 2, 3, 1);
  }
  // Windows.
  if (lit > 0) {
    for (let y = winTop; y < foot - 3; y += 4) {
      for (let wx = x + 2; wx < x + p.w - 2; wx += 3) {
        if (r() < lit) {
          ctx.globalAlpha = (0.5 + r() * 0.5) * (1 - fog * 0.8);
          ctx.fillStyle = winColors[Math.floor(r() * winColors.length)];
        } else {
          ctx.globalAlpha = 0.35;
          ctx.fillStyle = '#000';
        }
        ctx.fillRect(wx, y, 1, 2);
      }
    }
    ctx.globalAlpha = 1;
  }
}
