/**
 * Round 3 (decision 0040): Spur 03 Vorlagen — Vorlagenbibliothek and LV-Morph
 * (`@lv-studio/vorlagen`, decision 0033). The STLB-Bau block was struck on 29 Oct 2026
 * (STLB-Bau and DBD are a far-future roadmap item); its reader stays in the package.
 * Contract: see ./typen.ts.
 *
 * - **The library belongs to the own settings, not to the project.** It is kept in
 *   the app's own storage key (`lv-studio:vorlagenbibliothek`) — in memory
 *   where there is no `localStorage` (Node, a locked-down browser) — and is
 *   exported and read as `lvstudio-bibliothek/1`. A project records only what
 *   was taken (log line, formula „aus Bibliothek …"), never the library.
 * - **LV-Morph**: the plan is block config, the run is the preview, applying
 *   is the planner's action — one log line, one undo step.
 */
import {
  appendLog,
  type GenerationResult,
  type Lv,
  rememberStep,
  historyStep,
  type Target,
} from '@lv-studio/core';
import { type Position, parseOz, type Title } from '@lv-studio/lv-model';
import type { ProposalResult } from '@lv-studio/module-api';
import { neutralise } from '@lv-studio/produkte';
import {
  currentEntries,
  insertFromLibrary as ausBibliothek,
  type Library,
  libraryAsXlsx,
  readLibrary,
  writeLibrary,
  type Entry,
  entryWithId,
  removeEntry,
  importGaebLibrary,
  importTableLibrary,
  emptyLibrary,
  type MorphPlan,
  type MorphPreview,
  preview as morphVorschau,
  type ProductCheckResult,
  positionsOf,
  type LibrarySearch,
  searchTerms,
  type LibraryHit,
  applyMorph,
  assignmentAsCsv,
  assignmentAsJson,
  assignmentAsXlsx,
} from '@lv-studio/vorlagen';
import { csvToTable, excelToTable } from '@lv-studio/wandler';
import { blockOf, blockWithId, type Runners, valuesOf } from '@lv-studio/workflow';
import { blockInsert } from '../kette.js';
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

/* ---------------- the own library (own settings), outside the project ---------------- */

/** The app's own storage key for the own library (own settings, not part of any project). */
export const LIBRARY_KEY = 'lv-studio:vorlagenbibliothek';

/** Where there is no `localStorage` the library lives for the session only. */
let inTheStorage: string | null = null;

function storage(): Storage | null {
  try {
    const s = (globalThis as { localStorage?: Storage }).localStorage;
    return s ?? null;
  } catch {
    return null;
  }
}

/** The stored library; an unreadable or newer one is not overwritten silently — it starts empty and says so. */
export function libraryFromStorage(): { bibliothek: Library; meldung: string | null } {
  let text: string | null = inTheStorage;
  try {
    const s = storage();
    if (s) text = s.getItem(LIBRARY_KEY) ?? inTheStorage;
  } catch {
    /* storage blocked: the session copy */
  }
  if (!text) return { bibliothek: emptyLibrary(), meldung: null };
  const r = readLibrary(text);
  return r.ok
    ? { bibliothek: r.bibliothek, meldung: null }
    : {
        bibliothek: emptyLibrary(),
        meldung: `Gespeicherte Vorlagenbibliothek nicht lesbar: ${r.fehler}`,
      };
}

function librarySave(library: Library): void {
  const text = writeLibrary(library, new Date().toISOString());
  inTheStorage = text;
  try {
    storage()?.setItem(LIBRARY_KEY, text);
  } catch {
    /* storage full or blocked: the session copy stays, the export still works */
  }
}

/** Product names in a library text, by the Produkte Spur's finder (flagged, never stripped). */
const checkProducts: ProductCheckResult = (text) => ({
  namen: neutralise(text).namen.map((n) => n.name),
});

/* ---------------- payloads ---------------- */

/** The positions port of the Vorlagenbibliothek: chosen entries as proposals (quantity missing). */
export type LibraryResult = ProposalResult & {
  kind: 'bibliothek';
  /** The entry ids taken, with their Fassung. */
  entries: string[];
};

