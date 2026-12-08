/**
 * Übergeordnete Positionen (Baustelleneinrichtung,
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
 * - Kostengruppen: the LV on the wire, an optional Kostenberechnung from a
 *   Liste of Kosten, the planner's Zuordnung (`kostenZuordnung`), the
 *   planner's IFC→KG table and keywords → `assignCostGroups()` of
 *   `@lv-studio/kosten`. Hands on a Liste of Kosten (one row per position)
 *   carrying the run in `read.costGroups`. Reports; never writes a KG into the LV.
 * - Vergabeterminplan: the block holds the Bauzeitenplan; the Lose are the
 *   project's Gewerke; the plan is the block's result. Into the project
 *   (`werkzeuge.termine`) it goes only through `terminplanUebernehmen()`.
 */
import { appendLog } from '@lv-studio/core';
import {
  type IfcCostGroupEntry,
  KG_RULES_EXTENSION,
  type CostGroupKeyword,
  checkCostGroupCases,
  readCostGroupRules,
  writeCostGroupRules,
  type CostGroupContradiction,
  type CostGroupResult,
} from '@lv-studio/kosten';
import { withLog, type ProjectStack } from '@lv-studio/stapel';
import {
  type ConstructionScheduleResult,
  type Calculation,
  calculateSchedule,
  type LvDate,
  lvDates,
  type Schedule,
} from '@lv-studio/termine';
import {
  type ConstructionTime,
  type SiteSetupInput,
  type FacadesFromIfc,
  type ScaffoldingInput,
  type ScaffoldingResult,
  sameName,
  type HourlyRateInput,
  type OverarchingResult,
} from '@lv-studio/uebergeordnet';
import { isListe } from '@lv-studio/wandler';
import { blockWithId } from '@lv-studio/workflow';
import { behaviourOf } from '../blocks/index.js';
import { isCostGroupsListe } from '../liste-read.js';
import type { LvResult } from '../lv-actions.js';
import type { StoreState } from '../store.js';
import { inputsFrom, scheduleFrom } from './overarching-run.js';
import {
  type ExampleHelp,
  type ResultValues,
  tagged,
  type Read,
  type SetState,
} from './typen.js';

// In a leaf file with the helpers the blocks' runners share; exported from here as well.
export {
  componentsPerPosition,
  constructionTimeFor,
  facadesFromTable,
  scheduleFrom,
} from './overarching-run.js';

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
   * Where the rule table came from when it was read from a file. `beispiel: true` until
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
      if (behaviourOf(b.definition)?.takesOverarchingInputs !== true) {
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
    // „Kostengruppen DIN 276“ hands on a Liste of Kosten carrying its run (KA2.6).
    kostengruppen: values.list.flatMap((v) =>
      isListe(v) && isCostGroupsListe(v) ? [v.read.costGroups] : [],
    ),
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
 * Weidengrund: the Vergabeterminplan block in the Grundlagen (taken into the project). Rohbau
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
