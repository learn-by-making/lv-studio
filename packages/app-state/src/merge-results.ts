import { type GenerationResult, generateInto } from '@lv-studio/core';
import type { ProposalResult } from '@lv-studio/module-api';

/**
 * Several proposal sets into one LV.
 *
 * Titles are merged by key and positions concatenated, then re-sorted by OZ by
 * `generateInto`. Two generators feeding one LV is a real chain — surface
 * trades plus, later, a second module — and the LV is the place where that has
 * to come together.
 */
export function mergeResults(
  results: readonly ProposalResult[],
  moduleKey: string,
): GenerationResult {
  if (results.length === 1) {
    return generateInto(results[0] as ProposalResult, { moduleKey });
  }

  const titles = new Map<string, { key: string; name: string }>();
  for (const result of results) {
    for (const title of result.titles) if (!titles.has(title.key)) titles.set(title.key, title);
  }

  return generateInto(
    {
      titles: [...titles.values()],
      proposals: results.flatMap((result) => [...result.proposals]),
      warnings: results.flatMap((result) => [...result.warnings]),
    },
    { moduleKey },
  );
}