/** A text block (or a Hinweistext position) of a chosen entry, on the `text` port. */
export interface TemplateTextPayload {
  kind: 'vorlage-text';
  eintrag: string;
  titel: string;
  text: string;
}

/**
 * LV-Morph on the `lv` wire (a filter since 0058 Nr. 3): `titles` and `positions` are the LV as the
 * plan would make it, empty while the plan is blocked. Tagged, so the run never makes it the
 * project's LV — that is „Übernehmen“ (`morphAnwenden`).
 */
export interface MorphPayload {
  kind: 'lv-morph';
  titles: Title[];
  positions: Position[];
  block: string;
  plan: MorphPlan;
  vorschau: MorphPreview;
  /** The plan's findings; blocking ones stop „Übernehmen". */
  findings: MorphPreview['planung']['befunde'];
}

/* ---------------- state ---------------- */

export interface TemplatesState {
  /** The own library (own settings, own storage key; never in the project). */
  library: Library;
  /** What reading the stored library said, or null. */
  libraryMessage: string | null;

  /** A GAEB X83/X82 into the library: one entry for the LV, or one per position. */
  libraryImportGaeb: (
    file: BlockFile,
    options?: { singlePositions?: boolean; trade?: string; title?: string; tags?: string[] },
  ) => LvResult;
  /** An xlsx/csv into the library: text blocks (Titel, Text) or LV rows. */
  libraryImportTable: (
    file: BlockFile,
    options: { content: 'textbaustein' | 'lv' | 'position'; trade?: string; tags?: string[] },
  ) => Promise<LvResult>;
  /** Remove one entry (a deliberate call; other Fassungen stay). */
  libraryRemove: (id: string) => LvResult;
  /** The library as a `lvstudio-bibliothek/1` file. */
  libraryFile: () => { name: string; text: string };
  /** The XLSX overview (sheets „Übersicht", „Positionen"). */
  libraryXlsx: () => { name: string; bytes: Uint8Array };
  /** Read a library file; it replaces the own library (an invalid one is refused whole). */
  libraryRead: (text: string) => LvResult;
  librarySearch: (query: string, filter?: Omit<LibrarySearch, 'text'>) => LibraryHit[];
  /**
   * Insert an entry (or some of its positions, `ozs`) into the LV through
   * core's insert path: hand positions, quantity missing, price empty, log
   * line, one undo step. `ziel` defaults to the end of the last title.
   */
  fromLibraryInsert: (
    entryId: string,
    options?: { target?: Target; ozs?: string[] },
  ) => LvResult;

  /** Put a morph plan into an LV-Morph block (added and wired when no instance is given). */
  morphPlanSet: (instanceId: string | null, plan: MorphPlan) => string;
  /** Apply the block's plan to the LV as it is now: one log line, one undo step. */
  morphApply: (instanceId?: string) => LvResult;
  /** The OZ map old → new of the last preview, as a file with its marker. */
  morphAssignmentFile: (
    format: 'csv' | 'xlsx' | 'json',
    instanceId?: string,
  ) => { name: string; content: string | Uint8Array } | null;
}

function now(): string {
  return new Date().toISOString();
}

const withoutProject: LvResult = { ok: false, grund: 'Kein Projekt geöffnet.' };

function textOf(d: BlockFile): string {
  return typeof d.inhalt === 'string' ? d.inhalt : new TextDecoder('utf-8').decode(d.inhalt);
}

function bytesOf(d: BlockFile): Uint8Array {
  return typeof d.inhalt === 'string' ? new TextEncoder().encode(d.inhalt) : d.inhalt;
}

function morphPlanFrom(config: Record<string, unknown>): MorphPlan | null {
  const p = config.plan as MorphPlan | undefined;
  return p && typeof p.quellMaske === 'string' && Array.isArray(p.titel) ? p : null;
}

