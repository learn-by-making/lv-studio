/**
 * Ausgabe-Bausteine: blocks that write
 * a file out of the net, like TouchDesigner's „Movie File Out“ — the LV („LV ausgeben“,
 * `lv-ausgeben`, the formats ticked in its config `formats`) and the findings („Bericht schreiben“,
 * `bericht-schreiben`, one format in its config `format`).
 *
 * **A run writes nothing to the project.** The runner says what would be written and keeps what
 * arrived on its wire (`OutputPrepared`, one per ticked format); the result files of the run
 * (`resultFilesOf`) are made from it, one per ticked format, and only the button „Schreiben“
 * (`outputWrite` in the store) puts a file into the project, with the exporter the rest of the app
 * uses — the Export-Station's for GAEB, PDF and CSV, the page's for Excel and Word, the command
 * line's for `lvstudio-lv/1`, the Wandler's table writers for a report. Never a second path, never
 * in the background.
 */
import { SEVERITY_LABEL } from '@lv-studio/check';
import type { GenerationResult } from '@lv-studio/core';
import { type OutlineText, type Position, type Title, unevenOutline, unevenOutlineSentence } from '@lv-studio/lv-model';
import type { ConvertedTable, CellValue } from '@lv-studio/wandler';
import { type Bundle, valuesOf } from '@lv-studio/workflow';

/** The Ausgabe-Bausteine: the LV and the findings. */
export const OUTPUT_BLOCKS = ['lv-ausgeben', 'bericht-schreiben'] as const;
export type OutputBlockId = (typeof OUTPUT_BLOCKS)[number];

export function isOutputBlock(id: string): id is OutputBlockId {
  return (OUTPUT_BLOCKS as readonly string[]).includes(id);
}

/** One format an Ausgabe-Baustein offers. `geplant`: shown, not written, with the reason. */
export interface OutputFormat {
  id: string;
  label: string;
  geplant?: string;
  /** The words for the result file's name (`{art}`), where one block writes several formats. */
  art?: string;
}

export interface OutputFormate {
  standard: string;
  formate: readonly OutputFormat[];
}

/**
 * The formats per block. Planned formats stand in the list with their reason — a format the
 * exporter cannot write is said, never quietly left out (planned blocks are never hidden). The
 * formats of „LV ausgeben“ are those GAEB, PDF, Tabelle and Austausch schreiben had (KA2.4).
 */
export const OUTPUT_FORMATE: Readonly<Record<OutputBlockId, OutputFormate>> = {
  'lv-ausgeben': {
    standard: 'x83',
    formate: [
      { id: 'x81', label: 'X81 Leistungsbeschreibung', art: 'LV X81' },
      { id: 'x82', label: 'X82 Kostenanschlag (mit Preisen)', art: 'LV X82' },
      { id: 'x83', label: 'X83 Angebotsaufforderung', art: 'LV X83' },
      {
        id: 'x84',
        label: 'X84 Angebot',
        geplant:
          'X84 schreibt der Bieter; LV-Studio liest sie („Preise lesen“, AVA-Rückimport). Der Exporter kann X84 (XSD 3.3 geprüft), der Baustein noch nicht: Bieter mit Anschrift fehlt.',
      },
      {
        id: 'x86',
        label: 'X86 Auftrag',
        geplant:
          'Der Exporter kann X86 (XSD 3.3 geprüft), der Baustein noch nicht: Auftraggeber, Auftragnehmer und Baustelle mit Anschrift fehlen ihm.',
      },
      {
        id: 'da11',
        label: 'DA11 Aufmaß',
        geplant: 'DA11 schreibt LV-Studio noch nicht; das Aufmaß bleibt in der Abrechnung.',
      },
      { id: 'bieter', label: 'Bieter-PDF (ohne Preise)', art: 'LV PDF' },
      { id: 'bepreist', label: 'LV-PDF bepreist', art: 'LV PDF bepreist' },
      { id: 'excel-lv', label: 'Excel-LV (unbepreist, mit Marker zum Zurücklesen)', art: 'LV Excel' },
      { id: 'excel-lv-preise', label: 'Excel-LV bepreist', art: 'LV Excel bepreist' },
      { id: 'csv', label: 'Mengenermittlung (CSV)', art: 'Mengenermittlung' },
      { id: 'word-lv', label: 'Word-LV', art: 'LV Word' },
      {
        id: 'lvstudio-lv/1',
        label: 'lvstudio-lv/1 (für Bauablauf-Studio und andere Werkzeuge)',
        art: 'LV Austausch',
      },
    ],
  },
  'bericht-schreiben': {
    standard: 'csv',
    formate: [
      { id: 'csv', label: 'Befunde (CSV)' },
      { id: 'pdf', label: 'Prüfbericht (PDF)' },
      {
        id: 'bcf',
        label: 'BCF (BIM-Befunde)',
        geplant: 'BCF schreibt heute das Werkzeug BIM-Prüfung, mit dem Status je Befund.',
      },
    ],
  },
};

