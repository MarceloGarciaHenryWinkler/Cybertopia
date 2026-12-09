import { DISTRICTS } from '../../shared/districts';
import type { Placed } from '../render/layout';
import { TAG } from './ticker';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safeUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : '#');

export function showTip(el: HTMLElement, p: Placed, sx: number, sy: number) {
  const r = p.rec;
  el.innerHTML = `<div class="tip-head" style="color:${DISTRICTS[p.district].color}">${TAG[r.t]} // ${r.d} // IMPACT ${r.m}</div>
<div>${esc(r.b)}</div>
<a href="${esc(safeUrl(r.u))}" target="_blank" rel="noopener noreferrer" title="Real headline: ${esc(r.h)}">[SRC: ${esc(r.n)}]</a>`;
  el.hidden = false;
  const w = el.offsetWidth;
  const h = el.offsetHeight;
  el.style.left = `${Math.max(6, Math.min(window.innerWidth - w - 6, sx + 12))}px`;
  el.style.top = `${Math.max(6, sy - h - 12)}px`;
}
