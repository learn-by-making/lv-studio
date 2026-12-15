import {
  exportGaeb,
  type GaebPhase,
  type GaebVersion,
  gaebFileName,
  importGaeb,
} from '@lv-studio/gaeb';
import {
  hasQuantityAndPrice,
  isAmbiguousDe,
  longTextOf,
  quantityMissing,
  type Position,
  parseDe,
  compareDotted,
  DEFAULT_OZ_MASK,
  MAX_OUTLINE_DEPTH,
  type OzMask,
  positionKindWord,
  quantityOf,
  shortTextOf,
  type Title,
  totalOf,
  referenceLines,
} from '@lv-studio/lv-model';
import { plainNumber } from './number-text.js';
import { columnKey } from './table.js';
import {
  errorText,
  type Message,
  type Column,
  type ConvertedTable,
  type ConverterResult,
  type CellValue,
} from './types.js';
import { markerRow, CONVERTER_TEMPLATE_VERSION } from './template.js';

/**
 * GAEB ⇄ Tabelle.
 *
 * Both directions call the existing reader and exporter in `packages/gaeb`
 * and change nothing about them. The exporter is **unvalidated** (see
 * `docs/open-questions-gaeb.md`); every file written here says so in its
 * report.
 */

/** The template art for LV tables. */
export const LV_TEMPLATE_KIND = 'lv';

/** The columns of an LV table, in order. Keys equal `spaltenKey(label)`. */
export const LV_COLUMNS: readonly Column[] = [
  { key: 'oz', label: 'OZ' },
  { key: 'titelpfad', label: 'Titelpfad' },
  { key: 'kurztext', label: 'Kurztext' },
  { key: 'langtext', label: 'Langtext' },
  { key: 'menge', label: 'Menge' },
  { key: 'einheit', label: 'Einheit' },
  { key: 'ep', label: 'EP', einheit: '€' },
  { key: 'gp', label: 'GP', einheit: '€' },
];

const TEMPLATE_HINTS = [
  'OZ mit ein bis vier Gliederungsebenen und der Position (02.0010, 1.02.0010 bis 1.01.02.03.0010), in allen Zeilen gleich tief. Zeilen ohne OZ, Kurztext, Menge oder Einheit werden nicht übernommen und gemeldet.',
  'Menge und EP als Zahl; ein leerer EP bleibt ohne Preis. GP wird beim Einlesen nicht übernommen, er ergibt sich aus Menge × EP.',
];

/** An empty LV table with our marker, to fill in and read back with `tabelleZuGaeb`. */
export function lvTemplate(name = 'LV-Vorlage'): ConvertedTable {
  return {
    name,
    spalten: LV_COLUMNS.map((s) => ({ ...s })),
    zeilen: [],
    hinweise: [...TEMPLATE_HINTS],
    vorlage: {
      version: CONVERTER_TEMPLATE_VERSION,
      art: LV_TEMPLATE_KIND,
      zeile: markerRow(LV_TEMPLATE_KIND, name),
    },
  };
}

/* ------------------------------------------------------------------ *
 * GAEB → Tabelle
 * ------------------------------------------------------------------ */

export interface GaebTable {
  tabelle: ConvertedTable;
  projektName: string;
  phase: GaebPhase;
}

/**
 * A GAEB file → LV table. Reads what `importGaeb` reads (X81, X82, X83); other
 * phases are refused with the reader's reason.
 */