/**
 * The formats ticked at „LV ausgeben“ (config `formats`), in the order of `OUTPUT_FORMATE`, an
 * unknown id at the end; without the key the block's standard (X83, as „GAEB schreiben“ had). An
 * empty list stays empty: nothing ticked is said by the run, never filled in.
 */
export function tickedFormats(config: Record<string, unknown>): string[] {
  const def = OUTPUT_FORMATE['lv-ausgeben'];
  if (!Array.isArray(config.formats)) return [def.standard];
  const ids = [...new Set(config.formats.filter((f): f is string => typeof f === 'string'))];
  const order = (id: string) => {
    const i = def.formate.findIndex((f) => f.id === id);
    return i < 0 ? def.formate.length : i;
  };
  return ids.sort((a, b) => order(a) - order(b));
}

/** The config of „LV ausgeben“ with `id` ticked or not. */
export function tickFormat(config: Record<string, unknown>, id: string, on: boolean): { formats: string[] } {
  const now = tickedFormats(config).filter((f) => f !== id);
  return { formats: tickedFormats({ formats: on ? [...now, id] : now }) };
}

/**
 * The Export-Station's format a ticked format of „LV ausgeben“ is written in, or undefined (Excel,
 * Word, the exchange file and the planned ones are not the station's).
 */
export function stationFormatOf(id: string): 'x81' | 'x82' | 'x83' | 'pdf' | 'csv' | undefined {
  if (id === 'x81' || id === 'x82' || id === 'x83' || id === 'csv') return id;
  if (id === 'bieter' || id === 'bepreist') return 'pdf';
  return undefined;
}

/** The chosen format (config `format`, else the block's standard) and why it cannot be written. */
export function outputFormatChoice(
  block: OutputBlockId,
  config: Record<string, unknown>,
): { format: OutputFormat; sperre: string | null } {
  const def = OUTPUT_FORMATE[block];
  const chosen = typeof config.format === 'string' ? config.format : def.standard;
  const format = def.formate.find((f) => f.id === chosen);
  if (!format) {
    const standard = def.formate.find((f) => f.id === def.standard) as OutputFormat;
    return {
      format: standard,
      sperre: `Format „${chosen}“ gibt es hier nicht (${def.formate.map((f) => f.id).join(', ')}).`,
    };
  }
  return { format, sperre: format.geplant ?? null };
}

/** The LV an Ausgabe writes: what arrived on its wire. */
export interface OutputLv {
  name: string;
  titles: Title[];
  positions: Position[];
  /** The texts beside Gliederungspunkte of the main LV (GL.5); absent: none. */
  outlineTexts?: OutlineText[];
  /** The file it was read from, when the wire carried a read LV („LV lesen“). */
  readFrom?: string;
}

/** What a run prepared; „Schreiben“ writes it. Nothing here is a file on disk yet. */
export interface OutputPrepared {
  kind: 'ausgabe';
  /** The block instance. */
  block: string;
  outputBlock: OutputBlockId;
  format: string;
  formatLabel: string;
  lv?: OutputLv;
  /** The findings as a table („Bericht schreiben“). */
  findings?: ConvertedTable;
  report: string[];
  /** Why „Schreiben“ cannot write (a planned format); `null` = ready. */
  lock: string | null;
}

/**
 * The LV on the block's `lv` wire; without one, the open project's LV (as „Weitere Formate“ did).
 * Several LVs on the wire are merged in order, like the Qualitätsprüfung reads them.
 */
