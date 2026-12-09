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

export function renderHud(el: HTMLElement, city: CityState, buildings: number, replayDate?: string) {
  const rows = LABELS.map(([k, l]) => `<div><span>${l.padEnd(10, ' ')}</span>${bar(city.metrics[k])}</div>`).join('');
  el.innerHTML = `<div class="hud-title">${city.name.toUpperCase()} // DAY ${city.day}</div>
<div class="hud-sub">${replayDate ? `REPLAYING HISTORY // ${replayDate}` : `${yearLine(city)}LAST TICK ${ago(city.updatedAt)}`} // ${buildings} STRUCTURES</div>${rows}`;
}

function yearLine(city: CityState): string {
  const days = Math.floor((Date.now() - Date.parse(city.since + 'T00:00:00Z')) / 86400_000);
  return days > 60 ? `YEAR ${Math.floor(days / 365) + 1} OF THE BOOM // ` : '';
}

/** Offline progress: what changed since this browser last looked. */
export function awayReport(city: CityState, buildings: number): { text: string | null; firstVisit: boolean } {
  const key = 'cybertopia:lastSeen';
  const prev = JSON.parse(localStorage.getItem(key) ?? 'null') as { day: number; buildings: number } | null;
  localStorage.setItem(key, JSON.stringify({ day: city.day, buildings, at: new Date().toISOString() }));
  if (!prev) return { text: null, firstVisit: true };
  const nb = buildings - (prev.buildings ?? buildings);
  if (nb <= 0) return { text: null, firstVisit: false };
  return { text: `WHILE YOU WERE AWAY: ${nb} NEW BUILDING${nb > 1 ? 'S' : ''} WENT UP.`, firstVisit: false };
}
