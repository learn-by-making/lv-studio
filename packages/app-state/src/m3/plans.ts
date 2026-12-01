/**
 * Round 3 (decision 0040): the three blocks of `@lv-studio/plaene` (0031).
 *
 * - **Grundlagenregister** (Grundlagen): the register is project-wide and lives
 *   in `stapel.werkzeuge.register`; the store reaches it only through
 *   `stapelZugriff`. The block holds plan files; its runner *reports* the
 *   register and the held files not yet in it, it never writes. Taking a file
 *   in is the planner's action (`registerDateiAufnehmen`, `registerAusBaustein`);
 *   a higher Index makes the older entry „überholt" and hands the Grundlagen
 *   Spur's output `grundlagen` on as a new revision, so the reading Spuren must
 *   nachziehen. Additions (`registerErgaenzen`) are appended, never written over.
 * - **Plan-Ansicht PDF** (Grundlagen): the render model of one page of the held
 *   PDF, as a result (`modulErgebnisse.planAnsichten`) — no wire carries it.
 * - **Mengen aus PDF-Plan** (Mengen): calibration, measurements and symbol names
 *   are the planner's per-block state (`pdfAufmass`, kept with the Spur); the
 *   runner recomputes every quantity from the PDF and that state. Without a
 *   confirmed calibration there is no quantity. The takeoff reaches the LV only
 *   through „Listen → LV": `pdfAufmassUebernehmen` hands the table of one unit
 *   to `adoptList`, and only that table travels on the wire.
 */
import { appendLog } from '@lv-studio/core';
import { listColumns } from '@lv-studio/list-lv';
import type { Room, SourceTable } from '@lv-studio/lv-model';
import {
  type MeasurementTable,
  type MeasurementRow,
  measurementTables,
  type PlanLabel,
  nameSymbol,
  confirmCalibration,
  type AreaComparison,
  areaComparison,
  type FoundationsRegister,
  type Calibration,
  calibrateScale,
  calibrateTwoPoints,
  calibrationFromTitleBlock,
  EMPTY_REGISTER,
  readLabels,
  type PlanSelection as MessAuswahl,
  type PlanMeasurement,
  measureArea,
  measureLength,
  type PlanKind,
  type TitleBlock,
  type PlanListComparison,
  type PlanRoom,
  type Point,
  planView,
  titleBlock,
  readPlanList,
  checksum,
  type RegisterEntry,
  roomsFromLabels,
  registerFilingCsv,
  complete as registerErgaenzung,
  registerTable,
  registerPlan,
  type PageModel,
  type SymbolGroup,
  pageCount,
  setPlanNumber,
  symbolGroups,
  symbolCandidates,
  compareWithPlanList,
  noteCheck,
  countPerRoom,
  rowFromMeasurement,
  rowsFromCount,
} from '@lv-studio/plaene';
import { withLog, type ProjectStack } from '@lv-studio/stapel';
import { type Message, tableToXlsx } from '@lv-studio/wandler';
import { blockOf, blockWithId, changeWorkflowAtPath, isKindGraph, type Runners, type Workflow } from '@lv-studio/workflow';
import type { ExampleSource } from '../examples-sources.js';
import { blockInsert, blockInsertIn, connectBlocks } from '../kette.js';
import type { LvResult } from '../lv-actions.js';
import type { BlockFile } from '../runners.js';
import type { ModuleContext } from '../runners-module.js';
import type { StoreState } from '../store.js';
import {
  type ExampleHelp,
  type ResultValues,
  tagged,
  type Read,
  type SetState,
} from './typen.js';

/* ---------------- types ---------------- */

export type PdfUnit = 'm²' | 'm' | 'Stk';

/** One measurement the planner asked for; its value is recomputed on every run. */
export interface PdfMeasurementEntry {
  id: string;
  art: 'flaeche' | 'laenge';
  auswahl: MessAuswahl;
  bezeichnung: string;
  raum?: { nummer: string | null; name: string | null };
  /** Curves flattened only when the planner accepted a tolerance (metres). */
  toleranzMeter?: number;
}

/** The planner's work on one „Mengen aus PDF-Plan" block. */
export interface PdfMeasurementState {
  seite: number;
  kalibrierung: Calibration | null;
  messungen: PdfMeasurementEntry[];
  /** Symbol names, by the instance the planner picked (`B3`, `P12`). */
  symbole: { kandidat: string; name: string }[];
  /** The unit whose table was handed to „Listen → LV" — the one that travels on the wire. */
  einheit: PdfUnit | null;
}

export const EMPTY_PDF_MEASUREMENT: PdfMeasurementState = {
  seite: 1,
  kalibrierung: null,
  messungen: [],
  symbole: [],
  einheit: null,
};

export type PdfCalibrationInput =
  | { art: 'zwei-punkte'; a: Point; b: Point; strecke: number }
  /** The first segment of a drawn line (a scale bar) as the known distance. */
  | { art: 'pfad'; pfad: number; strecke: number }
  | { art: 'massstab'; n: number }
  /** The plan header's Maßstab — a proposal until `pdfKalibrierungBestaetigen`. */
  | { art: 'plankopf' };

export interface RegisterDetails {
  planart?: PlanKind | null;
  stand?: string | null;
  quelle?: string | null;
}

/* ---------------- payloads ---------------- */

export interface FoundationsRegisterPayload {
  kind: 'grundlagenregister';
  block: string;
  /** The project's register; `null` without a project stack. */
  register: FoundationsRegister | null;
  aktuell: number;
  ueberholt: number;
  /** Held files whose checksum the register does not know yet. */
  nichtImRegister: string[];
  bericht: string[];
}

export interface PlanViewPayload {
  kind: 'plan-ansicht';
  block: string;
  datei: string;
  seite: number;
  seiten: number;
  modell: PageModel;
  /** „Beschneidungspfad nicht angewendet: 3 ×" … one line per operator not carried out. */
  nichtAusgewertet: string[];
  bericht: string[];
}

