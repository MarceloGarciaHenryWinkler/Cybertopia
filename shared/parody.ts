import type { RegistryEntity } from './types';

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export interface Parodizer {
  /** Swap every real name the registry knows for its parody. */
  rewrite(text: string): string;
  /** Registry ids mentioned in the text. */
  detect(text: string): string[];
  /** Real names still present (should be empty for anything shown in-world). */
  leaks(text: string): string[];
}

export function makeParodizer(entities: RegistryEntity[]): Parodizer {
  const terms = entities
    .flatMap((e) => e.match.map((m) => ({ term: m.toLowerCase(), e })))
    .sort((a, b) => b.term.length - a.term.length); // longest first: "sam altman" before "altman"
  const re = new RegExp(`(?<![\\w-])(${terms.map((t) => esc(t.term)).join('|')})(?![\\w])`, 'gi');
  const byTerm = new Map(terms.map((t) => [t.term, t.e]));
  return {
    rewrite: (text) =>
      text
        .replace(re, (m) => byTerm.get(m.toLowerCase())?.parody ?? m)
        // "Google DeepMind" style pairs can collapse to "X X": squash the repeat.
        .replace(/\b([A-Z][\w-]*(?: [A-Z][\w-]*)*) \1\b/g, '$1'),
    detect: (text) => [...new Set([...text.matchAll(re)].map((m) => byTerm.get(m[0].toLowerCase())!.id))],
    leaks: (text) => [...new Set([...text.matchAll(re)].map((m) => m[0]))]
  };
}