export function templatesActions(set: SetState, get: Read): TemplatesState {
  const saved = libraryFromStorage();

  function librarySet(library: Library): void {
    librarySave(library);
    set({ library: library, libraryMessage: null });
  }

  function run(instanceId?: string): MorphPayload | undefined {
    const all = get().moduleResults.morphVorschauen ?? [];
    return instanceId ? all.find((m) => m.block === instanceId) : all.at(-1);
  }

  return {
    library: saved.bibliothek,
    libraryMessage: saved.meldung,

    libraryImportGaeb: (file, options = {}) => {
      try {
        const r = importGaebLibrary(get().library, textOf(file), file.name, {
          gewerk: options.trade ?? get().trackContext?.trade ?? '',
          datum: now().slice(0, 10),
          als: options.singlePositions ? 'position' : 'lv',
          pruefeProdukte: checkProducts,
          ...(options.title ? { titel: options.title } : {}),
          ...(options.tags ? { tags: options.tags } : {}),
        });
        librarySet(r.bibliothek);
        return {
          ok: true,
          keys: r.neu.map((e) => e.id),
          text: `${file.name}: ${r.neu.length} Eintrag/Einträge in die Bibliothek`,
          meldungen: r.meldungen,
        };
      } catch (error) {
        return {
          ok: false,
          grund: `${file.name}: ${error instanceof Error ? error.message : 'unlesbar'}`,
        };
      }
    },

    libraryImportTable: async (file, options) => {
      const bytes = bytesOf(file);
      const read = /\.csv$/i.test(file.name)
        ? csvToTable(bytes, file.name, { zahlenErkennen: false })
        : await excelToTable(bytes, { zahlenErkennen: false });
      if (!read.ok) return { ok: false, grund: read.fehler };
      const r = importTableLibrary(get().library, read.ergebnis, {
        datei: file.name,
        inhalt: options.content,
        gewerk: options.trade ?? get().trackContext?.trade ?? '',
        datum: now().slice(0, 10),
        pruefeProdukte: checkProducts,
        ...(options.tags ? { tags: options.tags } : {}),
      });
      librarySet(r.bibliothek);
      return {
        ok: true,
        keys: r.neu.map((e) => e.id),
        text: `${file.name}: ${r.neu.length} Eintrag/Einträge in die Bibliothek`,
        meldungen: r.meldungen,
      };
    },

    libraryRemove: (id) => {
      const library = get().library;
      if (!entryWithId(library, id)) return { ok: false, grund: `${id} ist nicht in der Bibliothek.` };
      librarySet(removeEntry(library, id));
      return { ok: true, keys: [id], text: `${id} aus der Bibliothek entfernt` };
    },

    libraryFile: () => ({
      name: 'Vorlagenbibliothek.lvstudio-bibliothek.json',
      text: writeLibrary(get().library, now()),
    }),

    libraryXlsx: () => ({
      name: 'Vorlagenbibliothek.xlsx',
      bytes: libraryAsXlsx(get().library),
    }),

    libraryRead: (text) => {
      const r = readLibrary(text);
      if (!r.ok) return { ok: false, grund: [r.fehler, ...r.gruende].join(' ') };
      librarySet(r.bibliothek);
      return {
        ok: true,
        keys: r.bibliothek.eintraege.map((e) => e.id),
        text: `Bibliothek gelesen: ${r.bibliothek.eintraege.length} Einträge`,
      };
    },

    librarySearch: (query, filter = {}) => searchTerms(get().library, { ...filter, text: query }),

    fromLibraryInsert: (entryId, options = {}) => {
      const project = get().project;
      if (!project) return withoutProject;
      const before: Lv = { titles: project.titles, positions: project.positions };
      const title = options.target?.title ?? project.titles.at(-1)?.key;
      if (!title) return { ok: false, grund: 'Das LV hat noch keinen Titel — erst einen anlegen.' };
      const r = ausBibliothek(
        before,
        get().library,
        entryId,
        options.target ?? { title: title },
        {
          mask: get().lvOptions.mask,
          autoNumbering: get().lvOptions.autoNumber,
          ...(options.ozs ? { ozs: options.ozs } : {}),
        },
      );
      if (!r.ok) return r;
      const at = now();
      let log = appendLog(project.log, 'edit', r.text, at);
      for (const w of r.warnungen) log = appendLog(log, 'edit', w, at);
      set({
        project: {
          ...project,
          titles: r.lv.titles,
          positions: r.lv.positions,
          log,
          history: rememberStep(
            project.history,
            historyStep(before, r.lv, 'Aus Bibliothek einfügen', at),
          ),
        },
        dirty: true,
        saved: false,
      });
      return { ok: true, keys: r.keys, text: r.text, meldungen: r.warnungen };
    },

    morphPlanSet: (instanceId, plan) => {
      let id = instanceId;
      if (!id) {
        const r = blockInsert(get().workflow, 'lv-morph');
        if (r.workflow !== get().workflow) set({ workflow: r.workflow });
        id = r.instanceId;
      }
      get().setBlockConfig(id, { plan });
      return id;
    },

    morphApply: (instanceId) => {
      const project = get().project;
      if (!project) return withoutProject;
      const b = instanceId
        ? blockWithId(get().workflow, instanceId)?.block
        : blockOf(get().workflow, 'lv-morph');
      if (!b) return { ok: false, grund: 'Kein LV-Morph-Baustein im Workflow.' };
      const plan = morphPlanFrom(b.config);
      if (!plan) return { ok: false, grund: 'Kein Umbauplan im Baustein.' };
      const at = now();
      // Against the LV as it is now — it may have changed since the preview.
      const r = applyMorph({ titles: project.titles, positions: project.positions }, plan, at);
      if (!r.ok) return { ok: false, grund: r.grund };
      set({
        project: {
          ...project,
          titles: r.lv.titles,
          positions: r.lv.positions,
          log: appendLog(project.log, 'edit', r.text, at),
          history: rememberStep(project.history, r.schritt),
        },
        dirty: true,
        saved: false,
      });
      return { ok: true, keys: r.keys, text: r.text };
    },

    morphAssignmentFile: (format, instanceId) => {
      const m = run(instanceId);
      const assignment = m?.vorschau.planung.zuordnung;
      if (!assignment || assignment.length === 0) return null;
      if (format === 'csv') return { name: 'OZ-Zuordnung.csv', content: assignmentAsCsv(assignment) };
      if (format === 'json')
        return { name: 'OZ-Zuordnung.json', content: assignmentAsJson(assignment) };
      return { name: 'OZ-Zuordnung.xlsx', content: assignmentAsXlsx(assignment) };
    },
  };
}

