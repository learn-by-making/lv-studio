import { pickSheet, readCsv, readXlsx } from '@lv-studio/import';
import {
  type CheckModel,
  checkModelOf,
  exampleRuleSets,
  readIds,
  readRuleSet,
  type RuleSet,
} from '@lv-studio/bim-pruefung';
import type { SourceTable } from '@lv-studio/lv-model';
import {
  type CellValue,
  cellValue,
  columnKey,
  type ConvertedTable,
  type ConverterResult,
  headingOf,
  type Message,
  listeFromTable,
  type ListType,
  unitFromHeading,
} from '@lv-studio/wandler';
import { type Bundle, valuesOf } from '@lv-studio/workflow';
import type { ListeOnWire } from './liste-read.js';
import type { BlockFile, IfcModelSource, RunnerContext } from './runners.js';

/*
 * The helpers the runners in the behaviour records share (BIM checks and converters, and the
 * Eingabe- and Ausgabe-Bausteine). A file of its own and a
 * leaf: runners.ts imports blocks/index.ts at runtime, so a block file that imported a helper from
 * runners.ts would close a cycle.
 */

export function configText(config: Record<string, unknown>, key: string): string | undefined {
  const value = config[key];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

export function configList(config: Record<string, unknown>, key: string): string[] | undefined {
  const value = config[key];
  if (!Array.isArray(value)) return undefined;
  return value.filter((entry): entry is string => typeof entry === 'string');
}

/**
 * The model a block reads: the one named in its config, or the only one.
 * Several and none named is a question, not a pick — the first model in a
 * list is not „the" model. A model on the block's file port comes
 * first: the block was wired on purpose; without a wire it reads what is loaded.
 */
export function modelFor(
  context: Pick<RunnerContext, 'ifcModelle'>,
  wanted: string | undefined,
  inputs?: Bundle,
): IfcModelSource {
  // The same file over two wires is one model (two BIM blocks of a Spur hand on the same one).
  const atWire = valuesOf<IfcModelSource>(inputs, 'model').filter(
    (m, i, all) => all.findIndex((x) => x.name === m.name) === i,
  );
  if (atWire.length > 0) {
    const fitting = wanted === undefined ? atWire : atWire.filter((m) => m.name === wanted);
    if (fitting.length === 1) return fitting[0] as IfcModelSource;
    if (fitting.length > 1) {
      throw new Error(
        `Mehrere Modelle am Eingang (${fitting.map((m) => m.name).join(', ')}) — im Baustein eines wählen.`,
      );
    }
  }
  const models = context.ifcModelle ?? [];
  if (models.length === 0) throw new Error('Kein IFC-Modell geladen.');
  if (wanted !== undefined) {
    const found = models.find((entry) => entry.name === wanted);
    if (!found) {
      throw new Error(
        `Modell „${wanted}“ ist nicht geladen (geladen: ${models.map((m) => m.name).join(', ')}).`,
      );
    }
    return found;
  }
  if (models.length > 1) {
    throw new Error(
      `Mehrere Modelle geladen (${models.map((m) => m.name).join(', ')}) — im Baustein eines wählen.`,
    );
  }
  return models[0] as IfcModelSource;
}

export function checkModel(source: IfcModelSource): CheckModel {
  return checkModelOf(source.model, source.name);
}

/**
 * The rule set a BIM-Prüfung runs, from its config: a rule-set file
 * (`regelsatz`, lvstudio-regelsatz/1), an IDS file (`ids`) or one of the
 * shipped examples by name (`beispiel`). None is an error: which rules apply
 * is a decision, and a default set would check something nobody chose.
 */
export function ruleSetFromConfig(config: Record<string, unknown>): {
  regelsatz: RuleSet;
  probleme: string[];
} {
  const text = configText(config, 'regelsatz');
  const ids = configText(config, 'ids');
  const example = configText(config, 'beispiel');
  const given = [text, ids, example].filter((entry) => entry !== undefined).length;
  if (given === 0) {
    throw new Error('Kein Regelsatz gewählt (Regelsatz-Datei, IDS-Datei oder Beispiel).');
  }
  if (given > 1) {
    throw new Error('Regelsatz, IDS-Datei und Beispiel schließen sich aus — eines wählen.');
  }

  if (text !== undefined) {
    const read = readRuleSet(text);
    if (!read.regelsatz) throw new Error(`Regelsatz nicht lesbar: ${read.probleme.join(' ')}`);
    return { regelsatz: read.regelsatz, probleme: read.probleme };
  }
  if (ids !== undefined) {
    const read = readIds(ids);
    return {
      regelsatz: read.regelsatz,
      probleme: read.nichtUnterstuetzt.map((entry) => JSON.stringify(entry)),
    };
  }
  const found = exampleRuleSets().find((set) => set.name === example);
  if (!found) {
    throw new Error(
      `Beispiel-Regelsatz „${example}“ unbekannt (vorhanden: ${exampleRuleSets()
        .map((set) => set.name)
        .join(', ')}).`,
    );
  }
  return { regelsatz: found, probleme: [] };
}

/** The file a converter block holds; none is the block's reason, not an empty result. */
export function fileOf(context: RunnerContext, instanceId: string): BlockFile {
  const file = context.files?.(instanceId);
  if (!file) throw new Error('Keine Datei im Baustein geladen.');
  return file;
}

/** The open project's LV, for an Ausgabe without a wire (as „Weitere Formate“ always did). */
export function fallbackLv(context: RunnerContext) {
  return {
    name: context.lvName ?? 'LV',
    titles: context.existingTitles ?? [],
    positions: context.existing ?? [],
    ...(context.existingOutlineTexts && context.existingOutlineTexts.length > 0 ? { outlineTexts: context.existingOutlineTexts } : {}),
  };
}

/**
 * The one file of `pattern` an Eingabe-Baustein holds („Preise lesen“, „Modell lesen“): the
 * one chosen by name (`datei`), or the only one; none is `null`. Each reads it through the reader
 * the app already has. „LV lesen“ is `gaeb-tabelle` (`blocks/gaeb-tabelle.ts`), „Termine lesen“
 * reads its file like the Vergabeterminplan (`areas/overarching-run.ts`).
 */
export function heldFile(
  context: RunnerContext,
  instanceId: string,
  config: Record<string, unknown>,
  pattern: RegExp,
  what: string,
): BlockFile | null {
  const list = (context.fileList?.(instanceId) ?? []).filter((d) => pattern.test(d.name));
  if (list.length === 0) return null;
  const wished = configText(config, 'datei');
  const file = wished ? list.find((d) => d.name === wished) : list.length === 1 ? list[0] : undefined;
  if (!file) {
    throw new Error(
      wished
        ? `„${wished}“ ist im Baustein nicht geladen.`
        : `Mehrere ${what} geladen (${list.map((d) => d.name).join(', ')}) — im Baustein eine wählen.`,
    );
  }
  return file;
}

export function ok<T>(result: ConverterResult<T>): T {
  if (!result.ok) throw new Error(result.fehler);
  return result.ergebnis;
}

export function asText(file: BlockFile): string {
  if (typeof file.inhalt === 'string') return file.inhalt;
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(file.inhalt);
  } catch {
    // Not decoded by a guessed code page: a wrong one turns „ä" into „Ã¤" in
    // every text of the LV.
    throw new Error(`„${file.name}“ ist nicht UTF-8 — die Kodierung wird nicht geraten.`);
  }
}

