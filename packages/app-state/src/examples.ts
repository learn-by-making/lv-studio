/**
 * The demo projects, built the way a planner builds them: a stack from a
 * Projektvorlage with the Gewerke the project really has, then each Gewerk's
 * Spur filled from its files through the engine's import actions and the one
 * execution path (`generateLv`). Nothing here writes a generated position or
 * sets a step state by hand; the Fahrplan of a filled Spur is derived from the
 * engine (`schritteAusStore`), and a Gewerk whose files are not in the demo
 * keeps an empty Spur that the Bericht names, with the reason.
 *
 * Shared by both apps. The files come in as a map
 * `ordner/datei` → bytes; an app bundles them with
 * `packages/app-state/scripts/beispiele-bundle.mjs` and decodes the bundle with
 * `beispielDateienAusBase64`. A string value is taken as the file's text.
 */
import {
  disconnectInflow,
  isOldLvKind,
  lvTrackFor,
  type TradeInput,
  withLog,
  type PhaseKey,
  type ProjectTemplateKey,
} from '@lv-studio/stapel';
import type { Service } from '@lv-studio/leistungsfaecher';
import { readConstructionSchedule, newSchedule } from '@lv-studio/termine';
import {
  allBlocks,
  blockOf,
  changeWorkflowAtPath,
  kindNodeOf,
  mainLvBlock,
  removeBlock,
  type WorkflowKind,
} from '@lv-studio/workflow';
import {
  type ExampleSource,
  asFile,
  blockEnsure,
  fixturesLoad,
  gaebLoad,
  inBlock,
  listEnsure,
  listLoad,
  modelRoomsLoad,
  modelDoorsLoad,
  positionsNow,
  sourcesClear,
  roomListLoad,
  textFrom,
  doorListLoad,
  rowsFrom,
} from './examples-sources.js';
import { inOfBlock } from './ablage.js';
import { exampleLindenhof, LINDENHOF_PROJECT_INFO } from './example-lindenhof.js';
import { base64ToBytes } from './kette.js';
import {
  type ExampleHelp,
  exampleGlashuetteMatrix,
  exampleGlashuetteTemplates,
  exampleKranhafenIfc,
  exampleKranhafenPlans,
  exampleKranhafenPost,
  exampleNordtorQuality,
  exampleWeidengrundDates,
} from './areas/index.js';
import { exampleKranhafenAva, exampleNordtorAva } from './ava/ava-exchange.js';
import { nordtorPositionKinds } from './position-kinds-example.js';
import { priceDatabasePause } from './own-settings/price-database.js';
import { projectFrom, stepsFromStore, useStack } from './stack-store.js';
import { useStore } from './store.js';

export type ExampleId =
  | 'lerchenbuehl'
  | 'lindenhof'
  | 'sonnenhof'
  | 'kranhafen'
  | 'weidengrund'
  | 'glashuette'
  | 'nordtor';

export interface ExampleProject {
  id: ExampleId;
  name: string;
  template: ProjectTemplateKey;
  /** The folder in `beispiele/` (Sonnenhof: `sonnenhof`, a bundler folder). */
  folder: string;
  /** One line: what the demo shows. */
  shows: string;
  /**
   * `false`: not offered on the start page while the Beta's cut is on (`betaCutOn`:
   * the Beta offers only Bürohaus Lindenhof). `?beispiel=…` and `loadExample` still reach it.
   */
  beta?: false;
}

export const EXAMPLE_PROJECTS: readonly ExampleProject[] = [
  {
    // KA3: the example behind „Beispiel laden“. Every file comes in at IN and lies in the Ablage.
    id: 'lerchenbuehl',
    name: 'Kita Lerchenbühl',
    template: '2d',
    folder: 'kita-lerchenbuehl',
    shows:
      'Ein LV Bodenbelag aus einem Workflow: Raumliste, Türliste und Grundriss an IN geladen, über „Liste“, „Flächengewerke“ und „Listen → LV“ zum LV und „LV ausgeben“; das gedruckte LV liegt in der Ablage',
  },
  {
    id: 'lindenhof',
    name: 'Bürohaus Lindenhof',
    template: '2d',
    folder: 'lindenhof',
    beta: false,
    shows:
      'Ein LV Bodenbelag aus Workflows: Positionen aus dem Referenz-LV, Mengen aus Raum- und Türliste zugeordnet, zwei LV-Teile mit Preisen aus der Preisliste, Lücken gefüllt oder gemeldet',
  },
  {
    id: 'sonnenhof',
    name: 'Kita Sonnenhof',
    template: '2d',
    folder: 'sonnenhof',
    beta: false,
    shows: 'Raumliste, Türliste und Einbauten aus echten Dateien; Türen als eigenes Gewerk',
  },
  {
    id: 'kranhafen',
    name: 'Kulturspeicher Kranhafen',
    template: 'bim',
    folder: 'kulturspeicher-kranhafen',
    beta: false,
    shows: 'Räume und Türen aus dem IFC-Modell (Stand 05.10.), Kostenberechnung und Kostenabgleich',
  },
  {
    id: 'weidengrund',
    name: 'Grundschule Am Weidengrund',
    template: '2d',
    folder: 'grundschule-weidengrund',
    beta: false,
    shows:
      '15 Lose aus der Kostenberechnung, Raum- und Türliste, Leistungsfächer im Rohbau, Kostenabgleich je Flächengewerk, Vergabeterminplan',
  },
  {
    id: 'glashuette',
    name: 'Atelierhaus Alte Glashütte',
    template: 'vorlagen',
    folder: 'atelierhaus-glashuette',
    beta: false,
    shows:
      'Herstellertexte und Leitfabrikate neutralisieren, Büro-LV gegen Fremd-LV, Gliederung aus der Vorlage, Raumliste, Vorbemerkungen',
  },
  {
    id: 'nordtor',
    name: 'Feuerwache Nordtor',
    template: 'ava-rueckimport',
    folder: 'feuerwache-nordtor',
    beta: false,
    shows:
      'Das ausgegebene Trockenbau-LV (X83), Rückimport X84/X86 mit Preisspiegel, Lese-LV-Kommentare mit Antworten',
  },
];

