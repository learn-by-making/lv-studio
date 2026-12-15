/**
 * OZ (Ordnungszahl) — the position number that identifies a line in a LV and
 * that AVA software matches on. Shape: the keys of the Gliederungspunkte the
 * position stands in, outermost first, then the position number, e.g. `1.05.0010`
 * (a Gliederungspunkt `1`, in it `1.05`, in it the position `0010`).
 *
 * The outline has one to four levels (`MAX_OUTLINE_DEPTH`, gbn/23). There are no level
 * names: what was the Los is simply the top level. A Gliederungspunkt's key is its whole
 * path (`1.05`), so its depth is the number of its parts.
 *
 * Two rules the rest of the code depends on:
 *  - an OZ is assigned once and renumbered only on the planner's „Neu
 *    durchnummerieren" or the setting „Beim Verschieben automatisch neu
 *    nummerieren";
 *  - a new position is appended at the end of its Gliederungspunkt in `step`
 *    increments, which leaves gaps for manual insertions.
 */

/** The most outline levels an LV has (07.12.2026; GAEB allows five with the Los, Fachdokumentation p. 23). */
export const MAX_OUTLINE_DEPTH = 4;

export interface OzMask {
  /** Digits of each outline level, outermost first: one to four entries. */
  headings: number[];
  /**
   * The step of each outline level when its Gliederungspunkte are numbered (1 or 10), outermost
   * first. A level without an entry, and every level when the field is absent, counts in ones.
   */
  headingSteps?: number[];
  /** Digits for the position part. */
  position: number;
  /** Increment between generated positions — gaps are intentional. */
  step: number;
}

/** Two levels, the first of one digit, the second of two, four for the position (`1.05.0010`). */
export const DEFAULT_OZ_MASK: OzMask = { headings: [1, 2], position: 4, step: 10 };

/**
 * The name of the level-1 Gliederungspunkt a generator's titles go into when the mask has a level
 * more than its titles (`headingKeyOf`): the label the GAEB file gave what was the Los before GL.6.
 * A placeholder the planner renames; since GL.6 the GAEB file writes it like every other name.
 */
export const TOP_LEVEL_DEFAULT_NAME = 'Ausbau – Flächengewerke';

/** How many outline levels the mask has (1 to 4). */
export function ozDepth(mask: OzMask): number {
  return mask.headings.length;
}

/** Digits of the outline level `depth` (1 = outermost); a level the mask does not have gets 2. */
export function ozHeadingDigits(mask: OzMask, depth: number): number {
  return mask.headings[depth - 1] ?? 2;
}

/** The step the Gliederungspunkte of level `depth` are numbered in (1 or 10); 1 where the mask says none. */
export function ozHeadingStep(mask: OzMask, depth: number): number {
  return mask.headingSteps?.[depth - 1] ?? 1;
}

/**
 * The most places an OZ has, the position counter and its index included (GAEB Fachdokumentation 3.3,
 * read in GL.1). LV-Studio writes no index, so the mask's digits may use all of them.
 */
export const OZ_MAX_PLACES = 14;

/** The digits a level of the outline may have in the settings „Gliederung“ (07.12.2026). */
export const OZ_HEADING_DIGITS_MAX = 4;

/** The digits a position counter may have (`normalizeOzMask` reads no more). */
export const OZ_POSITION_DIGITS_MAX = 6;

/** How many places the OZ of a mask has: the digits of every level and of the position. */
export function ozPlaces(mask: OzMask): number {
  return mask.headings.reduce((sum, d) => sum + d, 0) + mask.position;
}

/** The first number on a level counted in `step` that comes after `previous` (0: none before). */
export function nextHeadingNumber(previous: number, step: number): number {
  return Math.floor(previous / step) * step + step;
}

/**
 * Read a stored mask (work state): every value checked, a missing or broken one the default's.
 * Only the gbn/23 shape is read; files before it are refused (decision 0070).
 */