export function gaebToTable(xml: string, fileName: string): ConverterResult<GaebTable> {
  let lv: ReturnType<typeof importGaeb>;
  try {
    lv = importGaeb(xml, fileName);
  } catch (error) {
    return { ok: false, fehler: errorText(error), bericht: [] };
  }

  const report: Message[] = [];
  // The reader writes 0 where a quantity is missing and says so in a
  // warning; here the cell stays empty instead.
  const withoutQuantity = new Set<string>();
  for (const warning of lv.warnings) {
    const m = /^(\S+): Menge fehlt/.exec(warning);
    if (m) withoutQuantity.add(m[1] as string);
    report.push({ art: 'unklar', text: warning });
  }

  // The reader leaves a missing <QU> empty and names the items.
  if (lv.missingUnit.length > 0) {
    report.push({
      art: 'unklar',
      text: `${lv.missingUnit.length} Position(en) ohne Einheit in der Datei (${lv.missingUnit.join(', ')}); die Zelle bleibt leer. Bitte die Einheiten prüfen.`,
    });
  }

  const titles = new Map(lv.titles.map((t) => [t.key, t.name]));
  const lines: Record<string, CellValue>[] = lv.positions.map((position) => ({
    oz: position.oz,
    titelpfad: titles.get(position.title) ?? null,
    kurztext: position.source.shortText || null,
    langtext: position.source.longText || null,
    menge: withoutQuantity.has(position.oz) ? null : position.source.quantity,
    einheit: position.unit || null,
    ep: position.unitPrice,
    gp: withoutQuantity.has(position.oz) ? null : totalOf(position),
  }));

  report.push(
    {
      art: 'info',
      text: `${lines.length} Positionen aus ${fileName} (X${lv.phase}, GAEB ${lv.version}).`,
    },
    {
      art: 'info',
      text: 'Der GAEB-Leser liest bis zu vier Gliederungsebenen (ein Los ist Ebene 1); die OZ hat so viele Teile, wie die Datei Ebenen hat. Der Titelpfad nennt den Gliederungspunkt, in dem die Position steht. Positionsarten (Bedarfs-, Wahlposition) liest er nicht; die Spalte fehlt deshalb.',
    },
  );

  const table = lvTemplate(lv.projectName || fileName);
  table.zeilen = lines;
  table.hinweise = [`Aus ${fileName} (X${lv.phase})`, ...TEMPLATE_HINTS];
  return {
    ok: true,
    ergebnis: { tabelle: table, projektName: lv.projectName, phase: lv.phase },
    bericht: report,
  };
}

/* ------------------------------------------------------------------ *
 * Tabelle → GAEB
 * ------------------------------------------------------------------ */

type LvField = 'oz' | 'titel' | 'kurztext' | 'langtext' | 'menge' | 'einheit' | 'ep' | 'gp';

/**
 * Accepted headings per field, compared after `spaltenKey()` normalisation.
 * Exact matches only: a heading that merely contains „Text" is not taken for
 * the long text.
 */
export const LV_SYNONYMS: Record<LvField, readonly string[]> = {
  oz: ['oz', 'ordnungszahl', 'pos', 'pos_nr', 'posnr', 'position', 'positionsnummer', 'nr'],
  titel: ['titelpfad', 'titel', 'titelbezeichnung', 'abschnitt'],
  kurztext: ['kurztext', 'kurzbezeichnung', 'bezeichnung', 'leistung', 'short_text'],
  langtext: ['langtext', 'beschreibung', 'leistungsbeschreibung', 'text', 'long_text'],
  menge: ['menge', 'anzahl', 'vordersatz', 'qty', 'quantity'],
  einheit: ['einheit', 'me', 'eh', 'mengeneinheit', 'qu', 'unit'],
  ep: ['ep', 'einheitspreis', 'up', 'unit_price', 'preis'],
  gp: ['gp', 'gesamtpreis', 'gesamtbetrag', 'betrag', 'total'],
};

const FIELD_OF_KEY: Record<string, LvField> = {
  oz: 'oz',
  titelpfad: 'titel',
  kurztext: 'kurztext',
  langtext: 'langtext',
  menge: 'menge',
  einheit: 'einheit',
  ep: 'ep',
  gp: 'gp',
};

/** Which column is which field, and what is left over. */
export function assignLvColumns(table: ConvertedTable): {
  zuordnung: Partial<Record<LvField, string>>;
  bericht: Message[];
} {
  const assignment: Partial<Record<LvField, string>> = {};
  const report: Message[] = [];
  const fromTemplate = table.vorlage?.art === LV_TEMPLATE_KIND;

  for (const column of table.spalten) {
    let field: LvField | undefined;
    if (fromTemplate) field = FIELD_OF_KEY[column.key];
    else {
      const standard = columnKey(column.label);
      field = (Object.keys(LV_SYNONYMS) as LvField[]).find((f) => LV_SYNONYMS[f].includes(standard));
    }
    if (!field) {
      report.push({
        art: 'verworfen',
        text: `Spalte „${column.label}“ gehört zu keinem LV-Feld und wird nicht übernommen.`,
        spalte: column.label,
      });
      continue;
    }
    if (assignment[field] !== undefined) {
      report.push({
        art: 'unklar',
        text: `Spalte „${column.label}“ wäre ebenfalls ${field}; übernommen wird die erste, diese nicht.`,
        spalte: column.label,
      });
      continue;
    }
    assignment[field] = column.key;
  }
  if (fromTemplate) {
    report.push({ art: 'info', text: 'LV-Vorlage erkannt: Spalten nach Schlüssel zugeordnet.' });
  }
  return { zuordnung: assignment, bericht: report };
}

