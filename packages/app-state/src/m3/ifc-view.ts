/**
 * Round 3 (decision 0040): the IFC-Ansicht block (decision 0032).
 *
 * The block holds its IFC file (0024 `dateien`); without one it reads the
 * model the store holds (`ifcQuelle`). Its run reports how much of the model
 * can be drawn exactly (`sceneStatistics`) and what the findings of a
 * BIM-Prüfung and the rows of an Informationsauswertung on its wires point at
 * (`highlight`: drawn / not drawable / unknown — never „nothing").
 *
 * The scene itself is **not** put into `modulErgebnisse`: it holds Maps and
 * every prism, it is recomputed from the held file in one parse, and a copy
 * per run would sit in memory next to the one the view draws. The selectors
 * (`ifcSzene`, `ifcGrundriss`, `ifcAxo`) read it through a small memo keyed by
 * file name and text, so the view and the run share one scene.
 *
 * Selection and highlight are view state. The selection (classes, storeys,
 * „unklare mitnehmen") is kept per Spur in the Arbeitsstand, because it is a
 * choice the planner made; the highlight is not — it points at findings of the
 * last run, which the next run recomputes.
 */
import {
  type AxoOptions,
  type AxoView,
  axoView,
  type Highlight,
  highlight,
  ISOMETRIC,
  type PlanView,
  planView,
  type Scene,
  type SceneSelection,
  type SceneStatistics,
  type StoreyLevel,
  sceneFromIfc,
  sceneStatistics,
  selectInScene,
} from '@lv-studio/bim-ansicht';
import type { SourceTable } from '@lv-studio/lv-model';
import { blockOf, blockWithId, type Runners, valuesOf } from '@lv-studio/workflow';
import type { LvResult } from '../lv-actions.js';
import type { BimFindings, ListPayload } from '../runners.js';
import type { ModuleFile, ModuleContext } from '../runners-module.js';
import type { StoreState } from '../store.js';
import {
  type ExampleHelp,
  type ResultValues,
  tagged,
  type Read,
  type SetState,
} from './typen.js';

/* ---------------- scene memo ---------------- */

interface Remembered {
  name: string;
  text: string;
  scene: Scene;
}

/** The last scenes built, newest last. Two: the held file and the store's model. */
const MEMO: Remembered[] = [];

/** The scene of an IFC text, built once per (name, text). Throws on an unreadable file. */
export function sceneFrom(name: string, text: string): Scene {
  const there = MEMO.find((m) => m.name === name && m.text === text);
  if (there) return there.scene;
  const scene = sceneFromIfc(text);
  MEMO.push({ name, text, scene });
  if (MEMO.length > 2) MEMO.shift();
  return scene;
}

function textFrom(file: ModuleFile): string {
  if (typeof file.inhalt === 'string') return file.inhalt;
  return new TextDecoder('utf-8').decode(file.inhalt);
}

/** The IFC file the view shows: the block's held file, else the store's model. */
function sourceFor(
  s: Pick<StoreState, 'workflow' | 'blockFiles' | 'ifcSource'>,
  instanceId?: string,
): { name: string; text: string } | null {
  const id =
    instanceId ?? blockOf(s.workflow, 'ifc-ansicht')?.id ?? null;
  const kept = id ? (s.blockFiles[id] ?? []).at(-1) : undefined;
  if (kept) return { name: kept.name, text: textFrom(kept) };
  return s.ifcSource;
}

/* ---------------- payload ---------------- */

/** One highlight source and where its GlobalIds went. */
export interface IfcHighlightReport {
  /** „BIM-Prüfung: Modellqualität Grundprüfung", „Informationsauswertung: …". */
  source: string;
  globalIds: number;
  drawn: string[];
  notDrawable: Highlight['notDrawable'];
  unknown: string[];
}

export interface IfcViewPayload {
  kind: 'ifc-ansicht';
  /** The block instance, so a view finds the file again. */
  block: string;
  datei: string;
  schema: string;
  statistik: SceneStatistics;
  geschosse: StoreyLevel[];
  /** What the findings and lists on the block's wires point at. */
  hervorhebungen: IfcHighlightReport[];
}

/** GlobalIds a finding report names, once each. */
export function globalIdsFromFindings(report: BimFindings): string[] {
  const ids = new Set<string>();
  for (const e of report.bericht.ergebnisse) {
    if (e.element.globalId) ids.add(e.element.globalId);
    for (const w of e.weitere ?? []) if (w.globalId) ids.add(w.globalId);
  }
  return [...ids];
}

/** GlobalIds of a table that has a „GlobalId" column; `null` when it has none. */
export function globalIdsFromTable(table: SourceTable): string[] | null {
  const column = table.header.findIndex((h) => /^global\s*-?id$/i.test(h.trim()));
  if (column < 0) return null;
  return [...new Set(table.rows.map((r) => (r[column] ?? '').trim()).filter((g) => g !== ''))];
}

