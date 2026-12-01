/**
 * Matching an OZ of a returned file to an OZ of the own LV.
 *
 * The gaeb reader always composes `1.TT.PPPP` — it drops the lot. So the
 * full OZ is compared first (numerically per part, `01` = `1`), and only when
 * that finds nothing, the title and position part alone, **if exactly one LV
 * position has it**. Two candidates are reported, never chosen.
 */

import { ozKey, splitOz as ozTeile } from '@lv-studio/lv-vergleich';

export { ozKey, ozTeile };

/** The last two parts (`Titel.Position`), or `null` for a shorter OZ. */
export function titlePosition(oz: string): string | null {
  const parts = ozTeile(oz);
  if (!parts || parts.length < 2) return null;
  return parts.slice(-2).join('.');
}

export interface OzIndex<T> {
  finde(oz: string): { treffer: T | null; wie: 'voll' | 'titelPosition' | null; mehrdeutig: T[] };
}

export function ozIndex<T>(entries: readonly T[], ozOf: (e: T) => string): OzIndex<T> {
  const full = new Map<string, T[]>();
  const short = new Map<string, T[]>();
  for (const e of entries) {
    const oz = ozOf(e);
    const k = ozKey(oz);
    full.set(k, [...(full.get(k) ?? []), e]);
    const tp = titlePosition(oz);
    if (tp) short.set(tp, [...(short.get(tp) ?? []), e]);
  }
  return {
    finde(oz) {
      const a = full.get(ozKey(oz)) ?? [];
      if (a.length === 1) return { treffer: a[0] as T, wie: 'voll', mehrdeutig: [] };
      if (a.length > 1) return { treffer: null, wie: null, mehrdeutig: a };
      const tp = titlePosition(oz);
      const b = tp ? (short.get(tp) ?? []) : [];
      if (b.length === 1) return { treffer: b[0] as T, wie: 'titelPosition', mehrdeutig: [] };
      return { treffer: null, wie: null, mehrdeutig: b.length > 1 ? b : [] };
    },
  };
}