export interface TableToGaebOptions {
  projektName?: string;
  /** Default: X82 when any row has an EP, X83 otherwise. X81 only when asked for. */
  phase?: GaebPhase;
  version?: GaebVersion;
  /**
   * Lot put before an OZ of only Titel.Position, when the planner names one. Without it such an OZ
   * stays as it is written (gbn/23, KA4.2: an OZ without a lot is not completed with one).
   */
  los?: string;
  /** Name of the level-1 Gliederungspunkte when the OZ has more than one level; default the table name. */
  losBezeichnung?: string;
}

export interface GaebFile {
  xml: string;
  dateiname: string;
  phase: GaebPhase;
  positionen: Position[];
  titel: Title[];
}

function text(value: CellValue | undefined): string {
  if (value == null) return '';
  return typeof value === 'number' ? String(value) : value.trim();
}

function number(value: CellValue | undefined): {
  wert: number | null;
  mehrdeutig: boolean;
  roh: string;
} {
  if (value == null || value === '') return { wert: null, mehrdeutig: false, roh: '' };
  if (typeof value === 'number') return { wert: value, mehrdeutig: false, roh: String(value) };
  return { wert: parseDe(value), mehrdeutig: isAmbiguousDe(value), roh: value };
}

/** The mask of an LV the Wandler made: the levels and digits of its first OZ (they all have the same depth). */
function maskOfLv(positions: readonly Position[]): OzMask {
  const first = positions[0]?.oz.split('.') ?? [];
  if (first.length < 2) return DEFAULT_OZ_MASK;
  return { headings: first.slice(0, -1).map((x) => x.length), position: (first.at(-1) as string).length, step: DEFAULT_OZ_MASK.step };
}

/**
 * A table → lv-model positions → GAEB X83 (X81, or X82 with prices) through the
 * existing exporter. Rows that lack what a position needs are reported and
 * left out; nothing is invented.
 */
export function tableToGaeb(
  table: ConvertedTable,
  options: TableToGaebOptions = {},
): ConverterResult<GaebFile> {
  const lv = tableToLv(table, {
    ...(options.los === undefined ? {} : { los: options.los }),
    ...(options.losBezeichnung === undefined ? {} : { losBezeichnung: options.losBezeichnung }),
  });
  if (!lv.ok) return lv;
  const { positionen: positions, titel: title } = lv.ergebnis;
  const report = lv.bericht;
  for (const t of title) {
    if (t.name === '') {
      report.push({
        art: 'unklar',
        text: `Gliederungspunkt ${t.key} hat keine Bezeichnung; im GAEB bleibt sie leer.`,
      });
    }
  }

  const withPrice = positions.some((p) => p.unitPrice !== null);
  const phase: GaebPhase = options.phase ?? (withPrice ? '82' : '83');
  if (phase !== '82' && withPrice) {
    report.push({
      art: 'verworfen',
      text: `X${phase} trägt keine Preise; die EP der Tabelle stehen nicht in der Datei.`,
    });
  }
  const projectName = options.projektName ?? table.name;
  const result = exportGaeb(positions, title, {
    projectName: projectName,
    phase,
    version: options.version ?? '3.3',
    mask: maskOfLv(positions),
    programSystem: 'LV-Studio wandler',
  });
  for (const warning of result.warnings) report.push({ art: 'unklar', text: warning });
  report.push({
    art: 'info',
    text: `${result.positionCount} Positionen als X${phase} geschrieben. Der GAEB-Export ist gegen das Schema (XSD 3.3 und 3.2) geprüft und in einem AVA-Programm ohne Fehler eingelesen; andere AVA-Programme sind nicht geprüft.`,
  });

  return {
    ok: true,
    ergebnis: {
      xml: result.xml,
      dateiname: gaebFileName(projectName, phase),
      phase,
      positionen: positions,
      titel: title,
    },
    bericht: report,
  };
}

