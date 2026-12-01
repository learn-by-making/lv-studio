/**
 * Round 3 (decision 0040): Übergeordnete Positionen (Baustelleneinrichtung,
 * Gerüst, Planungs- und Stundenlohnleistungen), Kostengruppen DIN 276 and the
 * Vergabeterminplan as blocks. Contract: see ./typen.ts.
 *
 * - The three Übergeordnet blocks emit a `ProposalResult` on `positions`; the
 *   `lv` block merges it into title „00 Übergeordnete Positionen" like every
 *   other proposal. Each block numbers in its own range (BE from 0010, Gerüst
 *   from 0510, Stundenlohn from 0710), so the three can feed one LV without one
 *   renumbering the other's positions.
 * - The Bauzeit comes from the planner's override in the block config, else
 *   from the Terminplan in `stapel.werkzeuge.termine` for the Spur's Gewerk,
 *   else it is missing — and then the time-based positions say „Menge fehlt".
 * - Kostengruppen: the LV on the wire, an optional Kostenberechnung from
 *   „Kostenberechnung lesen", the planner's Zuordnung (`kostenZuordnung`), the
 *   planner's IFC→KG table and keywords → `kostengruppenZuordnen()` of
 *   `@lv-studio/kosten`. Reports; never writes a KG into the LV.
 * - Vergabeterminplan: the block holds the Bauzeitenplan; the Lose are the
 *   project's Gewerke; the plan is the block's result. Into the project
 *   (`werkzeuge.termine`) it goes only through `terminplanUebernehmen()`.
 */
import { componentFacts, parseSpf, type SpfModel } from '@lv-studio/bim';
import { appendLog, type GenerationResult } from '@lv-studio/core';
import { pickSheet, readCsv, readXlsx } from '@lv-studio/import';
import {
  detailsFromFeatures,
  type ComponentDetails,
  type IfcCostGroupEntry,
  KG_RULES_EXTENSION,
  type CostGroupKeyword,
  checkCostGroupCases,
  readCostGroupRules,
  writeCostGroupRules,
  type CostGroupContradiction,
  type CostCalculation,
  type CostGroupResult,
  assignCostGroups,
  lvFromPositions,
  type PositionComponents,
} from '@lv-studio/kosten';
import type { Position, SourceTable } from '@lv-studio/lv-model';
import { withLog, type ProjectStack } from '@lv-studio/stapel';
import {
  type ConstructionScheduleResult,
  type Calculation,
  calculateSchedule,
  buildLots,
  type LvDate,
  calendarDeviations,
  readConstructionPlanPlan,
  sameLot,
  defaultCalendar,
  readConstructionSchedule,
  lotPlanningFor,
  lvDates,
  newSchedule,
  normaliseHeading,
  SCHEDULE_FORMAT,
  type Schedule,
  type ScheduleProcess as TerminVorgang,
  HEADINGS,
} from '@lv-studio/termine';
import {
  type ConstructionTime,
  type SiteSetupInput,
  proposeSiteSetup,
  constructionTimePerTrade,
  type Facade,
  type FacadesFromIfc,
  facadesFromIfc,
  facadesFromList,
  type ScaffoldingInput,
  type ScaffoldingResult,
  proposeScaffolding,
  sameName,
  positionNumber,
  type HourlyRateInput,
  defaultWageRows,
  defaultPlanning,
  proposeHourlyRate,
  type OverarchingResult,
  type Process as UebVorgang,
} from '@lv-studio/uebergeordnet';
import { blockWithId, type Runners, valuesOf } from '@lv-studio/workflow';
import type { LvResult } from '../lv-actions.js';
import type { ModuleFile, ModuleContext } from '../runners-module.js';
import type { StoreState } from '../store.js';
import {
  type ExampleHelp,
  type ResultValues,
  tagged,
  type Read,
  type SetState,
} from './typen.js';

/* ------------------------------------------------------------------ *
 * Payloads
 * ------------------------------------------------------------------ */

export type OverarchingBlock = 'baustelleneinrichtung' | 'geruest' | 'stundenlohn';

/** On `positions`: the ProposalResult the `lv` block merges, with what it rests on. */
export interface OverarchingPayload extends OverarchingResult {
  kind: 'uebergeordnet';
  block: OverarchingBlock;
  /** The block instance, for the planner's inputs. */
  instanz: string;
  /** The Bauzeit used, or null — and then `bauzeitText` says why. */
  bauzeit: ConstructionTime | null;
  bauzeitText: string;
  /** Gerüst only: what the façades came from and what was left out. */
  geruest?: {
    quelle: string;
    ifc?: FacadesFromIfc;
    flaechen: ScaffoldingResult['flaechen'];
    gesamtflaeche: number | null;
    nichtAngewendet: string[];
  };
}

export interface CostGroupsPayload {
  kind: 'kostengruppen';
  lv: string;
  kbDatei: string | null;
  ergebnis: CostGroupResult;
  /** Contradicting sources per place — reported, never decided. */
  findings: CostGroupContradiction[];
}

export interface AwardSchedulePayload {
  kind: 'vergabeterminplan';
  /** The block instance, so `terminplanUebernehmen` finds its plan. */
  block: string;
  datei: string;
  plan: Schedule;
  berechnung: Calculation;
  heute: string;
  gelesen: Pick<ConstructionScheduleResult, 'ausgelassen' | 'hinweise' | 'zuordnung' | 'spaltenWahl'> & {
    vorgaenge: number;
  };
  /** Activities whose Gewerk the project does not have (kept under their own name). */
  ohneGewerk: string[];
  /** Gewerke of the project with no activity in the plan. */
  ohneVorgang: string[];
  /** One German line per thing worth saying. */
  bericht: string[];
}

