import {
  childHeadings,
  kindOf,
  type OutlineText,
  outlineTextsIn,
  type Position,
  type Title,
  titleKeyDepth,
} from '@lv-studio/lv-model';

/**
 * The outline of an LV as the GAEB writers put it into `BoQBody` (GL.6), in reading order. Internal to
 * `packages/gaeb`: `export.ts` (X81–X83) and `priced.ts` (X84, X86) render it, each with its own
 * elements.
 *
 * What the XSD 3.3 says, and what follows here (`GAEB_DA_XML_Lib_3.3_2021-05.xsd`, the phases'
 * schemas restrict it without changing these models):
 *  - `tgBoQBody` is a choice: **either** any number of `Remark`, `PerfDescr` and `BoQCtgy` in any
 *    order, **or** one `Itemlist`. So a Gliederungspunkt that holds Gliederungspunkte becomes a
 *    `BoQCtgy` whose body holds their `BoQCtgy` and the texts beside them as `Remark`, in reading
 *    order; one that holds positions becomes a `BoQCtgy` with an `Itemlist`. The LV's own `BoQBody`
 *    (`tgBoQ`) is the same type: the texts at the start of the LV and on the top level stand there.
 *  - `tgItemlist` is a choice of `Remark`, `PerfDescr`, `Item`, `MarkupItem` in any order: a
 *    Hinweistext (position of kind `text`) stands there as a `Remark` at its place among the items.
 *  - The Fachdokumentation 3.3 (2023-01) p. 33: Hinweistexte „erhalten keine Ordnungszahl“ and
 *    „stehen immer vor dem Teil, auf den sie sich beziehen“; `tgRemark` has no `RNoPart`.
 *
 * A Gliederungspunkt is written when a live position or a text stands in it or below it; an empty
 * one would be an empty `LV-Bereich`. An empty text is not written (the LV-PDF does not print it
 * either). A text in a Gliederungspunkt that holds positions breaks the outline (`outlineProblems`);
 * it is written first in that `Itemlist`, where the schema has a place for it, and reported.
 */

/** One entry of a `BoQBody` that holds categories and texts. */
export type CategoryEntry =
  | { kind: 'category'; title: Title; depth: number; body: BoqBody }
  | { kind: 'remark'; text: OutlineText };

/** One entry of an `Itemlist`: a position, or a Hinweistext or a misplaced text as `Remark`. */
export type ItemEntry =
  | { kind: 'item'; position: Position }
  | { kind: 'hint'; position: Position }
  | { kind: 'remark'; text: OutlineText };

export type BoqBody = { kind: 'categories'; entries: CategoryEntry[] } | { kind: 'items'; entries: ItemEntry[] };

export interface BoqTree {
  /** The LV's own `BoQBody`. */
  body: BoqBody;
  /** The deepest level a written Gliederungspunkt stands on (0: none). */
  depth: number;
  /** Texts that stand beside positions (written into the `Itemlist`), for the report. */
  misplaced: OutlineText[];
}

/** Is this position written as a `Remark` (a text, GAEB's Hinweistext) rather than an `Item`? */
export function isHint(position: Position): boolean {
  return kindOf(position) === 'text';
}

/** The words of a text as Kurztext (its first line) and Langtext (the rest), as GL.5 splits a Hinweistext. */
export function shortAndLongOf(text: string): { shortText: string; longText: string } {
  const t = text.replace(/\r\n?/g, '\n').trimEnd();
  const at = t.indexOf('\n');
  return at < 0 ? { shortText: t, longText: '' } : { shortText: t.slice(0, at), longText: t.slice(at + 1) };
}

/**
 * The tree of `BoQBody` for the live positions (`isRemoved` already left out), the Gliederungspunkte
 * and the texts beside them.
 */
export function boqTree(live: readonly Position[], titles: readonly Title[], outlineTexts: readonly OutlineText[] | undefined): BoqTree {
  const texts = (outlineTexts ?? []).filter((t) => t.text.trim() !== '');
  const lv = { titles, outlineTexts: texts };
  const below = (key: string, inner: string | undefined) => inner !== undefined && (inner === key || inner.startsWith(`${key}.`));
  const written = (key: string) => live.some((p) => below(key, p.title)) || texts.some((t) => below(key, t.parent));
  const misplaced: OutlineText[] = [];
  let depth = 0;

  const bodyOf = (parent: string | null): BoqBody => {
    const here = outlineTextsIn(lv, parent);
    const positions = parent === null ? [] : live.filter((p) => p.title === parent);
    if (positions.length > 0) {
      misplaced.push(...here);
      return {
        kind: 'items',
        entries: [
          ...here.map((text): ItemEntry => ({ kind: 'remark', text })),
          ...positions.map((position): ItemEntry => (isHint(position) ? { kind: 'hint', position } : { kind: 'item', position })),
        ],
      };
    }
    const heads = childHeadings(lv, parent);
    const entries: CategoryEntry[] = [];
    heads.forEach((title, i) => {
      for (const text of here.filter((t) => t.slot === i)) entries.push({ kind: 'remark', text });
      if (!written(title.key)) return;
      const level = titleKeyDepth(title.key);
      depth = Math.max(depth, level);
      entries.push({ kind: 'category', title, depth: level, body: bodyOf(title.key) });
    });
    for (const text of here.filter((t) => t.slot >= heads.length)) entries.push({ kind: 'remark', text });
    return { kind: 'categories', entries };
  };

  const body = bodyOf(null);
  return { body, depth, misplaced };
}
