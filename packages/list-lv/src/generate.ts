/**
 * What is left of the first list engine (before KA6): the unit at the end of a heading. Positions come
 * only from the Positionsfächer (`faecher.ts`); the free columns and the default grouping of the
 * store's one list per project went with that list (KA6.7).
 */

/** A unit written at the end of a heading: „Länge [m]" → `m`. Never read from the values. */
export function unitFromHeading(heading: string): string | null {
  const match = /[[(]\s*([^\])]+?)\s*[\])]\s*$/.exec(String(heading));
  return match ? (match[1] as string) : null;
}
