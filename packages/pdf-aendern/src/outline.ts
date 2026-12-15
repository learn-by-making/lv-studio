import { PDFArray, PDFDict, type PDFDocument, PDFHexString, PDFName, PDFNumber, type PDFObject, PDFRef, PDFString } from '@cantoo/pdf-lib';

/**
 * A PDF's outline (bookmarks) and page labels, read and written with the library's low-level dictionaries (it has no
 * API of its own for either). Plain data in and out: an outline as titles with their page, labels as a style, a
 * prefix and a number per page. Used by `writePagePlan` to carry a source's bookmarks and labels into a new PDF, and
 * by PW11 to write page names as bookmarks and labels.
 *
 * Sources of every key written and read (never from memory): ISO 32000-1:2008 (PDF32000_2008.pdf, read for this
 * work) — Table 28 (catalog: `Outlines` an indirect reference, `PageLabels` a number tree, `Dests`, `Names`),
 * Table 31 (name dictionary: `Dests` a name tree), Table 36 (name tree nodes: `Kids`, `Names`, `Limits`), Table 37
 * (number tree nodes: `Kids`, `Nums`, `Limits`), Table 151 (explicit destinations: `[page /Fit]`, `[page /XYZ …]`),
 * 12.3.2.3 (named destinations: a name in the catalog's `Dests`, a string in the name tree), Table 152 (outline
 * dictionary: `Type` Outlines, `First`, `Last`, `Count` = the visible items at all levels, omitted when none is
 * open), Table 153 (outline item: `Title`, `Parent`, `Prev`, `Next`, `First`, `Last`, `Count`, `Dest` or `A`),
 * Table 199 (go-to action: `S` GoTo, `D`), Table 159 (page label dictionary: `Type` PageLabel, `S` D/R/r/A/a, `P`,
 * `St` ≥ 1; the tree includes page index 0). pdf.js reads every written outline and every label back in the tests
 * (`getOutline`, `getDestination`, `getPageIndex`, `getPageLabels`).
 */

/** An outline item to write: its title, the page it opens (1-based) and its children. */
export interface OutlineEntry {
  title: string;
  page: number;
  children?: readonly OutlineEntry[];
}

/** An outline item as read: the page it opens (0-based index; `null`: none of this PDF, or an action other than go-to). */
export interface ReadOutlineItem {
  title: string;
  page: number | null;
  children: ReadOutlineItem[];
}

/** The numbering styles of Table 159. */
export type LabelStyle = 'D' | 'R' | 'r' | 'A' | 'a';
const LABEL_STYLES: readonly LabelStyle[] = ['D', 'R', 'r', 'A', 'a'];

/** One page's label: a prefix and, with a style, a number (Table 159). */
export interface PageLabel {
  style?: LabelStyle;
  prefix?: string;
  /** The numeric portion (≥ 1); with a style only. */
  number?: number;
}

/** A labelling range as Table 159 has it: from page index `start` on. */
export interface PageLabelRange {
  start: number;
  style?: LabelStyle;
  prefix?: string;
  /** `St`: the number of the range's first page; default 1. */
  first?: number;
}

const text = (o: PDFObject | undefined): string | null => (o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : null);

/* ---------- reading ---------- */

/** The page refs of `doc` by their key („12 0 R“), to their 0-based index. */
export function pageIndexOf(doc: PDFDocument): Map<string, number> {
  return new Map(doc.getPages().map((p, i) => [p.ref.toString(), i]));
}

