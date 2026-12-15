import {
  MAX_OUTLINE_DEPTH,
  type OutlineText,
  type Position,
  type Title,
  unevenOutline,
  unevenOutlineSentence,
} from '@lv-studio/lv-model';
import { XMLParser } from 'fast-xml-parser';
import type { GaebPhase, GaebVersion } from './export.js';

/**
 * GAEB DA XML import (X81 and X83 without prices, X82 with prices).
 *
 * The outline (GL.6) is read as the XSD builds it: every `BoQCtgy` is a Gliederungspunkt, nested to
 * four levels; its key is the path of `RNoPart`s, each part filled to its level's `BoQBkdn/Length`
 * where the level is numeric (`Num`). A `Lot` level is level 1 like any other (decision 0070). A
 * `Remark` beside `BoQCtgy` (`tgBoQBody`) becomes a text beside Gliederungspunkte at its place; a
 * `Remark` in an `Itemlist` becomes a Hinweistext (a position of kind `text`). A Hinweistext has
 * no OZ in the file (`tgRemark` has no `RNoPart`, Fachdokumentation 3.3 p. 33): it gets the number
 * an insert between its neighbours would get (the middle of the gap, after the last one the next
 * ten). A file with a fifth level is refused: LV-Studio has four.
 *
 * Reading is deliberately more forgiving than writing. Different AVA systems
 * nest the item texts differently (`OutlineText` directly, or wrapped in
 * `OutlTxt`/`TextOutlTxt`/`p`/`span`), so instead of assuming one shape this
 * collects every text leaf below the element. Anything that is not X81, X82 or
 * X83 is refused with a reason rather than half-imported. X81 is read like X83:
 * its schema would allow prices, but a Leistungsbeschreibung is read without.
 *
 * Imported positions are *manual* positions: they have no module, no source
 * rooms and no calculation path, so locking them would protect nothing.
 */

export class GaebImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GaebImportError';
  }
}

export interface ImportedLv {
  projectName: string;
  phase: GaebPhase;
  version: GaebVersion | string;
  titles: Title[];
  positions: Position[];
  /**
   * The texts beside Gliederungspunkte and at the start of the LV: every `Remark` that stands in a
   * `BoQBody` beside `BoQCtgy` (GL.6). A `Remark` in an `Itemlist` is a Hinweistext among `positions`.
   */
  outlineTexts: OutlineText[];
  warnings: string[];
  /**
   * Keys of the positions whose file had no readable quantity.
   *
   * `Position.source.quantity` is a number in the project format and cannot
   * be empty, so such a position carries 0 *as a placeholder of the data
   * model*, and this list — together with the position's `skipped` entry and
   * its formula — is what says that the 0 is not a quantity. Anyone turning
   * the import into a table, a check or an export asks here, never the 0.
   * See decision 0023 in `docs/ENTSCHEIDUNGEN.md`.
   */
  missingQuantity: string[];
  /** Keys of the positions whose file had no unit. Their `unit` is empty, not „psch". */
  missingUnit: string[];
}

/** The `skipped` entry of an imported position without a quantity. */
export const QUANTITY_MISSING_NOTE = 'Menge fehlt in der GAEB-Datei (nicht gesetzt — keine 0)';

type XmlNode = Record<string, unknown>;

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  // Keep everything as text and convert deliberately: OZ parts are zero-padded
  // strings that must not become numbers, and quantities go through
  // `parseXmlNumber` so a comma-written decimal is read correctly too.
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  // Namespace prefixes vary between systems; strip them so lookups are by local name.
  removeNSPrefix: true,
});

/** All text content below a node, in document order. */
function textOf(node: unknown): string {
  if (node == null) return '';
  if (typeof node === 'string') return node;
  if (typeof node === 'number' || typeof node === 'boolean') return String(node);
  if (Array.isArray(node)) return node.map(textOf).join('\n');
  const parts: string[] = [];
  for (const [key, child] of Object.entries(node as XmlNode)) {
    if (key.startsWith('@_')) continue;
    const text = textOf(child);
    if (text !== '') parts.push(text);
  }
  return parts.join('\n');
}

function asArray(value: unknown): unknown[] {
  if (value == null) return [];
  return Array.isArray(value) ? value : [value];
}

function firstText(node: XmlNode, ...names: string[]): string {
  for (const name of names) {
    if (name in node) {
      const text = textOf(node[name]).trim();
      if (text !== '') return text;
    }
  }
  return '';
}