function report(scene: Scene, source: string, ids: readonly string[]): IfcHighlightReport {
  const h = highlight(scene, ids);
  return {
    source,
    globalIds: new Set(ids).size,
    drawn: h.drawn,
    notDrawable: h.notDrawable,
    unknown: h.unknown,
  };
}

/* ---------------- runners ---------------- */

export function ifcViewRunners(context: ModuleContext): Runners {
  return {
    'ifc-ansicht': ({ instance, inputs }) => {
      const kept = (context.fileList?.(instance.id) ?? []).at(-1);
      const state = context.state?.();
      // A model on the file port first (0058), then the file the block holds, then the loaded one.
      const atWire = valuesOf<{ name: string; model: unknown; text?: string }>(inputs, 'model')
        .map((m) =>
          typeof m.model === 'string'
            ? { name: m.name, text: m.model }
            : m.text !== undefined
              ? { name: m.name, text: m.text }
              : null,
        )
        .find((m) => m !== null);
      const source =
        atWire ??
        (kept
          ? { name: kept.name, text: textFrom(kept) }
          : (state?.ifcSource ?? null));
      if (!source) throw new Error('Kein IFC-Modell im Baustein geladen.');
      let scene: Scene;
      try {
        scene = sceneFrom(source.name, source.text);
      } catch (error) {
        throw new Error(
          `„${source.name}“ ist nicht lesbar: ${error instanceof Error ? error.message : 'unbekannt'}`,
        );
      }
      const highlights: IfcHighlightReport[] = [];
      for (const b of tagged<BimFindings>(valuesOf(inputs, 'findings'), 'bim-pruefung')) {
        highlights.push(
          report(
            scene,
            `${b.block === 'modellvergleich' ? 'Modellvergleich' : 'BIM-Prüfung'}: ${b.bericht.regelsatz}`,
            globalIdsFromFindings(b),
          ),
        );
      }
      for (const l of tagged<Extract<ListPayload, { kind: 'table' }>>(
        valuesOf(inputs, 'list'),
        'table',
      )) {
        const ids = globalIdsFromTable(l.table);
        // A list without a GlobalId column points at nothing — said, not skipped.
        highlights.push(
          ids === null
            ? {
                source: `${l.note} (keine Spalte GlobalId)`,
                globalIds: 0,
                drawn: [],
                notDrawable: [],
                unknown: [],
              }
            : report(scene, l.note, ids),
        );
      }
      const payload: IfcViewPayload = {
        kind: 'ifc-ansicht',
        block: instance.id,
        datei: source.name,
        schema: scene.schema,
        statistik: sceneStatistics(scene),
        geschosse: scene.storeys,
        hervorhebungen: highlights,
      };
      // Not on a wire (the block has no output): reachable through `modulErgebnisse`.
      return { list: [payload] };
    },
  };
}

/* ---------------- results ---------------- */

export interface IfcViewResults {
  ifcAnsichten: IfcViewPayload[];
}

export const EMPTY_IFC_VIEW_RESULTS: IfcViewResults = { ifcAnsichten: [] };

export function ifcViewResultsOf(values: ResultValues): IfcViewResults {
  return { ifcAnsichten: tagged<IfcViewPayload>(values.list, 'ifc-ansicht') };
}

/* ---------------- store ---------------- */

/** What the planner picked in the view: classes (`IFCWALL`), storeys, unclear ones taken along. */
export interface IfcSelection {
  classes: string[];
  storeys: string[];
  includeUnclear: boolean;
}

export const EMPTY_IFC_SELECTION: IfcSelection = { classes: [], storeys: [], includeUnclear: false };

export interface IfcHighlight {
  globalIds: string[];
  /** Where they came from, for the view's line „hervorgehoben: …". */
  source: string;
}

export interface IfcViewState {
  /** The selection of the view (per Spur, in the Arbeitsstand). */
  ifcSelection: IfcSelection;
  /** What is lit up, and from which source. Session only. */
  ifcHighlight: IfcHighlight | null;

  ifcSelectionSet: (patch: Partial<IfcSelection>) => void;
  /** Light up GlobalIds; returns where each went (drawn / not drawable / unknown), null without a model. */
  ifcHighlightIds: (globalIds: readonly string[], source: string) => Highlight | null;
  /** The GlobalIds of the last run's BIM findings (all reports, or the one finding `schluessel`). */
  ifcHighlightFromFinding: (key?: string) => LvResult;
  /** The GlobalIds of the last run's Informationsauswertung lists (rows with a GlobalId column). */
  ifcHighlightFromIto: () => LvResult;
  ifcHighlightDelete: () => void;