/** What happened in one Gewerk (or project-wide Spur). */
export interface ExampleTradeReport {
  trade: string;
  /** The Spur that was filled, or null when none was. */
  track: string | null;
  /** Files read, one line each. */
  loaded: string[];
  /** What was not loaded, and why — in German, one line each. */
  notLoaded: string[];
  /** Live positions of that Spur's LV after loading. */
  positions: number;
}

export interface ExampleReport {
  ok: boolean;
  id: ExampleId;
  name: string;
  trades: ExampleTradeReport[];
  /** Project-level notes: Terminplan, Grundlagen, files missing from the map. */
  hints: string[];
  /** Files the demo wanted and the map did not hold. */
  missingFiles: string[];
}

/* ---------- files ---------- */

export { base64ToBytes };

/** The generated bundle (`ordner/datei` → base64) as bytes for `ladeBeispiel`. */
export function exampleFilesFromBase64(
  map: Readonly<Record<string, string>>,
): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const [path, b64] of Object.entries(map)) out[path] = base64ToBytes(b64);
  return out;
}

/** Which demo files a project has in the map, sorted by name. */
export function exampleFiles(
  files: Readonly<Record<string, Uint8Array | string>>,
  folder: string,
): string[] {
  return Object.keys(files)
    .filter((p) => p.startsWith(`${folder}/`))
    .map((p) => p.slice(folder.length + 1))
    .sort((a, b) => a.localeCompare(b));
}

/** True when the map holds at least one file of the demo. */
export function exampleExisting(
  id: ExampleId,
  files: Readonly<Record<string, Uint8Array | string>>,
): boolean {
  const project = EXAMPLE_PROJECTS.find((b) => b.id === id);
  return project ? exampleFiles(files, project.folder).length > 0 : false;
}

/**
 * The examples a start page offers: those whose files are in the map (a build bundles only some,
 * the Beta's release build only Lindenhof), and in the Beta only those not marked `beta: false`.
 */
export function examplesOffered(
  files: Readonly<Record<string, Uint8Array | string>>,
  betaCut: boolean,
): ExampleProject[] {
  return EXAMPLE_PROJECTS.filter((b) => (b.beta !== false || !betaCut) && exampleExisting(b.id, files));
}

/* ---------- the loader ---------- */

const st = () => useStore.getState();
const sp = () => useStack.getState();

class Run {
  readonly gewerke = new Map<string, ExampleTradeReport>();
  readonly hinweise: string[] = [];
  readonly fehlend: string[] = [];

  constructor(
    readonly folder: string,
    readonly files: Readonly<Record<string, Uint8Array | string>>,
  ) {}

  /** The first file of the folder whose name matches, or null (recorded as missing). */
  datei(pattern: RegExp, description: string): ExampleSource | null {
    const name = exampleFiles(this.files, this.folder).find((n) => pattern.test(n));
    if (!name) {
      this.fehlend.push(`${this.folder}/${description}`);
      return null;
    }
    const value = this.files[`${this.folder}/${name}`];
    const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : (value as Uint8Array);
    return { name, bytes };
  }

  /** Every file of the folder whose name matches, sorted by name. */
  alle(pattern: RegExp): ExampleSource[] {
    return exampleFiles(this.files, this.folder)
      .filter((n) => pattern.test(n))
      .map((name) => {
        const value = this.files[`${this.folder}/${name}`];
        const bytes =
          typeof value === 'string' ? new TextEncoder().encode(value) : (value as Uint8Array);
        return { name, bytes };
      });
  }

  bericht(trade: string): ExampleTradeReport {
    let b = this.gewerke.get(trade);
    if (!b) {
      b = { trade, track: null, loaded: [], notLoaded: [], positions: 0 };
      this.gewerke.set(trade, b);
    }
    return b;
  }
}

function tradeId(name: string): string | null {
  return sp().stack?.trades.find((g) => g.name === name)?.id ?? null;
}

/**
 * The Spur of a kind for a Gewerk. An old LV kind (Mengen & Preise, Texte, Export …) is a node of
 * the Gewerk's LV-Erstellung since `lvprojekt/4`: it answers with that Spur (`lvTrackFor`).
 */
function trackId(phase: PhaseKey, tradeName: string | null): string | null {
  const stack = sp().stack;
  if (!stack) return null;
  const g = tradeName === null ? null : tradeId(tradeName);
  if (phase === 'lv-erstellung' || isOldLvKind(phase)) return lvTrackFor(stack, g, phase)?.track.id ?? null;
  return stack.tracks.find((s) => s.phase === phase && s.trade === g)?.id ?? null;
}

/**
 * Open a Spur and clear the engine's sources of the Spur left behind. The Spur already open (the
 * LV-Erstellung, asked for by another old kind) stays as it is: its sources are its own.
 */
let stayed = false;

function open(phase: PhaseKey, tradeName: string | null): string | null {
  const id = trackId(phase, tradeName);
  stayed = false;
  if (!id) return null;
  stayed = sp().activeTrack === id;
  if (stayed) return id;
  if (!sp().openTrack(id)) return null;
  sourcesClear();
  return id;
}

/** Report the open Spur's derived Fahrplan to the stack and record its count. */
function finish(run: Run, tradeName: string, track: string): void {
  const stack = sp().stack;
  if (stack) sp().setStepsActive(stepsFromStore(st(), stack, track));
  const b = run.bericht(tradeName);
  b.track = track;
  b.positions = positionsNow();
}

/**
 * Remove every block of these definitions on every level of the open graph: what this Gewerk does
 * not use, as a planner takes it out (the examples on Workflow nodes).
 */
