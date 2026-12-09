import type { CityState, CityMetrics } from '../../shared/types';

const LABELS: [keyof CityMetrics, string][] = [
  ['compute', 'COMPUTE'],
  ['capital', 'CAPITAL'],
  ['hype', 'HYPE'],
  ['regulation', 'REGS'],
  ['tension', 'TENSION'],
  ['safety', 'INCIDENTS']
];

const bar = (v: number) => {
  const n = Math.round(v / 10);
  return '█'.repeat(n) + '░'.repeat(10 - n);
};

export function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

export function renderHud(el: HTMLElement, city: CityState) {
  const rows = LABELS.map(([k, l]) => `<div><span>${l.padEnd(10, ' ')}</span>${bar(city.metrics[k])}</div>`).join('');
  el.innerHTML = `<div class="hud-title">${city.name.toUpperCase()} // DAY ${city.day}</div>
<div class="hud-sub">${city.day > 60 ? `YEAR ${Math.floor(city.day / 365) + 1} OF THE BOOM // ` : ''}LAST TICK ${ago(city.updatedAt)} // ${city.buildings.length} STRUCTURES</div>${rows}`;
}

/** Offline progress: what changed since this browser last looked. */
export function awayReport(city: CityState): string | null {
  const key = 'cybertopia:lastSeen';
  const floors = city.buildings.reduce((a, b) => a + Math.floor(b.h / 4), 0);
  const prev = JSON.parse(localStorage.getItem(key) ?? 'null') as { day: number; floors: number; at: string } | null;
  localStorage.setItem(key, JSON.stringify({ day: city.day, floors, at: new Date().toISOString() }));
  if (!prev || prev.day >= city.day) return null;
  const ticks = city.day - prev.day;
  const df = floors - prev.floors;
  return `WHILE YOU WERE AWAY: ${ticks} TICK${ticks > 1 ? 'S' : ''} PASSED. SKYLINE ${df >= 0 ? '+' : ''}${df} FLOORS.`;
}
