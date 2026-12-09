import { readFile } from 'node:fs/promises';
import { XMLParser } from 'fast-xml-parser';

export interface Source {
  id: string;
  name: string;
  url: string;
  kind: string;
  enabled: boolean;
}
export interface SourcesConfig {
  userAgent: string;
  maxItemsPerFeed: number;
  maxItemsPerTick: number;
  maxAgeHours: number;
  sources: Source[];
}
export interface RawItem {
  headline: string;
  link: string;
  published: string; // ISO
  sourceId: string;
  sourceName: string;
  score?: number; // community votes (HN points) when known
}

const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#text' });

const text = (v: unknown): string => {
  if (v == null) return '';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) return text(v[0]);
  if (typeof v === 'object') return text((v as Record<string, unknown>)['#text']);
  return '';
};
const clean = (s: string) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/\s+/g, ' ')
    .trim();

function atomLink(l: unknown): string {
  const arr = Array.isArray(l) ? l : [l];
  const alt = arr.find((x: any) => x && (x['@rel'] === 'alternate' || !x['@rel'])) as any;
  return alt?.['@href'] ?? text(arr[0]);
}

export function parseFeed(xml: string, src: Source): RawItem[] {
  const doc = parser.parse(xml);
  const rssItems = doc?.rss?.channel?.item ?? doc?.['rdf:RDF']?.item;
  const atomItems = doc?.feed?.entry;
  const items: any[] = [rssItems ?? atomItems ?? []].flat();
  return items
    .map((it) => {
      const headline = clean(text(it.title));
      const link = rssItems ? text(it.link) || text(it.guid) : atomLink(it.link);
      const date = text(it.pubDate) || text(it['dc:date']) || text(it.published) || text(it.updated);
      const t = date ? new Date(date) : new Date();
      return {
        headline,
        link: link.trim(),
        published: isNaN(t.getTime()) ? new Date().toISOString() : t.toISOString(),
        sourceId: src.id,
        sourceName: src.name
      };
    })
    .filter((i) => i.headline && /^https?:\/\//.test(i.link));
}

export async function loadFeed(src: Source, cfg: SourcesConfig, fixturesDir?: string): Promise<RawItem[]> {
  let xml: string;
  if (fixturesDir) {
    try {
      xml = await readFile(`${fixturesDir}/${src.id}.xml`, 'utf8');
    } catch {
      return [];
    }
  } else {
    const res = await fetch(src.url, {
      headers: { 'User-Agent': cfg.userAgent, Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(20_000)
    });
    if (!res.ok) throw new Error(`${src.id}: HTTP ${res.status}`);
    xml = await res.text();
  }
  return parseFeed(xml, src).slice(0, cfg.maxItemsPerFeed);
}

// ---- dedupe ----
export const normTitle = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
const tokens = (s: string) => new Set(normTitle(s).split(' ').filter((w) => w.length > 2));
export function similar(a: string, b: string): boolean {
  const A = tokens(a);
  const B = tokens(b);
  if (!A.size || !B.size) return false;
  let inter = 0;
  for (const t of A) if (B.has(t)) inter++;
  return inter / (A.size + B.size - inter) >= 0.6;
}
export function canonicalLink(u: string): string {
  try {
    const url = new URL(u);
    url.hash = '';
    for (const k of [...url.searchParams.keys()]) if (/^utm_|^ref$|^source$/.test(k)) url.searchParams.delete(k);
    return url.toString().replace(/\/$/, '');
  } catch {
    return u;
  }
}

export function dedupe(items: RawItem[], seenLinks: Set<string>, recentTitles: string[]): RawItem[] {
  const out: RawItem[] = [];
  for (const it of items) {
    const link = canonicalLink(it.link);
    if (seenLinks.has(link)) continue;
    if (recentTitles.some((t) => similar(t, it.headline))) continue;
    if (out.some((o) => canonicalLink(o.link) === link || similar(o.headline, it.headline))) continue;
    out.push({ ...it, link });
  }
  return out;
}