export function lvAtInput(
  inputs: Bundle,
  fallback: { name: string; titles: readonly Title[]; positions: readonly Position[]; outlineTexts?: readonly OutlineText[] },
): OutputLv {
  const lv = valuesOf<GenerationResult & { kind?: string; datei?: string; outlineTexts?: OutlineText[] }>(inputs, 'lv');
  if (lv.length === 0)
    return {
      name: fallback.name,
      titles: [...fallback.titles],
      positions: [...fallback.positions],
      ...(fallback.outlineTexts && fallback.outlineTexts.length > 0 ? { outlineTexts: [...fallback.outlineTexts] } : {}),
    };
  const read = lv.find((e) => e.kind === 'gaeb-lv')?.datei;
  // Texts beside Gliederungspunkte come with the one LV that has them (the main LV's); several LVs merged keep none.
  const texts = lv.length === 1 ? lv[0]?.outlineTexts : undefined;
  return {
    name: fallback.name,
    titles: lv.flatMap((e) => e.titles),
    positions: lv.flatMap((e) => e.positions),
    ...(texts && texts.length > 0 ? { outlineTexts: [...texts] } : {}),
    ...(read ? { readFrom: read } : {}),
  };
}

/**
 * The payloads of „LV ausgeben“, one per ticked format (`tickedFormats`); throws (the block's
 * reason) when no position arrived or no format is ticked. A planned or unknown format is prepared
 * with its lock, so the run and the result files say why it is not written.
 */
export function lvOutputs(
  instance: { id: string; config: Record<string, unknown> },
  lv: OutputLv,
): OutputPrepared[] {
  const n = lv.positions.filter((p) => !p.flags.isRemoved).length;
  if (n === 0) throw new Error('Kein LV angekommen.');
  const ticked = tickedFormats(instance.config);
  if (ticked.length === 0) throw new Error('Kein Format angehakt — in der Einstellung mindestens ein Format wählen.');
  const def = OUTPUT_FORMATE['lv-ausgeben'];
  // Positions on different levels (NE1b.3): one sentence in the report, and every file is still written.
  const uneven = unevenOutline(lv);
  const outlineWarning = uneven ? [unevenOutlineSentence(uneven)] : [];
  return ticked.map((id) => {
    const format = def.formate.find((f) => f.id === id);
    const lock = format
      ? (format.geplant ?? null)
      : `Format „${id}“ gibt es hier nicht (${def.formate.map((f) => f.id).join(', ')}).`;
    const label = format?.label ?? id;
    return {
      kind: 'ausgabe',
      block: instance.id,
      outputBlock: 'lv-ausgeben',
      format: id,
      formatLabel: label,
      lv,
      report: [
        `${n} Positionen${lv.readFrom ? ` (gelesen aus ${lv.readFrom})` : ''} — ${label}.`,
        lock ?? 'Ins Projekt erst mit „Schreiben“.',
        ...outlineWarning,
      ],
      lock,
    } satisfies OutputPrepared;
  });
}

/* ---------------------------------------------------------------- Bericht */

const FINDING_COLUMNS = [
  { key: 'pruefung', label: 'Prüfung' },
  { key: 'schwere', label: 'Schwere' },
  { key: 'oz', label: 'OZ' },
  { key: 'befund', label: 'Befund' },
  { key: 'hinweis', label: 'Hinweis' },
  { key: 'belege', label: 'Belege' },
];

/** The name of a check by the tag of its payload; an untagged result is the Mengencheck's. */
const CHECK: Readonly<Record<string, string>> = {
  '': 'Mengencheck',
  qualitaet: 'Qualitätsprüfung (LV)',
  normverweise: 'Normverweise',
  produktcheck: 'Produktcheck',
  kostenabgleich: 'Kostenabgleich',
  'bim-pruefung': 'BIM-Prüfung',
};

interface FindingForm {
  check?: string;
  severity: string;
  text: string;
  hint?: string;
  at: { oz: string };
  evidence?: { label: string; value: string }[];
}

/** A finding of the shared shape (`Finding` in check, `Befund` in qualitaet): checked, not guessed. */
function isFinding(x: unknown): x is FindingForm {
  if (typeof x !== 'object' || x === null) return false;
  const b = x as Partial<FindingForm>;
  return (
    typeof b.text === 'string' &&
    typeof b.severity === 'string' &&
    b.severity in SEVERITY_LABEL &&
    typeof b.at === 'object' &&
    b.at !== null &&
    typeof b.at.oz === 'string'
  );
}

