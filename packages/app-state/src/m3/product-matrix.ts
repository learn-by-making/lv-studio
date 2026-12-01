/**
 * Round 3 (decision 0040): the Produktmatrix of a Produkte Spur (0037).
 *
 * State and actions only — no block: the matrix is a decision basis the
 * planner fills and reads, not a value that travels on a wire. What it hands
 * on is the planner's **choice**, and that goes to the Spur's Neutralisieren
 * block as config (`matrixWahl`), so the neutral text is still produced by the
 * one runner that produces it.
 *
 * Everything the matrix holds is kept with the Spur (`arbeitsstand.m3.produktmatrix`):
 * criteria, candidates with every value and its source, the planner's cell
 * entries (append-only — the latest word on a cell wins, the earlier ones stay),
 * class orders, the files read, the choice. The matrix itself is recomputed
 * (`produktmatrixJetzt`), never stored.
 */
import { appendLog } from '@lv-studio/core';
import type { ReferenceProduct } from '@lv-studio/produkte';
import {
  datasheetFromPdf,
  datasheetFromText,
  datasheetFromXlsx,
  applyWeights,
  type ProductCandidate,
  type CandidateWithValues,
  type Criterion,
  criteriaFromKeyFigures,
  criteriaFromReferenceProduct,
  referenceProductChoice,
  matrixFromXlsx,
  matrixXlsx as matrixXlsxSchreiben,
  standardFeature,
  type PlannerEntry,
  type ProductMatrix,
  productMatrix,
  type Ranking,
  ranking,
  readResearch,
  slug,
  type MatrixVerdict,
} from '@lv-studio/produkte';
import { blockWithId, type Runners } from '@lv-studio/workflow';
import { blockInsertIn } from '../kette.js';
import type { LvResult } from '../lv-actions.js';
import type { BlockFile } from '../runners.js';
import type { ModuleContext } from '../runners-module.js';
import type { StoreState } from '../store.js';
import type { ExampleHelp, ResultValues, Read, SetState } from './typen.js';

/** A file the matrix read, for the „Quellen" list. */
export interface MatrixSource {
  datei: string;
  art: 'recherche' | 'datenblatt' | 'leitfabrikat' | 'neutraltext' | 'xlsx';
  am: string;
  /** What it brought, in words („3 Kandidaten", „5 Kriterien"). */
  text: string;
}

/** The planner's choice, as handed to Neutralisieren. */
export interface MatrixChoiceState {
  kandidatId: string;
  produkt: string;
  nennen: boolean;
  am: string;
}

/** What a Spur keeps of its matrix. */
export interface ProductMatrixStored {
  kriterien: Criterion[];
  kandidaten: CandidateWithValues[];
  /** Append-only: the latest entry per cell and field wins. */
  planer: PlannerEntry[];
  /** By Merkmal, weakest first. The planner's; starts empty. */
  klassenordnungen: Record<string, string[]>;
  quellen: MatrixSource[];
  wahl: MatrixChoiceState | null;
}

export const EMPTY_PRODUCT_MATRIX: ProductMatrixStored = {
  kriterien: [],
  kandidaten: [],
  planer: [],
  klassenordnungen: {},
  quellen: [],
  wahl: null,
};

/** The matrix as it is now: computed, with the ranking (only by the planner's weights). */
export interface ProductMatrixNow {
  matrix: ProductMatrix;
  rangfolge: Ranking;
}

/** What the planner may write into one cell. */
export interface MatrixCellInput {
  wert?: string;
  einheit?: string | null;
  urteil?: MatrixVerdict;
}

export interface ProductMatrixState {
  productMatrixState: ProductMatrixStored;