export interface PdfMeasurementResult {
  eintrag: PdfMeasurementEntry;
  messung: PlanMeasurement;
}

export interface PdfMeasurementPayload {
  kind: 'pdf-aufmass';
  block: string;
  datei: string;
  seite: number;
  seiten: number;
  kalibrierung: Calibration | null;
  /** Why there is no quantity, or null when the calibration is usable. */
  ohneMenge: string | null;
  /** The plan header's Maßstab as a proposal (not applied until confirmed). */
  vorschlag: Calibration | null;
  kopf: TitleBlock;
  beschriftungen: PlanLabel[];
  raeume: PlanRoom[];
  gruppen: SymbolGroup[];
  messungen: PdfMeasurementResult[];
  zeilen: MeasurementRow[];
  tabellen: MeasurementTable[];
  abgleich: AreaComparison;
  bericht: string[];
  /** The cross-check's findings („auffällig"), for a generic counter. */
  findings: AreaComparison['befunde'];
}

export interface PlansState {
  /** Per „Mengen aus PDF-Plan" block instance: calibration, measurements, symbol names (kept with the Spur). */
  pdfMeasurement: Record<string, PdfMeasurementState>;

  /** The project's Grundlagenregister, or null without a stack / before the first entry. */
  registerRead: () => FoundationsRegister | null;
  /** A file into the register (checksum, rules, plan header for PDFs). Publishes `grundlagen` when something becomes überholt. */
  registerFileTake: (file: BlockFile, details?: RegisterDetails) => Promise<LvResult>;
  /** Every file a Grundlagenregister block holds that the register does not know yet. */
  registerFromBlock: (
    instanceId?: string,
    details?: Record<string, RegisterDetails>,
  ) => Promise<LvResult>;
  /** Append an addition to an entry; never overwrites. */
  registerAdd: (
    entryId: string,
    e: { text: string; quelle: string; am: string },
  ) => LvResult;
  /** Planart, Stand, Quelle … set by the planner. */
  registerDetailsSet: (entryId: string, details: RegisterDetails) => LvResult;
  /** Plannummer and Index by hand; supersession is re-evaluated (and published). */
  registerPlanNumberSet: (
    entryId: string,
    planNumber: string | null,
    index: string | null,
  ) => Promise<LvResult>;
  /** „gesichtet von … am …". */
  registerPruefvermerk: (entryId: string, from: string, note?: string) => LvResult;
  /** Register ↔ Planliste (xlsx/csv) per Plannummer — a report, nothing is changed. */
  registerPlanlisteVergleichen: (
    file: BlockFile,
  ) => Promise<
    | { ok: true; zeilen: PlanListComparison[]; ohnePlannummer: number }
    | { ok: false; reason: string }
  >;
  /** `grundlagenregister.csv` (Ablage columns first) or an xlsx of the register. */
  registerFile: (format: 'csv' | 'xlsx') => { name: string; bytes: Uint8Array } | null;

  pdfPageChoose: (instanceId: string, page: number) => LvResult;
  pdfKalibrieren: (instanceId: string, input: PdfCalibrationInput) => Promise<LvResult>;
  pdfCalibrationConfirm: (instanceId: string) => LvResult;
  pdfMeasurementAdd: (
    instanceId: string,
    m: Omit<PdfMeasurementEntry, 'id'>,
  ) => Promise<LvResult>;
  pdfMeasurementRemove: (instanceId: string, id: string) => LvResult;
  /** One area measurement per room the plan's stamps name (Bezeichnung from the planner). */
  pdfRoomsMeasure: (instanceId: string, designation: string) => Promise<LvResult>;
  pdfSymbolBenennen: (instanceId: string, candidateId: string, name: string) => Promise<LvResult>;
  /** The takeoff table of one unit into „Listen → LV" (adoptList), summed by Bezeichnung, then the chain. */
  pdfMeasurementAdopt: (unit: PdfUnit, instanceId?: string) => Promise<LvResult>;
}

export interface PlansResults {
  grundlagenregister: FoundationsRegisterPayload[];
  planAnsichten: PlanViewPayload[];
  pdfAufmasse: PdfMeasurementPayload[];
}

export const EMPTY_PLANS_RESULTS: PlansResults = {
  grundlagenregister: [],
  planAnsichten: [],
  pdfAufmasse: [],
};

/* ---------------- pure helpers ---------------- */

/** The register a stack holds in `werkzeuge.register`, or null. */
export function registerFrom(stack: ProjectStack | null | undefined): FoundationsRegister | null {
  const r = stack?.tools.register as FoundationsRegister | undefined;
  return r && Array.isArray(r.eintraege) ? r : null;
}

function bytesOf(d: BlockFile): Uint8Array {
  return typeof d.inhalt === 'string' ? new TextEncoder().encode(d.inhalt) : d.inhalt;
}

const text = (m: Message[]) => m.map((x) => x.text);

/** Page models per held file object, so a re-run does not parse the PDF again. */
const modelCache = new WeakMap<Uint8Array, Map<number, Promise<PageModel | string>>>();

async function modelFrom(d: BlockFile, page: number): Promise<PageModel> {
  const bytes = bytesOf(d);
  let perPage = typeof d.inhalt === 'string' ? undefined : modelCache.get(d.inhalt);
  if (!perPage && typeof d.inhalt !== 'string') {
    perPage = new Map();
    modelCache.set(d.inhalt, perPage);
  }
  let p = perPage?.get(page);
  if (!p) {
    p = planView(bytes, page).then((r) => (r.ok ? r.ergebnis : `${d.name}: ${r.fehler}`));
    perPage?.set(page, p);
  }
  const m = await p;
  if (typeof m === 'string') throw new Error(m);
  return m;
}

