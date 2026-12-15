/**
 * OZ-Maske: how many levels an OZ has and how many digits each level takes.
 *
 * Written the way planners write it — as an example OZ: „1.01.0010" means
 * three levels (Los 1 digit, Titel 2, Position 4) and a step of 10 between
 * positions. `lv-model`'s `OzMask` knows exactly three levels; this helper
 * reads any number and converts where it can (`alsLvModelMaske`).
 */

import { DEFAULT_OZ_MASK, type OzMask } from '@lv-studio/lv-model';

export interface ParsedOzMask {
  /** Digits per level, outermost first. The last level is the position. */
  levels: number[];
  /** Increment between positions, from the example's last part (0010 → 10). */
  step: number;
  /** The example as written. */
  pattern: string;
}

export const STANDARD_OZ_MASK: ParsedOzMask = {
  levels: [...DEFAULT_OZ_MASK.headings, DEFAULT_OZ_MASK.position],
  step: DEFAULT_OZ_MASK.step,
  pattern: '1.01.0010',
};

/**
 * „1.01.0010", „01.0010", „9.99.9999" or „L.TT.PPPP" → mask. `null` with a
 * reason when it is not a mask; nothing is guessed.
 */
export function readOzMask(pattern: string): { maske: ParsedOzMask } | { fehler: string } {
  const parts = pattern.trim().split('.');
  if (parts.length < 2) {
    return {
      fehler: `„${pattern}" ist keine OZ-Maske: mindestens zwei Stufen, mit Punkt getrennt (z. B. 1.01.0010).`,
    };
  }
  if (parts.some((t) => !/^[0-9A-Za-z]+$/.test(t))) {
    return {
      fehler: `„${pattern}" ist keine OZ-Maske: jede Stufe besteht aus Ziffern oder Platzhaltern.`,
    };
  }
  const lastPart = parts[parts.length - 1] as string;
  const count = /^\d+$/.test(lastPart) ? Number(lastPart) : 0;
  // „9999" is a width, not a step; only a value that looks like a first
  // position (0010, 0005, 1) is read as the step.
  const step = count > 0 && !/^9+$/.test(lastPart) ? count : 10;
  return { maske: { levels: parts.map((t) => t.length), step, pattern: pattern.trim() } };
}

/** The numeric parts of an OZ, or `null` when it is not dotted digits. */
export function splitOz(oz: string): number[] | null {
  const parts = oz.trim().split('.');
  if (parts.length === 0 || parts.some((t) => !/^\d+$/.test(t))) return null;
  return parts.map(Number);
}

/** Parts → OZ in the mask's widths. `null` when a part does not fit its width. */
export function formatOz(parts: readonly number[], mask: ParsedOzMask): string | null {
  if (parts.length !== mask.levels.length) return null;
  const out: string[] = [];
  for (const [i, value] of parts.entries()) {
    const width = mask.levels[i] as number;
    const text = String(value);
    if (text.length > width || value < 0 || !Number.isInteger(value)) return null;
    out.push(text.padStart(width, '0'));
  }
  return out.join('.');
}

/** Comparison key: the parts as numbers, so „1.01.0010" and „1.1.10" are the same OZ. */
export function ozKey(oz: string): string {
  const parts = splitOz(oz);
  return parts ? parts.join('.') : oz.trim();
}

/** As lv-model's mask of two levels, the first the lot's (`1.01.0010`), or `null` for any other depth. */
export function asLvModelMask(mask: ParsedOzMask): OzMask | null {
  if (mask.levels.length !== 3) return null;
  const [lot, title, position] = mask.levels as [number, number, number];
  return { headings: [lot, title], position, step: mask.step };
}
