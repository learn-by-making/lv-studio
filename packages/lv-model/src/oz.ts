/**
 * OZ (Ordnungszahl) — the position number that identifies a line in a LV and
 * that AVA software matches on. Shape here: `lot.title.position`, e.g. `1.05.0010`.
 *
 * Two rules the rest of the code depends on:
 *  - an OZ is assigned once and never renumbered, so references in exports,
 *    logs and the customer's own files stay valid. Two explicit exceptions: the
 *    user's „Neu durchnummerieren" command and the project setting „Beim
 *    Verschieben automatisch neu nummerieren"; an OZ set fixed (`ozGesetzt`)
 *    stays respected by both;
 *  - a new position is appended at the end of its title in `step` increments,
 *    which leaves gaps for manual insertions.
 */

/** The structure levels above the position. */
export type OzLevel = 'lot' | 'title' | 'subtitle';

export interface OzMask {
  /** Digits for the lot part. */
  lot: number;
  /** Digits for the title part. */
  title: number;
  /** Digits for the position part. */
  position: number;
  /** Increment between generated positions — gaps are intentional. */
  step: number;
  /**
   * The levels above the position, outermost first: `['title']`, `['lot','title']`,
   * `['title','subtitle']` or `['lot','title','subtitle']`. Absent in files written
   * before 0.1: that is `['lot','title']`, the old three-part OZ.
   */
  levels?: OzLevel[];
  /** Digits for the subtitle part (default 2). Only with a `subtitle` level. */
  subtitle?: number;
}

/** The level sets a mask may have: 2, 3 (two kinds) or 4 levels including the position. */
export const OZ_LEVEL_SETS: readonly (readonly OzLevel[])[] = [
  ['title'],
  ['lot', 'title'],
  ['title', 'subtitle'],
  ['lot', 'title', 'subtitle'],
];

export function ozLevels(mask: OzMask): readonly OzLevel[] {
  const l = mask.levels;
  return OZ_LEVEL_SETS.find((set) => l && set.length === l.length && set.every((x, i) => x === l[i])) ?? ['lot', 'title'];
}

export function ozHasLot(mask: OzMask): boolean {
  return ozLevels(mask).includes('lot');
}

/** How many title levels (Titel, Untertitel) the mask has: 1 or 2. */
export function ozTitleDepth(mask: OzMask): number {
  return ozLevels(mask).filter((x) => x !== 'lot').length;
}

/** Digits of a title key segment; `depth` 1 is the Titel, 2 the Untertitel. */
export function ozTitleDigits(mask: OzMask, depth: number): number {
  return depth <= 1 ? mask.title : (mask.subtitle ?? 2);
}

/**
 * Read a stored mask (project file, work state): fills what older files lack and
 * keeps the old three-field mask exactly as it was (migrate on read).
 */
export function normalizeOzMask(raw: Partial<OzMask> | null | undefined): OzMask {
  const m = { ...DEFAULT_OZ_MASK, ...(raw ?? {}) };
  const digits = (n: number, fallback: number) => (Number.isInteger(n) && n >= 1 && n <= 6 ? n : fallback);
  const out: OzMask = {
    lot: digits(m.lot, DEFAULT_OZ_MASK.lot),
    title: digits(m.title, DEFAULT_OZ_MASK.title),
    position: digits(m.position, DEFAULT_OZ_MASK.position),
    step: m.step === 1 ? 1 : m.step === 10 ? 10 : Number.isInteger(m.step) && m.step >= 1 ? m.step : DEFAULT_OZ_MASK.step,
  };
  const levels = ozLevels(m);
  if (raw?.levels) out.levels = [...levels];
  if (levels.includes('subtitle') || raw?.subtitle !== undefined) out.subtitle = digits(m.subtitle ?? 2, 2);
  return out;
}

export const DEFAULT_OZ_MASK: OzMask = { lot: 1, title: 2, position: 4, step: 10 };

export interface OzParts {
  lot: string;
  title: string;
  position: string;
}

function pad(value: number | string, digits: number): string {
  return String(value).padStart(digits, '0');
}

export function composeOz(parts: OzParts, mask: OzMask = DEFAULT_OZ_MASK): string {
  // A mask with other levels than lot.title.position: `title` is the title path.
  if (mask.levels && ozLevels(mask).join() !== 'lot,title') return joinOz(parts, mask);
  return [
    pad(parts.lot, mask.lot),
    pad(parts.title, mask.title),
    pad(parts.position, mask.position),
  ].join('.');
}