/** The one PDF a block holds (config `datei` names it among several). */
function aPdf(
  files: readonly BlockFile[],
  config: Record<string, unknown>,
): BlockFile {
  const pdf = files.filter((d) => /\.pdf$/i.test(d.name));
  if (pdf.length === 0) throw new Error('Keine PDF-Datei im Baustein geladen.');
  const wished = typeof config.datei === 'string' ? config.datei : undefined;
  if (wished) {
    const f = pdf.find((d) => d.name === wished);
    if (!f) throw new Error(`„${wished}“ ist im Baustein nicht geladen.`);
    return f;
  }
  if (pdf.length > 1) {
    throw new Error(
      `Mehrere PDF-Dateien geladen (${pdf.map((d) => d.name).join(', ')}) — im Baustein eine wählen.`,
    );
  }
  return pdf[0] as BlockFile;
}

function notEvaluatedRows(m: PageModel): string[] {
  return Object.entries(m.nichtAusgewertet).map(
    ([op, n]) => `Operator ${op}: ${n} × nicht ausgewertet`,
  );
}

/** Room areas of the room list in the store, as a further source for the cross-check. */
function roomListSource(rooms: readonly Room[]) {
  const merged = rooms.filter((r) => r.number.trim() !== '');
  if (merged.length === 0) return [];
  return [
    { name: 'Raumliste', flaechen: new Map(merged.map((r) => [r.number, r.floorArea] as const)) },
  ];
}

/**
 * Everything „Mengen aus PDF-Plan" derives from the PDF and the planner's
 * state. Pure apart from parsing; the runner and `pdfAufmassUebernehmen` both
 * call it, so the table handed to the list is the table the result shows.
 */
export async function pdfMeasurementEvaluate(
  block: string,
  file: BlockFile,
  state: PdfMeasurementState,
  rooms: readonly Room[] = [],
): Promise<PdfMeasurementPayload> {
  const count = await pageCount(bytesOf(file));
  const pages = count.ok ? count.ergebnis : 0;
  const model = await modelFrom(file, state.seite);
  const report: string[] = [...text(model.bericht)];
  const l = readLabels(model);
  report.push(...text(l.bericht));
  const rr = roomsFromLabels(l.beschriftungen, l.flaechen);
  report.push(...text(rr.bericht));
  const head = titleBlock(l.beschriftungen);
  report.push(...text(head.bericht));
  const { vorschlag: proposal } = calibrationFromTitleBlock(model, l.beschriftungen);
  const cal = state.kalibrierung;
  const source = `${file.name}, Seite ${model.seite}`;

  const measurements: PdfMeasurementResult[] = state.messungen.map((entry) => {
    const options = entry.toleranzMeter
      ? { abflachen: { toleranzMeter: entry.toleranzMeter } }
      : {};
    const measurement =
      entry.art === 'flaeche'
        ? measureArea(model, entry.auswahl, cal, options)
        : measureLength(model, entry.auswahl, cal, options);
    return { eintrag: entry, messung: measurement };
  });
  const rows: MeasurementRow[] = [];
  for (const { eintrag: entry, messung: measurement } of measurements) {
    if (measurement.ok) {
      rows.push(rowFromMeasurement(measurement, entry.bezeichnung, source, entry.raum));
    } else {
      report.push(`${entry.bezeichnung}: ${measurement.grund}`);
    }
  }

  const candidates = symbolCandidates(model);
  let groups = symbolGroups(candidates);
  for (const s of state.symbole) {
    const r = nameSymbol(groups, s.kandidat, s.name);
    if (r.grund) report.push(`Symbol ${s.kandidat}: ${r.grund}`);
    groups = r.gruppen;
  }
  for (const g of groups.filter((x) => x.name !== null)) {
    const z = countPerRoom(g, candidates, rr.raeume);
    report.push(...text(z.bericht));
    rows.push(...rowsFromCount(z.zeilen, source, model.seite));
  }

  const withoutQuantity = !cal
    ? 'Keine Kalibrierung: ohne Maßstab keine Menge.'
    : cal.seite !== model.seite
      ? `Die Kalibrierung gilt für Seite ${cal.seite}, nicht für Seite ${model.seite}.`
      : !cal.bestaetigt
        ? `${cal.satz} — noch nicht bestätigt, daher keine Menge.`
        : null;
  // A count needs no scale; areas and lengths without one were refused above.
  const comparison = areaComparison(model, rr.raeume, cal, roomListSource(rooms));
  return {
    kind: 'pdf-aufmass',
    block,
    datei: file.name,
    seite: model.seite,
    seiten: pages,
    kalibrierung: cal,
    ohneMenge: withoutQuantity,
    vorschlag: proposal,
    kopf: head.kopf,
    beschriftungen: l.beschriftungen,
    raeume: rr.raeume,
    gruppen: groups,
    messungen: measurements,
    zeilen: rows,
    tabellen: measurementTables(rows, file.name),
    abgleich: comparison,
    bericht: report,
    findings: comparison.befunde,
  };
}

/* ---------------- runners ---------------- */

