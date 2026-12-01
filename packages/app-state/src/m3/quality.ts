/**
 * Round 3 (decision 0040): Qualitätsprüfung (LV), Normverweise, Weitere
 * Formate (decision 0035).
 *
 * The checks report and never change (the runners produce `findings` only).
 * Writing a Normverweis into a text is the planner's act and goes through
 * core's manual-value path (`setOverride` with a reason, log line, undo step).
 *
 * **These lists are own settings, not project settings.** The
 * Normenliste (which edition counts, what replaced what) and the
 * Nebenleistungs-Listen are used by every project, so they
 * sit in the app's own storage key (`lv-studio:eigene-listen`) and are read
 * once when the store is created; a file `lvstudio-eigene-listen/1` carries them
 * between machines. The names before 05.11.2026 (`lv-studio:buero-listen`,
 * `lvstudio-buero-listen/1`) are still read. Both ship empty: no standard and no edition is recalled
 * from memory (0035 §3, §5). Without the browser's storage (Node, a private
 * window) they live for the session.
 */

import type { GenerationResult } from '@lv-studio/core';
import {
  appendLog,
  rememberStep,
  nextHistoryId,
  setOverride,
  historyStep,
} from '@lv-studio/core';
import { longTextOf, type Position, type Project, type Title } from '@lv-studio/lv-model';
import type { ReferenceProduct } from '@lv-studio/produkte';
import {
  type QualityFinding,
  docxLv,
  excelLv,
  detectFormat,
  NO_GAEB_HINT,
  type LvData,
  type AncillaryServiceList,
  type StandardEntry,
  type StandardCheck,
  standardSources,
  insertStandardReference,
  readStandardReferences,
  checkStandardReferences,
  type QualityReport,
  qualityCheck,
} from '@lv-studio/qualitaet';
import { type Bundle, type Runners, valuesOf } from '@lv-studio/workflow';
import { lvAtInput, lvOutput } from '../output.js';
import { withDuplicatesSettled } from '../check-marks.js';
import type { LvResult } from '../lv-actions.js';
import type { ReferenceProductsPayload, ModuleContext } from '../runners-module.js';
import type { StoreState } from '../store.js';
import {
  type ExampleHelp,
  type ResultValues,
  tagged,
  type Read,
  type SetState,
} from './typen.js';

/* ---------------- payloads ---------------- */

export interface QualityPayload {
  kind: 'qualitaet';
  bericht: QualityReport;
  findings: QualityFinding[];
}

export interface StandardReferencesPayload {
  kind: 'normverweise';
  pruefung: StandardCheck;
  /** False: the four list checks did not run („keine eigene Normenliste"). */
  mitListe: boolean;
  findings: QualityFinding[];
}

/** One format the block can write, and what it is. */
export interface FormatBid {
  format: 'excel-lv' | 'excel-lv-preise' | 'word-lv';
  file: string;
  hint: string;
}

export interface FurtherFormatePayload {
  kind: 'weitere-formate';
  formate: FormatBid[];
  /** Said first in every file: „Kein GAEB …". */
  keinGaeb: string;
  /** Formats asked for that are not written, with the reason. */
  nichtGeschrieben: { format: string; grund: string }[];
}

/* ---------------- helpers ---------------- */

function lvFrom(inputs: Bundle, context: ModuleContext): { titles: Title[]; positions: Position[] } {
  const lv = valuesOf<GenerationResult>(inputs, 'lv');
  if (lv.length > 0) {
    return {
      titles: lv.flatMap((e) => e.titles),
      positions: lv.flatMap((e) => e.positions),
    };
  }
  return { titles: [...(context.existingTitles ?? [])], positions: [...context.existing] };
}

function referenceProductsFromRun(context: ModuleContext, inputs: Bundle): ReferenceProduct[] {
  // A Leitfabrikat list on the wire first (optional input, as for the
  // Produktcheck); else the one the same Spur read in its last run; else
  // „nicht geprüft" says so.
  const atWire = tagged<ReferenceProductsPayload>(valuesOf(inputs, 'products'), 'leitfabrikate');
  if (atWire.length > 0) return atWire.flatMap((p) => p.liste);
  const e = context.state?.().moduleResults.leitfabrikate ?? [];
  return tagged<ReferenceProductsPayload>(e, 'leitfabrikate').flatMap((p) => p.liste);
}

function fileName(name: string, ending: string): string {
  return `${name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'LV'}${ending}`;
}

/* ---------------- runners ---------------- */

