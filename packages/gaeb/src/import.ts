import { composeOz, type Position, type Title } from '@lv-studio/lv-model';
import { XMLParser } from 'fast-xml-parser';
import type { GaebPhase, GaebVersion } from './export.js';

/**
 * GAEB DA XML import (X81 and X83 without prices, X82 with prices).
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

/**
 * A `BoQCtgy` that holds an `Itemlist` of its own is a title. One that only
 * holds further categories is the lot bracketing them — counting that as a
 * title would invent an extra, empty title in every imported LV.
 */
function isTitleCategory(category: XmlNode): boolean {
  return asArray(category.BoQBody).some(
    (body) =>
      typeof body === 'object' && body !== null && asArray((body as XmlNode).Itemlist).length > 0,
  );
}

/** Depth-first walk collecting every `Item` together with the title it sits in. */
function collectItems(
  node: unknown,
  titleKey: string | null,
  titleName: string,
  out: { lotKey: string; titleKey: string; titleName: string; item: XmlNode }[],
  titles: Map<string, string>,
  lotKey: string | null = null,
): void {
  if (typeof node !== 'object' || node === null) return;
  const current = node as XmlNode;

  for (const body of asArray(current.BoQBody)) {
    collectItems(body, titleKey, titleName, out, titles, lotKey);
  }

  for (const list of asArray(current.Itemlist)) {
    if (typeof list !== 'object' || list === null) continue;
    for (const item of asArray((list as XmlNode).Item)) {
      if (typeof item !== 'object' || item === null) continue;
      out.push({
        lotKey: lotKey ?? '1',
        titleKey: titleKey ?? '01',
        titleName: titleName || 'Ohne Titel',
        item: item as XmlNode,
      });
    }
  }

  for (const category of asArray(current.BoQCtgy)) {
    if (typeof category !== 'object' || category === null) continue;
    const cat = category as XmlNode;
    const key = String(cat['@_RNoPart'] ?? '').trim();
    const name = firstText(cat, 'LblTx', 'Name');
    const isTitle = key !== '' && isTitleCategory(cat);
    if (isTitle && !titles.has(key)) titles.set(key, name || key);
    // The outermost category without items of its own is the lot (`export.ts` writes it so):
    // its number is the first part of every OZ below it.
    const lot = !isTitle && key !== '' && lotKey === null ? key : lotKey;
    collectItems(
      cat,
      isTitle ? key : titleKey,
      isTitle ? name || key : titleName,
      out,
      titles,
      lot,
    );
  }
}

export function importGaeb(xml: string, fileName: string): ImportedLv {
  let doc: XmlNode;
  try {
    doc = parser.parse(xml) as XmlNode;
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

  const collected: { lotKey: string; titleKey: string; titleName: string; item: XmlNode }[] = [];
  const titleMap = new Map<string, string>();
  collectItems(boq, null, '', collected, titleMap);

  if (collected.length === 0) {
    throw new GaebImportError('Die Datei enthält keine Positionen (<Item>).');
  }

  const warnings: string[] = [];
  const missingQuantity: string[] = [];
  const missingUnit: string[] = [];
  const seenKeys = new Map<string, number>();
  const positions: Position[] = collected.map(({ lotKey, titleKey, item }) => {
    const number = String(item['@_RNoPart'] ?? '').trim();
    const quantity = parseXmlNumber(firstText(item, 'Qty'));
    // A missing unit stays missing. „psch" here was an invented billing rule:
    // it turned an unknown measure into a lump sum nobody had decided on.
    const unit = firstText(item, 'QU');
    const unitPrice = phase === '82' ? parseXmlNumber(firstText(item, 'UP')) : null;
    const shortText = deepText(item, 'OutlineText', 'OutlTxt', 'LblTx');
    const longText = deepText(item, 'DetailTxt');
    const oz = composeOz({ lot: lotKey, title: titleKey, position: number || '0010' });

    // The OZ is kept as written — a duplicate is a finding about the file,
    // and renumbering it would hide exactly that. The *key* must be unique in
    // a project, so the second one gets a suffix.
    const seen = (seenKeys.get(oz) ?? 0) + 1;
    seenKeys.set(oz, seen);
    const key = seen === 1 ? `import:${oz}` : `import:${oz}#${seen}`;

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
      title: titleKey,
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

  const titles: Title[] = [...titleMap.entries()].map(([key, name]) => ({ key, name }));
  titles.sort((a, b) => a.key.localeCompare(b.key, 'de-DE'));

  return {
    projectName,
    phase,
    version,
    titles,
    positions,
    warnings,
    missingQuantity,
    missingUnit,
  };
}