function blocksRemove(definitions: readonly string[]): void {
  let wf = st().workflow;
  for (const f of allBlocks(wf)) {
    if (definitions.includes(f.block.definition)) wf = changeWorkflowAtPath(wf, f.path, (w) => removeBlock(w, f.block.id));
  }
  useStore.setState({ workflow: wf });
}

/** Remove the Workflow nodes of these kinds, with their wires. */
function nodesRemove(kinds: readonly WorkflowKind[]): void {
  let wf = st().workflow;
  for (const kind of kinds) {
    const node = kindNodeOf(wf, kind);
    if (node) wf = removeBlock(wf, node.id);
  }
  useStore.setState({ workflow: wf });
}

/**
 * A Gewerk tendered from a list (windows, doors): „Listen → LV“ in Mengen; no room list, door list,
 * model and surface trades in its LV-Erstellung (Planung would report them missing and hold Mengen
 * back), no room list from the Grundlagen.
 */
function asListsTrack(track: string): void {
  blocksRemove(['liste', 'modell-lesen', 'flaechengewerke']);
  const stack = sp().stack;
  const reason = stack?.tracks.find((s) => s.phase === 'grundlagen');
  if (!stack || !reason) return;
  if (
    stack.inflows.some(
      (z) => z.from.track === reason.id && z.from.output === 'raeume' && z.to.track === track,
    )
  ) {
    sp().aendere((s, w) => disconnectInflow(s, reason.id, 'raeume', track, w));
  }
}

type Step = (q: ExampleSource) => Promise<string | null>;

/** Fill a Gewerk's Spur with sources, in order; a missing file is reported, not skipped silently. */
async function fill(
  run: Run,
  trade: string,
  phase: PhaseKey,
  sources: { muster: RegExp; beschreibung: string; schritt: Step }[],
  prepare?: (track: string) => void,
): Promise<void> {
  const b = run.bericht(trade);
  const track = open(phase, trade);
  if (!track) {
    b.notLoaded.push(`Kein Workflow „${phase}“ für ${trade} im Projekt.`);
    return;
  }
  prepare?.(track);
  for (const q of sources) {
    const file = run.datei(q.muster, q.beschreibung);
    if (!file) {
      b.notLoaded.push(`${q.beschreibung}: Datei fehlt in dieser Fassung.`);
      continue;
    }
    const reason = await q.schritt(file);
    if (reason) b.notLoaded.push(reason);
    else b.loaded.push(file.name);
  }
  finish(run, trade, track);
}

/** The helpers an area's demo step gets. */
function help(run: Run): ExampleHelp {
  return {
    folder: run.folder,
    file: (pattern, description) => run.datei(pattern, description),
    all: (pattern) => run.alle(pattern),
    open: (phase, trade) => open(phase, trade),
    stayed: () => stayed,
    hint: (text) => {
      run.hinweise.push(text);
    },
    loaded: (trade, file) => {
      run.bericht(trade).loaded.push(file);
    },
    notLoaded: (trade, reason) => {
      run.bericht(trade).notLoaded.push(reason);
    },
    finish: (track) => pagesTrackFinish(track),
  };
}

/** Live positions of a Spur as the stack keeps it (the open one from the engine). */
function positionsTheTrack(track: string): number {
  if (sp().activeTrack === track) return positionsNow();
  sp().zurueckschreiben();
  const content = sp().stack?.tracks.find((x) => x.id === track)?.content;
  if (content === undefined) return 0;
  try {
    return projectFrom(content).positions.filter((p) => !p.flags.isRemoved).length;
  } catch {
    return 0;
  }
}

function empty(run: Run, trade: string, reason: string): void {
  const b = run.bericht(trade);
  b.track = trackId('mengen', trade);
  b.notLoaded.push(reason);
}

/** Derive the Fahrplan of an open side Spur (Grundlagen, Produkte, Vorlagen, Export, Lese-LV). */
function pagesTrackFinish(track: string): void {
  const stack = sp().stack;
  if (stack) sp().setStepsActive(stepsFromStore(st(), stack, track));
}

async function calculate(): Promise<void> {
  await st().generateLv();
}

/** The Kostenberechnung in the Grundlagen Spur (a „Liste“ of Kosten). */
async function foundationsCosts(run: Run, costCalculation: ExampleSource): Promise<void> {
  const track = open('grundlagen', null);
  if (!track) return;
  await inBlock('liste', costCalculation, { instanceId: listEnsure('kosten') });
  await calculate();
  const read = st().moduleResults.kostenberechnungen[0]?.kb;
  run.hinweise.push(
    read
      ? `Grundlagen: Kostenberechnung ${costCalculation.name} gelesen (${read.gruppen.length} Kostengruppen, ${read.befunde.length} Befund(e)).`
      : `Grundlagen: Kostenberechnung ${costCalculation.name} nicht lesbar.`,
  );
  pagesTrackFinish(track);
}

/**
 * Abgleich KB in a Mengen Spur: the Kostenberechnung of the Grundlagen comes
 * in as the block's file (the Zufluss „Kostenrahmen“ carries no data between
 * Spuren), wired with the LV into „Kostenabgleich“.
 */
async function costCheckLoad(q: ExampleSource): Promise<string | null> {
  // The Kostenabgleich first: its node brings the „Liste“ of Kosten it reads (a Liste alone would go to Planung).
  blockEnsure('kostenabgleich');
  await inBlock('liste', q, { instanceId: listEnsure('kosten') });
  await calculate();
  if (st().moduleResults.kostenabgleiche.length > 0) return null;
  const reason = st().runReport?.skipped.find((x) => x.label.includes('Kostenabgleich'))?.reason;
  return `${q.name}: Kostenabgleich lief nicht (${reason ?? 'ohne Grund'})`;
}