export function parseOz(oz: string): OzParts | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(oz.trim());
  if (!m) return null;
  return { lot: m[1] as string, title: m[2] as string, position: m[3] as string };
}

/** The title an OZ belongs to, or `null` if the OZ is malformed. */
export function titleOf(oz: string): string | null {
  return parseOz(oz)?.title ?? null;
}

/**
 * Sort comparator for OZ strings. Compares part by part numerically, so
 * `1.05.0090` sorts before `1.05.0100` (which a plain string compare gets right
 * only as long as every part is zero-padded to the same width).
 */
export function compareOz(a: string, b: string): number {
  if (a.split('.').length !== 3 || b.split('.').length !== 3) return compareDotted(a, b);
  const pa = parseOz(a);
  const pb = parseOz(b);
  if (!pa || !pb) return a.localeCompare(b, 'de-DE');
  const keys: (keyof OzParts)[] = ['lot', 'title', 'position'];
  for (const k of keys) {
    const d = Number(pa[k]) - Number(pb[k]);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * Next free OZ at the end of a title, given the OZ already in use.
 * Existing numbers are never touched.
 */
export function nextOzInTitle(
  existing: readonly string[],
  target: { lot: string; title: string },
  mask: OzMask = DEFAULT_OZ_MASK,
): string {
  const used = existing
    .map((oz) => splitOz(oz, mask))
    .filter((p): p is OzPath => p !== null)
    .filter(
      (p) =>
        (p.lot === null || Number(p.lot) === Number(target.lot)) &&
        compareDotted(p.title, target.title) === 0,
    )
    .map((p) => Number(p.position));
  const highest = used.length > 0 ? Math.max(...used) : 0;
  const next = Math.floor(highest / mask.step) * mask.step + mask.step;
  return composeOz({ lot: target.lot, title: target.title, position: String(next) }, mask);
}

/* ---------- masks with 2 to 4 levels ---------- */

/** An OZ read against a mask: lot (only with a lot level), the title path (`01` or `01.02`) and the position. */
export interface OzPath {
  lot: string | null;
  /** Title key: the Titel part, plus the Untertitel part after a dot. */
  title: string;
  position: string;
}

/**
 * Split an OZ by a mask; `null` when the number of parts or a part does not fit. A position
 * directly under a Titel of a mask with an Untertitel level has one title part fewer.
 */
export function splitOz(oz: string, mask: OzMask = DEFAULT_OZ_MASK): OzPath | null {
  const parts = oz.trim().split('.');
  const lot = ozHasLot(mask);
  const most = ozLevels(mask).length + 1;
  const least = (lot ? 1 : 0) + 2;
  if (parts.length > most || parts.length < least || parts.some((x) => !/^[0-9]+$/.test(x))) return null;
  return {
    lot: lot ? (parts[0] as string) : null,
    title: parts.slice(lot ? 1 : 0, -1).join('.'),
    position: parts.at(-1) as string,
  };
}

/** Build an OZ from lot, title path and position, each part padded to its digits. */
export function joinOz(
  path: { lot?: string | null; title: string; position: string | number },
  mask: OzMask = DEFAULT_OZ_MASK,
): string {
  const segments = path.title.split('.').map((x, i) => pad(x, ozTitleDigits(mask, i + 1)));
  return [
    ...(ozHasLot(mask) ? [pad(path.lot ?? '1', mask.lot)] : []),
    ...segments,
    pad(path.position, mask.position),
  ].join('.');
}

/** The last part of an OZ as a number (the position number); NaN when there is none. */
export function positionNumber(oz: string): number {
  const last = oz.trim().split('.').at(-1) ?? '';
  return /^[0-9]+$/.test(last) ? Number(last) : Number.NaN;
}

/** Compare dotted numbers part by part, so `01.2` < `01.10` whatever the widths. */
export function compareDotted(a: string, b: string): number {
  const pa = a.split('.');
  const pb = b.split('.');
  if (pa.some((x) => !/^[0-9]+$/.test(x)) || pb.some((x) => !/^[0-9]+$/.test(x))) return a.localeCompare(b, 'de-DE');
  for (let i = 0; i < Math.min(pa.length, pb.length); i += 1) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d;
  }
  return pa.length - pb.length;
}

/** The parent of a title key (`01.02` → `01`), or `null` for a top-level title. */
export function parentTitleKey(key: string): string | null {
  const i = key.lastIndexOf('.');
  return i < 0 ? null : key.slice(0, i);
}

/** 1 for `01`, 2 for `01.02`. */
export function titleKeyDepth(key: string): number {
  return key.split('.').length;
}