/**
 * Find a named element anywhere below a node.
 *
 * Needed because the item texts sit at different depths depending on who wrote
 * the file: `Item > Description > CompleteText > OutlineText` with the text
 * directly inside, or wrapped further in `OutlTxt > TextOutlTxt > p > span`.
 * Searching by name instead of by path handles both without assuming either.
 */
function deepText(node: unknown, ...names: string[]): string {
  for (const name of names) {
    const found = deepFind(node, name);
    if (found !== undefined) {
      const text = textOf(found).trim();
      if (text !== '') return text;
    }
  }
  return '';
}

function deepFind(node: unknown, name: string): unknown {
  if (node == null || typeof node !== 'object') return undefined;
  if (Array.isArray(node)) {
    for (const entry of node) {
      const found = deepFind(entry, name);
      if (found !== undefined) return found;
    }
    return undefined;
  }
  const record = node as XmlNode;
  if (name in record) return record[name];
  for (const [key, child] of Object.entries(record)) {
    if (key.startsWith('@_')) continue;
    const found = deepFind(child, name);
    if (found !== undefined) return found;
  }
  return undefined;
}

/**
 * Parse a number out of GAEB XML.
 *
 * GAEB DA XML writes decimals with a dot (`412.500`), unlike every German
 * spreadsheet the importer otherwise deals with — running these through the
 * German parser would turn 412,5 m² into 412.500 m². Files written with a
 * comma are tolerated too, including the mixed `1.234,56` form.
 */
export function parseXmlNumber(text: string): number | null {
  const raw = text.trim();
  if (raw === '') return null;
  const hasComma = raw.includes(',');
  const hasDot = raw.includes('.');
  let normalized = raw;
  if (hasComma && hasDot) {
    // Mixed: the comma is the decimal separator, dots group the thousands.
    normalized = raw.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    normalized = raw.replace(',', '.');
  }
  const value = Number.parseFloat(normalized);
  return Number.isNaN(value) ? null : value;
}

function isReadable(phase: string | undefined): phase is GaebPhase {
  return phase === '81' || phase === '82' || phase === '83';
}

function detectPhase(xml: string, root: XmlNode, fileName: string): GaebPhase {
  const dp = firstText(root, 'DP');
  if (isReadable(dp)) return dp;
  const ns = /GAEB_DA_XML\/DA(8\d)/.exec(xml)?.[1];
  if (isReadable(ns)) return ns;
  const ext = /\.x(8\d)$/i.exec(fileName)?.[1];
  if (isReadable(ext)) return ext;
  const other = dp || ns || ext;
  throw new GaebImportError(
    other
      ? `Nur X81, X82 und X83 werden unterstützt (gefunden: X${other}).`
      : 'Die Austauschphase (DP) konnte nicht erkannt werden. Nur X81, X82 und X83 werden unterstützt.',
  );
}

/** A node of the order-keeping parse: `{ Name: [children…], ':@': attributes }`. */
type Ordered = Record<string, unknown>;

/**
 * The same file read once more with its order kept: `tgBoQBody` and `tgItemlist` are choices „in any
 * order“, so where a `Remark` stands among `BoQCtgy` or `Item` is only in the order of the elements,
 * which the parse above groups by name.
 */
const orderedParser = new XMLParser({
  preserveOrder: true,
  ignoreAttributes: true,
  parseTagValue: false,
  trimValues: true,
  removeNSPrefix: true,
});

function nameOf(entry: unknown): string | null {
  if (typeof entry !== 'object' || entry === null) return null;
  const name = Object.keys(entry).find((k) => k !== ':@');
  return name === undefined || name === '#text' || name.startsWith('?') ? null : name;
}

/** The children of the first element `name` among `entries` (the order-keeping parse). */
function orderedChild(entries: readonly unknown[], name: string): unknown[] {
  const found = entries.find((e) => nameOf(e) === name) as Ordered | undefined;
  return (found?.[name] as unknown[] | undefined) ?? [];
}

/**
 * The children of a node in document order: each the element as the first parse has it (`node`),
 * with its own children in order (`ordered`).
 */
function inOrder(node: XmlNode, ordered: readonly unknown[]): { name: string; node: XmlNode; ordered: unknown[] }[] {
  const seen = new Map<string, number>();
  const out: { name: string; node: XmlNode; ordered: unknown[] }[] = [];
  for (const entry of ordered) {
    const name = nameOf(entry);
    if (name === null) continue;
    const at = seen.get(name) ?? 0;
    seen.set(name, at + 1);
    const element = asArray(node[name])[at];
    out.push({
      name,
      node: typeof element === 'object' && element !== null ? (element as XmlNode) : {},
      ordered: ((entry as Ordered)[name] as unknown[] | undefined) ?? [],
    });
  }
  return out;
}