const ROOM_LIST = (pattern: RegExp) => ({
  muster: pattern,
  beschreibung: 'Raumliste',
  schritt: roomListLoad,
});

/** The same room list in every surface Gewerk — said once, because it is a known gap. */
const COMPARISON_COST_CALCULATION = {
  muster: /^05_Kostenberechnung.*\.xlsx$/i,
  beschreibung: 'Kostenberechnung (aus den Grundlagen) für den Abgleich KB',
  schritt: costCheckLoad,
};

const AREAS_HINT =
  'Flächengewerke rechnet je Raumliste ein LV mit allen Flächentiteln; die Aufteilung je Gewerk ist offen (0022), deshalb steht in jedem Flächengewerk dasselbe LV.';

/* ---------- the demos ---------- */

/**
 * Kita Lerchenbühl (KA3): one Vergabeeinheit, one LV. Every file is loaded at IN (into the Ablage,
 * on a plug wired into the block that reads it): the room list into a „Liste“ of Räume, the door
 * list into a „Liste“ of Türen, the ground-floor plan into the Plan-Ansicht; the printed LV lies in
 * the Ablage on a plug of its own. Flächengewerke and „Listen → LV“ make the positions, the
 * LV takes them, „LV ausgeben“ writes it. It runs through `runWorkflow()` like every chain.
 */
async function lerchenbuehl(run: Run): Promise<void> {
  const trade = 'Bodenbelag';
  sp().newProject('2d', 'Kita Lerchenbühl', [trade]);
  const b = run.bericht(trade);
  const track = open('lv-erstellung', trade);
  if (!track) {
    b.notLoaded.push(`Kein Workflow „LV-Erstellung“ für ${trade} im Projekt.`);
    return;
  }
  // One Workflow from IN to the LV: the example has no texts and no prices; those nodes go.
  nodesRemove(['texts', 'prices']);
  const atIn = async (definition: string, instanceId: string, q: ExampleSource): Promise<void> => {
    const r = await st().inFileLoad(definition, { name: q.name, inhalt: q.bytes }, { instanceId });
    if (r.refused) b.notLoaded.push(r.refused);
    else b.loaded.push(q.name);
  };
  const rooms = run.datei(/^01_Raumliste.*\.csv$/i, '01_Raumliste');
  const doors = run.datei(/^02_Tuerliste.*\.csv$/i, '02_Tuerliste');
  const plan = run.datei(/^03_Grundriss.*\.pdf$/i, '03_Grundriss EG');
  const printed = run.datei(/^04_LV_.*gedruckt\.pdf$/i, '04_LV gedruckt');
  const roomList = listEnsure('raeume');
  if (rooms) await atIn('liste', roomList, rooms);
  if (doors) {
    await atIn('liste', listEnsure('tueren'), doors);
    // „Listen → LV“ makes the door positions; its column mapping belongs to the door list.
    await st().loadList(asFile(doors));
    blockEnsure('list2lv');
  }
  if (plan) await atIn('plan-ansicht-pdf', blockEnsure('plan-ansicht-pdf'), plan);
  if (printed) {
    // The printed LV lies in the Ablage, on a plug of the IN of „Planung auswerten“ of its own.
    const at = inOfBlock(st().workflow, roomList);
    const reason = at ? await st().inFileAdd(at.path, at.inId, { name: printed.name, inhalt: printed.bytes }) : 'Kein IN gefunden.';
    if (reason) b.notLoaded.push(`${printed.name}: ${reason}`);
    else b.loaded.push(printed.name);
  }
  blockEnsure('lv-ausgeben');
  await calculate();
  run.hinweise.push(
    'Alle Dateien sind an IN geladen und liegen in der Ablage; das gedruckte LV liest der Baustein „LV aus PDF lesen“, sobald er an seinen Stecker angeschlossen ist.',
  );
  finish(run, trade, track);
}

/**
 * Lindenhof after Fassung 2: one Gewerk, one LV, built from Workflow nodes with two LV parts
 * and a gap filler (`example-lindenhof.ts`).
 */
async function lindenhof(run: Run): Promise<void> {
  const trade = 'Bodenbelag';
  sp().newProject('2d', 'Bürohaus Lindenhof', [trade]);
  if (open('grundlagen', null)) {
    st().loadDemoProjectInfo(LINDENHOF_PROJECT_INFO);
    run.hinweise.push('Grundlagen: Projektbeschreibung aus der Demo.');
  }
  const track = await exampleLindenhof({
    file: (pattern, description) => run.datei(pattern, description),
    open: (phase, name) => open(phase, name),
    hint: (text) => {
      run.hinweise.push(text);
    },
    loaded: (name, file) => {
      run.bericht(name).loaded.push(file);
    },
    notLoaded: (name, reason) => {
      run.bericht(name).notLoaded.push(reason);
    },
  });
  if (track) finish(run, trade, track);
}

async function sonnenhof(run: Run): Promise<void> {
  sp().newProject('2d', 'Kita Sonnenhof', ['Bodenbelag', 'Maler', 'Türen']);
  for (const trade of ['Bodenbelag', 'Maler']) {
    await fill(run, trade, 'mengen', [
      ROOM_LIST(/^Raumliste_Sonnenhof\.csv$/i),
      {
        muster: /^Tuerliste_Sonnenhof_EG\.csv$/i,
        beschreibung: 'Türliste',
        schritt: doorListLoad,
      },
      {
        muster: /^Einbauten_Sonnenhof_EG\.csv$/i,
        beschreibung: 'Einbauten',
        schritt: fixturesLoad,
      },
    ]);
  }
  run.hinweise.push(AREAS_HINT);
  await fill(
    run,
    'Türen',
    'mengen',
    [{ muster: /^Tuerliste_Sonnenhof_EG\.csv$/i, beschreibung: 'Türliste', schritt: listLoad }],
    asListsTrack,
  );
}