export interface LvFromTable {
  positionen: Position[];
  titel: Title[];
}

/**
 * A table → lv-model positions and titles, the part of `tabelleZuGaeb` that
 * every LV target shares (GAEB, the project JSON, the Word LV). Rows that lack
 * what a position needs are reported and left out; nothing is invented.
 */
export function tableToLv(
  table: ConvertedTable,
  options: {
    los?: string;
    /** Name of the level-1 Gliederungspunkte when the OZ has more than one level; default the table name. */
    losBezeichnung?: string;
    /**
     * Keep a row without quantity as a position whose quantity is missing
     * (`mengeFehlt`, printed „fehlt" — never 0). For targets that can say
     * so (PDF, Word, text, project); GAEB cannot, so it leaves such rows out.
     */
    mengeFehltErlaubt?: boolean;
    /**
     * With `mengeFehltErlaubt`: keep a row that has neither quantity nor unit as such a position,
     * its unit empty. A printed LV's position without quantity has no unit either (the PDF reader
     * takes a unit only with its quantity); without this it would be left out. Opt-in, for
     * „LV aus PDF lesen“; every other target keeps the rule „no unit, no position“.
     */
    einheitFehltBeiFehlenderMenge?: boolean;
  } = {},
): ConverterResult<LvFromTable> {
  const { zuordnung: assignment, bericht: report } = assignLvColumns(table);
  const missingOnes = (['oz', 'kurztext', 'menge', 'einheit'] as const).filter(
    (f) => assignment[f] === undefined,
  );
  if (missingOnes.length > 0) {
    return {
      ok: false,
      fehler: `Spalte(n) nicht gefunden: ${missingOnes.join(', ')}. Erkannt werden u. a. ${missingOnes
        .map((f) => `„${LV_SYNONYMS[f][0]}“`)
        .join(', ')}.`,
      bericht: report,
    };
  }
  if (assignment.gp !== undefined) {
    report.push({
      art: 'info',
      text: 'GP wird nicht übernommen; er ergibt sich aus Menge × EP.',
    });
  }

  const lot = options.los;
  const positions: Position[] = [];
  // The first OZ decides the depth of all: one to four levels and the position (2 to 5 parts).
  let partsForAll: number | null = null;
  const titleNames = new Map<string, string>();
  const titleOrder: string[] = [];
  // „2" and „02" are one Gliederungspunkt; the first spelling is kept for all, per level and parent.
  const keyText = new Map<string, string>();
  const assigned = new Set<string>();
  let lotCompleted = 0;

  const valueText = (row: Record<string, CellValue>, field: LvField) => {
    const key = assignment[field];
    return key === undefined ? undefined : row[key];
  };

  const readRow = (row: Record<string, CellValue>, index: number): boolean => {
    const nr = table.zeilennummern?.[index] ?? index + 1;
    let ozForReport = '';
    const excluded = (reason: string): false => {
      report.push({
        art: 'verworfen',
        text: `Zeile ${nr}: ${reason}`,
        zeile: nr,
        ...(ozForReport ? { oz: ozForReport } : {}),
      });
      return false;
    };

    const ozText = text(valueText(row, 'oz'));
    ozForReport = ozText;
    const shortText = text(valueText(row, 'kurztext'));
    if (ozText === '' && shortText === '' && text(valueText(row, 'langtext')) === '') {
      // A title or blank line in the sheet: say so, but it is not a position.
      const title = text(valueText(row, 'titel'));
      if (title !== '') excluded(`nur Titel „${title}“, keine Position.`);
      else excluded('ohne OZ und ohne Text, nicht übernommen.');
      return false;
    }
    if (ozText === '') return excluded(`ohne OZ („${shortText || '…'}“), nicht übernommen.`);
    if (shortText === '') return excluded(`OZ ${ozText} ohne Kurztext, nicht übernommen.`);

    let oz = ozText;
    // A lot put before an OZ of only Titel.Position, when the planner names one (`los`).
    const withoutLot = /^\d+\.\d+$/.test(oz);
    if (withoutLot && lot !== undefined) oz = `${lot}.${oz}`;
    const parts = oz.split('.');
    if (parts.length < 2 || parts.length > MAX_OUTLINE_DEPTH + 1 || parts.some((x) => !/^\d+$/.test(x))) {
      return excluded(`OZ „${ozText}“ nicht lesbar: ein bis ${MAX_OUTLINE_DEPTH} Gliederungsebenen und die Position, nur Ziffern.`);
    }
    if (partsForAll === null) partsForAll = parts.length;
    if (parts.length !== partsForAll) {
      return excluded(
        `OZ ${oz} hat ${parts.length - 1} Gliederungsebene(n), die erste OZ ${partsForAll - 1}; ein LV hat eine Gliederung, nicht übernommen.`,
      );
    }
    const identifier = parts.map(Number).join('.');
    if (assigned.has(identifier)) return excluded(`OZ ${oz} doppelt, nicht übernommen.`);

    const quantity = number(valueText(row, 'menge'));
    const isMissing = quantity.wert === null && quantity.roh === '' && options.mengeFehltErlaubt === true;
    if (isMissing) {
      report.push({
        art: 'unklar',
        text: `Zeile ${nr}: OZ ${oz} ohne Menge${
          text(valueText(row, 'einheit')) === '' && options.einheitFehltBeiFehlenderMenge === true ? ' und ohne Einheit' : ''
        } — als „Menge fehlt“ übernommen.`,
        zeile: nr,
        oz: ozText,
      });
    } else if (quantity.wert === null) {
      return excluded(
        quantity.roh === ''
          ? `OZ ${oz} ohne Menge, nicht übernommen.`
          : `OZ ${oz}: Menge „${quantity.roh}“ ist keine Zahl, nicht übernommen.`,
      );
    }
    if (quantity.mehrdeutig) {
      report.push({
        art: 'unklar',
        text: `Zeile ${nr}: Menge „${quantity.roh}“ als ${plainNumber(quantity.wert)} gelesen (deutscher Tausenderpunkt).`,
        zeile: nr,
        oz: ozText,
      });
    }
    const unit = text(valueText(row, 'einheit'));
    if (unit === '' && !(isMissing && options.einheitFehltBeiFehlenderMenge === true)) {
      return excluded(`OZ ${oz} ohne Einheit, nicht übernommen.`);
    }

    const ep = number(valueText(row, 'ep'));
    if (ep.wert === null && ep.roh !== '') {
      report.push({
        art: 'unklar',
        text: `Zeile ${nr}: EP „${ep.roh}“ ist keine Zahl; die Position bleibt ohne Preis.`,
        zeile: nr,
        oz: ozText,
      });
    }

    // The key of the Gliederungspunkt is its whole path (gbn/23), each part spelled as first written.
    let titleKey = '';
    for (const part of parts.slice(0, -1)) {
      const id = `${titleKey}|${Number(part)}`;
      const spelled = keyText.get(id) ?? part;
      keyText.set(id, spelled);
      titleKey = titleKey === '' ? spelled : `${titleKey}.${spelled}`;
    }
    const titleName = text(valueText(row, 'titel'));
    const known = titleNames.get(titleKey);
    if (known === undefined) {
      titleNames.set(titleKey, titleName);
      titleOrder.push(titleKey);
    } else if (titleName !== '' && known === '') {
      titleNames.set(titleKey, titleName);
    } else if (titleName !== '' && titleName !== known) {
      report.push({
        art: 'unklar',
        text: `Zeile ${nr}: Gliederungspunkt ${titleKey} heißt hier „${titleName}“, vorher „${known}“; übernommen wird „${known}“.`,
        zeile: nr,
        oz: ozText,
      });
    }

    assigned.add(identifier);
    positions.push({
      key: `wandler:${table.name}:${nr}`,
      oz,
      title: titleKey,
      unit: unit,
      source: {
        shortText: shortText,
        longText: text(valueText(row, 'langtext')),
        quantity: quantity.wert ?? 0,
      },
      ...(isMissing ? { quantityMissing: true } : {}),
      unitPrice: ep.wert,
      contributions: [],
      skipped: [],
      formula: `aus Tabelle ${table.name}, Zeile ${nr}`,
      overrides: {},
      unlocked: {},
      conflicts: {},
      changes: {},
      flags: {},
      manual: true,
    });
    if (withoutLot && lot !== undefined) lotCompleted += 1;
    return true;
  };
  table.zeilen.forEach((row, index) => {
    readRow(row, index);
  });

  if (lotCompleted > 0) {
    report.push({
      art: 'info',
      text: `${lotCompleted} OZ ohne Los, mit Los ${lot} ergänzt.`,
    });
  }
  if (positions.length === 0) {
    return { ok: false, fehler: 'Keine Zeile ergibt eine Position.', bericht: report };
  }

  // The Gliederungspunkte above those that hold positions: the table names none of them. Level 1 takes
  // the table's name (`losBezeichnung`), as what was the lot did; the levels between stay unnamed.
  const above = new Set<string>();
  for (const key of titleOrder) {
    const p = key.split('.');
    for (let i = 1; i < p.length; i += 1) above.add(p.slice(0, i).join('.'));
  }
  const title: Title[] = [
    ...[...above].map((key) => ({ key, name: key.includes('.') ? '' : (options.losBezeichnung ?? table.name) })),
    ...titleOrder.map((key) => ({ key, name: titleNames.get(key) ?? '' })),
  ].sort((a, b) => compareDotted(a.key, b.key));

  return { ok: true, ergebnis: { positionen: positions, titel: title }, bericht: report };
}