export function qualityRunners(context: ModuleContext): Runners {
  const lists = () => {
    const s = context.state?.();
    return { normen: s?.ownStandards ?? [], neben: s?.ownAncillaryServices ?? [] };
  };
  return {
    'lv-qualitaet': ({ inputs }) => {
      const { titles, positions } = lvFrom(inputs, context);
      if (positions.length === 0) throw new Error('Kein LV angekommen.');
      const { normen: standards, neben: besides } = lists();
      const lead = referenceProductsFromRun(context, inputs);
      const report = qualityCheck({
        positions,
        titles,
        produkte: {
          ...(lead.length > 0 ? { leitfabrikate: lead } : {}),
          gleichwertig: context.equivalent ?? '',
        },
        nebenleistungen: {
          listen: besides,
          ...(context.trade ? { gewerk: context.trade } : {}),
        },
        normen: { liste: standards },
      });
      const payload: QualityPayload = { kind: 'qualitaet', bericht: report, findings: report.befunde };
      return { findings: [payload] };
    },

    normverweise: ({ inputs }) => {
      const { positions } = lvFrom(inputs, context);
      if (positions.length === 0) throw new Error('Kein LV angekommen.');
      const { normen: standards } = lists();
      const check = checkStandardReferences(standardSources(positions), { liste: standards });
      const payload: StandardReferencesPayload = {
        kind: 'normverweise',
        pruefung: check,
        mitListe: standards.length > 0,
        findings: check.befunde,
      };
      return { findings: [payload] };
    },

    /**
     * „Tabelle schreiben“ (id `weitere-formate`; „Weitere Formate“ before 4e): what this block can
     * write for the LV on its wire. The files themselves are written on request — the page's
     * buttons (`exportExcelLv`, `exportWordLv`) or the block's „Schreiben“ (`ausgabeSchreiben`, with
     * the same exporters and the station's CSV). A run that wrote files nobody asked for would be a
     * download on every recompute.
     */
    'weitere-formate': ({ instance, inputs }) => {
      const { positions } = lvFrom(inputs, context);
      if (positions.length === 0) throw new Error('Kein LV angekommen.');
      const prepared = lvOutput(
        'weitere-formate',
        instance,
        lvAtInput(inputs, { name: context.lvName ?? 'LV', titles: context.existingTitles ?? [], positions: context.existing }),
      );
      const name = context.lvName ?? 'LV';
      const payload: FurtherFormatePayload = {
        kind: 'weitere-formate',
        keinGaeb: NO_GAEB_HINT,
        formate: [
          {
            format: 'excel-lv',
            file: fileName(name, '.xlsx'),
            hint: 'unbepreist, mit Marker zum Zurücklesen der Preise',
          },
          {
            format: 'excel-lv-preise',
            file: fileName(`${name} bepreist`, '.xlsx'),
            hint: 'mit EP und GP, wo bekannt; fehlende Menge „fehlt“',
          },
          { format: 'word-lv', file: fileName(name, '.docx'), hint: 'Word-LV zum Lesen' },
        ],
        nichtGeschrieben: [
          {
            format: 'GAEB 90 / GAEB 2000',
            grund: 'Spezifikation nicht frei verfügbar — nur beim Einlesen erkannt',
          },
          { format: 'ÖNORM A 2063', grund: 'Norm kostenpflichtig, keine geprüfte Spezifikation' },
        ],
      };
      return { list: [payload, prepared] };
    },
  };
}

/* ---------------- results ---------------- */

export interface QualityResults {
  qualitaetsberichte: QualityPayload[];
  normpruefungen: StandardReferencesPayload[];
  weitereFormate: FurtherFormatePayload[];
}

export const EMPTY_QUALITY_RESULTS: QualityResults = {
  qualitaetsberichte: [],
  normpruefungen: [],
  weitereFormate: [],
};

export function qualityResultsOf(values: ResultValues): QualityResults {
  return {
    qualitaetsberichte: tagged<QualityPayload>(values.findings, 'qualitaet'),
    normpruefungen: tagged<StandardReferencesPayload>(values.findings, 'normverweise'),
    weitereFormate: tagged<FurtherFormatePayload>(values.list, 'weitere-formate'),
  };
}

/* ---------------- own lists (eigene Einstellungen) ---------------- */

export const OWN_LISTS_KEY = 'lv-studio:eigene-listen';
export const OWN_LISTS_FORMAT = 'lvstudio-eigene-listen/1';
/** The names before the levels were renamed (05.11.2026); read, never written. */
export const OLD_LISTS_KEY = 'lv-studio:buero-listen';
export const OLD_LISTS_FORMAT = 'lvstudio-buero-listen/1';

