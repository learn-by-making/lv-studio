import { type GenerationResult, generateInto } from '@lv-studio/core';
import type { ProposalResult } from '@lv-studio/module-api';

/**
 * Several proposal sets into one LV.
 *
 * Titles are merged by key and name, positions concatenated, then re-sorted by OZ by
 * `generateInto`. Two generators feeding one LV is a real chain — surface trades plus „Listen →
 * LV“ — and the LV is the place where that has to come together.
 *
 * Each generator numbers its titles from 01. A title with the same key **and** the same name is
 * one title. A title whose key is taken by another name is a title of its own: it gets the next
 * free key, and its positions move with it. Without that the door positions of „Listen → LV“ stood
 * under „Estricharbeiten“ of Flächengewerke (NB1.1).
 */
export function mergeResults(
  results: readonly ProposalResult[],
  moduleKey: string,
  /** The LV's Gewerk: the name of the level-1 Gliederungspunkt (NE1.4). */
  topName?: string | null,
): GenerationResult {
  const top = topName ? { topName } : {};
  if (results.length === 1) {
    return generateInto(results[0] as ProposalResult, { moduleKey, ...top });
  }

  const { titles, proposals } = combineTitles(results);
  return generateInto(
    {
      titles,
      proposals,
      warnings: results.flatMap((result) => [...result.warnings]),
    },
    { moduleKey, ...top },
  );
}

/** The titles of several results without two names on one key, and the proposals moved along. */
export function combineTitles(results: readonly ProposalResult[]): {
  titles: { key: string; name: string }[];
  proposals: ProposalResult['proposals'][number][];
} {
  const titles = new Map<string, { key: string; name: string }>();
  const proposals: ProposalResult['proposals'][number][] = [];
  const width = (key: string) => key.length;
  const nextFree = (like: string): string => {
    const top = [...titles.keys()].map(Number).filter(Number.isFinite);
    let n = Math.max(0, ...top) + 1;
    while (titles.has(String(n).padStart(width(like), '0'))) n += 1;
    return String(n).padStart(width(like), '0');
  };

  for (const result of results) {
    const moved = new Map<string, string>();
    for (const title of result.titles) {
      const held = titles.get(title.key);
      if (held === undefined) {
        titles.set(title.key, title);
        continue;
      }
      if (held.name === title.name) continue;
      // Only a top-level key can move on its own; a sub-title key (01.02) stays merged as before.
      if (!/^\d+$/.test(title.key)) continue;
      const same = [...titles.values()].find((t) => t.name === title.name && /^\d+$/.test(t.key));
      const key = same?.key ?? nextFree(title.key);
      if (!same) titles.set(key, { key, name: title.name });
      moved.set(title.key, key);
    }
    for (const proposal of result.proposals) {
      const to = moved.get(proposal.titleKey);
      proposals.push(to === undefined ? proposal : { ...proposal, titleKey: to });
    }
  }
  return { titles: [...titles.values()], proposals };
}