export function normalizeOzMask(raw: Partial<OzMask> | null | undefined): OzMask {
  const m = raw ?? {};
  const digits = (n: unknown, fallback: number) => (Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 6 ? (n as number) : fallback);
  const valid = Array.isArray(m.headings) && m.headings.length >= 1 && m.headings.length <= MAX_OUTLINE_DEPTH;
  // Without levels of its own the mask is the default's.
  const headings = valid ? (m.headings as number[]).map((d, i) => digits(d, DEFAULT_OZ_MASK.headings[i] ?? 2)) : [...DEFAULT_OZ_MASK.headings];
  const step = m.step === 1 ? 1 : m.step === 10 ? 10 : Number.isInteger(m.step) && (m.step as number) >= 1 ? (m.step as number) : DEFAULT_OZ_MASK.step;
  // A step per level is 1 or 10; kept only when one level counts in tens, so a mask in ones stays as it was written.
  const headingSteps = valid && Array.isArray(m.headingSteps) ? headings.map((_d, i) => (m.headingSteps?.[i] === 10 ? 10 : 1)) : [];
  return {
    headings,
    ...(headingSteps.some((s) => s !== 1) ? { headingSteps } : {}),
    position: digits(m.position, DEFAULT_OZ_MASK.position),
    step,
  };
}

function pad(value: number | string, digits: number): string {
  return String(value).padStart(digits, '0');
}

/**
 * The key of the Gliederungspunkt a generator's position goes into: its title key, under the
 * level-1 Gliederungspunkt numbered by its lot when the title key has fewer parts than the mask has
 * levels (GL.6: the mask has no lot level of its own; a generator's lot only numbers level 1).
 */
export function headingKeyOf(lot: string | null | undefined, titleKey: string, mask: OzMask = DEFAULT_OZ_MASK): string {
  if (titleKeyDepth(titleKey) < ozDepth(mask)) {
    return `${pad(lot ?? '1', ozHeadingDigits(mask, 1))}.${titleKey}`;
  }
  return titleKey;
}

export interface OzParts {
  /** What was the Los part: only read by `headingKeyOf`. */
  lot?: string | null;
  title: string;
  position: string;
}

/** Compose an OZ from a generator's lot, title key and position number (`headingKeyOf`, then `joinOz`). */
export function composeOz(parts: OzParts, mask: OzMask = DEFAULT_OZ_MASK): string {
  return joinOz({ title: headingKeyOf(parts.lot, parts.title, mask), position: parts.position }, mask);
}

/**
 * An OZ read without a mask (GL.6): one to four levels and the position, digits only (`02.0010`,
 * `1.05.0010`, `1.01.02.03.0010`). The key of its Gliederungspunkt is every part but the last;
 * `null` when it is no such OZ. The reader for OZ of our LV that come back from outside (a returned
 * GAEB file, a model's property, a library entry).
 */
export function readOz(oz: string): OzPath | null {
  const parts = oz.trim().split('.');
  if (parts.length < 2 || parts.length > MAX_OUTLINE_DEPTH + 1 || parts.some((x) => !/^[0-9]+$/.test(x))) return null;
  return { title: parts.slice(0, -1).join('.'), position: parts.at(-1) as string };
}

/**
 * A three-part OZ as text (`1.05.0010`): first, middle and last part. A reader of texts and
 * outside files that names the parts as they were named before gbn/23 (LV-Morph's plans, a library
 * entry without its Gliederungspunkt); the outline itself is read with `splitOz` or `readOz`.
 */
export function parseOz(oz: string): { lot: string; title: string; position: string } | null {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(oz.trim());
  if (!m) return null;
  return { lot: m[1] as string, title: m[2] as string, position: m[3] as string };
}

/** The middle part of a three-part OZ, or `null` if the OZ is not one. */
export function titleOf(oz: string): string | null {
  return parseOz(oz)?.title ?? null;
}