  /** Criteria from one Leitfabrikat row (by product or manufacturer name). Default list: the open run's Leitfabrikat lists. */
  matrixCriteriaFromReferenceProduct: (product: string, list?: readonly ReferenceProduct[]) => LvResult;
  /** Criteria from the Kennwerte of the run's neutralised texts (or manufacturer texts), optionally only one `quelle`. */
  matrixCriteriaFromNeutralText: (source?: string) => LvResult;
  /** Add or replace (same id) a criterion; a new one is the planner's. */
  matrixCriterionSet: (k: Criterion) => LvResult;
  matrixCriterionRemove: (criterionId: string) => LvResult;
  matrixMandatorySet: (criterion: string, mandatory: boolean) => LvResult;
  /** `null` removes the weight — no weight, no ranking from it. */
  matrixWeightSet: (criterion: string, weight: number | null) => LvResult;
  /** The planner's class order for a Merkmal, weakest first; `null` removes it. */
  matrixClassOrderSet: (feature: string, order: readonly string[] | null) => LvResult;
  /** Candidates from a research file (`lvstudio-recherche/1`). All values unconfirmed. */
  matrixCandidatesFromResearch: (file: BlockFile) => Promise<LvResult>;
  /** One candidate from a data sheet (.txt, .xlsx, .pdf). Names default to the file name. */
  matrixCandidateFromDatasheet: (
    file: BlockFile,
    details?: { hersteller?: string; product?: string },
  ) => Promise<LvResult>;
  matrixCandidateRemove: (candidateId: string) => LvResult;
  /** Confirm the value a cell rests on. `kriterium`: id or Merkmal. */
  matrixCellConfirm: (candidateId: string, criterion: string) => LvResult;
  /** Type a value or decide the verdict of a cell (the computed reason stays visible). */
  matrixCellSet: (
    candidateId: string,
    criterion: string,
    entry: MatrixCellInput,
  ) => LvResult;
  /** The computed matrix and ranking, or null while there are neither criteria nor candidates. */
  productMatrixNow: () => ProductMatrixNow | null;
  /** The matrix as xlsx (marker line, three sheets), for download. */
  matrixXlsx: () => { name: string; bytes: Uint8Array } | null;
  /** A returned matrix sheet: the planner's entries and weights (nothing else is read). */
  matrixFromXlsxRead: (bytes: Uint8Array, file?: string) => LvResult;
  /**
   * The planner's choice → the Spur's Neutralisieren block (config `matrixWahl`;
   * the block is added when missing). `nennen` ticks „Leitfabrikat nennen".
   * Unmet or unclear Pflicht criteria are reported; the choice stands.
   */
  matrixChoice: (candidateId: string, name?: boolean) => LvResult;
}

const withoutMatrix: LvResult = { ok: false, grund: 'Die Produktmatrix ist leer.' };

function now(): string {
  return new Date().toISOString();
}

function today(): string {
  return now().slice(0, 10);
}

function bytesFrom(d: BlockFile): Uint8Array {
  return typeof d.inhalt === 'string' ? new TextEncoder().encode(d.inhalt) : d.inhalt;
}

function textFrom(d: BlockFile): string {
  return typeof d.inhalt === 'string' ? d.inhalt : new TextDecoder('utf-8').decode(d.inhalt);
}

/** Merge criteria by id: an existing criterion keeps the planner's weight and Pflicht. */
function criteriaMix(
  old: readonly Criterion[],
  created: readonly Criterion[],
): { kriterien: Criterion[]; neu: number } {
  const out = [...old];
  let n = 0;
  for (const k of created) {
    if (out.some((x) => x.id === k.id)) continue;
    out.push(k);
    n += 1;
  }
  return { kriterien: out, neu: n };
}

function freeCandidateId(base: string, awarded: readonly CandidateWithValues[]): string {
  const ids = new Set(awarded.map((c) => c.kandidat.id));
  let id = slug(base) || 'kandidat';
  for (let n = 2; ids.has(id); n += 1) id = `${slug(base)}-${n}`;
  return id;
}

/** A Kriterium by id, else by Merkmal (or alias); null when none or several. */
function criterionFrom(state: ProductMatrixStored, who: string): Criterion | null {
  const exact = state.kriterien.find((k) => k.id === who);
  if (exact) return exact;
  const m = standardFeature(who);
  const hit = state.kriterien.filter(
    (k) => standardFeature(k.merkmal) === m || (k.aliase ?? []).some((a) => standardFeature(a) === m),
  );
  return hit.length === 1 ? (hit[0] as Criterion) : null;
}

