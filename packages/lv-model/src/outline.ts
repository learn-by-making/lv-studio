import { MAX_OUTLINE_DEPTH, compareDotted, parentTitleKey, titleKeyDepth } from './oz.js';
import type { OutlineText, Position, Title } from './schema.js';

/**
 * The Gliederung of an LV (gbn/23): one to four levels of Gliederungspunkte, and texts beside them.
 *
 * Nothing is stored about a Gliederungspunkt beyond its key and name: its level is the number of
 * parts of its key (`titleKeyDepth`), its parent the key without the last part (`parentTitleKey`),
 * and what it holds follows from the LV — Gliederungspunkte when one has it as parent, positions
 * when one stands in it, nothing yet otherwise (`headingContent`). The texts beside
 * Gliederungspunkte (`OutlineText`) have no OZ.
 */

export interface Outline {
  titles: readonly Title[];
  positions: readonly Position[];
  outlineTexts?: readonly OutlineText[];
}

/** What a Gliederungspunkt holds: Gliederungspunkte, positions, or nothing yet (it may take either). */
export type HeadingContent = 'gliederungspunkte' | 'positionen' | 'leer';

/** What the Gliederungspunkt `key` holds. Positions „entfernt“ count: they still stand there. */
export function headingContent(lv: Outline, key: string): HeadingContent {
  if (lv.titles.some((t) => parentTitleKey(t.key) === key)) return 'gliederungspunkte';
  if (lv.positions.some((p) => p.title === key)) return 'positionen';
  return 'leer';
}

/** The direct Gliederungspunkte of `parent` (`null`: the top level), in LV order. */
export function childHeadings(lv: Pick<Outline, 'titles'>, parent: string | null): Title[] {
  return lv.titles.filter((t) => parentTitleKey(t.key) === parent);
}

/** The deepest level the LV has (0 for an LV without Gliederungspunkte). */
export function outlineDepth(lv: Pick<Outline, 'titles'>): number {
  return Math.max(0, ...lv.titles.map((t) => titleKeyDepth(t.key)));
}

/** The texts beside the Gliederungspunkte of `parent` (`null`: the top level), in their order. */
export function outlineTextsIn(lv: Pick<Outline, 'outlineTexts'>, parent: string | null): OutlineText[] {
  return (lv.outlineTexts ?? []).filter((t) => (t.parent ?? null) === parent).sort((a, b) => a.slot - b.slot);
}

/** One entry of the outline in reading order: a Gliederungspunkt or a text beside them. */
export type OutlineEntry = { kind: 'gliederungspunkt'; title: Title; depth: number } | { kind: 'text'; text: OutlineText; depth: number };

/**
 * The outline in reading order: each Gliederungspunkt followed by what it holds, the texts at their
 * slots among their sibling Gliederungspunkte. `depth` is the level the entry stands on (a text on
 * the top level has 1). Positions are not listed: they follow their Gliederungspunkt.
 */
export function outlineEntries(lv: Pick<Outline, 'titles' | 'outlineTexts'>): OutlineEntry[] {
  const out: OutlineEntry[] = [];
  const walk = (parent: string | null, depth: number) => {
    const heads = childHeadings(lv, parent);
    const texts = outlineTextsIn(lv, parent);
    heads.forEach((title, i) => {
      for (const text of texts.filter((t) => t.slot === i)) out.push({ kind: 'text', text, depth });
      out.push({ kind: 'gliederungspunkt', title, depth });
      walk(title.key, depth + 1);
    });
    for (const text of texts.filter((t) => t.slot >= heads.length)) out.push({ kind: 'text', text, depth });
  };
  walk(null, 1);
  return out;
}

/** A Gliederungspunkt whose positions stand higher than the deepest positions of the LV. */
export interface ShallowHeading {
  key: string;
  name: string;
  /** Its level (1 to 4). */
  depth: number;
}

/** Positions on different levels (`unevenOutline`): the deepest level, and where positions stand higher. */
export interface UnevenOutline {
  /** The level of the deepest Gliederungspunkte that hold positions. */
  depth: number;
  /** The Gliederungspunkte whose positions stand higher, in LV order. */
  shallow: ShallowHeading[];
}

/**
 * Do all positions of the LV stand on the same level (10.12.2026: positions lie on the lowest
 * level; the GAEB Fachdokumentation 3.3, S. 24: „Die Teilleistungen werden der jeweils niedrigsten
 * Hierarchiestufe zugeordnet“)? `null` when they do, or when the LV has none; otherwise the deepest
 * level and the Gliederungspunkte whose positions stand higher. Live positions only; a position in a
 * Gliederungspunkt the LV does not have is `outlineProblems`' to report. Reports, never changes: nothing
 * is inserted or moved, and inserting a level under one Gliederungspunkt stays allowed.
 */
export function unevenOutline(lv: Pick<Outline, 'titles' | 'positions'>): UnevenOutline | null {
  const keys = new Set(lv.titles.map((t) => t.key));
  const holding = new Set(lv.positions.filter((p) => p.flags.isRemoved !== true && keys.has(p.title)).map((p) => p.title));
  if (holding.size === 0) return null;
  const depthOf = titleKeyDepth;
  const depth = Math.max(...[...holding].map(depthOf));
  const shallow = lv.titles
    .filter((t) => holding.has(t.key) && depthOf(t.key) < depth)
    .map((t) => ({ key: t.key, name: t.name, depth: depthOf(t.key) }));
  return shallow.length === 0 ? null : { depth, shallow };
}