  /** The scene the view draws (memoised by file), or null when no model is held. */
  ifcScene: (instanceId?: string) => { file: string; scene: Scene } | null;
  /** The selection as `selectInScene` judges it; null without a model. */
  ifcSelectionResult: () => SceneSelection | null;
  /** The highlight resolved against the scene; null without a model or highlight. */
  ifcHighlightResult: () => Highlight | null;
  /** Plan of a storey, restricted to the selection and with the highlight. */
  ifcGrundriss: (
    storey: string,
    options?: { cutHeight?: number; onlyStorey?: boolean },
  ) => PlanView | null;
  /** Axonometry (isometric by default), restricted to the selection and with the highlight. */
  ifcAxo: (options?: Pick<AxoOptions, 'yaw' | 'pitch' | 'cull'>) => AxoView | null;
}

function isEmpty(a: IfcSelection): boolean {
  return a.classes.length === 0 && a.storeys.length === 0 && !a.includeUnclear;
}

export function ifcViewActions(set: SetState, get: Read): IfcViewState {
  const sceneNow = (instanceId?: string) => {
    const q = sourceFor(get(), instanceId);
    if (!q) return null;
    try {
      return { file: q.name, scene: sceneFrom(q.name, q.text) };
    } catch {
      return null;
    }
  };
  const view = (scene: Scene) => {
    const a = get().ifcSelection;
    const visible = isEmpty(a)
      ? undefined
      : new Set(
          selectInScene(scene, {
            classes: a.classes,
            storeys: a.storeys,
            includeUnclear: a.includeUnclear,
          }).keys,
        );
    const h = get().ifcHighlight;
    const lit = h ? highlight(scene, h.globalIds).keys : undefined;
    return { visible, highlight: lit };
  };
  const lastRun = () => {
    const r = get().runReport;
    if (!r) return { list: [] as unknown[], findings: [] as unknown[] };
    return {
      list: r.ran.flatMap((id) => valuesOf<unknown>(r.outputs.get(id), 'list')),
      findings: r.ran.flatMap((id) => valuesOf<unknown>(r.outputs.get(id), 'findings')),
    };
  };
  const lightUp = (ids: string[], source: string): LvResult => {
    if (ids.length === 0) return { ok: false, grund: `${source}: keine GlobalId genannt.` };
    const h = get().ifcHighlightIds(ids, source);
    if (!h) return { ok: false, grund: 'Kein IFC-Modell in der IFC-Ansicht.' };
    return {
      ok: true,
      keys: [],
      text: `${source}: ${h.drawn.length} gezeichnet, ${h.notDrawable.length} nicht exakt darstellbar, ${h.unknown.length} nicht im Modell`,
      meldungen: [
        ...h.notDrawable.map((n) => `${n.globalId} (${n.classLabel}): ${n.reason}`),
        ...h.unknown.map((g) => `${g}: nicht in diesem Modell`),
      ],
    };
  };

  return {
    ifcSelection: EMPTY_IFC_SELECTION,
    ifcHighlight: null,

    ifcSelectionSet: (patch) =>
      set({ ifcSelection: { ...get().ifcSelection, ...patch }, dirty: true, saved: false }),

    ifcHighlightIds: (globalIds, source) => {
      const s = sceneNow();
      set({ ifcHighlight: { globalIds: [...new Set(globalIds)], source } });
      return s ? highlight(s.scene, globalIds) : null;
    },

    ifcHighlightFromFinding: (key) => {
      const reports = tagged<BimFindings>(lastRun().findings, 'bim-pruefung');
      if (reports.length === 0) {
        return { ok: false, grund: 'Keine BIM-Prüfung gelaufen — den Baustein davor schalten.' };
      }
      if (key !== undefined) {
        const e = reports
          .flatMap((b) => b.bericht.ergebnisse)
          .find((x) => x.schluessel === key);
        if (!e) return { ok: false, grund: `Befund „${key}“ ist nicht im letzten Lauf.` };
        return lightUp(
          [e.element.globalId, ...(e.weitere ?? []).map((w) => w.globalId)].filter(Boolean),
          `Befund ${e.regelTitel}: ${e.element.klasse} ${e.element.name}`.trim(),
        );
      }
      return lightUp(
        [...new Set(reports.flatMap(globalIdsFromFindings))],
        `BIM-Prüfung: ${reports.map((b) => b.bericht.regelsatz).join(', ')}`,
      );
    },

    ifcHighlightFromIto: () => {
      const r = get().runReport;
      const ito = r
        ? r.ran
            .filter(
              (id) =>
                blockWithId(get().workflow, id.split('/').at(-1) ?? id)?.block.definition ===
                'informationsauswertung',
            )
            .flatMap((id) =>
              tagged<Extract<ListPayload, { kind: 'table' }>>(
                valuesOf(r.outputs.get(id), 'list'),
                'table',
              ),
            )
        : [];
      if (ito.length === 0) {
        return { ok: false, grund: 'Keine Informationsauswertung gelaufen.' };
      }
      const ids = ito.map((l) => globalIdsFromTable(l.table));
      if (ids.every((x) => x === null)) {
        return { ok: false, grund: 'Die Auswertung hat keine Spalte „GlobalId“ — im ITO wählen.' };
      }
      return lightUp(
        [...new Set(ids.flatMap((x) => x ?? []))],
        `Informationsauswertung: ${ito.map((l) => l.note).join(', ')}`,
      );
    },

    ifcHighlightDelete: () => set({ ifcHighlight: null }),

    ifcScene: (instanceId) => sceneNow(instanceId),

    ifcSelectionResult: () => {
      const s = sceneNow();
      if (!s) return null;
      const a = get().ifcSelection;
      return selectInScene(s.scene, {
        classes: a.classes,
        storeys: a.storeys,
        includeUnclear: a.includeUnclear,
      });
    },

    ifcHighlightResult: () => {
      const s = sceneNow();
      const h = get().ifcHighlight;
      return s && h ? highlight(s.scene, h.globalIds) : null;
    },

    ifcGrundriss: (storey, options = {}) => {
      const s = sceneNow();
      if (!s) return null;
      const { visible, highlight: lit } = view(s.scene);
      return planView(s.scene, storey, {
        ...options,
        ...(visible ? { visible } : {}),
        ...(lit ? { highlight: lit } : {}),
      });
    },

    ifcAxo: (options = {}) => {
      const s = sceneNow();
      if (!s) return null;
      const { visible, highlight: lit } = view(s.scene);
      return axoView(s.scene, {
        yaw: options.yaw ?? ISOMETRIC.yaw,
        pitch: options.pitch ?? ISOMETRIC.pitch,
        ...(options.cull !== undefined ? { cull: options.cull } : {}),
        ...(visible ? { visible } : {}),
        ...(lit ? { highlight: lit } : {}),
      });
    },
  };
}