async function kranhafen(run: Run): Promise<void> {
  sp().newProject('bim', 'Kulturspeicher Kranhafen', [
    'Bodenbelag',
    'Maler',
    'Trockenbau',
    'Türen',
  ]);
  // The Bericht keeps the Gewerk order; the PDF takeoff fills Trockenbau before the others.
  for (const g of ['Bodenbelag', 'Maler', 'Trockenbau', 'Türen']) run.bericht(g);
  const model = { muster: /^01_.*\.ifc$/i, beschreibung: 'IFC-Modell Stand 05.10.' };
  const costCalculation = run.datei(/^05_Kostenberechnung.*\.xlsx$/i, '05_Kostenberechnung');
  if (costCalculation) await foundationsCosts(run, costCalculation);
  // Grundlagenregister with the plans, the IFC-Ansicht.
  await exampleKranhafenPlans(help(run));
  await exampleKranhafenIfc(help(run));
  for (const trade of ['Bodenbelag', 'Maler']) {
    await fill(run, trade, 'mengen', [{ ...model, schritt: modelRoomsLoad }, COMPARISON_COST_CALCULATION]);
    run
      .bericht(trade)
      .notLoaded.push(
        '03_Raumbuch: nicht als zweite Raumquelle geladen — Raumbuch und Modell in einer Kette ergäben doppelte Mengen; der Abgleich ist Sache von Mengencheck/Modellvergleich.',
      );
  }
  run.hinweise.push(AREAS_HINT);
  // Trockenbau is filled by the PDF takeoff of the Grundlagen plan (beispielKranhafenPlaene).
  {
    const b = run.bericht('Trockenbau');
    b.track = trackId('mengen', 'Trockenbau');
    b.positions = b.track ? positionsTheTrack(b.track) : 0;
    b.notLoaded.push(
      'Wände aus dem Modell sind nicht als Trockenbau übernommen: welche Wände Trockenbau sind, wählt der Planer (Liste).',
    );
  }
  await fill(run, 'Türen', 'mengen', [{ ...model, schritt: modelDoorsLoad }], asListsTrack);
  run.hinweise.push(
    '02_Modell Stand 19.10. ist nicht geladen: es ist der Folgestand für den Modellvergleich.',
  );
  // The post folder as proposals.
  await exampleKranhafenPost(help(run));
  // AVA-Datenaustausch: Trockenbau sent once, then changed.
  await exampleKranhafenAva(help(run));
}

/** The 15 lots, read from the Kostenberechnung (Los, Gewerk, KG). */
function lotsFromCostCalculation(run: Run): TradeInput[] | null {
  const file = run.datei(/^05_Kostenberechnung.*\.xlsx$/i, '05_Kostenberechnung');
  if (!file) return null;
  const rows = rowsFrom(file);
  const head = rows.findIndex(
    (z) => z.some((c) => /^los$/i.test(c.trim())) && z.some((c) => /^gewerk$/i.test(c.trim())),
  );
  if (head < 0) return null;
  const header = rows[head] ?? [];
  const iLot = header.findIndex((c) => /^los$/i.test(c.trim()));
  const iTrade = header.findIndex((c) => /^gewerk$/i.test(c.trim()));
  const iCostGroup = header.findIndex((c) => /^kg$/i.test(c.trim()));
  const lots: TradeInput[] = [];
  for (const z of rows.slice(head + 1)) {
    const lot = (z[iLot] ?? '').trim();
    const name = (z[iTrade] ?? '').trim();
    // Sum lines have no lot number: they are not a lot.
    if (!/^\d+$/.test(lot) || name === '') continue;
    const costGroup = iCostGroup >= 0 ? (z[iCostGroup] ?? '').trim() : '';
    lots.push({ name, lotNr: lot, ...(costGroup ? { costGroup: costGroup } : {}) });
  }
  return lots.length > 0 ? lots : null;
}

/** Used only when the Kostenberechnung cannot be read; the Bericht says so. */
const WEIDENGRUND_LOTS_REPLACEMENT = [
  'Rohbau',
  'Dachabdichtung, Dach',
  'Fenster',
  'Fassade',
  'Trockenbau',
  'Estrich',
  'Fliesen',
  'Bodenbelag',
  'Maler',
  'Tischler (Innentüren, Einbaumöbel)',
  'Schlosser (Geländer, Treppen, Stahlbau)',
  'Heizung, Lüftung, Sanitär',
  'Elektro',
  'Aufzug',
  'Außenanlagen',
];

/** Lots whose work Flächengewerke calculates from a room list. */
const AREAS_LOT = /^(estrich|fliesen|bodenbelag|maler)\b/i;
/** The lot that tenders the inner doors. */
const DOORS_LOT = /^tischler/i;
/** The lot whose LV-Erstellung shows the Leistungsfächer (it has no planning file in the demo). */
const SHELL_LOT = /^rohbau$/i;

/**
 * Weidengrund, Rohbau: the services of the Los as a planner configures them in the Leistungsfächer
 * (fictional). The Baustelleneinrichtung and the Gerüst are retired as Bausteine, so
 * they are entered here, each as Nebenleistung, Besondere Leistung or Standardposition, with the
 * quantity the planner types; Stundenlohn is a normal position. A quantity nobody typed stays empty,
 * and the Leistungsfächer says that it made no position for it.
 */