/* ------------------------------------------------------------------ *
 * Block config
 * ------------------------------------------------------------------ */

/** The planner's Bauzeit override: dates as `2027-03-01` or `01.03.2027`. */
export interface ConstructionTimeInput {
  beginn: string;
  ende: string;
}

/** Config `eingaben` of a Baustelleneinrichtung block. */
export type BeInputs = Omit<SiteSetupInput, 'gewerk' | 'bauzeit'> & {
  bauzeit?: ConstructionTimeInput | null;
};

/** Config `eingaben` of a Gerüst block. */
export type ScaffoldingInputs = Omit<ScaffoldingInput, 'gewerk' | 'bauzeit' | 'fassaden'> & {
  bauzeit?: ConstructionTimeInput | null;
  /** The planner's façade list, used when no list arrives and no IFC is held. */
  fassaden?: { fassade: string; laenge: number | null; hoehe: number | null }[];
};

/** Config `eingaben` of a Stundenlohn block (defaults: three Qualifikationen, Werk-/Montageplanung). */
export type HourlyRateInputs = Omit<HourlyRateInput, 'gewerk'>;

export type OverarchingInputs = BeInputs | ScaffoldingInputs | HourlyRateInputs;

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

const AREA: Record<OverarchingBlock, number> = {
  baustelleneinrichtung: 0,
  geruest: 50,
  stundenlohn: 70,
};

function inputsFrom<T>(config: Record<string, unknown>): Partial<T> {
  const e = config.eingaben;
  return typeof e === 'object' && e !== null ? (e as Partial<T>) : {};
}

function tradeFrom(context: ModuleContext, config: Record<string, unknown>): string {
  const g = typeof config.gewerk === 'string' && config.gewerk.trim() ? config.gewerk : null;
  const trade = g ?? context.trade ?? null;
  if (!trade) {
    throw new Error(
      'Kein Gewerk — Übergeordnete Positionen gehören in das LV eines Gewerks (Baustein im Workflow eines Gewerks verwenden).',
    );
  }
  return trade;
}

function isSchedule(x: unknown): x is Schedule {
  return (
    typeof x === 'object' &&
    x !== null &&
    (x as { format?: unknown }).format === SCHEDULE_FORMAT &&
    Array.isArray((x as { vorgaenge?: unknown }).vorgaenge)
  );
}

/** The project's Terminplan, or null. */
export function scheduleFrom(stack: ProjectStack | null | undefined): Schedule | null {
  const t = stack?.tools.dates;
  return isSchedule(t) ? t : null;
}

/**
 * The Bauzeit of one Gewerk: the planner's override, else the project's
 * Terminplan, else none (with the reason).
 */
export function constructionTimeFor(
  trade: string,
  stack: ProjectStack | null,
  override?: ConstructionTimeInput | null,
): { bauzeit: ConstructionTime | null; text: string } {
  if (override?.beginn && override.ende) {
    const r = constructionTimePerTrade([{ gewerk: trade, beginn: override.beginn, ende: override.ende }], [trade]);
    const b = r.bauzeiten[0];
    if (!b) {
      return {
        bauzeit: null,
        text: `Bauzeit vom Planer nicht lesbar: ${r.ausgelassen[0]?.grund ?? 'unbekannt'}`,
      };
    }
    const constructionTime = { ...b, formel: b.formel.replace('aus dem Bauzeitenplan', 'vom Planer') };
    return { bauzeit: constructionTime, text: 'Bauzeit vom Planer' };
  }
  const plan = scheduleFrom(stack);
  if (!plan) {
    return {
      bauzeit: null,
      text: `Bauzeit für „${trade}“ fehlt: kein Terminplan im Projekt und keine Bauzeit im Baustein`,
    };
  }
  const id = stack?.trades.find((g) => sameName(g.name, trade))?.id;
  const processes: UebVorgang[] = plan.vorgaenge.map((v) => ({
    gewerk: id !== undefined && v.gewerk === id ? trade : (v.gewerkName ?? v.gewerk),
    beginn: v.beginn,
    ende: v.ende,
  }));
  const r = constructionTimePerTrade(processes, [trade]);
  const b = r.bauzeiten[0] ?? null;
  return b
    ? {
        bauzeit: b,
        text: `Bauzeit aus dem Terminplan des Projekts (${b.vorgaenge} Vorgang/Vorgänge)`,
      }
    : {
        bauzeit: null,
        text: `Bauzeit für „${trade}“ fehlt: kein Vorgang dieses Gewerks im Terminplan des Projekts`,
      };
}

function numberRange(
  e: OverarchingResult,
  block: OverarchingBlock,
): OverarchingResult {
  return {
    ...e,
    proposals: e.proposals.map((p, i) => ({
      ...p,
      positionNumber: positionNumber(AREA[block] + i + 1),
    })),
  };
}

/** Rows of a CSV or the first sheet of a workbook. (Not imported from runners-module: m3 must not value-import it — module cycle.) */
function rowsFromFile(d: ModuleFile): string[][] {
  const b = typeof d.inhalt === 'string' ? new TextEncoder().encode(d.inhalt) : d.inhalt;
  return /\.xlsx$/i.test(d.name) ? pickSheet(readXlsx(b)).rows : readCsv(b).rows;
}

/**
 * The components each position's rows name (`Contribution.elementId`), with the facts a KG rule
 * may ask: from the model by GlobalId, else from the row's `merkmale`. A row whose component
 * neither knows is named as unknown — not dropped, so a position is never judged on half its
 * components.
 */