/** Sort comparator for OZ strings: part by part numerically (`1.05.0090` before `1.05.0100`). */
export function compareOz(a: string, b: string): number {
  return compareDotted(a, b);
}

/**
 * Next free OZ at the end of a Gliederungspunkt (`title`, its whole key), given the OZ already in
 * use. Existing numbers are never touched. With `lot` the key is read as a generator's (`headingKeyOf`).
 */
export function nextOzInTitle(
  existing: readonly string[],
  target: { lot?: string | null; title: string },
  mask: OzMask = DEFAULT_OZ_MASK,
): string {
  const key = 'lot' in target ? headingKeyOf(target.lot, target.title, mask) : target.title;
  const used = existing
    .map((oz) => splitOz(oz, mask))
    .filter((p): p is OzPath => p !== null)
    .filter((p) => compareDotted(p.title, key) === 0)
    .map((p) => Number(p.position));
  const highest = used.length > 0 ? Math.max(...used) : 0;
  const next = Math.floor(highest / mask.step) * mask.step + mask.step;
  return joinOz({ title: key, position: next }, mask);
}

/** An OZ read against a mask: the key of its Gliederungspunkt (`01`, `1.02`, `1.02.03`) and the position. */
export interface OzPath {
  title: string;
  position: string;
}

/**
 * Split an OZ: every part but the last is the key of its Gliederungspunkt. `null` when a part is
 * not a number or the OZ has more levels than the mask (or than four) or none. A position may stand
 * on a level above the mask's deepest one: it has fewer parts.
 */
export function splitOz(oz: string, mask: OzMask = DEFAULT_OZ_MASK): OzPath | null {
  const parts = oz.trim().split('.');
  if (parts.length < 2 || parts.length > Math.min(ozDepth(mask), MAX_OUTLINE_DEPTH) + 1 || parts.some((x) => !/^[0-9]+$/.test(x))) return null;
  return { title: parts.slice(0, -1).join('.'), position: parts.at(-1) as string };
}

/** Build an OZ from the key of a Gliederungspunkt and a position number, each part padded to its digits. */
export function joinOz(path: { title: string; position: string | number }, mask: OzMask = DEFAULT_OZ_MASK): string {
  const segments = path.title.split('.').map((x, i) => pad(x, ozHeadingDigits(mask, i + 1)));
  return [...segments, pad(path.position, mask.position)].join('.');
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

/** The parent of a Gliederungspunkt's key (`1.02` → `1`), or `null` on the top level. */
export function parentTitleKey(key: string): string | null {
  const i = key.lastIndexOf('.');
  return i < 0 ? null : key.slice(0, i);
}

/** The level of a Gliederungspunkt: 1 for `01`, 2 for `1.02` … */
export function titleKeyDepth(key: string): number {
  return key.split('.').length;
}

/**
 * The OZ mask an LV with these Gliederungspunkte needs: as many heading levels as its Gliederung has
 * (NE10: Teil-LVs joined under Gliederungspunkte of their own add a level on top). The new levels come on top, each as wide as its widest key
 * part; the levels the mask had keep their digits and steps below them. Null when the mask already has
 * the levels.
 */
export function maskForOutline(mask: OzMask, titles: readonly { key: string }[]): OzMask | null {
  const depth = Math.max(0, ...titles.map((t) => titleKeyDepth(t.key)));
  if (depth <= mask.headings.length || depth > MAX_OUTLINE_DEPTH) return null;
  const added = depth - mask.headings.length;
  const widths = Array.from({ length: added }, (_, level) =>
    Math.max(1, ...titles.filter((t) => titleKeyDepth(t.key) > level).map((t) => (t.key.split('.')[level] ?? '').length)),
  );
  return {
    ...mask,
    headings: [...widths, ...mask.headings],
    ...(mask.headingSteps ? { headingSteps: [...widths.map(() => 1), ...mask.headingSteps] } : {}),
  };
}