const SHELL_SERVICES: readonly Service[] = [
  {
    id: 'baustelleneinrichtung',
    kind: 'standard',
    title: 'Baustelleneinrichtung',
    text: 'Einrichten, Vorhalten und Räumen der Baustelle für die Rohbauarbeiten, einschließlich Kran, Unterkünfte, Baustrom- und Bauwasseranschluss ab Übergabepunkt.',
    unit: 'psch',
    quantity: 1,
    options: [],
    chosen: '',
    active: true,
    reference: '',
    clause: '',
    edition: '',
  },
  {
    id: 'container',
    kind: 'besonders',
    title: 'Baustellencontainer für die Bauleitung des Auftraggebers vorhalten',
    text: 'Bürocontainer mit Tisch, Stühlen und Heizung für die Bauleitung des Auftraggebers, vorhalten je Monat.',
    unit: 'Mon',
    quantity: 14,
    options: [],
    chosen: '',
    active: true,
    reference: '',
    clause: '',
    edition: '',
  },
  {
    id: 'geruest',
    kind: 'neben',
    title: 'Arbeitsgerüste für die eigene Leistung',
    text: 'Auf-, Um- und Abbauen sowie Vorhalten der Arbeitsgerüste, die für die eigene Leistung gebraucht werden.',
    unit: '',
    quantity: null,
    options: [],
    chosen: '',
    active: true,
    reference: '',
    clause: '',
    edition: '',
  },
  {
    id: 'stundenlohn-facharbeiter',
    kind: 'standard',
    title: 'Stundenlohnarbeiten, Facharbeiter',
    text: 'Stundenlohnarbeiten, die vom Auftraggeber gesondert angeordnet werden. Die Menge ist eine Schätzung und wird nach tatsächlichem Aufwand abgerechnet.',
    unit: 'h',
    quantity: 40,
    options: [],
    chosen: '',
    active: true,
    reference: '',
    clause: '',
    edition: '',
  },
  {
    id: 'stundenlohn-helfer',
    kind: 'standard',
    title: 'Stundenlohnarbeiten, Helfer',
    text: 'Stundenlohnarbeiten, die vom Auftraggeber gesondert angeordnet werden. Die Menge ist eine Schätzung und wird nach tatsächlichem Aufwand abgerechnet.',
    unit: 'h',
    quantity: null,
    options: [],
    chosen: '',
    active: true,
    reference: '',
    clause: '',
    edition: '',
  },
];

/** Rohbau of Weidengrund: the Leistungsfächer in its LV-Erstellung, with the services above. */
async function shellServices(run: Run, lot: TradeInput): Promise<void> {
  const b = run.bericht(lot.name);
  const track = open('lv-erstellung', lot.name);
  if (!track) {
    b.notLoaded.push(`Kein Workflow „LV-Erstellung“ für ${lot.name} im Projekt.`);
    return;
  }
  // Into „Vorlagen“, the node of its kind; what that node also holds and Rohbau does not use goes.
  blockEnsure('leistungsfaecher');
  blocksRemove(['positionen-aus-datei']);
  useStore.setState({ services: SHELL_SERVICES.map((s) => ({ ...s, options: [...s.options] })), dirty: true, saved: false });
  await calculate();
  b.notLoaded.push(
    `Keine Planungsdatei für Los ${lot.lotNr ?? ''} ${lot.name}: die Positionen kommen aus dem Leistungsfächer (fiktive Leistungen, Mengen wie vom Planer eingetragen).`,
  );
  finish(run, lot.name, track);
}

async function weidengrund(run: Run): Promise<void> {
  const read = lotsFromCostCalculation(run);
  const lots: TradeInput[] =
    read ??
    WEIDENGRUND_LOTS_REPLACEMENT.map((name, i) => ({ name, losNr: String(i + 1).padStart(2, '0') }));
  run.hinweise.push(
    read
      ? `${lots.length} Lose aus der Kostenberechnung gelesen.`
      : 'Kostenberechnung nicht lesbar: die 15 Lose aus LIESMICH.md wurden genommen.',
  );
  sp().newProject('2d', 'Grundschule Am Weidengrund', lots);
  const costCalculation = run.datei(/^05_Kostenberechnung.*\.xlsx$/i, '05_Kostenberechnung');
  if (costCalculation) await foundationsCosts(run, costCalculation);

  for (const lot of lots) {
    if (AREAS_LOT.test(lot.name)) {
      await fill(run, lot.name, 'mengen', [ROOM_LIST(/^01_Raumliste.*\.xlsx$/i), COMPARISON_COST_CALCULATION]);
    } else if (DOORS_LOT.test(lot.name)) {
      await fill(
        run,
        lot.name,
        'mengen',
        [{ muster: /^02_Tuerliste.*\.xlsx$/i, beschreibung: 'Türliste', schritt: listLoad }],
        asListsTrack,
      );
    } else if (SHELL_LOT.test(lot.name)) {
      await shellServices(run, lot);
    } else {
      empty(
        run,
        lot.name,
        `Keine Datei für Los ${lot.lotNr ?? ''} ${lot.name}; der Workflow bleibt leer.`,
      );
    }
  }
  run.hinweise.push(AREAS_HINT);

  // The Vergabeterminplan from the Bauzeitenplan, Stand 01.10. (04 is its
  // Fortschreibung: loading it is the tool's „neuer Stand" step, not the demo's).
  const bz = run.datei(/^03_Bauzeitenplan.*\.xlsx$/i, '03_Bauzeitenplan');
  if (bz) {
    const rows = rowsFrom(bz);
    const head = rows.findIndex((z) => z.some((c) => /^beginn$/i.test(c.trim())));
    const readBz = readConstructionSchedule({
      spalten: rows[head] ?? [],
      zeilen: rows.slice(head + 1),
    });
    const plan = newSchedule({
      projektName: 'Grundschule Am Weidengrund',
      vorgaenge: readBz.vorgaenge,
    });
    sp().aendere((s, w) =>
      withLog(
        { ...s, tools: { ...s.tools, dates: plan } },
        w,
        `Vergabeterminplan aus ${bz.name}: ${readBz.vorgaenge.length} Vorgänge, ${plan.lose.length} Lose`,
      ),
    );
    run.hinweise.push(
      `Terminplan aus ${bz.name}: ${readBz.vorgaenge.length} Vorgänge` +
        (readBz.ausgelassen.length > 0
          ? `, ${readBz.ausgelassen.length} Zeile(n) ausgelassen`
          : ''),
    );
  }
  // The Vergabeterminplan block.
  await exampleWeidengrundDates(help(run));
}