export function componentsPerPosition(
  positions: readonly Position[],
  lv: string,
  facts: ReadonlyMap<string, ComponentDetails> | null,
): PositionComponents[] {
  const out: PositionComponents[] = [];
  for (const p of positions) {
    if (p.flags.isRemoved) continue;
    const rows = p.contributions.filter((c) => c.elementId);
    if (rows.length === 0) continue;
    const components: ComponentDetails[] = [];
    const unknown: string[] = [];
    const seen = new Set<string>();
    for (const c of rows) {
      const id = c.elementId as string;
      if (seen.has(id)) continue;
      seen.add(id);
      const b = facts?.get(id) ?? detailsFromFeatures(id, c.properties);
      if (b) components.push(b);
      else unknown.push(id);
    }
    out.push({ lv, position: p.key, bauteile: components, ...(unknown.length > 0 ? { unbekannt: unknown } : {}) });
  }
  return out;
}

function textFrom(d: ModuleFile): string {
  return typeof d.inhalt === 'string' ? d.inhalt : new TextDecoder('utf-8').decode(d.inhalt);
}

const DE_COUNT = (s: string): number | null => {
  const t = s.trim().replace(/\s/g, '');
  if (t === '') return null;
  const n = Number(/,/.test(t) ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : null;
};

/** Façades from a list on the wire: headings Fassade/Bezeichnung, Länge, Höhe (no guessing beyond). */
export function facadesFromTable(table: SourceTable): Facade[] | { fehler: string } {
  const n = table.header.map((h) => normaliseHeading(h));
  const name = n.findIndex((h) => /^(fassade|bezeichnung|name|wand)/.test(h));
  const length = n.findIndex((h) => /^(länge|laenge)/.test(h));
  const height = n.findIndex((h) => /^(höhe|hoehe)/.test(h));
  if (length < 0 || height < 0) {
    return {
      fehler: `Liste ohne Spalten „Länge“ und „Höhe“ (Überschriften: ${table.header.join(', ')}).`,
    };
  }
  return facadesFromList(
    table.rows.map((r, i) => ({
      fassade: (name >= 0 ? r[name] : '')?.trim() || `Zeile ${i + 1}`,
      laenge: DE_COUNT(r[length] ?? ''),
      hoehe: DE_COUNT(r[height] ?? ''),
    })),
  );
}

function lvOnTheWire(
  inputs: Parameters<Runners[string]>[0]['inputs'],
  context: ModuleContext,
): { titles: GenerationResult['titles']; positions: Position[] } {
  const lv = valuesOf<GenerationResult>(inputs, 'lv');
  if (lv.length > 0) {
    return { titles: lv.flatMap((e) => e.titles), positions: lv.flatMap((e) => e.positions) };
  }
  return { titles: [...(context.existingTitles ?? [])], positions: [...context.existing] };
}

/** The header row of a Bauzeitenplan: the first row with a „Beginn“ heading. */
function constructionScheduleTable(rows: string[][]): { spalten: string[]; zeilen: string[][] } {
  const start = HEADINGS.beginn;
  const head = rows.findIndex((z) => z.some((c) => start.includes(normaliseHeading(c))));
  if (head < 0) throw new Error('Keine Überschrift „Beginn“ gefunden — ist das ein Bauzeitenplan?');
  return { spalten: rows[head] ?? [], zeilen: rows.slice(head + 1) };
}

/**
 * A Bauzeitenplan file read the one way both blocks read it — the Vergabeterminplan and „Termine
 * lesen“: a plan from Bauablauf-Studio (`bauablauf-plan/1`, its current dates) or a table
 * (xlsx/csv) with a „Beginn“ heading. Throws the reason.
 */
function constructionScheduleRead(file: ModuleFile) {
  const fromConstructionSchedule = /\.json$/i.test(file.name) ? readConstructionPlanPlan(typeof file.inhalt === 'string' ? file.inhalt : new TextDecoder().decode(file.inhalt)) : null;
  if (fromConstructionSchedule && !fromConstructionSchedule.ok) throw new Error(`${file.name}: ${fromConstructionSchedule.grund}`);
  const read = readConstructionSchedule(fromConstructionSchedule?.ok ? fromConstructionSchedule.tabelle : constructionScheduleTable(rowsFromFile(file)));
  if (read.vorgaenge.length === 0) {
    throw new Error(
      `${file.name}: keine Vorgänge gelesen (${read.ausgelassen.length} Zeile(n) ausgelassen).`,
    );
  }
  return { ausBauablauf: fromConstructionSchedule?.ok ? fromConstructionSchedule : null, gelesen: read };
}

/** The file of a block that reads one: the one named in `config.datei`, or the only one. */
function aFile(list: readonly ModuleFile[], config: Record<string, unknown>, what: string): ModuleFile {
  if (list.length === 0) throw new Error(`Kein ${what} im Baustein geladen.`);
  const wished = typeof config.datei === 'string' ? config.datei : null;
  const file = wished ? list.find((d) => d.name === wished) : list.length === 1 ? list[0] : undefined;
  if (!file) {
    throw new Error(
      wished
        ? `„${wished}“ ist im Baustein nicht geladen.`
        : `Mehrere Dateien geladen (${list.map((d) => d.name).join(', ')}) — im Baustein eine wählen.`,
    );
  }
  return file;
}

/** What „Termine lesen“ read; the file itself goes on the `termine` wire. */
export interface DatesReadPayload {
  kind: 'termine-gelesen';
  block: string;
  datei: string;
  /** `bauablauf-plan/1` or `Tabelle`. */
  format: string;
  vorgaenge: number;
  ausgelassen: number;
  statusdatum: string | null;
  basisplan: string | null;
  bericht: string[];
}

function todayFrom(context: ModuleContext, config: Record<string, unknown>): string {
  if (typeof config.heute === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(config.heute)) {
    return config.heute;
  }
  return (context.now?.() ?? new Date().toISOString()).slice(0, 10);
}

/* ------------------------------------------------------------------ *
 * LV deadlines per Gewerk (for the Fahrplan)
 * ------------------------------------------------------------------ */

export interface LvDatesInfo extends LvDate {
  /** „LV fertig bis 12.03.2027 · Versand 19.03.2027 · Puffer 5 AT“. */
  text: string;
  today: string;
}

const lvDateCache = new WeakMap<Schedule, Map<string, Record<string, LvDate>>>();

function dateDe(iso: string | null): string | null {
  if (!iso) return null;
  const [j, m, t] = iso.split('-');
  return `${t}.${m}.${j}`;
}

/**
 * The LV deadlines of one Gewerk (id or name) from the project's Terminplan:
 * latest end of the LV work, dispatch, buffer. Null when the project has no
 * Terminplan or the plan has no Los of this Gewerk. Cached per plan and day.
 */
export function lvDatesFrom(
  stack: ProjectStack | null | undefined,
  trade: string,
  today: string = new Date().toISOString().slice(0, 10),
): LvDatesInfo | null {
  const plan = scheduleFrom(stack);
  if (!plan) return null;
  let perTag = lvDateCache.get(plan);
  if (!perTag) {
    perTag = new Map();
    lvDateCache.set(plan, perTag);
  }
  let all = perTag.get(today);
  if (!all) {
    all = lvDates(calculateSchedule(plan, today));
    perTag.set(today, all);
  }
  const g = stack?.trades.find((x) => x.id === trade || sameName(x.name, trade));
  const t =
    (g ? all[g.id] : undefined) ??
    all[trade] ??
    Object.values(all).find((x) => sameName(x.gewerkName, g?.name ?? trade)) ??
    null;
  if (!t) return null;
  const parts = t.berechnet
    ? [
        t.lvBearbeitungBis
          ? `LV fertig bis ${dateDe(t.lvBearbeitungBis)}`
          : 'LV-Ende nicht berechnet',
        t.versand ? `Versand ${dateDe(t.versand)}` : null,
        t.pufferAT !== null ? `Puffer ${t.pufferAT} AT` : null,
      ]
    : ['LV-Termin nicht berechnet (Los ohne Termine)'];
  return { ...t, today, text: parts.filter(Boolean).join(' · ') };
}

/* ------------------------------------------------------------------ *
 * State and actions
 * ------------------------------------------------------------------ */

export interface OverarchingState {
  /** The planner's IFC class → KG table (Kostengruppen DIN 276), per Spur. Shipped empty. */
  costGroupIfcTable: IfcCostGroupEntry[];
  /** The planner's keywords → KG, per Spur. Shipped empty. */
  costGroupKeywords: CostGroupKeyword[];
  /**
   * Where the rule table came from when it was read from a file (0054). `beispiel: true` until
   * the planner confirms it: proposals then say „Beispielregeln, vom Planer zu prüfen".
   */
  costGroupRulesProvenance: { file: string; provenance: string; example: boolean } | null;
  /**
   * Read a rule file (`lvstudio-kg-regeln/1`) as the Spur's table — replacing it; refused rows
   * and failing test cases of the file are named.
   */
  costGroupRulesRead: (file: { name: string; content: string | Uint8Array }) => LvResult;
  /** The planner stands behind the example rules now: no longer marked as an example; logged. */
  costGroupRulesConfirm: () => LvResult;
  /** The Spur's table as a rule file, for the team and for bauablauf-4d. */
  costGroupRulesFile: () => { name: string; content: string } | null;
  /** Merge into a Übergeordnet block's `eingaben` (BE, Gerüst, Stundenlohn). Does not run the chain. */
  overarchingInputsSet: (
    instanceId: string,
    patch: Partial<BeInputs & ScaffoldingInputs & HourlyRateInputs>,
  ) => LvResult;
  costGroupTableSet: (entries: IfcCostGroupEntry[]) => void;
  costGroupKeywordsSet: (keywords: CostGroupKeyword[]) => void;
  /**
   * Take the Vergabeterminplan a block computed into the project
   * (`werkzeuge.termine`, logged). `instanceId` when several blocks ran.
   */
  scheduleAdopt: (instanceId?: string) => LvResult;
  /** The LV deadlines of a Gewerk from the project's Terminplan (see `lvTermineAus`). */
  lvDatesForTrade: (tradeName: string, today?: string) => LvDatesInfo | null;
}

/** ISO timestamp for log lines. */
const now = (): string => new Date().toISOString();

const OVERARCHING_BLOCKS = new Set<string>(['baustelleneinrichtung', 'geruest', 'stundenlohn']);

export function overarchingActions(set: SetState, get: Read): OverarchingState {
  return {
    costGroupIfcTable: [],
    costGroupKeywords: [],
    costGroupRulesProvenance: null,

    costGroupRulesRead: (file) => {
      const text =
        typeof file.content === 'string' ? file.content : new TextDecoder().decode(file.content);
      const r = readCostGroupRules(text);
      if (!r.ok) return { ok: false, grund: `${file.name}: ${r.grund}` };
      if (r.datei.regeln.length === 0)
        return { ok: false, grund: `${file.name}: keine lesbare Regel.` };
      const cases = checkCostGroupCases(r.datei);
      const text2 = `${r.datei.regeln.length} Kostengruppen-Regeln aus ${file.name}${
        r.datei.beispiel ? ' (Beispiel — vom Planer zu prüfen)' : ''
      }`;
      const project = get().project;
      set({
        costGroupIfcTable: r.datei.regeln,
        costGroupRulesProvenance: {
          file: file.name,
          provenance: r.datei.herkunft,
          example: r.datei.beispiel,
        },
        ...(project
          ? { project: { ...project, log: appendLog(project.log, 'import', text2, now()) } }
          : {}),
        dirty: true,
        saved: false,
      });
      return {
        ok: true,
        keys: [],
        text: text2,
        meldungen: [...r.verworfen, ...cases.map((f) => `Prüffall der Datei stimmt nicht: ${f}`)],
      };
    },

    costGroupRulesConfirm: () => {
      const h = get().costGroupRulesProvenance;
      if (!h?.example) return { ok: false, grund: 'Keine Beispielregeln zu bestätigen.' };
      const text = `Kostengruppen-Regeln aus ${h.file} vom Planer übernommen (${get().costGroupIfcTable.length} Regeln).`;
      const project = get().project;
      set({
        costGroupRulesProvenance: { ...h, example: false },
        ...(project
          ? { project: { ...project, log: appendLog(project.log, 'edit', text, now()) } }
          : {}),
        dirty: true,
        saved: false,
      });
      return { ok: true, keys: [], text };
    },

    costGroupRulesFile: () => {
      const rules = get().costGroupIfcTable;
      if (rules.length === 0) return null;
      const name = get().trackContext?.name ?? get().project?.name ?? 'Kostengruppen';
      return {
        name: `${name.replace(/[^\wäöüÄÖÜß-]+/g, '_')}${KG_RULES_EXTENSION}`,
        content: writeCostGroupRules(rules, name),
      };
    },

    overarchingInputsSet: (instanceId, patch) => {
      const b = blockWithId(get().workflow, instanceId)?.block;
      if (!b) return { ok: false, grund: 'Baustein nicht im Workflow.' };
      if (!OVERARCHING_BLOCKS.has(b.definition)) {
        return {
          ok: false,
          grund: `„${b.definition}“ ist kein Baustein der Übergeordneten Positionen.`,
        };
      }
      const soFar = inputsFrom<Record<string, unknown>>(b.config);
      get().setBlockConfig(instanceId, { eingaben: { ...soFar, ...patch } });
      return { ok: true, keys: [], text: `Angaben übernommen: ${Object.keys(patch).join(', ')}` };
    },

    // Editing the table makes it the planner's: an example it was is no longer one.
    costGroupTableSet: (entries) =>
      set({
        costGroupIfcTable: entries,
        costGroupRulesProvenance: get().costGroupRulesProvenance
          ? {
              ...(get().costGroupRulesProvenance as NonNullable<OverarchingState['costGroupRulesProvenance']>),
              example: false,
            }
          : null,
        dirty: true,
        saved: false,
      }),
    costGroupKeywordsSet: (keywords) =>
      set({ costGroupKeywords: keywords, dirty: true, saved: false }),

    scheduleAdopt: (instanceId) => {
      const access = get().stackAccess;
      const stack = access?.read() ?? null;
      if (!access || !stack) return { ok: false, grund: 'Kein Projektstapel geöffnet.' };
      const all = get().moduleResults.vergabeterminplaene ?? [];
      const run = instanceId
        ? all.find((p) => p.block === instanceId)
        : all.length === 1
          ? all[0]
          : undefined;
      if (!run) {
        return {
          ok: false,
          grund:
            all.length > 1
              ? 'Mehrere Vergabeterminpläne — den Baustein wählen.'
              : 'Kein Vergabeterminplan berechnet — Bauzeitenplan in „Vergabeterminplan“ laden und die Kette ausführen.',
        };
      }
      const soFar = scheduleFrom(stack);
      if (soFar && JSON.stringify(soFar) === JSON.stringify(run.plan)) {
        return { ok: true, keys: [], text: 'Terminplan unverändert — schon im Projekt.' };
      }
      const text = `Vergabeterminplan aus ${run.datei} übernommen: ${run.plan.vorgaenge.length} Vorgänge, ${run.plan.lose.length} Lose${soFar ? ' (ersetzt den bisherigen; Entscheidungen je Los behalten)' : ''}`;
      const reason = access.change((s, w) =>
        withLog({ ...s, tools: { ...s.tools, dates: run.plan } }, w, text),
      );
      return reason ? { ok: false, grund: reason } : { ok: true, keys: [], text };
    },

    lvDatesForTrade: (tradeName, today) =>
      lvDatesFrom(get().stackAccess?.read() ?? null, tradeName, today),
  };
}

/* ------------------------------------------------------------------ *
 * Runners
 * ------------------------------------------------------------------ */

export function overarchingRunners(context: ModuleContext): Runners {
  const stack = () => context.stack?.() ?? null;
  const files = (id: string) => context.fileList?.(id) ?? [];

  const payload = (
    block: OverarchingBlock,
    instance: string,
    e: OverarchingResult,
    bz: { bauzeit: ConstructionTime | null; text: string },
    extra: Partial<OverarchingPayload> = {},
  ): OverarchingPayload => ({
    ...numberRange(e, block),
    kind: 'uebergeordnet',
    block,
    instanz: instance,
    bauzeit: bz.bauzeit,
    bauzeitText: bz.text,
    ...extra,
  });

  return {
    baustelleneinrichtung: ({ instance }) => {
      const trade = tradeFrom(context, instance.config);
      const e = inputsFrom<BeInputs>(instance.config);
      const bz = constructionTimeFor(trade, stack(), e.bauzeit);
      const { bauzeit: _o, ...rest } = e;
      const r = proposeSiteSetup({ ...rest, gewerk: trade, bauzeit: bz.bauzeit });
      return { positions: [payload('baustelleneinrichtung', instance.id, r, bz)] };
    },

    geruest: ({ instance, inputs }) => {
      const trade = tradeFrom(context, instance.config);
      const e = inputsFrom<ScaffoldingInputs>(instance.config);
      const bz = constructionTimeFor(trade, stack(), e.bauzeit);
      let facades: Facade[];
      let source: string;
      let ifc: FacadesFromIfc | undefined;
      const lists = valuesOf<{ kind?: string; table?: SourceTable }>(inputs, 'list').filter(
        (v) => v?.kind === 'table' && v.table,
      );
      const ifcFile = files(instance.id).find((d) => /\.ifc$/i.test(d.name));
      // A model on the file port (0058) stands before the file the block holds.
      const atWire = valuesOf<{ name: string; model: SpfModel | string }>(inputs, 'model')[0];
      const model: SpfModel | null = context.state?.().bim.model ?? null;
      if (lists.length > 0) {
        const r = facadesFromTable(lists[0]?.table as SourceTable);
        if ('fehler' in r) throw new Error(r.fehler);
        facades = r;
        source = 'Liste am Eingang';
      } else if (atWire) {
        ifc = facadesFromIfc(typeof atWire.model === 'string' ? parseSpf(atWire.model) : atWire.model);
        facades = ifc.fassaden;
        source = `IFC ${atWire.name} (am Eingang)`;
      } else if (ifcFile) {
        ifc = facadesFromIfc(parseSpf(textFrom(ifcFile)));
        facades = ifc.fassaden;
        source = `IFC ${ifcFile.name}`;
      } else if (e.fassaden && e.fassaden.length > 0) {
        facades = facadesFromList(e.fassaden);
        source = 'Fassadenliste im Baustein';
      } else if (model) {
        ifc = facadesFromIfc(model);
        facades = ifc.fassaden;
        source = `IFC ${context.state?.().bim.fileName ?? 'Modell'} (geladenes Modell)`;
      } else {
        throw new Error(
          'Keine Fassaden: IFC im Baustein laden, eine Liste (Fassade, Länge, Höhe) anschließen oder Fassaden eintragen.',
        );
      }
      if (facades.length === 0) {
        throw new Error(
          `Keine Außenwand gefunden (${source})${ifc ? `: ${ifc.bericht.join(' ')}` : ''}.`,
        );
      }
      const { bauzeit: _o, fassaden: _f, ...rest } = e;
      const r = proposeScaffolding({ ...rest, gewerk: trade, fassaden: facades, bauzeit: bz.bauzeit });
      return {
        positions: [
          payload('geruest', instance.id, r, bz, {
            geruest: {
              quelle: source,
              ...(ifc ? { ifc } : {}),
              flaechen: r.flaechen,
              gesamtflaeche: r.gesamtflaeche,
              nichtAngewendet: r.nichtAngewendet,
            },
          }),
        ],
      };
    },

    stundenlohn: ({ instance }) => {
      const trade = tradeFrom(context, instance.config);
      const e = inputsFrom<HourlyRateInputs>(instance.config);
      const r = proposeHourlyRate({
        lohn: defaultWageRows(),
        planung: defaultPlanning(),
        ...e,
        gewerk: trade,
      });
      return {
        positions: [
          payload('stundenlohn', instance.id, r, { bauzeit: null, text: 'ohne Bauzeit' }),
        ],
      };
    },

    'kostengruppen-din276': ({ instance, inputs }) => {
      const { titles, positions } = lvOnTheWire(inputs, context);
      if (positions.length === 0) throw new Error('Kein LV angekommen.');
      const costCalculations = tagged<{ kind: 'kostenberechnung'; datei: string; kb: CostCalculation }>(
        valuesOf(inputs, 'costs'),
        'kostenberechnung',
      );
      if (costCalculations.length > 1)
        throw new Error(`${costCalculations.length} Kostenberechnungen angekommen — eine wählen.`);
      const costCalculation = costCalculations[0];
      const withoutQuantity = new Set(
        positions
          .filter((p) => p.quantityMissing === true && p.overrides.quantity === undefined)
          .map((p) => p.key),
      );
      const lv = lvFromPositions(
        positions,
        titles,
        { name: context.lvName ?? 'LV', gewerk: context.trade ?? null },
        withoutQuantity,
      );
      const s = context.state?.();
      // Components of each position (0054): from an IFC the block holds, else the open model,
      // else from the rows' own merkmale (an outside tool's file).
      const ifcFile = files(instance.id).find((d) => /\.ifc$/i.test(d.name));
      const model: SpfModel | null = ifcFile
        ? parseSpf(textFrom(ifcFile))
        : (s?.bim.model ?? null);
      const components = componentsPerPosition(
        positions,
        context.lvName ?? 'LV',
        model ? componentFacts(model) : null,
      );
      const result = assignCostGroups({
        lvs: [lv],
        ...(costCalculation ? { kb: costCalculation.kb } : {}),
        tabelle: [...(context.costsAssignment ?? [])],
        ifcTabelle: s?.costGroupIfcTable ?? [],
        stichworte: s?.costGroupKeywords ?? [],
        bauteile: components,
        regelnBeispiel: s?.costGroupRulesProvenance?.example === true,
      });
      const p: CostGroupsPayload = {
        kind: 'kostengruppen',
        lv: lv.name,
        kbDatei: costCalculation?.datei ?? null,
        ergebnis: result,
        findings: result.vorschlaege.widersprueche,
      };
      return { costs: [p] };
    },

    /**
     * „Termine lesen“: a Bauzeitenplan into the net. Reads the file the same way as the
     * Vergabeterminplan (`bauzeitenplanLesen`), reports what it found and hands the file on the
     * `termine` wire — a block behind it reads it before the file it holds (0058 4b).
     */
    'termine-lesen': ({ instance }) => {
      const file = aFile(files(instance.id), instance.config, 'Bauzeitenplan');
      const { ausBauablauf: fromConstructionSchedule, gelesen: read } = constructionScheduleRead(file);
      const p: DatesReadPayload = {
        kind: 'termine-gelesen',
        block: instance.id,
        datei: file.name,
        format: fromConstructionSchedule ? 'bauablauf-plan/1' : 'Tabelle',
        vorgaenge: read.vorgaenge.length,
        ausgelassen: read.ausgelassen.length,
        statusdatum: fromConstructionSchedule?.statusdatum ?? null,
        basisplan: fromConstructionSchedule?.basisplan ?? null,
        bericht: [
          fromConstructionSchedule
            ? `Plan aus Bauablauf-Studio: ${fromConstructionSchedule.vorgaenge.length} Vorgänge${fromConstructionSchedule.statusdatum ? `, Statusdatum ${fromConstructionSchedule.statusdatum}` : ''}${fromConstructionSchedule.basisplan ? `, Basisplan „${fromConstructionSchedule.basisplan}“` : ', ohne Basisplan'}`
            : `${read.vorgaenge.length} Vorgänge aus ${file.name}`,
          ...(fromConstructionSchedule?.meldungen ?? []),
          ...read.spaltenWahl,
          ...(read.ausgelassen.length > 0 ? [`${read.ausgelassen.length} Zeile(n) ausgelassen, mit Grund im Vergabeterminplan`] : []),
        ],
      };
      return { termine: [file], list: [p] };
    },

    vergabeterminplan: ({ instance }) => {
      const file = aFile(files(instance.id), instance.config, 'Bauzeitenplan');
      // A plan from Bauablauf-Studio (bauablauf-plan/1, 0057) is a Bauzeitenplan too: its current dates.
      const { ausBauablauf: fromConstructionSchedule, gelesen: read } = constructionScheduleRead(file);
      const st = stack();
      const report: string[] = [
        ...(fromConstructionSchedule ? [`Bauzeitenplan aus Bauablauf-Studio (${fromConstructionSchedule.vorgaenge.length} Vorgänge, aktueller Stand${fromConstructionSchedule.statusdatum ? `, Statusdatum ${fromConstructionSchedule.statusdatum}` : ''})`, ...fromConstructionSchedule.meldungen] : []),
        ...read.spaltenWahl,
      ];
      const withoutTrade: string[] = [];
      const lotWithoutLv = new Set<string>();
      const processes: TerminVorgang[] = read.vorgaenge.map((v) => {
        if (!st) return v;
        const name = v.gewerkName ?? v.gewerk;
        // A plan with Lose (bauablauf-plan/1, 0061): the Los decides the Gewerk, compared as the
        // first OZ part („01" = „1"); a Los without an LV in the project is named, not guessed.
        const g = v.losNr
          ? (st.trades.find((x) => sameLot(x.lot, v.losNr)) ?? (fromConstructionSchedule?.ok && fromConstructionSchedule.mitLosen ? undefined : st.trades.find((x) => sameName(x.name, name))))
          : st.trades.find((x) => sameName(x.name, name));
        if (!g) {
          if (v.losNr && fromConstructionSchedule?.ok && fromConstructionSchedule.mitLosen) lotWithoutLv.add(v.losNr);
          else withoutTrade.push(name);
          return v;
        }
        const out: TerminVorgang = { ...v, gewerk: g.id, gewerkName: g.name };
        const lot = v.losNr ?? g.lot;
        if (lot) out.losNr = lot;
        return out;
      });
      const withoutProcess = st
        ? st.trades.filter((g) => !processes.some((v) => v.gewerk === g.id)).map((g) => g.name)
        : [];
      if (!st) report.push('Ohne Projektstapel: die Lose kommen nur aus dem Bauzeitenplan.');
      if (withoutTrade.length > 0) {
        report.push(
          `Vorgänge ohne Gewerk im Projekt (unter eigenem Namen behalten): ${[...new Set(withoutTrade)].join(', ')}`,
        );
      }
      if (lotWithoutLv.size > 0) {
        report.push(`Lose des Plans ohne LV im Projekt (kein Gewerk mit diesem Los): ${[...lotWithoutLv].join(', ')}`);
      }
      if (fromConstructionSchedule?.ok) report.push(...calendarDeviations(fromConstructionSchedule.kalender, scheduleFrom(st)?.kalender ?? defaultCalendar()));
      if (withoutProcess.length > 0) {
        report.push(
          `Gewerke ohne Vorgang im Bauzeitenplan (kein Termin): ${withoutProcess.join(', ')}`,
        );
      }
      const soFar = scheduleFrom(st);
      const plan: Schedule = soFar
        ? {
            ...soFar,
            vorgaenge: processes,
            lose: lotPlanningFor(buildLots(processes), soFar.lose),
          }
        : newSchedule({ projektName: st?.name ?? context.lvName ?? 'Projekt', vorgaenge: processes });
      if (soFar) report.push('Entscheidungen je Los aus dem Terminplan des Projekts behalten.');
      const today = todayFrom(context, instance.config);
      const p: AwardSchedulePayload = {
        kind: 'vergabeterminplan',
        block: instance.id,
        datei: file.name,
        plan,
        berechnung: calculateSchedule(plan, today),
        heute: today,
        gelesen: {
          vorgaenge: read.vorgaenge.length,
          ausgelassen: read.ausgelassen,
          // A plan from Bauablauf-Studio carries no cost estimate by design: no hint per row for that.
          hinweise: fromConstructionSchedule?.ok ? read.hinweise.filter((h) => h.feld !== 'kosten') : read.hinweise,
          zuordnung: read.zuordnung,
          spaltenWahl: read.spaltenWahl,
        },
        ohneGewerk: [...new Set(withoutTrade)],
        ohneVorgang: withoutProcess,
        bericht: report,
      };
      // No port carries a plan: reachable through modulErgebnisse only.
      return { list: [p] };
    },
  };
}

/* ------------------------------------------------------------------ *
 * Results, working state
 * ------------------------------------------------------------------ */

export interface OverarchingResults {
  /** BE, Gerüst, Stundenlohn runs (each a ProposalResult the `lv` block merged). */
  uebergeordnet: OverarchingPayload[];
  kostengruppen: CostGroupsPayload[];
  vergabeterminplaene: AwardSchedulePayload[];
}

export const EMPTY_OVERARCHING_RESULTS: OverarchingResults = {
  uebergeordnet: [],
  kostengruppen: [],
  vergabeterminplaene: [],
};

export function overarchingResultsOf(values: ResultValues): OverarchingResults {
  return {
    uebergeordnet: tagged<OverarchingPayload>(values.positions, 'uebergeordnet'),
    kostengruppen: tagged<CostGroupsPayload>(values.list, 'kostengruppen'),
    vergabeterminplaene: tagged<AwardSchedulePayload>(values.list, 'vergabeterminplan'),
  };
}

/** Positions per Fahrplan step of the Übergeordnet phase, from a run. */
export function overarchingPer(
  e: OverarchingResults,
): Partial<Record<'baustelleneinrichtung' | 'geruest' | 'planung', number>> {
  const out: Partial<Record<'baustelleneinrichtung' | 'geruest' | 'planung', number>> = {};
  for (const p of e.uebergeordnet) {
    const step = p.block === 'stundenlohn' ? 'planung' : p.block;
    out[step] = (out[step] ?? 0) + p.proposals.filter((x) => x.mengeFehlt !== true).length;
  }
  return out;
}

interface Saved {
  kgIfcTabelle?: IfcCostGroupEntry[];
  kgStichworte?: CostGroupKeyword[];
  kgRegelnHerkunft?: OverarchingState['costGroupRulesProvenance'];
}

export function overarchingSave(s: StoreState): unknown {
  const out: Saved = {};
  if (s.costGroupIfcTable.length > 0) out.kgIfcTabelle = s.costGroupIfcTable;
  if (s.costGroupKeywords.length > 0) out.kgStichworte = s.costGroupKeywords;
  if (s.costGroupRulesProvenance) out.kgRegelnHerkunft = s.costGroupRulesProvenance;
  return Object.keys(out).length > 0 ? out : undefined;
}

export function overarchingLoad(saved: unknown): Partial<StoreState> {
  const g = (
    typeof saved === 'object' && saved !== null ? saved : {}
  ) as Saved;
  return {
    costGroupIfcTable: Array.isArray(g.kgIfcTabelle) ? g.kgIfcTabelle : [],
    costGroupKeywords: Array.isArray(g.kgStichworte) ? g.kgStichworte : [],
    costGroupRulesProvenance:
      g.kgRegelnHerkunft && typeof g.kgRegelnHerkunft.file === 'string'
        ? g.kgRegelnHerkunft
        : null,
  };
}

/* ------------------------------------------------------------------ *
 * Demos
 * ------------------------------------------------------------------ */

async function importiere() {
  const [{ useStore }, sources] = await Promise.all([
    import('../store.js'),
    import('../examples-sources'),
  ]);
  return { st: () => useStore.getState(), useStore, ...sources };
}

/**
 * Weidengrund: the Vergabeterminplan block in the Grundlagen (taken into the project). Until the
 * Baustelleneinrichtung was retired it also filled Rohbau's title 00; Rohbau now
 * shows the Leistungsfächer (`examples.ts`, `shellServices`).
 */
export async function exampleWeidengrundDates(h: ExampleHelp): Promise<void> {
  const bz = h.file(/^03_Bauzeitenplan.*\.xlsx$/i, '03_Bauzeitenplan (Vergabeterminplan)');
  if (!bz) return;
  const { st, inBlock } = await importiere();
  const reason = h.open('grundlagen', null);
  if (reason) {
    await inBlock('vergabeterminplan', bz);
    await st().generateLv();
    const p = st().moduleResults.vergabeterminplaene[0];
    if (p) {
      const r = st().scheduleAdopt(p.block);
      h.hint(
        `Grundlagen: Vergabeterminplan aus ${bz.name} — ${p.plan.lose.length} Lose, ${p.berechnung.lose.filter((l) => l.berechnet).length} berechnet; ${r.ok ? r.text : r.grund}`,
      );
    } else {
      h.hint(
        `Grundlagen: Vergabeterminplan lief nicht (${st().runReport?.skipped.find((x) => x.label.includes('Vergabeterminplan'))?.reason ?? 'ohne Grund'}).`,
      );
    }
    h.finish(reason);
  }
}
