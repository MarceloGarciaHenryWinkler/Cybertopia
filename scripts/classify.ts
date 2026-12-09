import { EVENT_TYPES, type EventType, type RegistryEntity } from '../shared/types';
import type { Parodizer } from '../shared/parody';
import type { RawItem } from './feeds';

export interface Classified {
  type: EventType;
  intensity: 1 | 2 | 3;
  impact: number; // 1..10
  sentiment: -1 | 0 | 1;
  entities: string[];
  blurb: string;
}

/** Nudge impact up for stories the crowd went wild over (HN points). */
export function withVotes(impact: number, score?: number): number {
  const bonus = !score ? 0 : score >= 3000 ? 2 : score >= 1200 ? 1 : 0;
  return Math.max(1, Math.min(10, Math.round(impact + bonus)));
}

// ---------- offline / no-key fallback ----------
const RULES: [EventType, RegExp][] = [
  ['safety_incident', /\b(breach|leak|hack|jailbreak|lawsuit|sued|outage|deepfake|misuse|incident|vulnerab|exploit|recall)/i],
  ['layoffs', /\b(layoff|lay off|laid off|job cuts|cuts jobs|redundanc|automat\w+ jobs|workforce reduction)/i],
  ['funding', /\b(raises?|funding|valuation|series [a-f]|investment|invests?|acquires?|acquisition|ipo)\b/i],
  ['geopolitics', /\b(export controls?|tariffs?|sanctions?|china|taiwan|military|defen[cs]e|wars?|national security)\b/i],
  ['regulation', /\b(regulat\w*|laws?|bills?|act|senate|congress|bans?|antitrust|ftc|ruling|court|policy|compliance|executive order)\b/i],
  ['compute', /\b(gpu|chip|data ?cent(er|re)|supercomputer|compute|semiconductor|fab|tpu|power plant|nuclear)/i],
  ['market', /\b(stock|shares|market cap|earnings|revenue|nasdaq|s&p|investors|sell-?off|rally)/i],
  ['model_release', /\b(launch|release|unveil|introduc|announce|debut|ships?|open-?source|model|gpt|gemini|claude|llama|agent)/i]
];

export function heuristicClassify(items: RawItem[], p: Parodizer): Classified[] {
  return items.map((it) => {
    const h = it.headline;
    const type = RULES.find(([, re]) => re.test(h))?.[0] ?? 'other';
    const big = /\b(billion|record|massive|biggest|first|historic|landmark)\b/i.test(h);
    const sentiment: -1 | 0 | 1 = /\b(falls?|drops?|plunge|slump|down|loss|cuts?)\b/i.test(h)
      ? -1
      : /\b(rises?|soars?|jumps?|surges?|record|up|gains?)\b/i.test(h)
        ? 1
        : 0;
    const intensity = big ? 3 : 2;
    return { type, intensity, impact: it.score
        ? Math.max(1, Math.min(10, Math.round(2 + 1.3 * Math.log2(it.score / 150)) + (big ? 1 : 0)))
        : intensity * 3 - 1, sentiment, entities: p.detect(h), blurb: p.rewrite(h) };
  });
}

// ---------- Gemini: one batched call per tick ----------
const SYSTEM = `You are the wire service of Cybertopia, a fictional neon-noir megacity that satirises the real AI industry.
For each numbered real headline, return one JSON object with:
- i: the headline number
- type: one of ${EVENT_TYPES.join(', ')}
- intensity: 1 (minor), 2 (notable), 3 (major)
- impact: 1-10, how big a deal this is for the AI race in hindsight. 10 = era-defining (a ChatGPT-launch or GPT-4-class moment, a trillion-dollar shift); 7-9 = major model launch from a top lab, multi-billion funding, landmark law; 4-6 = notable release, deal or controversy; 1-3 = minor update, opinion piece, tutorial, side project. Be stingy with 8+.
- sentiment: -1, 0 or 1 (market mood implied; 0 if unclear)
- entities: ids from the REGISTRY that the headline is about (empty if none)
- blurb: one in-world line, max 110 characters, noir satire aimed at power and hype.
Blurb rules: use ONLY the parody names from the REGISTRY, never real company, product or person names.
Never name any real person or organisation that is not in the REGISTRY: refer to them by role instead ("a co-founder", "a rival lab", "a senator").
Never invent quotes or put words in any person's mouth. Do not joke about victims of layoffs, deaths or wars; for those, be sober.
Stay non-partisan. Describe what happened, do not add facts the headline does not state.`;

export async function geminiClassify(
  items: RawItem[],
  registry: RegistryEntity[],
  p: Parodizer,
  apiKey: string,
  model: string
): Promise<Classified[]> {
  const reg = registry.map((e) => `${e.id} = ${e.parody} (${e.kind})`).join('\n');
  const list = items.map((it, i) => `${i}. [${it.sourceName}] ${it.headline}`).join('\n');
  const body = {
    systemInstruction: { parts: [{ text: SYSTEM }] },
    contents: [{ role: 'user', parts: [{ text: `REGISTRY:\n${reg}\n\nHEADLINES:\n${list}` }] }],
    generationConfig: {
      temperature: 0.4,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            i: { type: 'INTEGER' },
            type: { type: 'STRING', enum: [...EVENT_TYPES] },
            intensity: { type: 'INTEGER' },
            impact: { type: 'INTEGER' },
            sentiment: { type: 'INTEGER' },
            entities: { type: 'ARRAY', items: { type: 'STRING' } },
            blurb: { type: 'STRING' }
          },
          required: ['i', 'type', 'intensity', 'impact', 'sentiment', 'entities', 'blurb']
        }
      }
    }
  };
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(90_000)
  });
  if (!res.ok) throw new Error(`Gemini HTTP ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const json: any = await res.json();
  const raw = json?.candidates?.[0]?.content?.parts?.map((x: any) => x.text ?? '').join('') ?? '';
  const parsed: any[] = JSON.parse(raw);
  const usage = json?.usageMetadata;
  if (usage) console.log(`gemini tokens: in=${usage.promptTokenCount} out=${usage.candidatesTokenCount}`);

  const ids = new Set(registry.map((e) => e.id));
  const fallback = heuristicClassify(items, p);
  return items.map((it, idx) => {
    const g = parsed.find((x) => x?.i === idx);
    if (!g || !EVENT_TYPES.includes(g.type)) return fallback[idx];
    const ents: string[] = Array.isArray(g.entities) ? g.entities.filter((e: string) => ids.has(e)) : [];
    // Belt and braces: re-run the parodizer and fall back if the model leaked a real name.
    let blurb = p.rewrite(String(g.blurb ?? '').slice(0, 140));
    if (!blurb || p.leaks(blurb).length) blurb = p.rewrite(it.headline);
    return {
      type: g.type,
      intensity: Math.min(3, Math.max(1, Math.round(g.intensity))) as 1 | 2 | 3,
      impact: withVotes(Number(g.impact) || 3, it.score),
      sentiment: Math.sign(Math.round(g.sentiment)) as -1 | 0 | 1,
      entities: ents.length ? ents : p.detect(it.headline),
      blurb
    };
  });
}