/**
 * The one German sentence for positions on different levels: on the LV view, in the window
 * „Gliederung“, at „LV ausgeben“, in the GAEB export and when a foreign GAEB file is read.
 */
export function unevenOutlineSentence(uneven: UnevenOutline): string {
  const named = (h: ShallowHeading) => `${h.key} ${h.name}`.trim();
  const one = uneven.shallow.length === 1 ? (uneven.shallow[0] as ShallowHeading) : null;
  const where = one
    ? `in Gliederungspunkt ${named(one)} aber schon auf Ebene ${one.depth}`
    : `in ${uneven.shallow.map((h) => `${named(h)} (Ebene ${h.depth})`).join(', ')} aber höher`;
  return `Die Gliederung ist nicht überall gleich tief: Positionen stehen in Gliederungspunkten der Ebene ${uneven.depth}, ${where}. Die Gliederungstiefe sollte überall gleich sein.`;
}

/**
 * What is wrong with an outline, one German sentence each (empty: nothing). Reports, never changes:
 * a fifth level, a Gliederungspunkt without its parent or twice, one that holds Gliederungspunkte and
 * positions, a position in a Gliederungspunkt the LV does not have, a text beside positions or in a
 * Gliederungspunkt the LV does not have, positions on different levels (`unevenOutline`).
 */
export function outlineProblems(lv: Outline): string[] {
  const out: string[] = [];
  const keys = new Set<string>();
  for (const t of lv.titles) {
    if (keys.has(t.key)) out.push(`Gliederungspunkt ${t.key} steht zweimal im LV.`);
    keys.add(t.key);
    if (titleKeyDepth(t.key) > MAX_OUTLINE_DEPTH) out.push(`Gliederungspunkt ${t.key} stünde auf Ebene ${titleKeyDepth(t.key)}; ein LV hat höchstens ${MAX_OUTLINE_DEPTH} Ebenen.`);
  }
  for (const t of lv.titles) {
    const parent = parentTitleKey(t.key);
    if (parent !== null && !keys.has(parent)) out.push(`Gliederungspunkt ${t.key} hat keinen Gliederungspunkt ${parent} über sich.`);
    if (childHeadings(lv, t.key).length > 0 && lv.positions.some((p) => p.title === t.key)) {
      out.push(`Gliederungspunkt ${t.key} hält Gliederungspunkte und Positionen; er hält entweder das eine oder das andere.`);
    }
  }
  const missing = [...new Set(lv.positions.filter((p) => !keys.has(p.title)).map((p) => p.title))].sort(compareDotted);
  for (const key of missing) out.push(`Positionen stehen in Gliederungspunkt ${key}, den das LV nicht hat.`);
  for (const text of lv.outlineTexts ?? []) {
    if (text.parent === undefined) continue;
    if (!keys.has(text.parent)) out.push(`Ein Text steht in Gliederungspunkt ${text.parent}, den das LV nicht hat.`);
    else if (headingContent(lv, text.parent) === 'positionen') {
      out.push(`Ein Text steht neben den Positionen von ${text.parent}; dort steht ein Text zwischen den Positionen.`);
    }
  }
  const uneven = unevenOutline(lv);
  if (uneven) out.push(unevenOutlineSentence(uneven));
  return out;
}

/**
 * The texts after the Gliederungspunkte changed (`renamed`: old key → new key, a key not in it kept;
 * `titles`: the Gliederungspunkte now): each text follows its parent. A text whose parent is gone
 * moves to the top level, at the end.
 *
 * With `before` (the Gliederungspunkte as they were) the slot follows too: a text stays right after
 * the Gliederungspunkt it followed among its siblings, or, when that one left the parent, after the
 * nearest one before it that stayed; a text that followed none stays first. So an insert, a move or a
 * deletion among the siblings never puts a text beside another Gliederungspunkt.
 */
export function outlineTextsAfterRekey(
  texts: readonly OutlineText[] | undefined,
  renamed: ReadonlyMap<string, string>,
  titles: readonly Title[],
  before?: readonly Title[],
): OutlineText[] | undefined {
  if (!texts) return texts;
  const keys = new Set(titles.map((t) => t.key));
  const now = (key: string) => renamed.get(key) ?? key;
  return texts.map((text) => {
    const parent = text.parent === undefined ? null : now(text.parent);
    if (parent !== null && !keys.has(parent)) {
      const { parent: _gone, ...rest } = text;
      return { ...rest, slot: childHeadings({ titles }, null).length };
    }
    let slot = text.slot;
    if (before) {
      const was = childHeadings({ titles: before }, text.parent ?? null);
      const is = childHeadings({ titles }, parent).map((t) => t.key);
      slot = 0;
      for (let i = Math.min(text.slot, was.length) - 1; i >= 0; i -= 1) {
        const at = is.indexOf(now((was[i] as Title).key));
        if (at >= 0) {
          slot = at + 1;
          break;
        }
      }
    }
    if (parent === (text.parent ?? null) && slot === text.slot) return text;
    return { ...text, ...(parent === null ? {} : { parent }), slot };
  });
}