async function glashuette(run: Run): Promise<void> {
  sp().newProject('vorlagen', 'Atelierhaus Alte Glashütte', ['Maler', 'Bodenbelag']);

  // Produkte (Maler): three manufacturer texts and the Leitfabrikat list → „Herstellertexte neutralisieren“.
  const products = open('produkte', 'Maler');
  if (products) {
    const neutralising = blockEnsure('herstellertexte-neutralisieren');
    const texts = run.alle(/^04_Herstellertext_.*\.txt$/i);
    if (texts.length === 0) run.fehlend.push(`${run.folder}/04_Herstellertext_*.txt`);
    for (const q of texts) {
      await inBlock('herstellertexte-neutralisieren', q, { ersetzen: false, instanceId: neutralising });
    }
    const list = run.datei(/^06_Leitfabrikate.*\.xlsx$/i, '06_Leitfabrikate');
    if (list) await inBlock('liste', list, { instanceId: listEnsure('produkte') });
    await calculate();
    const e = st().moduleResults;
    run.hinweise.push(
      `Produkte Maler: ${e.herstellertexte.length} Herstellertext(e), ${e.leitfabrikate[0]?.liste.length ?? 0} Leitfabrikat(e), ${e.neutralisierungen.length} Text(e) neutralisiert — kein Name angehakt, die Gleichwertigkeitsformulierung des Büros ist nicht gesetzt (gemeldet).`,
    );
    pagesTrackFinish(products);
  }

  // Vorlagen: the office's template and the foreign LV, compared and adopted.
  const office = run.datei(/Buero-Standard-LV_Maler.*\.x8[123]$/i, 'Büro-Standard-LV Maler');
  const foreign = run.datei(/Fremd-LV_Bodenbelag.*\.x8[123]$/i, 'Fremd-LV Bodenbelag');
  const templates: [string, ExampleSource | null][] = [
    ['Maler', office],
    ['Bodenbelag', foreign],
  ];
  for (const [trade, template] of templates) {
    const track = open('vorlagen', trade);
    if (!track || !template) {
      run
        .bericht(trade)
        .notLoaded.push(`Vorlage ${trade}: ${track ? 'Datei fehlt' : 'kein Vorlagen-Workflow'}.`);
      continue;
    }
    // Into „Referenz-LVs“ of the LV-Erstellung (added and wired to „Positionen“ when missing).
    const r = await gaebLoad(template, trade === 'Maler' ? 'vorlage' : 'fremd');
    if (r.grund) {
      run.bericht(trade).notLoaded.push(r.grund);
      continue;
    }
    if (trade === 'Maler' && foreign) {
      // Büro-LV against Fremd-LV: with the Gliederung there are three LVs, so the pair is named.
      await gaebLoad(foreign, 'fremd');
      const comparison = blockOf(st().workflow, 'lv-vergleich');
      if (comparison) st().setBlockConfig(comparison.id, { links: template.name, rechts: foreign.name });
    }
    const adopt = blockOf(st().workflow, 'uebernehmen-bewerten');
    if (adopt) st().templateAllMark(adopt.id, template.name, 'uebernehmen');
    await calculate();
    const g = st().moduleResults.gliederungen[0];
    const v = st().moduleResults.vergleiche[0];
    run.hinweise.push(
      `Vorlagen ${trade}: ${template.name} — ${g?.proposals.length ?? 0} Position(en) in die Gliederung übernommen (Mengen offen), ${g?.open.length ?? 0} zurückgehalten${v ? `; Vergleich ${v.left} ↔ ${v.right}: ${v.counts.geaendert} geändert, ${v.counts.nurLinks} nur links, ${v.counts.nurRechts} nur rechts` : ''}.`,
    );
    pagesTrackFinish(track);
  }
  for (const trade of ['Maler', 'Bodenbelag']) {
    await fill(run, trade, 'mengen', [ROOM_LIST(/^01_Raumliste.*\.xlsx$/i)]);
  }
  run.hinweise.push(AREAS_HINT);
  const preliminaryNotes = run.datei(/Vorbemerkungen.*\.md$/i, 'Vorbemerkungen Maler');
  if (preliminaryNotes && open('texte', 'Maler')) {
    st().addNote();
    const n = st().notes.at(-1);
    if (n) {
      st().setNote(n.id, {
        title: preliminaryNotes.name.replace(/\.[^.]+$/, ''),
        text: textFrom(preliminaryNotes),
        scope: '',
      });
      run.hinweise.push(`Texte Maler: ${preliminaryNotes.name} als Vorbemerkung des Büros.`);
    }
  }
  // Produktmatrix from the research file, library and LV-Morph.
  await exampleGlashuetteMatrix(help(run));
  await exampleGlashuetteTemplates(help(run));
}