interface BimForm {
  kind: 'bim-pruefung';
  block: string;
  report: {
    file: string;
    results: {
      ruleTitle: string;
      schwere: string;
      text: string;
      erwartet: string;
      field: string;
      value: string | null;
      element: { globalId: string; name: string };
    }[];
  };
}

/**
 * Every finding that arrived as one table. A payload whose findings have another shape (a
 * comparison's pairs, Einarbeiten's targets) is not turned into rows: it is counted and named, so
 * the report never looks complete when it is not.
 */
export function findingTable(
  values: readonly unknown[],
  name: string,
): { tabelle: ConvertedTable; nichtAufgenommen: string[] } {
  const rows: Record<string, CellValue>[] = [];
  const not = new Map<string, number>();
  for (const w of values) {
    if (typeof w !== 'object' || w === null) continue;
    const kind =
      typeof (w as { kind?: unknown }).kind === 'string' ? (w as { kind: string }).kind : '';
    if (kind === 'bim-pruefung') {
      const b = w as BimForm;
      for (const e of b.report.results) {
        rows.push({
          pruefung: `${b.block === 'modellvergleich' ? 'Modellvergleich' : 'BIM-Prüfung'} · ${e.ruleTitle}`,
          schwere: e.schwere,
          oz: null,
          befund: e.text,
          hinweis: e.erwartet || null,
          belege: `${e.element.globalId}${e.field ? ` · ${e.field}: ${e.value ?? '—'}` : ''}`,
        });
      }
      continue;
    }
    const list = (w as { findings?: unknown }).findings;
    if (!Array.isArray(list)) continue;
    let without = 0;
    for (const f of list) {
      if (!isFinding(f)) {
        without += 1;
        continue;
      }
      rows.push({
        pruefung: CHECK[kind] ?? kind,
        schwere: SEVERITY_LABEL[f.severity as keyof typeof SEVERITY_LABEL],
        oz: f.at.oz || null,
        befund: f.text,
        hinweis: f.hint || null,
        belege: (f.evidence ?? []).map((x) => `${x.label}: ${x.value}`).join('; ') || null,
      });
    }
    if (without > 0)
      not.set(CHECK[kind] ?? kind, (not.get(CHECK[kind] ?? kind) ?? 0) + without);
  }
  return {
    tabelle: { name, spalten: [...FINDING_COLUMNS], zeilen: rows, hinweise: [] },
    nichtAufgenommen: [...not].map(
      ([k, n]) => `${k}: ${n} Eintrag/Einträge in anderer Form, nicht im Bericht`,
    ),
  };
}

/** The payload of „Bericht schreiben“; throws when nothing arrived. */
export function reportOutput(
  instance: { id: string; config: Record<string, unknown> },
  inputs: Bundle,
  name: string,
): OutputPrepared {
  const values = valuesOf<unknown>(inputs, 'findings');
  if (values.length === 0)
    throw new Error('Keine Befunde angekommen — den Ausgang „Befunde“ einer Prüfung anschließen.');
  const { tabelle: table, nichtAufgenommen: notRecorded } = findingTable(values, name);
  const { format, sperre: lock } = outputFormatChoice('bericht-schreiben', instance.config);
  return {
    kind: 'ausgabe',
    block: instance.id,
    outputBlock: 'bericht-schreiben',
    format: format.id,
    formatLabel: format.label,
    findings: table,
    report: [
      table.zeilen.length === 0
        ? 'Keine Befunde — der Bericht sagt „keine Befunde“.'
        : `${table.zeilen.length} Befund(e) — ${format.label}.`,
      ...notRecorded,
      lock ?? 'Wird erst mit „Schreiben“ geschrieben.',
    ],
    lock,
  };
}

/** Every prepared payload of a block instance in a run's outputs (one per ticked format). */
export function outputsFromRun(
  values: readonly unknown[] | undefined,
  blockId: string,
): OutputPrepared[] {
  return (values ?? []).filter(
    (w): w is OutputPrepared =>
      typeof w === 'object' &&
      w !== null &&
      (w as { kind?: unknown }).kind === 'ausgabe' &&
      (w as OutputPrepared).block === blockId,
  );
}

/** The last prepared payload of a block instance in a run's outputs, or `null` (did not run). */
export function outputFromRun(
  values: readonly unknown[] | undefined,
  blockId: string,
): OutputPrepared | null {
  return outputsFromRun(values, blockId).at(-1) ?? null;
}