/* ---------------- runners ---------------- */

/** The LV on the wire, else the project's own. */
function lvFrom(
  inputs: Parameters<Runners[string]>[0]['inputs'],
  context: ModuleContext,
): { titles: Title[]; positions: Position[] } {
  const lv = valuesOf<GenerationResult>(inputs, 'lv');
  if (lv.length > 0) {
    return { titles: lv.flatMap((e) => e.titles), positions: lv.flatMap((e) => e.positions) };
  }
  return { titles: [...(context.existingTitles ?? [])], positions: [...context.existing] };
}

function libraryProposals(entries: readonly Entry[]): {
  result: LibraryResult;
  texte: TemplateTextPayload[];
} {
  const titles = new Map<string, string>();
  const proposals: ProposalResult['proposals'][number][] = [];
  const warnings: ProposalResult['warnings'][number][] = [];
  const texts: TemplateTextPayload[] = [];
  const awarded = new Set<string>();
  for (const e of entries) {
    if (e.inhalt.art === 'textbaustein') {
      texts.push({ kind: 'vorlage-text', eintrag: e.id, titel: e.titel, text: e.inhalt.text });
      continue;
    }
    for (const p of positionsOf(e)) {
      if (p.art === 'text') {
        texts.push({
          kind: 'vorlage-text',
          eintrag: e.id,
          titel: `${e.titel} ${p.oz}`.trim(),
          text: [p.kurztext, p.langtext].filter(Boolean).join('\n'),
        });
        continue;
      }
      if (p.art !== 'normal') {
        warnings.push({
          kind: 'vorlage-positionsart',
          text: `${p.oz} ${p.kurztext}: Positionsart „${p.art}“ reist im Vorschlag nicht mit`,
          hint: 'Einzeln mit „Aus Bibliothek einfügen“ übernehmen, dann bleibt die Positionsart.',
        });
      }
      for (const h of e.produktHinweise.filter((x) => x.stelle === p.oz)) {
        warnings.push({
          kind: 'vorlage-produkt',
          text: `${p.oz} ${p.kurztext}: ${h.art === 'pruefung' ? 'Produktname' : 'Verdacht auf Produktnamen'} ${h.namen.join(', ')}`,
          hint: 'Nicht entfernt — neutralisieren oder bewusst ausschreiben.',
        });
      }
      const parts = parseOz(p.oz);
      const titleKey = p.titel || parts?.title || '01';
      titles.set(titleKey, p.titelName || titles.get(titleKey) || titleKey);
      let key = `bibliothek:${e.stamm}:${p.oz || p.kurztext}`;
      for (let i = 2; awarded.has(key); i += 1) key = `bibliothek:${e.stamm}:${p.oz}#${i}`;
      awarded.add(key);
      proposals.push({
        key,
        titleKey,
        titleName: p.titelName || titleKey,
        positionNumber: parts?.position ?? String((proposals.length + 1) * 10).padStart(4, '0'),
        unit: p.einheit,
        shortText: p.kurztext,
        longText: p.langtext,
        quantity: 0,
        mengeFehlt: true,
        unitPrice: null,
        contributions: [],
        skipped: ['Menge offen — aus der Vorlagenbibliothek, nicht gesetzt (keine 0)'],
        formula: `aus Bibliothek ${e.titel}${p.oz ? ` ${p.oz}` : ''}, Fassung ${e.fassung}`,
      });
    }
  }
  return {
    result: {
      kind: 'bibliothek',
      entries: entries.map((e) => e.id),
      titles: [...titles].map(([key, name]) => ({ key, name })),
      proposals,
      warnings,
    },
    texte: texts,
  };
}