/** One level of the file's `BoQBkdn`: its length and whether its parts are numbers (`Num`). */
interface Level {
  length: number;
  numeric: boolean;
}

/** The `BoQBkdn` of the file: the levels before `Item` (a `Lot` is the first of them), then the item. */
function breakdownOf(boqInfo: XmlNode): { levels: Level[]; item: Level } {
  const levels: Level[] = [];
  let item: Level = { length: 4, numeric: true };
  for (const raw of asArray(boqInfo.BoQBkdn)) {
    if (typeof raw !== 'object' || raw === null) continue;
    const b = raw as XmlNode;
    const type = firstText(b, 'Type');
    const length = Number.parseInt(firstText(b, 'Length'), 10);
    const level = { length: Number.isFinite(length) && length > 0 ? length : 2, numeric: firstText(b, 'Num') !== 'No' };
    if (type === 'Item') item = level;
    else if (type === 'Lot' || type === 'BoQLevel') levels.push(level);
  }
  return { levels, item };
}

/**
 * A part of the OZ filled to its level's length when the level counts in numbers (`Num`: leading
 * zeros are not relevant there, so the file may leave them out). A level the file does not describe
 * keeps its part as written (`fallback` 0), the position number its four places as before.
 */
function filled(part: string, level: Level | undefined, fallback: number): string {
  if (level && !level.numeric) return part;
  return part.padStart(level?.length ?? fallback, '0');
}

/**
 * The words of a `Remark`: its Kurztext, then its Langtext on the next line (as GL.5 types a text).
 * The Langtext keeps an empty first paragraph (`<p/>`): a text whose second paragraph follows an
 * empty line comes back with it.
 */
function remarkText(remark: XmlNode): { shortText: string; longText: string; text: string } {
  const shortText = deepText(remark, 'OutlineText', 'OutlTxt');
  const detail = deepFind(remark, 'DetailTxt');
  const longText = detail === undefined ? '' : textOf(detail).replace(/\s+$/, '');
  return { shortText, longText, text: longText === '' ? shortText : `${shortText}\n${longText}` };
}

type Entry = { kind: 'item'; heading: string; item: XmlNode } | { kind: 'hint'; heading: string; remark: XmlNode };

/** The heading of the items that stand in the LV's own `Itemlist`, without any category. */
const LOOSE_HEADING = '01';