/** The value for `key` in a name tree (Table 36), or `undefined`. A tree deeper than 32 levels is not followed. */
function inNameTree(doc: PDFDocument, node: PDFDict | undefined, key: string, depth = 0): PDFObject | undefined {
  if (!node || depth > 32) return undefined;
  const names = node.lookupMaybe(PDFName.of('Names'), PDFArray);
  if (names) {
    for (let i = 0; i + 1 < names.size(); i += 2) if (text(names.lookup(i)) === key) return names.lookup(i + 1);
    return undefined;
  }
  const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
  if (!kids) return undefined;
  for (let i = 0; i < kids.size(); i += 1) {
    const found = inNameTree(doc, kids.lookupMaybe(i, PDFDict), key, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The explicit destination (Table 151) a destination stands for: itself, or a named one looked up (12.3.2.3); `null` when none. */
export function explicitDestination(doc: PDFDocument, dest: PDFObject | undefined): PDFArray | null {
  if (dest instanceof PDFArray) return dest;
  let found: PDFObject | undefined;
  if (dest instanceof PDFName) found = doc.catalog.lookupMaybe(PDFName.of('Dests'), PDFDict)?.lookup(dest);
  else {
    const key = text(dest);
    if (key === null) return null;
    const names = doc.catalog.lookupMaybe(PDFName.of('Names'), PDFDict);
    found = inNameTree(doc, names?.lookupMaybe(PDFName.of('Dests'), PDFDict), key);
    // a PDF 1.1 file may name it in the catalog's Dests too
    found ??= doc.catalog.lookupMaybe(PDFName.of('Dests'), PDFDict)?.lookup(PDFName.of(key));
  }
  if (found instanceof PDFRef) found = doc.context.lookup(found);
  if (found instanceof PDFArray) return found;
  if (found instanceof PDFDict) return found.lookupMaybe(PDFName.of('D'), PDFArray) ?? null;
  return null;
}

/** The destination of an outline item or a link: its `Dest`, or the `D` of a go-to action in `A` (Table 199). */
export function destinationOf(dict: PDFDict): { dest: PDFObject | undefined; holder: PDFDict; key: 'Dest' | 'D' } | null {
  const dest = dict.lookup(PDFName.of('Dest'));
  if (dest !== undefined) return { dest, holder: dict, key: 'Dest' };
  const action = dict.lookupMaybe(PDFName.of('A'), PDFDict);
  if (action && action.lookup(PDFName.of('S')) === PDFName.of('GoTo')) return { dest: action.lookup(PDFName.of('D')), holder: action, key: 'D' };
  return null;
}

/** The 0-based page an explicit destination opens, or `null` (no page of this PDF). A number there is taken as the index. */
export function destinationPage(dest: PDFArray | null, pages: ReadonlyMap<string, number>, count: number): number | null {
  if (!dest || dest.size() === 0) return null;
  const first = dest.get(0);
  if (first instanceof PDFRef) return pages.get(first.toString()) ?? null;
  if (first instanceof PDFNumber) {
    const n = first.asNumber();
    return Number.isInteger(n) && n >= 0 && n < count ? n : null;
  }
  return null;
}

/** The outline of `doc` (Tables 152, 153), as titles with their page. Items in a loop are read once. */
export function readOutline(doc: PDFDocument): ReadOutlineItem[] {
  const root = doc.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict);
  if (!root) return [];
  const pages = pageIndexOf(doc);
  const count = doc.getPageCount();
  const seen = new Set<PDFDict>();
  const level = (parent: PDFDict, depth: number): ReadOutlineItem[] => {
    const out: ReadOutlineItem[] = [];
    let item = parent.lookupMaybe(PDFName.of('First'), PDFDict);
    while (item && !seen.has(item) && depth < 32) {
      seen.add(item);
      const d = destinationOf(item);
      const page = d ? destinationPage(explicitDestination(doc, d.dest), pages, count) : null;
      out.push({ title: text(item.lookup(PDFName.of('Title'))) ?? '', page, children: level(item, depth + 1) });
      item = item.lookupMaybe(PDFName.of('Next'), PDFDict);
    }
    return out;
  };
  return level(root, 0);
}

/** The label of each page of `doc` (Table 159), or `null` when it has no `PageLabels`. */
export function readPageLabels(doc: PDFDocument): PageLabel[] | null {
  const root = doc.catalog.lookupMaybe(PDFName.of('PageLabels'), PDFDict);
  if (!root) return null;
  const ranges: PageLabelRange[] = [];
  const walk = (node: PDFDict | undefined, depth: number) => {
    if (!node || depth > 32) return;
    const nums = node.lookupMaybe(PDFName.of('Nums'), PDFArray);
    if (nums) {
      for (let i = 0; i + 1 < nums.size(); i += 2) {
        const key = nums.lookup(i);
        const value = nums.lookup(i + 1);
        if (!(key instanceof PDFNumber) || !(value instanceof PDFDict)) continue;
        const s = value.lookup(PDFName.of('S'));
        const style = s instanceof PDFName ? (LABEL_STYLES.find((x) => PDFName.of(x) === s) ?? undefined) : undefined;
        const st = value.lookup(PDFName.of('St'));
        const prefix = text(value.lookup(PDFName.of('P')));
        ranges.push({ start: key.asNumber(), ...(style ? { style } : {}), ...(prefix !== null ? { prefix } : {}), ...(st instanceof PDFNumber ? { first: st.asNumber() } : {}) });
      }
      return;
    }
    const kids = node.lookupMaybe(PDFName.of('Kids'), PDFArray);
    for (let i = 0; kids && i < kids.size(); i += 1) walk(kids.lookupMaybe(i, PDFDict), depth + 1);
  };
  walk(root, 0);
  ranges.sort((a, b) => a.start - b.start);
  const count = doc.getPageCount();
  return Array.from({ length: count }, (_, i) => {
    const r = [...ranges].reverse().find((x) => x.start <= i);
    // before the first range (a tree without index 0, against Table 159's rule): the page's own number
    if (!r) return { style: 'D', number: i + 1 };
    return { ...(r.style ? { style: r.style, number: (r.first ?? 1) + (i - r.start) } : {}), ...(r.prefix ? { prefix: r.prefix } : {}) };
  });
}

/* ---------- a label in words ---------- */

const roman = (n: number): string => {
  const parts: [number, string][] = [
    [1000, 'M'],
    [900, 'CM'],
    [500, 'D'],
    [400, 'CD'],
    [100, 'C'],
    [90, 'XC'],
    [50, 'L'],
    [40, 'XL'],
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I'],
  ];
  let rest = n;
  let out = '';
  for (const [v, s] of parts) {
    while (rest >= v) {
      out += s;
      rest -= v;
    }
  }
  return out;
};

/** Table 159's letters: A to Z for the first 26, AA to ZZ for the next 26, and so on. */
const letters = (n: number): string => String.fromCharCode(65 + ((n - 1) % 26)).repeat(Math.floor((n - 1) / 26) + 1);

/** A page label as a reader shows it (Table 159). */
export function labelText(l: PageLabel): string {
  const n = l.number ?? 1;
  const numeric = !l.style ? '' : l.style === 'D' ? String(n) : l.style === 'R' ? roman(n) : l.style === 'r' ? roman(n).toLowerCase() : l.style === 'A' ? letters(n) : letters(n).toLowerCase();
  return `${l.prefix ?? ''}${numeric}`;
}

/* ---------- writing ---------- */

/**
 * Write `entries` as the outline of `doc` (Tables 152, 153), replacing any it had: every item open, each opening its
 * page as a whole (`[page /Fit]`, Table 151). An entry whose page `doc` does not have is left out with its children
 * lifted to its place. The number of items written.
 */
export function writeOutline(doc: PDFDocument, entries: readonly OutlineEntry[]): number {
  const context = doc.context;
  const pages = doc.getPages();
  const usable = (list: readonly OutlineEntry[]): OutlineEntry[] =>
    list.flatMap((e) => {
      const children = usable(e.children ?? []);
      return Number.isInteger(e.page) && e.page >= 1 && e.page <= pages.length ? [{ title: e.title, page: e.page, children }] : children;
    });
  const items = usable(entries);
  doc.catalog.delete(PDFName.of('Outlines'));
  if (items.length === 0) return 0;
  const rootRef = context.nextRef();
  let written = 0;
  /** Write one level under `parentRef`; its first and last refs and the count of all items in it (every item open). */
  const level = (list: readonly OutlineEntry[], parentRef: PDFRef): { first: PDFRef; last: PDFRef; count: number } => {
    const refs = list.map(() => context.nextRef());
    let count = 0;
    list.forEach((e, i) => {
      const ref = refs[i] as PDFRef;
      const page = pages[e.page - 1];
      const dict: Record<string, unknown> = {
        Title: PDFHexString.fromText(e.title),
        Parent: parentRef,
        Dest: [page?.ref, 'Fit'],
      };
      if (i > 0) dict.Prev = refs[i - 1];
      if (i < list.length - 1) dict.Next = refs[i + 1];
      const kids = e.children ?? [];
      if (kids.length > 0) {
        const below = level(kids, ref);
        dict.First = below.first;
        dict.Last = below.last;
        // Table 153: open, so the sum of the visible descendants
        dict.Count = below.count;
        count += below.count;
      }
      context.assign(ref, context.obj(dict as never));
      written += 1;
      count += 1;
    });
    return { first: refs[0] as PDFRef, last: refs[refs.length - 1] as PDFRef, count };
  };
  const top = level(items, rootRef);
  // Table 152: Count = the visible items at all levels (all are open)
  context.assign(rootRef, context.obj({ Type: 'Outlines', First: top.first, Last: top.last, Count: top.count }));
  doc.catalog.set(PDFName.of('Outlines'), rootRef);
  return written;
}

/**
 * One label per page made into ranges (Table 159): a page continues the range before it when it has the same style
 * and prefix and the next number; a page without style is a range of its own (its label is its prefix).
 */
export function labelRanges(labels: readonly PageLabel[]): PageLabelRange[] {
  const out: PageLabelRange[] = [];
  let prev: PageLabel | null = null;
  labels.forEach((l, i) => {
    const continues = prev !== null && l.style !== undefined && prev.style === l.style && (prev.prefix ?? '') === (l.prefix ?? '') && (l.number ?? 1) === (prev.number ?? 1) + 1;
    if (!continues) out.push({ start: i, ...(l.style ? { style: l.style, first: Math.max(1, Math.round(l.number ?? 1)) } : {}), ...(l.prefix ? { prefix: l.prefix } : {}) });
    prev = l;
  });
  return out;
}

/** Write `ranges` as the page labels of `doc` (Table 159 in a number tree with one root, Table 37), replacing any it had. */
export function writePageLabels(doc: PDFDocument, ranges: readonly PageLabelRange[]): void {
  doc.catalog.delete(PDFName.of('PageLabels'));
  const sorted = [...ranges].filter((r) => Number.isInteger(r.start) && r.start >= 0 && r.start < doc.getPageCount()).sort((a, b) => a.start - b.start);
  if (sorted.length === 0) return;
  // Table 159: the tree shall include a value for page index 0
  if ((sorted[0] as PageLabelRange).start !== 0) sorted.unshift({ start: 0, style: 'D' });
  const nums: unknown[] = [];
  for (const r of sorted) {
    const dict: Record<string, unknown> = { Type: 'PageLabel' };
    if (r.style) dict.S = r.style;
    if (r.prefix) dict.P = PDFHexString.fromText(r.prefix);
    if (r.style && r.first !== undefined && r.first !== 1) dict.St = Math.max(1, Math.round(r.first));
    nums.push(r.start, doc.context.obj(dict as never));
  }
  doc.catalog.set(PDFName.of('PageLabels'), doc.context.obj({ Nums: nums as never }));
}