export interface OwnLists {
  standards: StandardEntry[];
  ancillaryServices: AncillaryServiceList[];
}

function storage(): Storage | null {
  try {
    return typeof globalThis.localStorage === 'undefined' ? null : globalThis.localStorage;
  } catch {
    return null;
  }
}

/** Read and validate a `lvstudio-eigene-listen/1` text (or the older `lvstudio-buero-listen/1`). A broken row refuses the whole file, with every reason. */
export function ownListsFromText(
  text: string,
): { ok: true; listen: OwnLists } | { ok: false; grund: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, grund: 'Keine JSON-Datei.' };
  }
  // Before the format step the file and the storage named the lists `normen` and `nebenleistungen`:
  // both are read, a new name wins; the format stays `/1`.
  const old = raw as { normen?: unknown; nebenleistungen?: unknown };
  const r = raw as { format?: unknown; standards?: unknown; ancillaryServices?: unknown };
  const standardRows = r.standards ?? old.normen;
  const serviceRows = r.ancillaryServices ?? old.nebenleistungen;
  if (
    typeof r.format !== 'string' ||
    !(r.format.startsWith('lvstudio-eigene-listen/') || r.format.startsWith('lvstudio-buero-listen/'))
  ) {
    return { ok: false, grund: 'Keine Listen-Datei der eigenen Einstellungen (lvstudio-eigene-listen).' };
  }
  if (r.format !== OWN_LISTS_FORMAT && r.format !== OLD_LISTS_FORMAT) {
    return { ok: false, grund: `${r.format}: bitte mit einer neueren LV-Studio-Version öffnen.` };
  }
  const error: string[] = [];
  const standards: StandardEntry[] = [];
  for (const [i, e] of (Array.isArray(standardRows) ? standardRows : []).entries()) {
    const n = e as Partial<StandardEntry>;
    if (typeof n.norm !== 'string' || readStandardReferences(n.norm).length === 0) {
      error.push(`Norm ${i + 1}: „${String(n.norm)}“ ist keine lesbare Bezeichnung.`);
      continue;
    }
    if (n.ausgabeGueltig !== null && typeof n.ausgabeGueltig !== 'string') {
      error.push(`Norm ${i + 1}: Ausgabe fehlt (null für „nicht erfasst“).`);
      continue;
    }
    standards.push({
      norm: n.norm,
      ausgabeGueltig: n.ausgabeGueltig,
      ...(typeof n.ersetztDurch === 'string' ? { ersetztDurch: n.ersetztDurch } : {}),
    });
  }
  const ancillaryServices: AncillaryServiceList[] = [];
  for (const [i, e] of (Array.isArray(serviceRows) ? serviceRows : []).entries()) {
    const l = e as Partial<AncillaryServiceList>;
    if (typeof l.gewerk !== 'string' || !Array.isArray(l.themen) || !l.quelle) {
      error.push(`Nebenleistungs-Liste ${i + 1}: Gewerk, Quelle oder Themen fehlen.`);
      continue;
    }
    ancillaryServices.push(l as AncillaryServiceList);
  }
  if (error.length > 0) return { ok: false, grund: error.join(' ') };
  return { ok: true, listen: { standards: standards, ancillaryServices: ancillaryServices } };
}

export function ownListsText(lists: OwnLists): string {
  return `${JSON.stringify({ format: OWN_LISTS_FORMAT, ...lists }, null, 2)}\n`;
}

/** The own lists from the app's storage (the old key as fallback); empty when there are none or they are unreadable. */
export function ownListsLoad(): OwnLists {
  const empty: OwnLists = { standards: [], ancillaryServices: [] };
  const sp = storage();
  if (!sp) return empty;
  try {
    const text = sp.getItem(OWN_LISTS_KEY) ?? sp.getItem(OLD_LISTS_KEY);
    if (!text) return empty;
    const r = ownListsFromText(text);
    return r.ok ? r.listen : empty;
  } catch {
    return empty;
  }
}

function ownListsSave(lists: OwnLists): void {
  const sp = storage();
  if (!sp) return;
  try {
    sp.setItem(OWN_LISTS_KEY, ownListsText(lists));
  } catch {
    /* storage full or blocked: the lists live for the session, the file export keeps them */
  }
}

/* ---------------- store ---------------- */

export interface QualityState {
  /** The own Normenliste (eigene Einstellungen, app storage; empty in the default settings). */
  ownStandards: StandardEntry[];
  /** The own Nebenleistungs-Listen per Gewerk (eigene Einstellungen; empty in the default settings). */
  ownAncillaryServices: AncillaryServiceList[];