export function importGaeb(xml: string, fileName: string): ImportedLv {
  let doc: XmlNode;
  let orderedDoc: unknown[];
  try {
    doc = parser.parse(xml) as XmlNode;
    orderedDoc = orderedParser.parse(xml) as unknown[];
  } catch (error) {
    throw new GaebImportError(
      `Keine gültige GAEB-XML-Datei: ${error instanceof Error ? error.message : 'unbekannter Fehler'}`,
    );
  }

  const root = (doc.GAEB ?? doc) as XmlNode;
  if (typeof root !== 'object' || root === null) {
    throw new GaebImportError('Keine gültige GAEB-XML-Datei: Wurzelelement <GAEB> fehlt.');
  }

  const award = (asArray(root.Award)[0] ?? root) as XmlNode;
  const phase = detectPhase(xml, award, fileName);
  const info = (asArray(root.GAEBInfo)[0] ?? {}) as XmlNode;
  const version = firstText(info, 'Version') || '3.3';

  const projectInfo = (asArray(root.PrjInfo)[0] ?? {}) as XmlNode;
  const boq = (asArray(award.BoQ)[0] ?? {}) as XmlNode;
  const boqInfo = (asArray(boq.BoQInfo)[0] ?? {}) as XmlNode;
  const projectName =
    firstText(projectInfo, 'NamePrj', 'LblPrj') ||
    // `LblBoQ` is the label (≤ 60), `Name` the short name (≤ 20) — the label first.
    firstText(boqInfo, 'LblBoQ', 'Name') ||
    fileName.replace(/\.[^.]+$/, '');

  // The same path in the order-keeping parse: GAEB › Award › BoQ.
  const orderedRoot = doc.GAEB ? orderedChild(orderedDoc, 'GAEB') : orderedDoc;
  const orderedAward = root.Award ? orderedChild(orderedRoot, 'Award') : orderedRoot;
  const orderedBoq = orderedChild(orderedAward, 'BoQ');

  const breakdown = breakdownOf(boqInfo);
  const titleList: Title[] = [];
  const outlineTexts: OutlineText[] = [];
  const entries: Entry[] = [];

  const readItemlist = (list: XmlNode, ordered: readonly unknown[], heading: string) => {
    for (const child of inOrder(list, ordered)) {
      if (child.name === 'Item') entries.push({ kind: 'item', heading, item: child.node });
      else if (child.name === 'Remark') entries.push({ kind: 'hint', heading, remark: child.node });
    }
  };
  const readBody = (body: XmlNode, ordered: readonly unknown[], parent: string | null, depth: number) => {
    let slot = 0;
    for (const child of inOrder(body, ordered)) {
      if (child.name === 'Itemlist') {
        if (parent === null && !titleList.some((t) => t.key === LOOSE_HEADING)) titleList.push({ key: LOOSE_HEADING, name: 'Ohne Titel' });
        readItemlist(child.node, child.ordered, parent ?? LOOSE_HEADING);
      } else if (child.name === 'Remark') {
        const { text } = remarkText(child.node);
        outlineTexts.push({ id: `t${outlineTexts.length + 1}`, ...(parent === null ? {} : { parent }), slot, text });
      } else if (child.name === 'BoQCtgy') {
        const level = depth + 1;
        if (level > MAX_OUTLINE_DEPTH) {
          throw new GaebImportError(
            `Die Datei ist in mehr als ${MAX_OUTLINE_DEPTH} Ebenen gegliedert; LV-Studio liest höchstens ${MAX_OUTLINE_DEPTH} Gliederungsebenen.`,
          );
        }
        const part = filled(String(child.node['@_RNoPart'] ?? '').trim(), breakdown.levels[depth], 0);
        const key = parent === null ? part : `${parent}.${part}`;
        const name = firstText(child.node, 'LblTx', 'Name');
        titleList.push({ key, name: name || key });
        slot += 1;
        const inner = asArray(child.node.BoQBody)[0];
        if (typeof inner === 'object' && inner !== null) readBody(inner as XmlNode, orderedChild(child.ordered, 'BoQBody'), key, level);
      }
    }
  };
  const boqBody = asArray(boq.BoQBody)[0];
  if (typeof boqBody === 'object' && boqBody !== null) readBody(boqBody as XmlNode, orderedChild(orderedBoq, 'BoQBody'), null, 0);

  if (!entries.some((e) => e.kind === 'item')) {
    throw new GaebImportError('Die Datei enthält keine Positionen (<Item>).');
  }

  const warnings: string[] = [];
  const missingQuantity: string[] = [];
  const missingUnit: string[] = [];
  const seenKeys = new Map<string, number>();
  const keyFor = (oz: string) => {
    // The OZ is kept as written — a duplicate is a finding about the file,
    // and renumbering it would hide exactly that. The *key* must be unique in
    // a project, so the second one gets a suffix.
    const seen = (seenKeys.get(oz) ?? 0) + 1;
    seenKeys.set(oz, seen);
    return seen === 1 ? `import:${oz}` : `import:${oz}#${seen}`;
  };
  const numberOf = (item: XmlNode) => filled(String(item['@_RNoPart'] ?? '').trim() || '10', breakdown.item, 4);
  const hintNumbers = hintNumbering(entries, numberOf, breakdown.item, warnings);

  const positions: Position[] = entries.map((entry, index) => {
    const heading = entry.heading;
    if (entry.kind === 'hint') {
      const { shortText, longText } = remarkText(entry.remark);
      const oz = `${heading}.${hintNumbers.get(index) as string}`;
      return {
        key: keyFor(oz),
        oz,
        title: heading,
        unit: '',
        source: { shortText, longText, quantity: 0 },
        unitPrice: null,
        contributions: [],
        skipped: [],
        formula: '',
        overrides: {},
        unlocked: {},
        conflicts: {},
        changes: {},
        flags: {},
        manual: true,
        kind: 'text',
      };
    }
    const item = entry.item;
    const quantity = parseXmlNumber(firstText(item, 'Qty'));
    // A missing unit stays missing. „psch" here was an invented billing rule:
    // it turned an unknown measure into a lump sum nobody had decided on.
    const unit = firstText(item, 'QU');
    const unitPrice = phase === '82' ? parseXmlNumber(firstText(item, 'UP')) : null;
    const shortText = deepText(item, 'OutlineText', 'OutlTxt', 'LblTx');
    const longText = deepText(item, 'DetailTxt');
    const oz = `${heading}.${numberOf(item)}`;
    const key = keyFor(oz);

    if (quantity == null) {
      missingQuantity.push(key);
      // The prefix „<OZ>: Menge fehlt" is read by `packages/wandler`.
      warnings.push(
        `${oz}: Menge fehlt oder ist unlesbar. Bitte eintragen.`,
      );
    }
    if (unit === '') {
      missingUnit.push(key);
      warnings.push(`${oz}: Einheit fehlt — nicht gesetzt.`);
    }
    if (shortText === '') {
      warnings.push(`${oz}: kein Kurztext gefunden.`);
    }

    return {
      key,
      oz,
      title: heading,
      unit,
      // The project format has no empty quantity: 0 is the data model's
      // placeholder, and `skipped`, `formula` and `missingQuantity` say so.
      source: { shortText, longText, quantity: quantity ?? 0 },
      unitPrice,
      contributions: [],
      skipped: quantity == null ? [QUANTITY_MISSING_NOTE] : [],
      formula: quantity == null ? 'Menge fehlt in der Datei; vom Planer einzutragen' : '',
      overrides: {},
      unlocked: {},
      conflicts: {},
      changes: {},
      flags: {},
      manual: true,
      // The model's own mark for „fehlt“, so every writer and sum sees it, not only `missingQuantity`:
      // an imported position written out again went as `<Qty>0.000</Qty>` before.
      ...(quantity == null ? { quantityMissing: true } : {}),
    };
  });

  // A category is a Gliederungspunkt of the LV when a position or a text stands in it or below it:
  // an empty `LV-Bereich` of a foreign file is not taken in.
  const below = (key: string, inner: string | undefined) => inner !== undefined && (inner === key || inner.startsWith(`${key}.`));
  const titles = titleList.filter(
    (t) => positions.some((p) => below(t.key, p.title)) || outlineTexts.some((x) => below(t.key, x.parent)),
  );
  const kept = new Set(titles.map((t) => t.key));
  // A text's slot counts the Gliederungspunkte before it that are taken in.
  const texts = outlineTexts
    .filter((x) => x.parent === undefined || kept.has(x.parent))
    .map((x) => {
      const before = titleList.filter((t) => (t.key.includes('.') ? t.key.slice(0, t.key.lastIndexOf('.')) : undefined) === x.parent);
      return { ...x, slot: before.slice(0, x.slot).filter((t) => kept.has(t.key)).length };
    });

  // Positions on different levels (NE1b.3): said in the app's one sentence; the file is read as it stands.
  const uneven = unevenOutline({ titles, positions });
  if (uneven) warnings.push(unevenOutlineSentence(uneven));

  return {
    projectName,
    phase,
    version,
    titles,
    positions,
    outlineTexts: texts,
    warnings,
    missingQuantity,
    missingUnit,
  };
}