/** The matrix of a stored state. Pure. */
export function matrixFromState(state: ProductMatrixStored): ProductMatrix {
  return productMatrix(state.kriterien, state.kandidaten, {
    klassenordnungen: state.klassenordnungen,
    planer: state.planer,
  });
}

export function productMatrixActions(set: SetState, get: Read): ProductMatrixState {
  const state = () => get().productMatrixState;
  const setStored = (s: ProductMatrixStored) =>
    set({ productMatrixState: s, dirty: true, saved: false });
  const source = (q: Omit<MatrixSource, 'am'>): MatrixSource => ({ ...q, am: now() });
  const criterionOrError = (who: string): Criterion | LvResult => {
    const k = criterionFrom(state(), who);
    return k ?? { ok: false, grund: `Kriterium „${who}“ nicht (eindeutig) in der Matrix.` };
  };
  const isError = (x: Criterion | LvResult): x is LvResult => 'ok' in x;

  function plannerEntry(
    candidateId: string,
    who: string,
    entry: Omit<PlannerEntry, 'kriteriumId' | 'kandidatId' | 'datum'>,
    text: string,
  ): LvResult {
    const k = criterionOrError(who);
    if (isError(k)) return k;
    if (!state().kandidaten.some((c) => c.kandidat.id === candidateId)) {
      return { ok: false, grund: `Kandidat „${candidateId}“ nicht in der Matrix.` };
    }
    setStored({
      ...state(),
      planer: [...state().planer, { kriteriumId: k.id, kandidatId: candidateId, datum: now(), ...entry }],
    });
    return { ok: true, keys: [], text: `${k.merkmal} · ${candidateId}: ${text}` };
  }

  return {
    productMatrixState: EMPTY_PRODUCT_MATRIX,

    matrixCriteriaFromReferenceProduct: (product, list) => {
      const rows = list ?? get().moduleResults.leitfabrikate.flatMap((l) => l.liste);
      if (rows.length === 0) {
        return {
          ok: false,
          grund:
            'Keine Leitfabrikat-Liste — „Leitfabrikat-Liste“ in diesem Workflow laden und rechnen.',
        };
      }
      const name = standardFeature(product);
      const hit = rows.filter(
        (l) => standardFeature(l.produkt) === name || standardFeature(l.hersteller) === name,
      );
      if (hit.length === 0)
        return { ok: false, grund: `„${product}“ steht nicht in der Leitfabrikat-Liste.` };
      if (hit.length > 1) {
        return {
          ok: false,
          grund: `„${product}“ steht ${hit.length}× in der Liste (${hit.map((l) => l.oz || l.produkt).join(', ')}) — Produktnamen angeben.`,
        };
      }
      const l = hit[0] as ReferenceProduct;
      const read = criteriaFromReferenceProduct(l);
      if (read.length === 0) {
        return { ok: false, grund: `${l.produkt}: die Zeile nennt keine Kriterien.` };
      }
      const r = criteriaMix(state().kriterien, read);
      setStored({
        ...state(),
        kriterien: r.kriterien,
        quellen: [
          ...state().quellen,
          source({
            datei: `Leitfabrikat-Liste${l.zeile !== null ? ` Zeile ${l.zeile}` : ''}`,
            art: 'leitfabrikat',
            text: `${l.produkt}: ${r.neu} Kriterien`,
          }),
        ],
      });
      return {
        ok: true,
        keys: [],
        text: `${r.neu} Kriterien aus ${l.produkt}${read.length > r.neu ? ` (${read.length - r.neu} schon da)` : ''} — alle Pflicht, ohne Gewicht`,
      };
    },

    matrixCriteriaFromNeutralText: (sourceName) => {
      const e = get().moduleResults;
      const texts = [
        ...e.neutralisierungen.map((n) => ({
          quelle: n.quelle,
          kennwerte: n.neutralisierung.kennwerte,
        })),
        ...(e.neutralisierungen.length === 0
          ? e.herstellertexte.map((h) => ({ quelle: h.quelle, kennwerte: h.kennwerte }))
          : []),
      ].filter((t) => sourceName === undefined || t.quelle === sourceName);
      if (texts.length === 0) {
        return {
          ok: false,
          grund: 'Kein neutralisierter Text und kein Herstellertext im letzten Lauf.',
        };
      }
      const read = texts.flatMap((t) => criteriaFromKeyFigures(t.kennwerte));
      const r = criteriaMix(state().kriterien, read);
      setStored({
        ...state(),
        kriterien: r.kriterien,
        quellen: [
          ...state().quellen,
          ...texts.map((t) =>
            source({
              datei: t.quelle,
              art: 'neutraltext',
              text: `${t.kennwerte.length} Kennwert(e)`,
            }),
          ),
        ],
      });
      return { ok: true, keys: [], text: `${r.neu} Kriterien aus ${texts.length} Text(en)` };
    },

    matrixCriterionSet: (k) => {
      if (k.merkmal.trim() === '')
        return { ok: false, grund: 'Ein Kriterium braucht ein Merkmal.' };
      const there = state().kriterien.some((x) => x.id === k.id);
      setStored({
        ...state(),
        kriterien: there
          ? state().kriterien.map((x) => (x.id === k.id ? k : x))
          : [...state().kriterien, k],
      });
      return { ok: true, keys: [], text: `${k.merkmal} ${there ? 'geändert' : 'hinzugefügt'}` };
    },

    matrixCriterionRemove: (id) => {
      const k = state().kriterien.find((x) => x.id === id);
      if (!k) return { ok: false, grund: `Kriterium „${id}“ nicht in der Matrix.` };
      // The planner's entries for it stay in the list (append-only); the matrix reports them as orphaned.
      setStored({ ...state(), kriterien: state().kriterien.filter((x) => x.id !== id) });
      return { ok: true, keys: [], text: `${k.merkmal} entfernt` };
    },

    matrixMandatorySet: (who, mandatory) => {
      const k = criterionOrError(who);
      if (isError(k)) return k;
      setStored({
        ...state(),
        kriterien: state().kriterien.map((x) => (x.id === k.id ? { ...x, pflicht: mandatory } : x)),
      });
      return { ok: true, keys: [], text: `${k.merkmal}: ${mandatory ? 'Pflicht' : 'Wunsch'}` };
    },

    matrixWeightSet: (who, weight) => {
      const k = criterionOrError(who);
      if (isError(k)) return k;
      if (weight !== null && (!Number.isFinite(weight) || weight < 0)) {
        return { ok: false, grund: 'Ein Gewicht ist eine Zahl ab 0 — oder leer.' };
      }
      setStored({ ...state(), kriterien: applyWeights(state().kriterien, { [k.id]: weight }) });
      return {
        ok: true,
        keys: [],
        text: `${k.merkmal}: ${weight === null ? 'ohne Gewicht' : `Gewicht ${weight}`}`,
      };
    },

    matrixClassOrderSet: (feature, order) => {
      const m = feature.trim();
      if (m === '') return { ok: false, grund: 'Merkmal fehlt.' };
      const rest = Object.fromEntries(
        Object.entries(state().klassenordnungen).filter(
          ([key]) => standardFeature(key) !== standardFeature(m),
        ),
      );
      const list = (order ?? []).map((x) => x.trim()).filter((x) => x !== '');
      if (order !== null && list.length < 2) {
        return { ok: false, grund: 'Eine Reihenfolge braucht mindestens zwei Klassen.' };
      }
      setStored({
        ...state(),
        klassenordnungen: order === null ? rest : { ...rest, [m]: list },
      });
      return {
        ok: true,
        keys: [],
        text: order === null ? `${m}: Reihenfolge entfernt` : `${m}: ${list.join(' < ')}`,
      };
    },

    matrixCandidatesFromResearch: async (file) => {
      const r = readResearch(textFrom(file), file.name);
      if (!r.ok) return { ok: false, grund: `${file.name}: ${r.fehler}` };
      let candidates = [...state().kandidaten];
      let created = 0;
      const messages = r.meldungen.map((m) => m.text);
      for (const c of r.kandidaten) {
        const equal = candidates.find(
          (x) =>
            standardFeature(x.kandidat.hersteller) === standardFeature(c.kandidat.hersteller) &&
            standardFeature(x.kandidat.produkt) === standardFeature(c.kandidat.produkt),
        );
        if (equal) {
          // Same product again: its values are added beside the old ones, nothing is replaced.
          candidates = candidates.map((x) =>
            x === equal ? { ...x, werte: [...x.werte, ...c.werte] } : x,
          );
          messages.push(`${c.kandidat.produkt}: schon in der Matrix — Werte ergänzt.`);
          continue;
        }
        const id = freeCandidateId(c.kandidat.id || c.kandidat.produkt, candidates);
        candidates.push({ ...c, kandidat: { ...c.kandidat, id } });
        created += 1;
      }
      setStored({
        ...state(),
        kandidaten: candidates,
        quellen: [
          ...state().quellen,
          source({
            datei: file.name,
            art: 'recherche',
            text: `${r.kandidaten.length} Kandidat(en)`,
          }),
        ],
      });
      return {
        ok: true,
        keys: [],
        text: `${created} Kandidat(en) aus ${file.name} — alle Werte unbestätigt`,
        meldungen: messages,
      };
    },

    matrixCandidateFromDatasheet: async (file, details = {}) => {
      const lower = file.name.toLowerCase();
      const options = { datei: file.name, art: 'datenblatt' as const, datum: today() };
      const r = lower.endsWith('.pdf')
        ? await datasheetFromPdf(bytesFrom(file), options)
        : lower.endsWith('.xlsx')
          ? datasheetFromXlsx(bytesFrom(file), options)
          : datasheetFromText(textFrom(file), options);
      if (r.werte.length === 0) {
        return {
          ok: false,
          grund: r.meldungen[0]?.text ?? `${file.name}: keine Kennwerte gelesen.`,
        };
      }
      const master = file.name.replace(/\.[^.]+$/, '');
      const product = details.product?.trim() || master;
      const candidate: ProductCandidate = {
        id: freeCandidateId(product, state().kandidaten),
        hersteller: details.hersteller?.trim() ?? '',
        produkt: product,
        quelle: `Datenblatt ${file.name}`,
        url: null,
      };
      setStored({
        ...state(),
        kandidaten: [...state().kandidaten, { kandidat: candidate, werte: r.werte }],
        quellen: [
          ...state().quellen,
          source({ datei: file.name, art: 'datenblatt', text: `${r.werte.length} Kennwert(e)` }),
        ],
      });
      return {
        ok: true,
        keys: [],
        text: `${product}: ${r.werte.length} Kennwert(e) aus ${file.name}, unbestätigt`,
        meldungen: [
          ...r.meldungen.map((m) => m.text),
          ...(details.hersteller ? [] : ['Hersteller nicht angegeben — bitte eintragen.']),
        ],
      };
    },

    matrixCandidateRemove: (id) => {
      if (!state().kandidaten.some((c) => c.kandidat.id === id)) {
        return { ok: false, grund: `Kandidat „${id}“ nicht in der Matrix.` };
      }
      setStored({
        ...state(),
        kandidaten: state().kandidaten.filter((c) => c.kandidat.id !== id),
        wahl: state().wahl?.kandidatId === id ? null : state().wahl,
      });
      return { ok: true, keys: [], text: `${id} entfernt` };
    },

    matrixCellConfirm: (candidateId, who) =>
      plannerEntry(candidateId, who, { bestaetigt: true }, 'bestätigt'),

    matrixCellSet: (candidateId, who, entry) => {
      const e: Omit<PlannerEntry, 'kriteriumId' | 'kandidatId' | 'datum'> = {};
      if (entry.wert !== undefined) {
        if (entry.wert.trim() === '')
          return { ok: false, grund: 'Ein leerer Wert ist keine Angabe.' };
        e.wert = entry.wert.trim();
        e.einheit = entry.einheit ?? null;
      }
      if (entry.urteil !== undefined) e.urteil = entry.urteil;
      if (Object.keys(e).length === 0) return { ok: false, grund: 'Nichts eingetragen.' };
      return plannerEntry(
        candidateId,
        who,
        e,
        [e.wert !== undefined ? `Wert ${e.wert}` : '', e.urteil ? `Urteil ${e.urteil}` : '']
          .filter(Boolean)
          .join(', '),
      );
    },

    productMatrixNow: () => {
      const s = state();
      if (s.kriterien.length === 0 && s.kandidaten.length === 0) return null;
      const matrix = matrixFromState(s);
      return { matrix, rangfolge: ranking(matrix) };
    },

    matrixXlsx: () => {
      const current = get().productMatrixNow();
      if (!current) return null;
      const title = `Produktmatrix ${get().trackContext?.name ?? ''}`.trim();
      return {
        name: `${slug(title) || 'produktmatrix'}.xlsx`,
        bytes: matrixXlsxSchreiben(current.matrix, title),
      };
    },

    matrixFromXlsxRead: (bytes, file = 'Produktmatrix.xlsx') => {
      const current = get().productMatrixNow();
      if (!current) return withoutMatrix;
      const r = matrixFromXlsx(current.matrix, bytes, now());
      if (!r) {
        return {
          ok: false,
          grund: `${file}: keine Produktmatrix dieser App (Markerzeile fehlt).`,
        };
      }
      setStored({
        ...state(),
        kriterien: applyWeights(state().kriterien, r.gewichte),
        planer: [...state().planer, ...r.planer],
        quellen: [
          ...state().quellen,
          source({
            datei: file,
            art: 'xlsx',
            text: `${r.planer.length} Eintrag/Einträge, ${Object.keys(r.gewichte).length} Gewicht(e)`,
          }),
        ],
      });
      return {
        ok: true,
        keys: [],
        text: `${r.planer.length} Planer-Eintrag/Einträge und ${Object.keys(r.gewichte).length} Gewicht(e) aus ${file}`,
        meldungen: r.meldungen.map((m) => m.text),
      };
    },

    matrixChoice: (candidateId, name = false) => {
      const current = get().productMatrixNow();
      if (!current) return withoutMatrix;
      const choice = referenceProductChoice(current.matrix, candidateId, {
        nennen: name,
        gleichwertig: get().equivalent,
        klassenordnungen: state().klassenordnungen,
      });
      if (!choice) return { ok: false, grund: `Kandidat „${candidateId}“ nicht in der Matrix.` };
      const r = blockInsertIn(get().workflow, 'neutralisieren');
      if (r.workflow !== get().workflow) set({ workflow: r.workflow });
      const block = blockWithId(get().workflow, r.instanceId)?.block;
      const soFar = Array.isArray(block?.config.nennen) ? (block?.config.nennen as string[]) : [];
      const product = choice.leitfabrikat.produkt;
      get().setBlockConfig(r.instanceId, {
        matrixWahl: {
          leitfabrikat: choice.leitfabrikat,
          bekannt: choice.neutralOptionen.bekannt,
          kriterien: choice.kriterien,
        },
        nennen: name ? [...new Set([...soFar, product])] : soFar.filter((n) => n !== product),
      });
      const at = now();
      setStored({ ...state(), wahl: { kandidatId: candidateId, produkt: product, nennen: name, am: at } });
      const project = get().project;
      const text = `Leitfabrikat aus der Produktmatrix gewählt: ${choice.leitfabrikat.hersteller} ${product}${name ? ' (Name wird genannt)' : ' (Name bleibt draußen)'} · ${choice.kriterien.length} Pflicht-Kriterien${choice.meldungen.length > 0 ? ` · ${choice.meldungen.length} offen` : ''}`;
      if (project) set({ project: { ...project, log: appendLog(project.log, 'edit', text, at) } });
      return { ok: true, keys: [], text, meldungen: choice.meldungen.map((m) => m.text) };
    },
  };
}