  setOwnStandards: (list: StandardEntry[]) => void;
  setOwnAncillaryServices: (lists: AncillaryServiceList[]) => void;
  /** Both own lists as a file (`lvstudio-eigene-listen/1`), to carry to another machine. */
  ownListsFile: () => { name: string; text: string };
  /** Read such a file; replaces both lists. A broken row refuses the whole file. */
  ownListsRead: (text: string) => LvResult;
  /**
   * Insert a written reference into a position's long text — as a manual value
   * with its reason (core `setOverride`), one log line, one undo step.
   * `stelle` = character index in the long text (default: the end).
   */
  standardReferenceInsertIn: (positionKey: string, reference: string, place?: number) => LvResult;
  /**
   * The open LV as Excel (unpriced with the marker line, or priced), or null without positions.
   * `lv`: another LV than the open one — the LV on the wire of „Tabelle schreiben", so the
   * Ausgabe-Baustein writes with the same exporter as this page's buttons.
   */
  exportExcelLv: (
    options?: {
      prices?: boolean;
      longText?: boolean;
    },
    lv?: LvData,
  ) => { name: string; bytes: Uint8Array; hints: string[] } | null;
  /** The open LV (or `lv`, as for `exportExcelLv`) as Word, or null without positions. */
  exportWordLv: (
    options?: { prices?: boolean; longText?: boolean },
    lv?: LvData,
  ) => {
    name: string;
    bytes: Uint8Array;
  } | null;
  /**
   * For a dropped file: the sentence when it is GAEB 90 or GAEB 2000 (recognised,
   * not read — the specification is not freely available); null otherwise.
   */
  formatHint: (name: string, content: Uint8Array | string) => string | null;
}

/** The refusal sentence for GAEB 90/2000, or null when the file is something else. */
export function gaebOldHint(name: string, content: Uint8Array | string): string | null {
  const e = detectFormat(name, content);
  return e.format === 'gaeb-90' || e.format === 'gaeb-2000' ? e.meldung : null;
}

export function qualityActions(set: SetState, get: Read): QualityState {
  const start = ownListsLoad();
  const lvData = (): LvData | null => {
    const p = get().project;
    if (!p || p.positions.every((x) => x.flags.isRemoved)) return null;
    return {
      name: get().trackContext?.name ?? p.name,
      titles: p.titles,
      positions: p.positions,
    };
  };
  return {
    ownStandards: start.standards,
    ownAncillaryServices: start.ancillaryServices,

    setOwnStandards: (list) => {
      set({ ownStandards: [...list] });
      ownListsSave({ standards: list, ancillaryServices: get().ownAncillaryServices });
    },
    setOwnAncillaryServices: (lists) => {
      set({ ownAncillaryServices: [...lists] });
      ownListsSave({ standards: get().ownStandards, ancillaryServices: lists });
    },
    ownListsFile: () => ({
      name: 'Eigene_Listen_Normen_Nebenleistungen.json',
      text: ownListsText({
        standards: get().ownStandards,
        ancillaryServices: get().ownAncillaryServices,
      }),
    }),
    ownListsRead: (text) => {
      const r = ownListsFromText(text);
      if (!r.ok) return { ok: false, grund: r.grund };
      set({ ownStandards: r.listen.standards, ownAncillaryServices: r.listen.ancillaryServices });
      ownListsSave(r.listen);
      return {
        ok: true,
        keys: [],
        text: `${r.listen.standards.length} Norm(en), ${r.listen.ancillaryServices.length} Nebenleistungs-Liste(n) übernommen`,
      };
    },

    standardReferenceInsertIn: (positionKey, reference, place) => {
      const project = get().project;
      if (!project) return { ok: false, grund: 'Kein Projekt geöffnet.' };
      const p = project.positions.find((x) => x.key === positionKey);
      if (!p) return { ok: false, grund: `Position „${positionKey}“ gibt es nicht.` };
      const v = reference.trim();
      if (readStandardReferences(v).length === 0) {
        return { ok: false, grund: `„${v}“ ist kein lesbarer Normverweis.` };
      }
      const old = longTextOf(p);
      const created = insertStandardReference(old, place ?? old.length, v);
      const at = new Date().toISOString();
      const reason = `Normverweis eingefügt: ${v}`;
      const { position, change } = setOverride(
        p,
        'longText',
        created,
        reason,
        at,
        nextHistoryId(project.manualHistory),
      );
      const after: Project = withDuplicatesSettled(
        project,
        {
          ...project,
          positions: project.positions.map((x) => (x.key === positionKey ? position : x)),
          manualHistory: [change, ...project.manualHistory],
          log: appendLog(project.log, 'edit', `${p.oz}: ${reason}`, at),
        },
        at,
      );
      set({
        project: {
          ...after,
          history: rememberStep(
            project.history,
            historyStep(
              { titles: project.titles, positions: project.positions },
              { titles: after.titles, positions: after.positions },
              `${p.oz} Normverweis`,
              at,
            ),
          ),
        },
        dirty: true,
        saved: false,
      });
      return { ok: true, keys: [positionKey], text: `${p.oz}: ${v} eingefügt` };
    },

    exportExcelLv: (options = {}, given) => {
      const lv = given ?? lvData();
      if (!lv || lv.positions.every((x) => x.flags.isRemoved)) return null;
      const withPrice = options.prices === true;
      const r = excelLv(lv, {
        preise: withPrice ? 'mit' : 'ohne',
        langtexte: options.longText !== false,
      });
      return {
        name: fileName(withPrice ? `${lv.name} bepreist` : lv.name, '.xlsx'),
        bytes: r.bytes,
        hints: r.hinweise,
      };
    },

    exportWordLv: (options = {}, given) => {
      const lv = given ?? lvData();
      if (!lv || lv.positions.every((x) => x.flags.isRemoved)) return null;
      return {
        name: fileName(lv.name, '.docx'),
        bytes: docxLv(lv, {
          preise: options.prices === true ? 'mit' : 'ohne',
          langtexte: options.longText !== false,
        }),
      };
    },

    formatHint: (name, content) => gaebOldHint(name, content),
  };
}