export function plansRunners(context: ModuleContext): Runners {
  const all = (id: string): BlockFile[] => context.fileList?.(id) ?? [];
  return {
    /** Reports the register and what the block holds that is not in it. Never writes. */
    grundlagenregister: async ({ instance }) => {
      const stack = context.stack?.() ?? null;
      const register = registerFrom(stack);
      const files = all(instance.id);
      if (!register && files.length === 0) {
        throw new Error('Keine Pläne im Baustein und noch kein Grundlagenregister im Projekt.');
      }
      const known = new Set((register?.eintraege ?? []).map((e) => e.pruefsumme));
      const notInTheRegister: string[] = [];
      for (const d of files) {
        if (!known.has(await checksum(bytesOf(d)))) notInTheRegister.push(d.name);
      }
      const report: string[] = [];
      if (!stack) report.push('Kein Projektstapel: das Grundlagenregister gehört dem Projekt.');
      if (notInTheRegister.length > 0) {
        report.push(
          `${notInTheRegister.length} Datei(en) im Baustein, aber noch nicht im Register: ${notInTheRegister.join(', ')}.`,
        );
      }
      const entries = register?.eintraege ?? [];
      // The PDFs it holds go on a wire (0058 4b), for a plan view, a takeoff or the comments.
      const pdfs = files.filter((d) => /\.pdf$/i.test(d.name));
      const payload: FoundationsRegisterPayload = {
        kind: 'grundlagenregister',
        block: instance.id,
        register,
        aktuell: entries.filter((e) => e.status === 'aktuell').length,
        ueberholt: entries.filter((e) => e.status === 'ueberholt').length,
        nichtImRegister: notInTheRegister,
        bericht: report,
      };
      return { register: [payload], ...(pdfs.length > 0 ? { pdf: pdfs } : {}) };
    },

    /** The render model of one page; on no wire, reachable through `modulErgebnisse.planAnsichten`. */
    'plan-ansicht-pdf': async ({ instance }) => {
      const file = aPdf(all(instance.id), instance.config);
      const page = typeof instance.config.seite === 'number' ? instance.config.seite : 1;
      const count = await pageCount(bytesOf(file));
      if (!count.ok) throw new Error(`${file.name}: ${count.fehler}`);
      const model = await modelFrom(file, page);
      const payload: PlanViewPayload = {
        kind: 'plan-ansicht',
        block: instance.id,
        datei: file.name,
        seite: page,
        seiten: count.ergebnis,
        modell: model,
        nichtAusgewertet: notEvaluatedRows(model),
        bericht: [
          ...text(model.bericht),
          ...(model.bilder.length > 0
            ? [`${model.bilder.length} Rasterbild(er), nicht messbar.`]
            : []),
          ...(model.unlesbareTexte.length > 0
            ? [`${model.unlesbareTexte.length} Text(e) nicht lesbar.`]
            : []),
        ],
      };
      return { list: [payload] };
    },

    /**
     * The takeoff, recomputed from the PDF and the planner's state. Only the
     * table of the unit handed to „Listen → LV" goes on the wire — that block
     * checks the headings against the list it was given.
     */
    'mengen-aus-pdf': async ({ instance }) => {
      const file = aPdf(all(instance.id), instance.config);
      const s = context.state?.();
      const state = s?.pdfMeasurement[instance.id] ?? EMPTY_PDF_MEASUREMENT;
      const payload = await pdfMeasurementEvaluate(instance.id, file, state, s?.rooms ?? []);
      const list: unknown[] = [payload];
      const t = state.einheit
        ? payload.tabellen.find((x) => x.einheit === state.einheit)
        : undefined;
      if (t) list.push({ kind: 'table', table: t.table, note: t.note });
      return { list };
    },
  };
}

export function plansResultsOf(values: ResultValues): PlansResults {
  return {
    grundlagenregister: tagged<FoundationsRegisterPayload>(values.list, 'grundlagenregister'),
    planAnsichten: tagged<PlanViewPayload>(values.list, 'plan-ansicht'),
    pdfAufmasse: tagged<PdfMeasurementPayload>(values.list, 'pdf-aufmass'),
  };
}

/* ---------------- persistence ---------------- */

export function plansSave(s: StoreState): unknown {
  const measurement = Object.entries(s.pdfMeasurement ?? {});
  return measurement.length > 0 ? { pdfAufmass: Object.fromEntries(measurement) } : undefined;
}

export function plansLoad(saved: unknown): Partial<StoreState> {
  const g = (saved ?? {}) as { pdfAufmass?: Record<string, PdfMeasurementState> };
  return { pdfMeasurement: g.pdfAufmass ?? {} };
}

/* ---------------- actions ---------------- */

const WITHOUT_STACK = 'Kein Projektstapel geöffnet — das Grundlagenregister gehört dem Projekt.';

function isoDate(german: string | null): string | null {
  const m = german ? /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(german.trim()) : null;
  return m
    ? `${m[3]}-${(m[2] as string).padStart(2, '0')}-${(m[1] as string).padStart(2, '0')}`
    : null;
}