/* ------------------------------------------------------------------ *
 * LV (positions) → Tabelle
 * ------------------------------------------------------------------ */

/**
 * Titles and positions → LV table with the effective values (manual values
 * included, removed positions left out and counted). A missing quantity is
 * an empty cell, a missing price too — never 0. Used for the project JSON and
 * for X84/X86, whose reader returns positions rather than a table.
 */
export function lvToTable(
  name: string,
  title: readonly Title[],
  positions: readonly Position[],
): ConverterResult<ConvertedTable> {
  const report: Message[] = [];
  const names = new Map(title.map((t) => [t.key, t.name]));
  const live = positions.filter((p) => p.flags.isRemoved !== true);
  const omitted = positions.length - live.length;
  if (omitted > 0) {
    report.push({
      art: 'verworfen',
      text: `${omitted} entfallene Position(en) nicht übernommen.`,
    });
  }
  const withoutQuantity: string[] = [];
  const kinds: string[] = [];
  const lines = [...live]
    .sort((a, b) => a.oz.localeCompare(b.oz, 'de', { numeric: true }))
    .map((p) => {
      // A kind without quantity and price has empty cells, not „fehlt" and not 0.
      const withPart = hasQuantityAndPrice(p);
      const isMissing = withPart && quantityMissing(p);
      if (isMissing) withoutQuantity.push(p.oz);
      const kindWord = [positionKindWord(p), ...referenceLines(p, live)].filter(Boolean).join(' · ');
      if (kindWord !== '') kinds.push(`${p.oz} ${kindWord}`);
      return {
        oz: p.oz,
        titelpfad: names.get(p.title) || null,
        kurztext: shortTextOf(p) || null,
        langtext: longTextOf(p) || null,
        menge: !withPart || isMissing ? null : quantityOf(p),
        einheit: (withPart && p.unit) || null,
        ep: withPart ? p.unitPrice : null,
        gp: totalOf(p),
        positionsart: kindWord || null,
      } satisfies Record<string, CellValue>;
    });
  if (withoutQuantity.length > 0) {
    report.push({
      art: 'unklar',
      text: `${withoutQuantity.length} Position(en) ohne Menge (${withoutQuantity.join(', ')}); die Zelle bleibt leer.`,
    });
  }
  if (kinds.length > 0) {
    report.push({
      art: 'info',
      text: `Positionsart in der Spalte „Positionsart“ (eine GAEB-Datei aus dieser Tabelle schreibt sie nicht): ${kinds.join(', ')}.`,
    });
  }
  const table = lvTemplate(name);
  // The kind column only where a kind is there, so a plain LV's table is what it was.
  if (kinds.length > 0) table.spalten.push({ key: 'positionsart', label: 'Positionsart' });
  table.zeilen = lines;
  table.hinweise = [...TEMPLATE_HINTS];
  report.push({ art: 'info', text: `${lines.length} Positionen aus „${name}“.` });
  return { ok: true, ergebnis: table, bericht: report };
}