export function templatesRunners(context: ModuleContext): Runners {
  return {
    /**
     * The chosen entries (config `eintraege`, entry ids) as proposals with a
     * missing quantity and no price; text blocks on `text`. Reads the own
     * library from the store (`kontext.zustand`).
     */
    vorlagenbibliothek: ({ instance }) => {
      const ids = Array.isArray(instance.config.eintraege)
        ? (instance.config.eintraege as unknown[]).filter((x): x is string => typeof x === 'string')
        : [];
      if (ids.length === 0) throw new Error('Keine Vorlage gewählt (Einträge der Bibliothek).');
      const library = context.state?.().library;
      if (!library) throw new Error('Keine Vorlagenbibliothek erreichbar.');
      const entries: Entry[] = [];
      for (const id of ids) {
        const e = entryWithId(library, id);
        if (!e) throw new Error(`„${id}“ ist nicht (mehr) in der Bibliothek.`);
        entries.push(e);
      }
      const { result, texte: texts } = libraryProposals(entries);
      return {
        ...(result.proposals.length > 0 ? { positions: [result] } : {}),
        ...(texts.length > 0 ? { text: texts } : {}),
      };
    },

    /** The preview of the block's plan against the LV on the wire. Applying is `morphAnwenden`. */
    'lv-morph': ({ instance, inputs }) => {
      const plan = morphPlanFrom(instance.config);
      if (!plan) throw new Error('Kein Umbauplan im Baustein (Masken, Titelregeln, Nummerierung).');
      const lv = lvFrom(inputs, context);
      if (lv.positions.length === 0) throw new Error('Kein LV angekommen.');
      const v = morphVorschau(lv, plan, context.lvName ?? 'LV');
      const payload: MorphPayload = {
        kind: 'lv-morph',
        titles: v.planung.ziel?.titles ?? [],
        positions: v.planung.ziel?.positions ?? [],
        block: instance.id,
        plan,
        vorschau: v,
        findings: v.planung.befunde,
      };
      return { lv: [payload] };
    },
  };
}

/* ---------------- results ---------------- */

