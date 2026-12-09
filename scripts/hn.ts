// Hacker News archive via the public Algolia API. Used only by the backfill.
import type { RawItem } from './feeds';

export interface HnHit {
  title: string;
  url: string | null;
  points: number;
  created_at: string;
  objectID: string;
}

export async function hnWeek(fromSec: number, toSec: number, query: string, minPoints: number, ua: string): Promise<HnHit[]> {
  const words = query.split(/\s+/).filter(Boolean);
  const params = new URLSearchParams({
    query: words.join(' '),
    optionalWords: words.join(' '), // any word matches: OR semantics
    tags: 'story',
    numericFilters: `created_at_i>=${fromSec},created_at_i<${toSec},points>=${minPoints}`,
    hitsPerPage: '500'
  });
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`https://hn.algolia.com/api/v1/search?${params}`, {
      headers: { 'User-Agent': ua },
      signal: AbortSignal.timeout(30_000)
    });
    if (res.ok) return ((await res.json()) as { hits: HnHit[] }).hits;
    await new Promise((r) => setTimeout(r, 2000 * (attempt + 1)));
  }
  throw new Error(`HN query failed for ${new Date(fromSec * 1000).toISOString()}`);
}

// Algolia's optionalWords matches substrings of words loosely; keep only titles that really name AI.
const AI_TITLE = /\b(ai|a\.i\.|openai|chatgpt|gpt[-\w.]*|llms?|anthropic|claude|gemini|bard|deepmind|nvidia|llama|mistral|deepseek|copilot|grok|agi|xai|hugging ?face|transformer|diffusion|midjourney|sora|machine learning|neural|chatbot|language model)\b/i;

/** Top N AI stories per UTC day, by points. Skips text-only posts (no external link). */
export function topPerDay(hits: HnHit[], perDay: number): Map<string, RawItem[]> {
  const byDay = new Map<string, HnHit[]>();
  for (const h of hits) {
    if (!h.url || !AI_TITLE.test(h.title)) continue;
    const day = h.created_at.slice(0, 10);
    (byDay.get(day) ?? byDay.set(day, []).get(day)!).push(h);
  }
  const out = new Map<string, RawItem[]>();
  for (const [day, list] of byDay) {
    out.set(
      day,
      list
        .sort((a, b) => b.points - a.points)
        .slice(0, perDay)
        .map((h) => ({
          headline: h.title.replace(/^(Show|Ask|Tell) HN:\s*/i, ''),
          link: h.url!,
          published: h.created_at,
          sourceId: 'hn',
          sourceName: 'Hacker News',
          score: h.points
        }))
    );
  }
  return out;
}