export function productMatrixRunners(_context: ModuleContext): Runners {
  return {};
}

// biome-ignore lint/suspicious/noEmptyInterface: the matrix is state, not a run result
export interface ProductMatrixResults {}

export const EMPTY_PRODUCT_MATRIX_RESULTS: ProductMatrixResults = {};

export function productMatrixResultsOf(_values: ResultValues): ProductMatrixResults {
  return {};
}

/** The Spur's matrix for `arbeitsstand.m3.produktmatrix`; undefined when empty. */
export function productMatrixSave(s: StoreState): unknown {
  const m = s.productMatrixState;
  const empty =
    m.kriterien.length === 0 &&
    m.kandidaten.length === 0 &&
    m.planer.length === 0 &&
    Object.keys(m.klassenordnungen).length === 0 &&
    m.quellen.length === 0 &&
    m.wahl === null;
  return empty ? undefined : m;
}

export function productMatrixLoad(saved: unknown): Partial<StoreState> {
  const g = (saved ?? {}) as Partial<ProductMatrixStored>;
  return {
    productMatrixState: {
      kriterien: Array.isArray(g.kriterien) ? g.kriterien : [],
      kandidaten: Array.isArray(g.kandidaten) ? g.kandidaten : [],
      planer: Array.isArray(g.planer) ? g.planer : [],
      klassenordnungen:
        g.klassenordnungen && typeof g.klassenordnungen === 'object' ? g.klassenordnungen : {},
      quellen: Array.isArray(g.quellen) ? g.quellen : [],
      wahl: g.wahl ?? null,
    },
  };
}