export function messageText(message: Message): string {
  return `${message.art}: ${message.text}`;
}

/**
 * A number as German text without rounding: 0.885 stays „0,885". `fmt()`
 * would write „0,89", and a list read back from that is a different list.
 */
export function countText(value: number): string {
  const plain = String(value);
  const text = /e/i.test(plain) ? value.toFixed(12).replace(/0+$/, '').replace(/\.$/, '') : plain;
  return text.replace('.', ',');
}

export function cellText(value: CellValue | undefined): string {
  if (value == null) return '';
  return typeof value === 'number' ? countText(value) : value;
}

/** A converter's table onto the list port: headings with their unit, cells as text. */
export function tableToSource(table: ConvertedTable): SourceTable {
  return {
    header: table.spalten.map(headingOf),
    rows: table.zeilen.map((row) => table.spalten.map((column) => cellText(row[column.key]))),
    ...(table.zeilennummern ? { lines: [...table.zeilennummern] } : {}),
  };
}

/** A list from the port back into a converter's table; the unit comes from the heading only. */
export function sourceToTable(table: SourceTable, name: string): ConvertedTable {
  const used = new Set<string>();
  const columns = table.header.map((heading, index) => {
    const { label, einheit: unit } = unitFromHeading(heading);
    let key = columnKey(label, `spalte_${index + 1}`);
    while (used.has(key)) key = `${key}_${index + 1}`;
    used.add(key);
    return { key, label, ...(unit ? { einheit: unit } : {}) };
  });
  return {
    name,
    spalten: columns,
    zeilen: table.rows.map((row) =>
      Object.fromEntries(columns.map((column, index) => [column.key, cellValue(row[index] ?? '')])),
    ),
    hinweise: [],
    ...(table.lines ? { zeilennummern: [...table.lines] } : {}),
  };
}

/** A converter's table as a Liste on the wire (Listenart „andere“ unless given). */
export function tablePayload(
  table: ConvertedTable,
  file: string,
  report: readonly Message[],
  listType: ListType = 'andere',
): ListeOnWire {
  const liste = listeFromTable({ ...table, hinweise: [...table.hinweise, ...report.map(messageText)] }, listType);
  return { ...liste, note: `${table.name} aus ${file} · ${table.zeilen.length} Zeilen` };
}

/** The rows of a spreadsheet file: CSV by its text, xlsx by its sheet (`blatt`; none: the likeliest). */
export function sheetRowsOf(file: { name: string; inhalt: string | Uint8Array }, sheet: unknown): { rows: string[][]; sheet?: string } {
  if (typeof file.inhalt === 'string') {
    return { rows: readCsv(new TextEncoder().encode(file.inhalt)).rows };
  }
  if (/\.csv$/i.test(file.name)) return { rows: readCsv(file.inhalt).rows };
  if (!/\.xlsx?m?$/i.test(file.name)) {
    throw new Error(`„${file.name}“ ist keine Tabelle: „Liste“ liest xlsx und CSV.`);
  }
  const book = readXlsx(file.inhalt);
  const chosen =
    typeof sheet === 'string'
      ? book.sheets.find((s) => s.name === sheet)
      : typeof sheet === 'number'
        ? book.sheets[sheet]
        : pickSheet(book);
  if (!chosen) throw new Error(`Blatt „${String(sheet)}“ ist nicht in „${file.name}“.`);
  return { rows: chosen.rows, sheet: chosen.name };
}