/**
 * The position numbers of the Hinweistexte (entries of kind `hint`, by index), which the file does not
 * carry: as an insert between the items before and after would number them (`fitIn` in core), in the
 * middle of the gap, after the last item the next tens. Without a gap a Hinweistext takes the number
 * of the item before it and the import says so.
 */
function hintNumbering(
  entries: readonly Entry[],
  numberOf: (item: XmlNode) => string,
  level: Level,
  warnings: string[],
): Map<number, string> {
  const out = new Map<number, string>();
  const step = 10;
  const width = level.length;
  let i = 0;
  while (i < entries.length) {
    const entry = entries[i] as Entry;
    if (entry.kind !== 'hint') {
      i += 1;
      continue;
    }
    const heading = entry.heading;
    const run: number[] = [];
    while (i < entries.length && (entries[i] as Entry).kind === 'hint' && (entries[i] as Entry).heading === heading) {
      run.push(i);
      i += 1;
    }
    const previous = [...entries.slice(0, run[0])].reverse().find((e) => e.heading === heading && e.kind === 'item');
    const next = entries[i]?.heading === heading && entries[i]?.kind === 'item' ? (entries[i] as Entry) : undefined;
    const prevText = previous?.kind === 'item' ? numberOf(previous.item) : '';
    const before = prevText === '' ? 0 : Number(prevText);
    const until = next?.kind === 'item' ? Number(numberOf(next.item)) : null;
    const fits = Number.isFinite(before) && (until === null || (Number.isFinite(until) && until - before - 1 >= run.length));
    run.forEach((at, k) => {
      if (!fits) {
        out.set(at, prevText || '0'.padStart(width, '0'));
        return;
      }
      const n = until === null ? Math.floor(before / step) * step + step * (k + 1) : before + Math.floor(((until - before) * (k + 1)) / (run.length + 1));
      out.set(at, level.numeric ? String(n).padStart(width, '0') : String(n));
    });
    if (!fits) {
      warnings.push(`${heading}: zwischen den Positionen ist keine Nummer frei für ${run.length === 1 ? 'einen Text' : `${run.length} Texte`}; ${run.length === 1 ? 'er trägt' : 'sie tragen'} die OZ der Position davor.`);
    }
  }
  return out;
}