/**
 * Glashütte: the Weberflex row of the Leitfabrikat list (Bodenbelag) as
 * criteria, the three researched alternatives as candidates. Nothing is
 * confirmed, no weight is set, nothing is chosen — that is the planner's.
 */
export async function exampleGlashuetteMatrix(h: ExampleHelp): Promise<void> {
  const { inBlock } = await import('../examples-sources');
  const { useStore } = await import('../store.js');
  const st = () => useStore.getState();
  const list = h.file(/^06_Leitfabrikate.*\.xlsx$/i, '06_Leitfabrikate');
  const research = h.file(/^07_Recherche.*\.json$/i, '07_Recherche_Bodenbelag');
  if (!list || !research) return;
  const track = h.open('produkte', 'Bodenbelag');
  if (!track) {
    h.notLoaded('Bodenbelag', 'Produktmatrix: kein Bauteilvorgaben-Workflow für Bodenbelag.');
    return;
  }
  await inBlock('leitfabrikat-liste', list);
  await st().generateLv();
  const k = st().matrixCriteriaFromReferenceProduct('Weberflex Atelier 3.0');
  const c = await st().matrixCandidatesFromResearch({
    name: research.name,
    inhalt: research.bytes,
  });
  h.loaded('Bodenbelag', list.name);
  h.loaded('Bodenbelag', research.name);
  const now = st().productMatrixNow();
  if (!k.ok || !c.ok || !now) {
    h.hint(
      `Produktmatrix Bodenbelag: nicht aufgebaut (${!k.ok ? k.grund : !c.ok ? c.grund : 'leer'}).`,
    );
    h.finish(track);
    return;
  }
  const cells = now.matrix.zellen.flat();
  const count = (u: MatrixVerdict) => cells.filter((z) => z.urteil === u).length;
  h.hint(
    `Produktmatrix Bodenbelag: ${now.matrix.kriterien.length} Kriterien aus Weberflex Atelier 3.0, ${now.matrix.kandidaten.length} Kandidaten aus ${research.name} — ${count('erfuellt')} erfüllt, ${count('nicht-erfuellt')} nicht erfüllt, ${count('unklar')} unklar, alle Werte unbestätigt; keine Gewichte → keine Rangfolge, nichts gewählt.`,
  );
  h.finish(track);
}
