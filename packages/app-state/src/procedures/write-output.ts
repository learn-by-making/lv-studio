/**
 * Writing an Ausgabe-Baustein: from the block instance, what its last run prepared, the project and
 * the options to one of two ends. Refused with its reason (and, at the GAEB gate, the positions
 * without quantity); or the file to write with its name, content, mime type, kind and the words for
 * the log and the toast.
 *
 * Plain functions over a state snapshot, so each step can be tested without the store. The store
 * action `outputWrite` is the adapter: it reads the state, calls `outputWriteOf` with the writers it
 * owns, hands the file to `exportWrite` and turns where it went into its answer. Nothing here
 * imports the store at run time or writes to it.
 */
import { outputFileName } from '@lv-studio/archive';
import { lvJson } from '@lv-studio/lv-export';
import { type OzMask, type Project, SCHEMA_VERSION } from '@lv-studio/lv-model';
import { tableToCsv, tableToPdf } from '@lv-studio/wandler';
import { blockById } from '@lv-studio/workflow';
import { type MissingQuantity, missingQuantityReason } from '../gaeb-gate.js';
import type { sumsRuleNow } from '../lv-actions.js';
import {
  OUTPUT_FORMATE,
  type OutputFormat,
  type OutputLv,
  type OutputPrepared,
  outputFromRun,
  isOutputBlock,
  tickedFormats,
} from '../output.js';
import type { ExportFormat, StoreState, stationsFile, ToWritingFile } from '../store.js';
import { fieldsOfProject, lvWithFields, textNotes } from '../text-notes.js';

/** What writing one block needs from the state, read by the adapter at the moment of the click. */
export interface OutputWriteInput {
  blockId: string;
  /** The instance of that id in the open workflow, if there is one. */
  instance: { definition: string; config: Record<string, unknown> } | undefined;
  /** What the last run put on the block's `list` output (`runReport.outputs`). */
  ran: readonly unknown[] | undefined;
  project: Project | null;
  trackContext: StoreState['trackContext'];
  sumRule: ReturnType<typeof sumsRuleNow>;
  mask: OzMask;
  /** The date written into the file and its name. */
  stamp: Date;
  allowMissingQuantity: boolean;
  /** The ticked format of „LV ausgeben“ to write; without it the first one ticked. */
  format?: string;
}

/**
 * The exporters that live in the store. The block writes with the same ones as the Export-Station
 * and the page's buttons, so the same LV gives the same bytes whichever button wrote it.
 */
export interface OutputWriters {
  stationsFile: typeof stationsFile;
  exportWordLv: StoreState['exportWordLv'];
  exportExcelLv: StoreState['exportExcelLv'];
}

/** Nothing is written, and why. `missing` only when the GAEB gate stopped the file. */
export interface OutputRefused {
  ok: false;
  reason: string;
  missing?: MissingQuantity[];
}

/** The file to hand to `exportWrite`, and the block's name for the answer. */
export interface OutputFile {
  ok: true;
  name: string;
  file: ToWritingFile;
}

/** The block, its prepared output and the format it is written in, once nothing refuses it. */
export interface OutputChoice {
  name: string;
  prepared: OutputPrepared;
  /** The format id of the config now, else the one of the run. */
  chosen: string;
  format: OutputFormat;
  project: Project;
}

const refused = (reason: string): OutputRefused => ({ ok: false, reason });

/**
 * The checks before a file is made: an Ausgabe-Baustein, that ran, in a format it has and can write,
 * with a project open. The format is the one of the config now: a format changed after the run is
 * written as chosen, or refused with its reason, never the old one silently.
 */
export function outputChoiceOf(input: OutputWriteInput): OutputRefused | OutputChoice {
  const { instance } = input;
  if (!instance || !isOutputBlock(instance.definition)) return refused('Kein Ausgabe-Baustein.');
  const block = instance.definition;
  const name = blockById(block)?.name ?? block;
  const prepared = outputFromRun(input.ran, input.blockId);
  if (!prepared) return refused(`„${name}“ ist noch nicht gelaufen — erst die Kette ausführen.`);
  let chosen: string;
  if (block === 'lv-ausgeben') {
    // Every ticked format is written from the same LV, so any prepared payload of the run serves.
    const ticked = tickedFormats(instance.config);
    const asked = input.format ?? ticked[0];
    if (asked === undefined) return refused(`Bei „${name}“ ist kein Format angehakt.`);
    if (!ticked.includes(asked)) return refused(`Format „${asked}“ ist bei „${name}“ nicht angehakt.`);
    chosen = asked;
  } else {
    chosen = typeof instance.config.format === 'string' ? instance.config.format : prepared.format;
  }
  const format = OUTPUT_FORMATE[block].formate.find((f) => f.id === chosen);
  if (!format) return refused(`Format „${chosen}“ gibt es bei „${name}“ nicht.`);
  if (format.geplant) return refused(format.geplant);
  if (!input.project) return refused('Kein Projekt geöffnet.');
  return { name, prepared, chosen, format, project: input.project };
}