/* ---------------- Arbeitsstand ---------------- */

/** The selection, when the planner made one; the highlight is not kept (it is the last run's). */
export function ifcViewSave(s: StoreState): unknown {
  return isEmpty(s.ifcSelection) ? undefined : { auswahl: s.ifcSelection };
}

export function ifcViewLoad(saved: unknown): Partial<StoreState> {
  const a = (saved as { auswahl?: Partial<IfcSelection> } | undefined)?.auswahl;
  return {
    ifcSelection: a
      ? {
          classes: Array.isArray(a.classes) ? a.classes.filter((c) => typeof c === 'string') : [],
          storeys: Array.isArray(a.storeys) ? a.storeys.filter((c) => typeof c === 'string') : [],
          includeUnclear: a.includeUnclear === true,
        }
      : EMPTY_IFC_SELECTION,
    ifcHighlight: null,
  };
}

/* ---------------- demo ---------------- */

/**
 * Kranhafen, Grundlagen: the model of 05.10. in the IFC-Ansicht, and a
 * BIM-Prüfung (shipped example „Modellqualität Grundprüfung") wired into it,
 * so its findings light up in the view. The BIM-Prüfung reads the store's
 * model (`readIfc`, the path every model takes), the view holds the file.
 */
export async function exampleKranhafenIfc(h: ExampleHelp): Promise<void> {
  const { useStore } = await import('../store.js');
  const {
    blockEnsure,
    inBlock,
    textFrom: quellText,
  } = await import('../examples-sources');
  const st = () => useStore.getState();
  const model = h.file(/^01_.*\.ifc$/i, 'IFC-Modell Stand 05.10. (IFC-Ansicht)');
  if (!model) return;
  const track = h.open('grundlagen', null);
  if (!track) {
    h.hint('IFC-Ansicht: kein Grundlagen-Workflow im Projekt.');
    return;
  }
  const view = await inBlock('ifc-ansicht', model);
  await st().readIfc(quellText(model), model.name);
  const check = blockEnsure('bim-pruefung');
  st().setBlockConfig(check, { beispiel: 'Modellqualität Grundprüfung' });
  // `blockEinfuegen` wires the BIM-Prüfung into the view (kette.ts NUR_VON).
  await st().generateLv();
  const run = st().moduleResults.ifcAnsichten.find((p) => p.block === view);
  if (!run) {
    const reason = st().runReport?.skipped.find((x) => x.id === view)?.reason;
    h.hint(`IFC-Ansicht: ${model.name} nicht dargestellt (${reason ?? 'ohne Grund'}).`);
    h.finish(track);
    return;
  }
  const r = st().ifcHighlightFromFinding();
  h.hint(
    `IFC-Ansicht: ${run.datei} — ${run.statistik.sentence}${r.ok ? ` · ${r.text}` : ` · ${r.grund}`}.`,
  );
  h.finish(track);
}