async function nordtor(run: Run): Promise<void> {
  sp().newProject('ava-rueckimport', 'Feuerwache Nordtor', [
    { name: 'Trockenbau', costGroup: '300' },
  ]);
  const b = run.bericht('Trockenbau');
  const track = open('mengen', 'Trockenbau');
  const lv = run.datei(/^01_LV_Trockenbau.*\.x83$/i, '01_LV_Trockenbau X83');
  if (track && lv) {
    // The LV comes as the issued file: no Planung and no Mengen in this LV-Erstellung.
    nodesRemove(['planning', 'quantities']);
    const r = await gaebLoad(lv);
    if (r.grund) b.notLoaded.push(r.grund);
    else {
      b.loaded.push(lv.name);
      // Positionsarten as an AVA knows them, set through the store's actions.
      run.hinweise.push(nordtorPositionKinds().text);
    }
    finish(run, 'Trockenbau', track);
  }

  // Export: the issued LV is what the offers refer to, so the re-import works on it.
  const bid = run.datei(/^02_Angebot.*\.x84$/i, '02_Angebot X84');
  const contract = run.datei(/^03_Auftrag.*\.x86$/i, '03_Auftrag X86');
  const exportTrack = open('export', 'Trockenbau');
  if (exportTrack && lv && bid) {
    // lvprojekt/4: Export is a workflow of the LV-Erstellung, the same Spur that holds the LV already.
    await inBlock('ava-rueckimport', bid);
    // The bidder's name is the planner's entry; the demo enters the one in the file name.
    const mirror = await inBlock('preisspiegel', bid, { rolle: 'Hanseklar Trockenbau' });
    // Three more fictional offers: the cheapest lacks a price, one has a discount typed by hand.
    const further: [RegExp, string][] = [
      [/^09_Angebot.*\.x84$/i, 'Brandschutzbau Nord'],
      [/^10_Angebot.*\.x84$/i, 'Kaiser Innenausbau'],
      [/^11_Angebot.*\.x84$/i, 'Deckenbau Elbe'],
    ];
    for (const [pattern, role] of further) {
      const d = run.datei(pattern, `Angebot ${role} X84`);
      if (d) await inBlock('preisspiegel', d, { rolle: role, ersetzen: false });
    }
    // Fictional offers never go into the office's Preisdatenbank.
    st().setBlockConfig(mirror, { preisdatenbank: false, nachlaesse: { 'Deckenbau Elbe': { prozent: 3 } } });
    await calculate();
    const r = await st().reimportApply();
    run.hinweise.push(
      `Export Trockenbau: ${bid.name} — ${r.text}${r.bieterkommentare.length > 0 ? ` · ${r.bieterkommentare.length} Bieterkommentar(e)` : ''}.`,
    );
    if (contract) {
      await inBlock('ava-rueckimport', contract);
      await calculate();
      const x86 = st().moduleResults.rueckimporte[0];
      run.hinweise.push(
        `Export Trockenbau: ${contract.name} gelesen — ${x86?.vergleich.zahlen.epGeaendert ?? 0} EP anders als im LV, ${x86?.vorschau.konflikte.length ?? 0} Konflikt(e) mit den übernommenen Angebotspreisen; nicht angewendet, der Planer entscheidet.`,
      );
    }
    pagesTrackFinish(exportTrack);
  }

  // Lese-LV: the annotated PDF, the comment table, the office's answers.
  const pdf = run.datei(/^05_.*Kommentaren\.pdf$/i, '05_Lese-LV mit Kommentaren (PDF)');
  const answers = run.datei(/^07_.*Antworten.*\.xlsx$/i, '07_Antworten');
  const read = open('leselv', 'Trockenbau');
  if (read && lv && pdf) {
    await inBlock('pdf-kommentare', pdf);
    blockEnsure('hinweistabelle');
    blockEnsure('einarbeiten');
    await calculate();
    const n = st().hints.length;
    let answerText = '';
    if (answers) {
      const r = await st().answersRead({ name: answers.name, inhalt: answers.bytes });
      answerText = r.ok ? `, ${r.text}` : `, Antworten: ${r.grund}`;
      await calculate();
    }
    const open = st().hints.filter((h) => h.status === 'offen').length;
    run.hinweise.push(
      `Lese-LV Trockenbau: ${n} Kommentar(e) aus ${pdf.name}${answerText}; ${open} offen zum Einarbeiten.`,
    );
    pagesTrackFinish(read);
  }
  // The Qualitätsprüfung of the issued LV.
  await exampleNordtorQuality(help(run));
  // AVA-Datenaustausch: X83 sent, X84 and X86 back, sync status.
  await exampleNordtorAva(help(run));
}

const LOADER: Record<ExampleId, (run: Run) => Promise<void>> = {
  lerchenbuehl,
  lindenhof,
  sonnenhof,
  kranhafen,
  weidengrund,
  glashuette,
  nordtor,
};

/**
 * Which Spur to show first after loading: the first filled LV-Erstellung, at the workflow that holds
 * the Gewerk's LV (`mainLvBlock`), whose station is the LV grid.
 */
function toStart(report: ExampleTradeReport[]): void {
  const first = report.find((b) => b.track && b.positions > 0)?.track;
  if (first) {
    sp().openTrack(first);
    const node = mainLvBlock(st().workflow)?.path[0];
    if (node) useStack.setState({ activeNode: node });
  }
  sp().zurueckschreiben();
}

/**
 * Build a demo project as a full stack. Replaces whatever stack is open.
 *
 * `dateien`: `ordner/datei` → bytes (or text), as the bundler writes them.
 * Never throws for a missing or unreadable file — the Bericht names it.
 */
export async function loadExample(
  id: ExampleId,
  files: Readonly<Record<string, Uint8Array | string>>,
): Promise<ExampleReport> {
  const project = EXAMPLE_PROJECTS.find((b) => b.id === id);
  if (!project) {
    return {
      ok: false,
      id,
      name: id,
      trades: [],
      hints: [`Unbekanntes Beispiel „${id}“.`],
      missingFiles: [],
    };
  }
  const run = new Run(project.folder, files);
  if (!exampleExisting(id, files)) {
    return {
      ok: false,
      id,
      name: project.name,
      trades: [],
      hints: [`Die Dateien von „${project.name}“ sind in dieser Fassung nicht enthalten.`],
      missingFiles: [`${project.folder}/*`],
    };
  }
  priceDatabasePause(true);
  try {
    await LOADER[id](run);
  } finally {
    priceDatabasePause(false);
  }
  const trades = [...run.gewerke.values()];
  toStart(trades);
  useStore.setState({ toasts: [], dirty: false });
  return {
    ok: true,
    id,
    name: sp().stack?.name ?? project.name,
    trades,
    hints: run.hinweise,
    missingFiles: [...new Set(run.fehlend)],
  };
}