/* ---------------- Arbeitsstand ---------------- */

/** Nothing per Spur: the lists belong to the own settings and the findings are recomputed. */
export function qualitySave(_s: StoreState): unknown {
  return undefined;
}

/** The own lists survive a Spur switch — nothing to reset here. */
export function qualityLoad(_saved: unknown): Partial<StoreState> {
  return {};
}

/* ---------------- demo ---------------- */

/**
 * Nordtor: the issued Trockenbau LV checked in the Texte Spur (the X83 read as
 * the LV there), so the Mengen Spur's LV and its Fahrplan stay as they were.
 * No own list is set: the report says which checks did not run and why.
 */
export async function exampleNordtorQuality(h: ExampleHelp): Promise<void> {
  const { useStore } = await import('../store.js');
  const { blockEnsure, gaebLoad } = await import(
    '../examples-sources'
  );
  const st = () => useStore.getState();
  const lv = h.file(/^01_LV_Trockenbau.*\.x83$/i, '01_LV_Trockenbau X83 (Qualitätsprüfung)');
  if (!lv) return;
  const track = h.open('texte', 'Trockenbau');
  if (!track) {
    h.notLoaded('Trockenbau', 'Qualitätsprüfung: kein Texte-Workflow für Trockenbau.');
    return;
  }
  // In the LV-Erstellung (lvprojekt/4) the issued LV is there already; the checks sit in
  // „LV zusammenstellen“ behind it. A track opened only now reads the file as its LV.
  if (!h.stayed()) {
    const r = await gaebLoad(lv);
    if (r.grund) {
      h.notLoaded('Trockenbau', `Qualitätsprüfung: ${r.grund}`);
      return;
    }
  }
  blockEnsure('lv-qualitaet');
  blockEnsure('normverweise');
  await st().generateLv();
  const q = st().moduleResults.qualitaetsberichte[0];
  const n = st().moduleResults.normpruefungen[0];
  if (!q) {
    const reason = st().runReport?.skipped.find((x) => x.label.includes('Qualität'))?.reason;
    h.hint(`Qualitätsprüfung Trockenbau: lief nicht (${reason ?? 'ohne Grund'}).`);
  } else {
    const reasons = [...new Set(q.bericht.notRun.map((x) => x.grund.replace(/\.$/, '')))];
    h.hint(
      `Qualitätsprüfung Trockenbau (${lv.name}): ${q.bericht.zusammenfassung}` +
        (reasons.length > 0 ? ` (${reasons.slice(0, 3).join('; ')})` : '') +
        (n
          ? `; Normverweise: ${n.pruefung.verweise.length} gefunden, ${n.findings.length} Befund(e)${n.mitListe ? '' : ', ohne eigene Normenliste nur „ohne Ausgabe“ geprüft'}`
          : '') +
        '.',
    );
  }
  h.loaded('Trockenbau', `${lv.name} (Qualitätsprüfung, Texte)`);
  h.finish(track);
}