const WORD_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const EXCEL_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** What writing an LV in one format needs beside the LV. */
export interface LvFileEnv {
  /** Master data and name, for the cover sheet and the GAEB header. */
  project: Pick<Project, 'info' | 'name'>;
  /**
   * For lvstudio-lv/1: the open project (cost groups, the contract's prices) and the track; without
   * it that format is refused with its reason.
   */
  exchange: { project: Project; trackContext: StoreState['trackContext'] } | null;
  stamp: Date;
  sumRule: ReturnType<typeof sumsRuleNow>;
  mask?: OzMask;
  allowMissingQuantity: boolean;
}

/**
 * The file of an LV in one format of „LV ausgeben“, made with the exporter of its kind: the
 * Export-Station's for GAEB, PDF and the Mengenermittlung, the page's for Excel and Word, the command
 * line's for lvstudio-lv/1. One dispatcher for „Schreiben“ (`outputFileOf`) and the result files of
 * a run (`resultFilesOf`). Refused when the GAEB gate stops the file (`missing`), when an exporter
 * refuses, or when nothing arrived to write.
 */
export function lvFormatFile(
  formatId: string,
  lv: OutputLv,
  env: LvFileEnv,
  writers: OutputWriters,
  name: string,
): OutputRefused | { ok: true; file: ToWritingFile } {
  const nothing = refused(`„${name}“ hat nichts zu schreiben — kein LV angekommen.`);
  const station = (f: ExportFormat, pdfPrices = false): OutputRefused | { ok: true; file: ToWritingFile } => {
    const d = writers.stationsFile(lv, env.project, {
      format: f,
      version: '3.3',
      sourceRefs: false,
      pdfPrices,
      pdfVat: 19,
      stamp: env.stamp,
      summenRegel: env.sumRule,
      allowMissingQuantity: env.allowMissingQuantity,
      ...(env.mask ? { mask: env.mask } : {}),
    });
    if ('blocked' in d) {
      return {
        ok: false,
        reason: missingQuantityReason(d.blocked, '„Trotzdem schreiben“ wählen'),
        missing: d.blocked,
      };
    }
    const n = lv.positions.filter((x) => !x.flags.isRemoved).length;
    if (n === 0) return nothing;
    return {
      ok: true,
      file: {
        fileName: outputFileName({ label: d.label, extension: d.extension, date: env.stamp }),
        content: d.content,
        mime: d.mime,
        kind: d.kind,
        what: `${d.kind.toUpperCase()} · ${n} Positionen · Baustein „${name}“`,
        extra: d.withoutKind,
        note: d.note,
      },
    };
  };
  // Word and Excel carry no formatting: the texts as plain words, the fields with the project's values now (NE12.4).
  const fields = fieldsOfProject(env.project);
  const lvData = { name: lv.name, titles: lv.titles, positions: lvWithFields(lv, fields).positions };
  const textSaid = textNotes(lv, fields, 'none').join(' · ');
  switch (formatId) {
    case 'x81':
    case 'x82':
    case 'x83':
    case 'csv':
      return station(formatId);
    case 'bieter':
    case 'bepreist':
      return station('pdf', formatId === 'bepreist');
    case 'word-lv': {
      const w = writers.exportWordLv({}, lvData);
      if (!w) return nothing;
      return {
        ok: true,
        file: { fileName: w.name, content: w.bytes, mime: WORD_MIME, kind: 'docx', what: `Word-LV · Baustein „${name}“`, ...(textSaid ? { note: textSaid } : {}) },
      };
    }
    case 'excel-lv':
    case 'excel-lv-preise': {
      const priced = formatId === 'excel-lv-preise';
      const x = writers.exportExcelLv({ prices: priced, longText: true }, lvData);
      if (!x) return nothing;
      return {
        ok: true,
        file: {
          fileName: x.name,
          content: x.bytes,
          mime: EXCEL_MIME,
          kind: 'xlsx',
          what: `Excel-LV${priced ? ' bepreist' : ''} · Baustein „${name}“`,
          note: [x.hints[0] ?? '', textSaid].filter((n) => n !== '').join(' · '),
        },
      };
    }
    case 'lvstudio-lv/1': {
      if (!env.exchange) return refused('lvstudio-lv/1 braucht das offene Projekt (Kostengruppen, Auftragspreise).');
      const { project, trackContext } = env.exchange;
      if (lv.positions.every((x) => x.flags.isRemoved)) return nothing;
      const r = lvJson({
        name: project.name,
        datei: `${project.name}.gbn`,
        projektformat: SCHEMA_VERSION,
        lvs: [
          {
            spur: trackContext?.track ?? null,
            lvName: lv.name,
            gewerk: trackContext?.trade ?? (project.info.gewerk?.trim() || null),
            losNr: null,
            projekt: { ...project, titles: lv.titles, positions: lv.positions },
          },
        ],
      });
      if (!r.ok) return refused(r.grund);
      return {
        ok: true,
        file: {
          fileName: `${project.name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'LV'}.lvstudio-lv.json`,
          content: `${JSON.stringify(r.lv, null, 2)}\n`,
          mime: 'application/json;charset=utf-8',
          kind: 'lvstudio-lv',
          what: `lvstudio-lv/1 · Baustein „${name}“`,
        },
      };
    }
    default:
      return refused(`Format „${formatId}“ gibt es bei „${name}“ nicht.`);
  }
}