export function plansActions(set: SetState, get: Read): PlansState {
  const now = () => new Date().toISOString();

  /** Write the register into the stack with one log line. */
  function write(register: FoundationsRegister, log: string): string | null {
    const z = get().stackAccess;
    if (!z) return WITHOUT_STACK;
    return z.change((s, w) =>
      withLog({ ...s, tools: { ...s.tools, register } }, w, `Grundlagenregister: ${log}`),
    );
  }

  /** Publish `grundlagen` from the Grundlagen Spur when entries became überholt. */
  async function passWhenSuperseded(
    before: FoundationsRegister,
    after: FoundationsRegister,
  ): Promise<string[]> {
    const created = after.eintraege.filter(
      (e) =>
        e.status === 'ueberholt' &&
        before.eintraege.find((v) => v.id === e.id)?.status !== 'ueberholt',
    );
    if (created.length === 0) return [];
    const z = get().stackAccess;
    const reason = z?.read()?.tracks.find((s) => s.phase === 'grundlagen');
    if (!z || !reason) return [];
    const occasion = created
      .map((e) => {
        const through = after.eintraege.find((x) => x.id === e.ueberholtDurch);
        return `${e.plannummer ?? e.name} Index ${e.index ?? '?'} überholt durch Index ${through?.index ?? '?'}`;
      })
      .join('; ');
    const ok = await z.pass('grundlagen', occasion, reason.id);
    return ok ? [`Grundlagen weitergegeben (${occasion}) — lesende Workflows ziehen nach.`] : [];
  }

  function stateFrom(id: string): PdfMeasurementState {
    return get().pdfMeasurement[id] ?? EMPTY_PDF_MEASUREMENT;
  }
  function stateSet(id: string, z: PdfMeasurementState): void {
    set({ pdfMeasurement: { ...get().pdfMeasurement, [id]: z }, dirty: true, saved: false });
  }
  function pdfFile(id: string): BlockFile | string {
    const b = blockWithId(get().workflow, id)?.block;
    if (!b) return `Baustein „${id}“ ist nicht im Workflow.`;
    try {
      return aPdf(get().blockFiles[id] ?? [], b.config);
    } catch (error) {
      return error instanceof Error ? error.message : 'Keine PDF-Datei.';
    }
  }
  function logRow(text: string): void {
    const project = get().project;
    if (project)
      set({ project: { ...project, log: appendLog(project.log, 'edit', text, now()) } });
  }

  const take = async (
    file: BlockFile,
    details: RegisterDetails = {},
  ): Promise<LvResult> => {
    const z = get().stackAccess;
    const stack = z?.read();
    if (!z || !stack) return { ok: false, grund: WITHOUT_STACK };
    const before = registerFrom(stack) ?? EMPTY_REGISTER;
    const bytes = bytesOf(file);
    const sum = await checksum(bytes);
    const r = registerPlan(before, {
      name: file.name,
      eingang: now().slice(0, 10),
      pruefsumme: sum,
      bytes: bytes.byteLength,
      ...(details.stand !== undefined ? { stand: details.stand } : {}),
      ...(details.quelle !== undefined ? { quelle: details.quelle } : {}),
      ...(details.planart !== undefined ? { planart: details.planart } : {}),
    });
    const messages = text(r.bericht);
    let register = r.register;
    const entry = r.eintrag;
    // A PDF whose name no rule reads: the plan header may say it (herkunft plankopf, 0031 open point).
    const created = entry && !before.eintraege.some((e) => e.id === entry.id);
    if (created && entry && entry.plannummer === null && /\.pdf$/i.test(file.name)) {
      try {
        const model = await modelFrom(file, 1);
        const head = titleBlock(readLabels(model).beschriftungen).kopf;
        if (head.plannummer && head.index) {
          const p = setPlanNumber(register, entry.id, head.plannummer, head.index);
          register = {
            eintraege: p.register.eintraege.map((e) =>
              e.id === entry.id
                ? {
                    ...e,
                    plannummerHerkunft: { art: 'plankopf' as const },
                    massstab: e.massstab ?? head.massstab,
                    planverfasser: e.planverfasser ?? head.planverfasser,
                    stand: e.stand ?? isoDate(head.datum),
                  }
                : e,
            ),
          };
          messages.push(
            `${file.name}: Plannummer ${head.plannummer}, Index ${head.index} aus dem Plankopf gelesen.`,
            ...text(p.bericht),
          );
        }
      } catch {
        messages.push(`${file.name}: Plankopf nicht lesbar; Plannummer bleibt leer.`);
      }
    }
    const error = write(register, `${file.name} aufgenommen`);
    if (error) return { ok: false, grund: error };
    messages.push(...(await passWhenSuperseded(before, register)));
    const e = register.eintraege.find((x) => x.id === entry?.id);
    return {
      ok: true,
      keys: e ? [e.id] : [],
      text: e
        ? `${file.name} im Grundlagenregister (${e.id}${e.plannummer ? `, ${e.plannummer} Index ${e.index}` : ''})`
        : `${file.name}: nichts aufgenommen`,
      meldungen: messages,
    };
  };

  /** Apply a pure register change, write it, publish when needed. */
  async function registerChange(
    fn: (r: FoundationsRegister) => { register: FoundationsRegister; bericht: Message[] },
    log: string,
  ): Promise<LvResult> {
    const before = registerFrom(get().stackAccess?.read());
    if (!get().stackAccess?.read()) return { ok: false, grund: WITHOUT_STACK };
    if (!before) return { ok: false, grund: 'Das Grundlagenregister ist noch leer.' };
    const r = fn(before);
    const discarded = r.bericht.find((m) => m.art === 'verworfen');
    if (discarded) return { ok: false, grund: discarded.text };
    if (r.register === before)
      return {
        ok: true,
        keys: [],
        text: r.bericht[0]?.text ?? 'Unverändert.',
        meldungen: text(r.bericht),
      };
    const error = write(r.register, log);
    if (error) return { ok: false, grund: error };
    const more = await passWhenSuperseded(before, r.register);
    return { ok: true, keys: [], text: log, meldungen: [...text(r.bericht), ...more] };
  }

  /** Synchronous variant for changes that cannot make anything überholt. */
  function registerChangeSync(
    fn: (r: FoundationsRegister) => { register: FoundationsRegister; bericht: Message[] },
    log: string,
  ): LvResult {
    const before = registerFrom(get().stackAccess?.read());
    if (!get().stackAccess?.read()) return { ok: false, grund: WITHOUT_STACK };
    if (!before) return { ok: false, grund: 'Das Grundlagenregister ist noch leer.' };
    const r = fn(before);
    const discarded = r.bericht.find((m) => m.art === 'verworfen');
    if (discarded) return { ok: false, grund: discarded.text };
    if (r.register === before)
      return {
        ok: true,
        keys: [],
        text: r.bericht[0]?.text ?? 'Unverändert.',
        meldungen: text(r.bericht),
      };
    const error = write(r.register, log);
    if (error) return { ok: false, grund: error };
    return { ok: true, keys: [], text: log, meldungen: text(r.bericht) };
  }

  return {
    pdfMeasurement: {},

    registerRead: () => registerFrom(get().stackAccess?.read()),

    registerFileTake: take,

    registerFromBlock: async (instanceId, details = {}) => {
      const id =
        instanceId ?? blockOf(get().workflow, 'grundlagenregister')?.id;
      if (!id) return { ok: false, grund: 'Kein Grundlagenregister-Baustein im Workflow.' };
      const files = get().blockFiles[id] ?? [];
      if (files.length === 0) return { ok: false, grund: 'Keine Dateien im Baustein geladen.' };
      const keys: string[] = [];
      const messages: string[] = [];
      for (const d of files) {
        const r = await take(d, details[d.name] ?? {});
        if (!r.ok) return r;
        keys.push(...r.keys);
        messages.push(r.text, ...(r.meldungen ?? []));
      }
      return {
        ok: true,
        keys,
        text: `${files.length} Datei(en) ins Grundlagenregister`,
        meldungen: messages,
      };
    },

    registerAdd: (entryId, e) =>
      registerChangeSync(
        (r) => registerErgaenzung(r, entryId, e),
        `${entryId} ergänzt aus ${e.quelle}`,
      ),

    registerDetailsSet: (entryId, details) =>
      registerChangeSync((r) => {
        if (!r.eintraege.some((x) => x.id === entryId)) {
          return {
            register: r,
            bericht: [
              { art: 'verworfen', text: `Eintrag ${entryId} gibt es im Register nicht.` },
            ],
          };
        }
        const patch: Partial<RegisterEntry> = {};
        if (details.planart !== undefined) patch.planart = details.planart;
        if (details.stand !== undefined) patch.stand = details.stand;
        if (details.quelle !== undefined) patch.quelle = details.quelle;
        return {
          register: {
            eintraege: r.eintraege.map((x) => (x.id === entryId ? { ...x, ...patch } : x)),
          },
          bericht: [],
        };
      }, `Angaben zu ${entryId} gesetzt`),

    registerPlanNumberSet: (entryId, planNumber, index) =>
      registerChange(
        (r) => setPlanNumber(r, entryId, planNumber, index),
        `Plannummer ${entryId}: ${planNumber ?? '—'} Index ${index ?? '—'} (vom Planer)`,
      ),

    registerPruefvermerk: (entryId, from, note) =>
      registerChangeSync(
        (r) =>
          noteCheck(r, entryId, {
            von: from,
            am: now().slice(0, 10),
            ...(note ? { notiz: note } : {}),
          }),
        `${entryId} gesichtet von ${from}`,
      ),

    registerPlanlisteVergleichen: async (file) => {
      const register = registerFrom(get().stackAccess?.read()) ?? EMPTY_REGISTER;
      const list = await readPlanList(bytesOf(file), file.name);
      if (!list.ok) return { ok: false, reason: list.fehler };
      return { ok: true, ...compareWithPlanList(register, list.ergebnis) };
    },

    registerFile: (format) => {
      const register = registerFrom(get().stackAccess?.read());
      if (!register) return null;
      if (format === 'csv') {
        return {
          name: 'grundlagenregister.csv',
          bytes: new TextEncoder().encode(registerFilingCsv(register)),
        };
      }
      const r = tableToXlsx(registerTable(register));
      return r.ok ? { name: r.ergebnis.dateiname, bytes: r.ergebnis.bytes } : null;
    },

    pdfPageChoose: (instanceId, page) => {
      if (!Number.isInteger(page) || page < 1) return { ok: false, grund: 'Seite ab 1.' };
      // Measurements name paths of one page; another page starts empty, the calibration too.
      stateSet(instanceId, { ...EMPTY_PDF_MEASUREMENT, seite: page });
      return { ok: true, keys: [], text: `Seite ${page} gewählt` };
    },

    pdfKalibrieren: async (instanceId, input) => {
      const file = pdfFile(instanceId);
      if (typeof file === 'string') return { ok: false, grund: file };
      const z = stateFrom(instanceId);
      let model: PageModel;
      try {
        model = await modelFrom(file, z.seite);
      } catch (error) {
        return { ok: false, grund: error instanceof Error ? error.message : 'PDF nicht lesbar.' };
      }
      let cal: Calibration | null = null;
      if (input.art === 'plankopf') {
        const v = calibrationFromTitleBlock(model, readLabels(model).beschriftungen);
        if (!v.vorschlag) return { ok: false, grund: v.grund ?? 'Kein Maßstab im Plankopf.' };
        cal = v.vorschlag;
      } else if (input.art === 'massstab') {
        const r = calibrateScale(model, input.n);
        if (!r.ok) return { ok: false, grund: r.fehler };
        cal = r.ergebnis;
      } else {
        let a: Point;
        let b: Point;
        if (input.art === 'pfad') {
          const t = model.pfade.find((p) => p.id === input.pfad)?.teilpfade[0];
          const s = t?.segmente[0];
          if (!t || !s) return { ok: false, grund: `Pfad ${input.pfad} hat keine Strecke.` };
          a = t.start;
          b = s.bis;
        } else {
          a = input.a;
          b = input.b;
        }
        const r = calibrateTwoPoints(model, a, b, input.strecke);
        if (!r.ok) return { ok: false, grund: r.fehler };
        cal = r.ergebnis;
      }
      stateSet(instanceId, { ...z, kalibrierung: cal });
      logRow(`Mengen aus PDF-Plan ${file.name}: ${cal.satz}`);
      return { ok: true, keys: [], text: cal.satz };
    },

    pdfCalibrationConfirm: (instanceId) => {
      const z = stateFrom(instanceId);
      if (!z.kalibrierung) return { ok: false, grund: 'Keine Kalibrierung zum Bestätigen.' };
      const cal = confirmCalibration(z.kalibrierung);
      stateSet(instanceId, { ...z, kalibrierung: cal });
      logRow(`Mengen aus PDF-Plan: ${cal.satz}`);
      return { ok: true, keys: [], text: cal.satz };
    },

    pdfMeasurementAdd: async (instanceId, m) => {
      const file = pdfFile(instanceId);
      if (typeof file === 'string') return { ok: false, grund: file };
      const z = stateFrom(instanceId);
      if (m.bezeichnung.trim() === '') return { ok: false, grund: 'Eine Bezeichnung fehlt.' };
      const model = await modelFrom(file, z.seite);
      const o = m.toleranzMeter ? { abflachen: { toleranzMeter: m.toleranzMeter } } : {};
      const sample =
        m.art === 'flaeche'
          ? measureArea(model, m.auswahl, z.kalibrierung, o)
          : measureLength(model, m.auswahl, z.kalibrierung, o);
      // A pick that names no path is refused; one that only lacks a calibration is kept.
      const path = model.pfade.find((x) => x.id === m.auswahl.pfad);
      if (!path) {
        return { ok: false, grund: `Pfad ${m.auswahl.pfad} gibt es auf Seite ${z.seite} nicht.` };
      }
      if (m.auswahl.teilpfad !== undefined && !path.teilpfade[m.auswahl.teilpfad - 1]) {
        return {
          ok: false,
          grund: `Pfad ${m.auswahl.pfad} hat keinen Teilpfad ${m.auswahl.teilpfad}.`,
        };
      }
      if (!sample.ok && /gibt es|keinen Teilpfad/.test(sample.grund))
        return { ok: false, grund: sample.grund };
      const n = z.messungen.reduce((x, e) => Math.max(x, Number(e.id.slice(1)) || 0), 0) + 1;
      stateSet(instanceId, { ...z, messungen: [...z.messungen, { ...m, id: `M${n}` }] });
      return {
        ok: true,
        keys: [`M${n}`],
        text: sample.ok ? `${m.bezeichnung}: ${sample.formel}` : `${m.bezeichnung}: ${sample.grund}`,
      };
    },

    pdfMeasurementRemove: (instanceId, id) => {
      const z = stateFrom(instanceId);
      if (!z.messungen.some((e) => e.id === id))
        return { ok: false, grund: `Messung ${id} gibt es nicht.` };
      stateSet(instanceId, { ...z, messungen: z.messungen.filter((e) => e.id !== id) });
      return { ok: true, keys: [id], text: `Messung ${id} entfernt` };
    },

    pdfRoomsMeasure: async (instanceId, designation) => {
      const file = pdfFile(instanceId);
      if (typeof file === 'string') return { ok: false, grund: file };
      if (designation.trim() === '') return { ok: false, grund: 'Eine Bezeichnung fehlt.' };
      const z = stateFrom(instanceId);
      const model = await modelFrom(file, z.seite);
      const l = readLabels(model);
      const rooms = roomsFromLabels(l.beschriftungen, l.flaechen).raeume;
      if (rooms.length === 0)
        return { ok: false, grund: 'Der Plan zeigt keinen Raum mit Stempel und Umriss.' };
      let n = z.messungen.reduce((x, e) => Math.max(x, Number(e.id.slice(1)) || 0), 0);
      const created: PdfMeasurementEntry[] = [];
      for (const r of rooms) {
        const duplicate = z.messungen.some(
          (e) =>
            e.auswahl.pfad === r.pfad &&
            e.auswahl.teilpfad === r.teilpfad &&
            e.bezeichnung === designation,
        );
        if (duplicate) continue;
        n += 1;
        created.push({
          id: `M${n}`,
          art: 'flaeche',
          auswahl: { pfad: r.pfad, teilpfad: r.teilpfad },
          bezeichnung: designation,
          raum: { nummer: r.nummer, name: r.name },
        });
      }
      stateSet(instanceId, { ...z, messungen: [...z.messungen, ...created] });
      return {
        ok: true,
        keys: created.map((e) => e.id),
        text: `${created.length} Raumfläche(n) als „${designation}“ gemessen`,
      };
    },

    pdfSymbolBenennen: async (instanceId, candidateId, name) => {
      const file = pdfFile(instanceId);
      if (typeof file === 'string') return { ok: false, grund: file };
      const z = stateFrom(instanceId);
      const model = await modelFrom(file, z.seite);
      const r = nameSymbol(symbolGroups(symbolCandidates(model)), candidateId, name);
      if (r.grund || !r.gruppe) return { ok: false, grund: r.grund ?? 'Nicht benannt.' };
      const stays = z.symbole.filter((s) => !r.gruppe?.kandidaten.includes(s.kandidat));
      stateSet(instanceId, {
        ...z,
        symbole: [...stays, { kandidat: candidateId, name: name.trim() }],
      });
      return {
        ok: true,
        keys: [r.gruppe.id],
        text: `${r.gruppe.anzahl} × „${name.trim()}“ (gleiche Form)`,
      };
    },

    pdfMeasurementAdopt: async (unit, instanceId) => {
      if (!get().project) return { ok: false, grund: 'Kein Projekt geöffnet.' };
      const id =
        instanceId ?? blockOf(get().workflow, 'mengen-aus-pdf')?.id;
      if (!id) return { ok: false, grund: 'Kein Baustein „Mengen aus PDF-Plan“ im Workflow.' };
      const file = pdfFile(id);
      if (typeof file === 'string') return { ok: false, grund: file };
      const z = stateFrom(id);
      let payload: PdfMeasurementPayload;
      try {
        payload = await pdfMeasurementEvaluate(id, file, z, get().rooms);
      } catch (error) {
        return { ok: false, grund: error instanceof Error ? error.message : 'PDF nicht lesbar.' };
      }
      const t = payload.tabellen.find((x) => x.einheit === unit);
      if (!t) {
        return {
          ok: false,
          grund:
            unit !== 'Stk' && payload.ohneMenge
              ? payload.ohneMenge
              : `Keine Zeile in ${unit} — erst messen${unit === 'Stk' ? ' bzw. ein Symbol benennen' : ''}.`,
        };
      }
      stateSet(id, { ...z, einheit: unit });
      // The one path into an LV for a list: „Listen → LV" (adoptList), wired after this block.
      const fileName = `${file.name} (${unit})`;
      get().adoptList(t.table as SourceTable, fileName);
      const s = get();
      const kind = s.listKind;
      if (kind) {
        const free = listColumns(t.table.header, s.listMapping, kind);
        const key = (column: string): string | undefined =>
          s.listMapping.find((m) => m.column === column && m.field !== '')?.field ??
          free.find((f) => f.column === column)?.key;
        const quantity = t.table.header[4] as string;
        const quantityKey = key(quantity);
        const designationKey = key('Bezeichnung');
        if (quantityKey) s.setListQuantity(quantityKey, unit === 'Stk' ? 'St' : unit);
        // Same Bezeichnung = one position, summed; differing rooms are reported, not written.
        if (designationKey) s.setListGroupBy([designationKey]);
      }
      let wf: Workflow = get().workflow;
      if (isKindGraph(wf)) {
        // The LV track's graph: „Listen → LV“ beside the block in its Workflow node, whose
        // Ausgang carries the positions on to „LV zusammenstellen“.
        const at = blockWithId(wf, id)?.path ?? [];
        const list = blockInsertIn(wf, 'list2lv', at[0] ? { node: at[0] } : {});
        wf = changeWorkflowAtPath(list.workflow, at, (w) => connectBlocks(w, id, list.instanceId));
      } else {
        const list = blockInsert(wf, 'list2lv');
        wf = connectBlocks(list.workflow, id, list.instanceId);
        const lv = blockInsert(wf, 'lv');
        wf = connectBlocks(lv.workflow, list.instanceId, lv.instanceId);
      }
      set({ workflow: wf });
      await get().generateLv();
      return {
        ok: true,
        keys: [],
        text: `${t.count} Zeile(n) in ${unit} an „Listen → LV“ übergeben`,
        meldungen: payload.bericht,
      };
    },
  };
}

