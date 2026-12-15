import type { Option } from './design.js';

/**
 * The options of a choice in runs of the same `group` (NF5a, Befund 21): a layout draws each named
 * run under its label (`<optgroup>` in a select), so two groups are told apart by a word and not by weight
 * alone; options without a group stand loose. The order stays as given.
 */
export function optionGroups<T extends string>(
  options: readonly Option<T>[],
): { group: string | null; options: Option<T>[] }[] {
  const runs: { group: string | null; options: Option<T>[] }[] = [];
  for (const o of options) {
    const group = o.group ?? null;
    const last = runs.at(-1);
    if (last && last.group === group) last.options.push(o);
    else runs.push({ group, options: [o] });
  }
  return runs;
}