/**
 * The file of a block that passed `outputChoiceOf`, made with the exporter of its kind. Refused
 * when an exporter refuses, when the GAEB gate stops the file, or when nothing arrived to write.
 */
export function outputFileOf(
  choice: OutputChoice,
  input: OutputWriteInput,
  writers: OutputWriters,
): OutputRefused | OutputFile {
  const { name, prepared: p, format, project } = choice;
  const stamp = input.stamp;
  if (p.outputBlock === 'lv-ausgeben') {
    if (!p.lv) return refused(`„${name}“ hat nichts zu schreiben — kein LV angekommen.`);
    const r = lvFormatFile(
      format.id,
      p.lv,
      {
        project,
        exchange: { project, trackContext: input.trackContext },
        stamp,
        sumRule: input.sumRule,
        mask: input.mask,
        allowMissingQuantity: input.allowMissingQuantity,
      },
      writers,
      name,
    );
    return r.ok ? { ok: true, name, file: r.file } : r;
  }
  let file: ToWritingFile | null = null;
  if (p.outputBlock === 'bericht-schreiben' && p.findings) {
    if (format.id === 'pdf') {
      const r = tableToPdf(p.findings, { datum: stamp, titel: p.findings.name });
      if (!r.ok) return refused(r.fehler);
      file = {
        fileName: r.ergebnis.dateiname,
        content: r.ergebnis.bytes,
        mime: 'application/pdf',
        kind: 'pdf',
        what: `Prüfbericht · ${p.findings.zeilen.length} Befunde · Baustein „${name}“`,
      };
    } else {
      const r = tableToCsv(p.findings);
      if (!r.ok) return refused(r.fehler);
      file = {
        fileName: r.ergebnis.dateiname,
        content: r.ergebnis.text,
        mime: 'text/csv;charset=utf-8',
        kind: 'csv',
        what: `Befunde · ${p.findings.zeilen.length} Zeilen · Baustein „${name}“`,
      };
    }
  }
  if (!file) return refused(`„${name}“ hat nichts zu schreiben — kein LV angekommen.`);
  return { ok: true, name, file };
}

/** The whole way from the click to the file to write, or to the refusal. */
export function outputWriteOf(
  input: OutputWriteInput,
  writers: OutputWriters,
): OutputRefused | OutputFile {
  const choice = outputChoiceOf(input);
  if ('ok' in choice) return choice;
  return outputFileOf(choice, input, writers);
}

/** The answer of „Schreiben“ once `exportWrite` said where the file went (null: no project). */
export function writtenResultOf(
  name: string,
  where: string | null,
): { ok: true; text: string } | OutputRefused {
  return where ? { ok: true, text: `${name}: ${where}` } : refused('Kein Projekt geöffnet.');
}
