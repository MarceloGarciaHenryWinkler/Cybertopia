import type { CityEvent, EventType } from '../../shared/types';

export const TAG: Record<EventType, string> = {
  model_release: 'MODEL',
  funding: 'MONEY',
  compute: 'COMPUTE',
  regulation: 'LAW',
  geopolitics: 'BLOC',
  safety_incident: 'ALERT',
  layoffs: 'LIGHTS OUT',
  market: 'MARKET',
  other: 'STREET'
};

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safeUrl = (u: string) => (/^https?:\/\//i.test(u) ? u : '#');

function itemHtml(ev: CityEvent): string {
  const src = ev.source
    ? ` <a href="${esc(safeUrl(ev.source.link))}" target="_blank" rel="noopener noreferrer" title="Real headline: ${esc(ev.source.headline)} (${esc(ev.source.name)})">[SRC: ${esc(ev.source.name)}]</a>`
    : '';
  return `<span class="tk-item tk-${ev.type}"><b>${TAG[ev.type]}</b> ${esc(ev.blurb)}${src}</span>`;
}

export function mountTicker(el: HTMLElement, events: CityEvent[]) {
  const items = events.slice(0, 30);
  if (!items.length) {
    el.innerHTML = '<span class="tk-item">NO SIGNAL. THE CITY SLEEPS.</span>';
    return;
  }
  const html = items.map(itemHtml).join('<span class="tk-sep">//</span>');
  // Two copies side by side for a seamless loop.
  el.innerHTML = `<div class="tk-track"><div class="tk-run">${html}</div><div class="tk-run" aria-hidden="true">${html}</div></div>`;
  const run = el.querySelector<HTMLElement>('.tk-run')!;
  requestAnimationFrame(() => {
    const px = run.scrollWidth;
    el.querySelector<HTMLElement>('.tk-track')!.style.animationDuration = `${Math.max(30, px / 45)}s`;
  });
}