export interface TemplatesResults {
  /** Library entries proposed into the LV (Vorlagenbibliothek block). */
  bibliotheksVorschlaege: LibraryResult[];
  /** Text blocks of chosen library entries. */
  vorlagenTexte: TemplateTextPayload[];
  /** LV-Morph previews of the run. */
  morphVorschauen: MorphPayload[];
}

export const EMPTY_TEMPLATES_RESULTS: TemplatesResults = {
  bibliotheksVorschlaege: [],
  vorlagenTexte: [],
  morphVorschauen: [],
};

export function templatesResultsOf(values: ResultValues): TemplatesResults {
  return {
    bibliotheksVorschlaege: tagged<LibraryResult>(values.positions, 'bibliothek'),
    vorlagenTexte: tagged<TemplateTextPayload>(values.text, 'vorlage-text'),
    morphVorschauen: tagged<MorphPayload>(values.lv, 'lv-morph'),
  };
}

/* ---------------- Arbeitsstand (per Spur) ---------------- */

/** Nothing is per Spur any more: the library is in the own settings, the morph plan is block config. */
export function templatesSave(_s: StoreState): unknown {
  return undefined;
}

export function templatesLoad(_saved: unknown): Partial<StoreState> {
  return {};
}

/* ---------------- demo ---------------- */

/**
 * The Gliederung taken from the Fremd-LV (titles 01 Ateliers, 02 Werkstatt)
 * merged into one title „Bodenbelagsarbeiten" and renumbered in steps of 10.
 */
export const GLASHUETTE_MORPH_PLAN: MorphPlan = {
  quellMaske: '1.01.0010',
  zielMaske: '1.01.0010',
  titel: [
    { von: '01', nach: '01', name: 'Bodenbelagsarbeiten' },
    { von: '02', nach: '01' },
  ],
  nummerierung: { art: 'schritt' },
};

/**
 * Glashütte: the Büro-LV into the own library (the same file twice is
 * „nichts Neues", so the demo needs no reset of a real own library),
 * and an LV-Morph preview of the Bodenbelag Vorlagen Spur (the Fremd-LV's
 * Gliederung) — previewed, not applied.
 */
export async function exampleGlashuetteTemplates(h: ExampleHelp): Promise<void> {
  const { useStore } = await import('../store.js');
  const st = () => useStore.getState();
  const office = h.file(/Buero-Standard-LV_Maler.*\.x8[123]$/i, 'Büro-Standard-LV Maler');
  if (office) {
    const r = st().libraryImportGaeb(
      { name: office.name, inhalt: office.bytes },
      { trade: 'Maler', tags: ['Büro-Standard'] },
    );
    const entries = currentEntries(st().library);
    const from = entries.filter((e) => e.quelle.datei === office.name);
    h.hint(
      r.ok
        ? `Vorlagenbibliothek (eigene, nicht im Projekt): ${office.name} — ${from.length} Eintrag, ${from.reduce((n, e) => n + positionsOf(e).length, 0)} Positionen ohne Menge und Preis${r.meldungen?.length ? ` · ${r.meldungen[0]}` : ''}.`
        : `Vorlagenbibliothek: ${r.grund}`,
    );
  }
  const track = h.open('vorlagen', 'Bodenbelag');
  if (!track) return;
  const id = st().morphPlanSet(null, GLASHUETTE_MORPH_PLAN);
  await st().generateLv();
  const m = (st().moduleResults.morphVorschauen ?? []).find((x) => x.block === id);
  if (m) {
    const blocked = m.findings.filter((b) => b.blockiert).length;
    h.hint(
      `LV-Morph Bodenbelag (Vorschau, nicht übernommen): Titel 01 + 02 → 01 „Bodenbelagsarbeiten“, ${m.vorschau.ozGeaendert} OZ würden sich ändern, ${m.findings.length} Befund(e)${blocked > 0 ? `, ${blocked} blockierend` : ''}.`,
    );
  } else {
    const reason = st().runReport?.skipped.find((x) => x.id === id)?.reason;
    h.notLoaded('Bodenbelag', `LV-Morph-Vorschau lief nicht${reason ? `: ${reason}` : ''}.`);
  }
  h.finish(track);
}