/* ---------------- demo ---------------- */

const KH_PLAN = /^07_Grundriss_EG_Vektor\.pdf$/i;

/** A demo file as a block file. */
const asFile = (q: ExampleSource): BlockFile => ({ name: q.name, inhalt: q.bytes });

/**
 * Kranhafen: the plans and documents into the Grundlagenregister (Grundlagen),
 * then the Trockenbau Mengen Spur — which has no room source — as a PDF
 * takeoff of the ground-floor excerpt: scale bar 5,00 m, the stamped rooms
 * measured, the Bodenablauf named, the m² table through „Listen → LV".
 */
export async function exampleKranhafenPlans(h: ExampleHelp): Promise<void> {
  const { useStore } = await import('../store.js');
  const st = () => useStore.getState();
  const reason = h.open('grundlagen', null);
  const plan = h.file(KH_PLAN, '07_Grundriss_EG_Vektor.pdf');
  if (reason) {
    const docs: [RegExp, string, PlanKind][] = [
      [/^01_.*\.ifc$/i, 'IFC-Modell Stand 05.10.', 'Modell'],
      [/^03_Raumbuch.*\.xlsx$/i, 'Raumbuch', 'Raumbuch'],
      [/^05_Kostenberechnung.*\.xlsx$/i, 'Kostenberechnung', 'Kostenberechnung'],
      [/^06_Bauzeitenplan.*\.xlsx$/i, 'Bauzeitenplan', 'Bauzeitenplan'],
    ];
    const details: Record<string, RegisterDetails> = {};
    let id: string | null = null;
    if (plan) {
      id = await st().blockFileLoad('grundlagenregister', asFile(plan), { replace: false });
      details[plan.name] = { planart: 'Grundriss' };
    }
    for (const [pattern, description, planKind] of docs) {
      const q = h.file(pattern, description);
      if (!q) continue;
      id = await st().blockFileLoad('grundlagenregister', asFile(q), { replace: false });
      details[q.name] = { planart: planKind };
    }
    if (id) {
      const r = await st().registerFromBlock(id, details);
      await st().generateLv();
      const reg = st().registerRead();
      h.hint(
        r.ok
          ? `Grundlagenregister: ${reg?.eintraege.length ?? 0} Einträge (Planart vom Planer gesetzt; 07 mit Plannummer und Index aus dem Plankopf).`
          : `Grundlagenregister: ${r.grund}`,
      );
    }
    h.finish(reason);
  }

  // The Trockenbau Spur has no room source in this demo: a PDF takeoff of the plan excerpt.
  const track = h.open('mengen', 'Trockenbau');
  if (!track || !plan) return;
  const access = st().stackAccess;
  const source = access?.read()?.tracks.find((s) => s.phase === 'grundlagen');
  if (access && source) {
    const { disconnectInflow } = await import('@lv-studio/stapel');
    const stack = access.read();
    if (
      stack?.inflows.some(
        (z) => z.from.track === source.id && z.from.output === 'raeume' && z.to.track === track,
      )
    ) {
      access.change((s, w) => disconnectInflow(s, source.id, 'raeume', track, w));
    }
  }
  // No room list in this Gewerk: the takeoff of the plan in Mengen takes its place.
  const { allBlocks, changeWorkflowAtPath, removeBlock } = await import('@lv-studio/workflow');
  let wf = st().workflow;
  for (const f of allBlocks(wf)) {
    if (f.block.definition === 'raumliste' || f.block.definition === 'flaechengewerke') {
      wf = changeWorkflowAtPath(wf, f.path, (w) => removeBlock(w, f.block.id));
    }
  }
  useStore.setState({ workflow: wf });
  const block = await st().blockFileLoad('mengen-aus-pdf', asFile(plan));
  // The scale bar (path 21) is 5,00 m long — the planner's calibration, not the header's.
  const k = await st().pdfKalibrieren(block, { art: 'pfad', pfad: 21, strecke: 5 });
  await st().pdfRoomsMeasure(block, 'Bodenfläche (Plan EG, Ausschnitt Ost)');
  await st().pdfSymbolBenennen(block, 'B3', 'Bodenablauf');
  const r = await st().pdfMeasurementAdopt('m²', block);
  const e = st().moduleResults.pdfAufmasse.at(-1);
  h.loaded('Trockenbau', plan.name);
  h.hint(
    r.ok
      ? `Mengen aus PDF-Plan (Trockenbau): ${plan.name} — ${k.ok ? k.text : 'nicht kalibriert'}; ${e?.raeume.length ?? 0} Räume gemessen, Bodenablauf ${e?.zeilen.filter((x) => x.einheit === 'Stk').reduce((n, x) => n + x.menge, 0) ?? 0} × gezählt; m²-Tabelle über Listen → LV; ${e?.abgleich.befunde.length ?? 0} Abweichung(en) Stempel ↔ Umriss.`
      : `Mengen aus PDF-Plan (Trockenbau): ${r.grund}`,
  );
  if (!r.ok) h.notLoaded('Trockenbau', r.grund);
  h.finish(track);
}
