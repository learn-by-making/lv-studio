/**
 * Bürohaus Lindenhof: one Gewerk, Bodenbelag, whose LV-Erstellung shows LV parts, repetition and
 * a gap filler, built from the demo files 01 and 08–12 of `beispiele/lindenhof/`.
 *
 * ```
 * Planung auswerten   IN (01, 11) → Liste Räume · Liste Türen
 * Positionen          VLB (12) · IN (09) → UEB → LVZ „Positionsliste“
 * Mengen              FLG (Räume, Türen) → MZU ← Positionsliste · LTL (11)
 * Teil-LV Böden       LVZ ← MZU → SCH (Preisliste 08)
 * Teil-LV Türen       LVZ ← LTL → PRL (Preisliste 08)
 * Texte               VBM · PBS
 * LV zusammenstellen  LVZ (Haupt-LV) ← die zwei Teil-LVs, je unter einem eigenen Gliederungspunkt
 *                     der obersten Ebene (NE10), ← SCH (Kalkulationsansätze 06) füllt Lücken
 * Ausgabe             GAEB X83 · PDF · AVA-Datenaustausch (Versand, Rundreise, Rücklauf)
 * ```
 *
 * The graph is built as the planner would wire it; every wire passes `connectionProblem()`. The
 * data comes in through the store's own actions — every file a block takes on a wire at IN
 * (`inFileLoad`, KA3.1) — the LV out of `generateLv`, the one path.
 */
import type { PhaseKey } from '@lv-studio/stapel';
import { importGaeb } from '@lv-studio/gaeb';
import { type Selection, structureFrom, STANDARD_OZ_MASK } from '@lv-studio/lv-vergleich';
import { currentEntries, positionsOf } from '@lv-studio/vorlagen';
import {
  type BlockInstance,
  blockWithId,
  connect,
  connectionProblem,
  emptyWorkflow,
  INPUT_NODE_ID,
  OUTPUT_NODE_ID,
  type PortKind,
  revisionConfig,
  WORKFLOW_NODE_ID,
  type Workflow,
  type WorkflowKind,
  workflowKind,
} from '@lv-studio/workflow';
import { type ExampleSource, inBlock, plugRoleSet, textFrom } from './examples-sources.js';
import type { LvWithFills } from './price-fill.js';
import { useStore } from './store.js';

const st = () => useStore.getState();

/** The demo files of Fassung 2 (beside the room list 01 of the first set). */
export const LINDENHOF_FILES = {
  rooms: /^01_Raumliste_Lindenhof_Stand-2026-10-01\.xlsx$/i,
  priceList: /^08_Preisliste_Bodenbelag.*\.xlsx$/i,
  reference: /^09_Referenz-LV_Bodenbelag.*\.x8[123]$/i,
  doors: /^11_Tuerliste_Lindenhof.*\.xlsx$/i,
  officeTemplate: /^12_Eigene-Vorlage_Bodenbelag.*\.x8[123]$/i,
  rates: /^06_Preisansaetze.*\.xlsx$/i,
} as const;

/** What the Lindenhof LV says about itself beyond the shared demo data: its Gewerk, on the cover. */
export const LINDENHOF_PROJECT_INFO = { gewerk: 'Bodenbelagarbeiten' } as const;

/** The ids of the graph: one per level, free on every level. */
export const LINDENHOF_IDS = {
  positionList: 'lv-2',
  floors: 'lv-3',
  doors: 'lv-4',
  main: 'lv',
  floorPrices: 'schaetzpreise',
  gapPrices: 'schaetzpreise-2',
  doorPrices: 'preise-lesen',
  assign: 'assign-quantities',
} as const;

/**
 * Which position of the reference LV 09 and the office's template 12 takes which calculated quantity
 * (MZU, `config.assignments`): the planner's assignment, written down — by OZ, never by a similar
 * text. Several keys are a sum: primer, levelling and protection lie on the floor
 * that gets linoleum or carpet, room by room as Flächengewerke measured it from the room list 01.
 */
const NEW_FLOORS = ['flaechen:linoleum', 'flaechen:carpet'] as const;
const ASSIGNMENTS: Readonly<Record<string, string | readonly string[]>> = {
  '01.0020': NEW_FLOORS,
  '01.0030': NEW_FLOORS,
  '02.0010': 'flaechen:linoleum',
  '02.0020': 'flaechen:carpet',
  '03.0010': 'flaechen:woodSkirting',
  '04.0010': NEW_FLOORS,
};

/**
 * The positions no planning document gives a quantity for, with the reason (MZU, `config.open`):
 * they stay „fehlt“, and the reason goes with them.
 */
const OPEN: Readonly<Record<string, string>> = {
  '01.0010': 'die Messstellen legt die Bauleitung fest (Langtext); Raumliste und Modell nennen keine Zahl.',
  '02.0030': 'Raumliste und Modell nennen keine Sauberlaufzone; das Maß gibt der Planer an.',
  '03.0020':
    'Flächengewerke rechnet die Linoleum-Hohlkehle noch nicht als Sockel; die Räume stehen in der Raumliste 01 (Spalte Sockelleiste).',
  '04.0020': 'Stundenlohnarbeiten: die Stunden setzt der Planer, sie folgen aus keiner Planunterlage.',
  '04.0030': 'Stundenlohnarbeiten: die Stunden setzt der Planer, sie folgen aus keiner Planunterlage.',
};

type Wire = readonly [string, string, PortKind];

function block(id: string, definition: string, label?: string, config: Record<string, unknown> = {}): BlockInstance {
  return { id, definition, ...(label ? { label } : {}), config };
}

/** An Eingang or Ausgang with a plug per kind; a plug's own name where the kind's would say too little. */
function boundary(id: string, definition: typeof INPUT_NODE_ID | typeof OUTPUT_NODE_ID, kinds: PortKind[], names: Partial<Record<PortKind, string>> = {}): BlockInstance {
  return { id, definition, config: { plugs: kinds.map((kind) => ({ kind, ...(names[kind] ? { name: names[kind] } : {}) })) } };
}

/** A level of blocks with its wires; a wire `connectionProblem()` refuses is a programming error. */
function level(name: string, blocks: BlockInstance[], wires: readonly Wire[]): Workflow {
  let wf: Workflow = { ...emptyWorkflow(name), blocks };
  for (const [from, to, kind] of wires) {
    const problem = connectionProblem(wf, from, to, kind);
    if (problem) throw new Error(`Lindenhof, ${name}: ${from} → ${to}: ${problem}`);
    wf = connect(wf, from, to, kind);
  }
  return wf;
}

function node(id: string, kind: WorkflowKind, inside: Workflow, label = workflowKind(kind).label): BlockInstance {
  return { id, definition: WORKFLOW_NODE_ID, label, config: { kind, workflow: inside, ...revisionConfig(kind) } };
}

/** The LV-Erstellung of Bodenbelag in Lindenhof (see the file comment). */
export function lindenhofWorkflow(id: string): Workflow {
  const I = LINDENHOF_IDS;
  const nodes = [
    node(
      'wf-planning',
      'planning',
      level(
        'Planung auswerten',
        [
          // KA3.1: the room list and the door list are loaded at IN (its plugs are set by the loading).
          boundary('eingang-6', INPUT_NODE_ID, []),
          block('liste-raeume', 'liste', 'Raumliste', { listType: 'raeume' }),
          block('liste-tueren', 'liste', 'Türliste', { listType: 'tueren' }),
          boundary('ausgang', OUTPUT_NODE_ID, ['list']),
        ],
        [
          ['liste-raeume', 'ausgang', 'list'],
          ['liste-tueren', 'ausgang', 'list'],
        ],
      ),
    ),
    node(
      'wf-positions',
      'positions',
      level(
        'Positionen',
        [
          // KA3.1: the reference LV is loaded at IN, which reads it as an LV (no retired „LV lesen“).
          boundary('eingang-7', INPUT_NODE_ID, []),
          block('uebernehmen-bewerten', 'uebernehmen-bewerten'),
          block(I.positionList, 'lv', 'Positionsliste'),
          boundary('ausgang-2', OUTPUT_NODE_ID, ['lv']),
        ],
        [
          ['uebernehmen-bewerten', I.positionList, 'positions'],
          [I.positionList, 'ausgang-2', 'lv'],
        ],
      ),
    ),
    node(
      'wf-quantities',
      'quantities',
      level(
        'Mengen',
        [
          boundary('eingang', INPUT_NODE_ID, ['list', 'lv']),
          block('flaechengewerke', 'flaechengewerke'),
          block('list2lv', 'list2lv'),
          block(I.assign, 'assign-quantities', undefined, { assignments: {}, open: {} }),
          boundary('ausgang-3', OUTPUT_NODE_ID, ['lv', 'positions']),
        ],
        [
          ['eingang', 'flaechengewerke', 'list'],
          ['eingang', 'list2lv', 'list'],
          ['eingang', I.assign, 'lv'],
          ['flaechengewerke', I.assign, 'positions'],
          [I.assign, 'ausgang-3', 'lv'],
          ['list2lv', 'ausgang-3', 'positions'],
        ],
      ),
    ),
    node(
      'wf-part-floors',
      'lv-assembly',
      level(
        'Teil-LV Böden',
        [
          boundary('eingang-2', INPUT_NODE_ID, ['lv']),
          block(I.floors, 'lv', 'Teil-LV Böden'),
          block(I.floorPrices, 'schaetzpreise', 'Schätzpreise Böden'),
          boundary('ausgang-4', OUTPUT_NODE_ID, ['lv']),
        ],
        [
          ['eingang-2', I.floors, 'lv'],
          [I.floors, I.floorPrices, 'lv'],
          [I.floorPrices, 'ausgang-4', 'lv'],
        ],
      ),
      'Teil-LV Böden',
    ),
    node(
      'wf-part-doors',
      'lv-assembly',
      level(
        'Teil-LV Türen',
        [
          boundary('eingang-3', INPUT_NODE_ID, ['positions']),
          block(I.doors, 'lv', 'Teil-LV Türen'),
          block(I.doorPrices, 'preise-lesen', 'Preise Türanschlüsse'),
          boundary('ausgang-5', OUTPUT_NODE_ID, ['lv']),
        ],
        [
          ['eingang-3', I.doors, 'positions'],
          [I.doors, I.doorPrices, 'lv'],
          [I.doorPrices, 'ausgang-5', 'lv'],
        ],
      ),
      'Teil-LV Türen',
    ),
    node(
      'wf-texts',
      'texts',
      level('Texte', [block('vorbemerkungen', 'vorbemerkungen'), block('projektbeschreibung', 'projektbeschreibung'), boundary('ausgang-6', OUTPUT_NODE_ID, ['text'])], [
        ['vorbemerkungen', 'ausgang-6', 'text'],
        ['projektbeschreibung', 'ausgang-6', 'text'],
      ]),
    ),
    node(
      'wf-lv-assembly',
      'lv-assembly',
      level(
        'LV zusammenstellen',
        [
          boundary('eingang-4', INPUT_NODE_ID, ['lv', 'text']),
          block(I.gapPrices, 'schaetzpreise', 'Schätzpreise für Lücken'),
          block(I.main, 'lv', 'LV Bodenbelag', { main: true }),
          block('lv-qualitaet', 'lv-qualitaet'),
          boundary('ausgang-7', OUTPUT_NODE_ID, ['lv']),
        ],
        [
          ['eingang-4', I.main, 'lv'],
          ['eingang-4', I.main, 'text'],
          ['eingang-4', I.gapPrices, 'lv'],
          [I.gapPrices, I.main, 'prices'],
          [I.main, 'lv-qualitaet', 'lv'],
          [I.main, 'ausgang-7', 'lv'],
        ],
      ),
    ),
    node(
      'wf-output',
      'output',
      level(
        'Ausgabe',
        [
          boundary('eingang-5', INPUT_NODE_ID, ['lv']),
          // GAEB X83 and the Bieter-PDF, as „GAEB schreiben“ and „PDF schreiben“ had them (KA2.4).
          block('lv-ausgeben', 'lv-ausgeben', undefined, { formats: ['x83', 'bieter'] }),
          block('ava-austausch', 'ava-austausch'),
        ],
        [
          ['eingang-5', 'lv-ausgeben', 'lv'],
          // Versand to the AVA, Rundreise and Rücklauf of the offers (demo step 8).
          ['eingang-5', 'ava-austausch', 'lv'],
        ],
      ),
    ),
  ];
  const top = level('LV-Erstellung', nodes, [
    ['wf-planning', 'wf-quantities', 'list'],
    ['wf-positions', 'wf-quantities', 'lv'],
    ['wf-quantities', 'wf-part-floors', 'lv'],
    ['wf-quantities', 'wf-part-doors', 'positions'],
    ['wf-part-floors', 'wf-lv-assembly', 'lv'],
    ['wf-part-doors', 'wf-lv-assembly', 'lv'],
    ['wf-texts', 'wf-lv-assembly', 'text'],
    ['wf-lv-assembly', 'wf-output', 'lv'],
  ]);
  return { ...top, id };
}

/** What the demo loader hands this step. */
export interface LindenhofHelp {
  file: (pattern: RegExp, description: string) => ExampleSource | null;
  open: (phase: PhaseKey, trade: string | null) => string | null;
  hint: (text: string) => void;
  loaded: (trade: string, file: string) => void;
  notLoaded: (trade: string, reason: string) => void;
}

/** The project LV, as the store holds it after the run: its priced and unpriced positions. */
export function lindenhofPrices(): { priced: number; open: string[]; total: number } {
  const live = (st().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
  return {
    priced: live.filter((p) => p.unitPrice !== null).length,
    open: live.filter((p) => p.unitPrice === null).map((p) => `${p.oz} ${p.source.shortText}`),
    total: live.length,
  };
}

/** The fills of the main LV (`priceFills` on its output), for the report and the test. */
export function lindenhofFills(): LvWithFills['priceFills'] {
  const out = st().runReport?.outputs.get(`wf-lv-assembly/${LINDENHOF_IDS.main}`)?.lv?.[0] as LvWithFills | undefined;
  return out?.priceFills ?? [];
}

/**
 * Fill the Bodenbelag LV-Erstellung of Lindenhof. Returns the track id, or null when there is none.
 * Every file that is missing is said, never skipped silently.
 */
export async function exampleLindenhof(h: LindenhofHelp): Promise<string | null> {
  const trade = 'Bodenbelag';
  const track = h.open('lv-erstellung', trade);
  if (!track) {
    h.notLoaded(trade, 'Keine LV-Erstellung für Bodenbelag im Projekt.');
    return null;
  }
  useStore.setState({ workflow: lindenhofWorkflow(track) });
  const F = LINDENHOF_FILES;
  const I = LINDENHOF_IDS;
  const take = (pattern: RegExp, description: string): ExampleSource | null => {
    const f = h.file(pattern, description);
    if (!f) h.notLoaded(trade, `${description}: Datei fehlt in dieser Fassung.`);
    return f;
  };

  // KA3.1: every file a block can take from IN is loaded at IN (into the Ablage, on a plug wired into
  // the block); NE14: Übernehmen's template with the Rolle Vorlage at its plug. The price lists (08, 06)
  // stay in their blocks: they are Listen, and neither Schätzpreise nor „Preise lesen“ takes a Liste on a
  // wire yet.
  const atIn = async (definition: string, instanceId: string, source: ExampleSource): Promise<boolean> => {
    const r = await st().inFileLoad(definition, { name: source.name, inhalt: source.bytes }, { instanceId });
    if (r.refused || !r.atIn) h.notLoaded(trade, r.refused ?? `${source.name}: nicht an IN geladen.`);
    else h.loaded(trade, source.name);
    return !r.refused && r.atIn;
  };

  // Planung auswerten: the room list (Stand 01.10.) and the door list read from the same model.
  const rooms = take(F.rooms, '01_Raumliste Stand 01.10.');
  if (rooms) await atIn('liste', 'liste-raeume', rooms);
  const doors = take(F.doors, '11_Türliste');
  if (doors) await atIn('liste', 'liste-tueren', doors);
  // Loading does not run the chain; the example runs it here.
  if (rooms || doors) await st().generateLv();

  // Positionen: the reference LV read at IN as the template (Rolle Vorlage, NE14) and adopted whole, the
  // office's template from the library.
  const reference = take(F.reference, '09_Referenz-LV Bodenbelag');
  if (reference) {
    if (await atIn('uebernehmen-bewerten', 'uebernehmen-bewerten', reference)) {
      const refused = plugRoleSet(reference.name, 'vorlage');
      if (refused) h.notLoaded(trade, refused);
    }
    const marked = st().templateAllMark('uebernehmen-bewerten', reference.name, 'uebernehmen');
    if (!marked.ok) h.notLoaded(trade, marked.grund);
  }
  const template = take(F.officeTemplate, '12_Eigene Vorlage Bodenbelag');
  if (template) {
    const r = st().libraryImportGaeb({ name: template.name, inhalt: textFrom(template) }, { trade, tags: ['Eigene Vorlage'] });
    const entries = currentEntries(st().library).filter((e) => e.quelle.datei === template.name);
    if (r.ok && entries.length > 0) {
      // KA2.7: the library is in the Eigene Einstellungen; Übernehmen chooses the template from it.
      st().setBlockConfig('uebernehmen-bewerten', { eintraege: entries.map((e) => e.id) });
      h.loaded(trade, template.name);
    } else h.notLoaded(trade, `${template.name}: ${r.ok ? 'kein Eintrag in der Bibliothek' : r.grund}`);
  }

  // Mengen: the door list (loaded once, at IN of Planung auswerten) read a second time by
  // „Listen → Positionen“ (KA6): the profile separates the positions, the rows are counted, one flat
  // title named for what the positions are.
  if (doors) st().setBlockConfig('list2lv', { liste: doors.name, uses: { Übergangsprofil: 'trennt' }, title: 'Übergangsprofile' });

  // Preise: the floor layer's list (08) for both parts, the office's Kalkulationsansätze (06) for the gaps.
  const priceList = take(F.priceList, '08_Preisliste Bodenbelag');
  if (priceList) {
    await inBlock('schaetzpreise', priceList, { instanceId: I.floorPrices });
    st().setBlockConfig(I.floorPrices, { preisdatenbank: false });
    await inBlock('preise-lesen', priceList, { instanceId: I.doorPrices });
    h.loaded(trade, priceList.name);
  }
  const rates = take(F.rates, '06_Preisansätze');
  if (rates) {
    await inBlock('schaetzpreise', rates, { instanceId: I.gapPrices });
    // The office's own Preisdatenbank stays out: the demo is the same on every machine.
    st().setBlockConfig(I.gapPrices, { preisdatenbank: false });
    h.loaded(trade, rates.name);
  }

  // Texte: the demo's notes and project description; the cover names this LV's Gewerk.
  st().loadDemoProjectInfo(LINDENHOF_PROJECT_INFO);
  st().loadDemoNotes();

  // Mengen zuordnen: the planner's assignment, by the reference LV's OZ, onto the Positionsliste's
  // keys as Übernehmen will number them (the same Gliederung the block makes), before the run — a
  // first run would leave its LV behind as the planner's layer.
  const selection = blockWithId(st().workflow, 'uebernehmen-bewerten')?.block.config.auswahl as Selection | undefined;
  const structure = selection ? structureFrom(selection, STANDARD_OZ_MASK) : null;
  const referencePositions = reference ? importGaeb(textFrom(reference), reference.name).positions : [];
  // The template's positions keep the library's key (`bibliothek:<stamm>:<OZ>`, as the block makes it).
  const templateEntries = template ? currentEntries(st().library).filter((e) => e.quelle.datei === template.name) : [];
  const listKey = (oz: string): string | undefined => {
    const text = referencePositions.find((p) => p.oz.endsWith(oz))?.source.shortText;
    const listed = text === undefined ? undefined : structure?.proposals.find((p) => p.shortText === text);
    if (listed) return listed.key;
    for (const e of templateEntries) for (const p of positionsOf(e)) if (p.oz.endsWith(oz)) return `bibliothek:${e.stamm}:${p.oz}`;
    return undefined;
  };
  const assignments: Record<string, string | readonly string[]> = {};
  for (const [oz, calculated] of Object.entries(ASSIGNMENTS)) {
    const key = listKey(oz);
    if (key) assignments[key] = calculated;
  }
  const open: Record<string, string> = {};
  for (const [oz, reason] of Object.entries(OPEN)) {
    const key = listKey(oz);
    if (key) open[key] = reason;
  }
  st().setBlockConfig(I.assign, { assignments, open });
  // The steps above ran the chain with half the sources (a room list, a door list); that LV is no
  // planner's layer, and its titles would hold the parts' places — nor are the Teil-LVs' layers of that
  // run (NE10). The LV is made once, from all.
  const project = st().project;
  if (project) {
    const { lvLayers: _halfRun, ...rest } = project;
    useStore.setState({ project: { ...rest, positions: [], titles: [] } });
  }
  await st().generateLv();

  const prices = lindenhofPrices();
  const fills = lindenhofFills() ?? [];
  const assigned = st().runReport?.outputs.get(`wf-quantities/${I.assign}`)?.findings?.[0] as
    | { assigned: number; total: number; findings: { kind: string; text: string }[] }
    | undefined;
  const findings = assigned?.findings ?? [];
  const withoutQuantity = findings.filter((f) => f.kind === 'menge-fehlt').map((f) => f.text);
  const unplaced = findings.filter((f) => f.kind === 'menge-ohne-position').length;
  h.hint(
    `Mengen Bodenbelag: ${assigned?.assigned ?? 0} von ${assigned?.total ?? 0} Positionen der Positionsliste mit Menge (Mengen zuordnen), ${unplaced} gerechnete Menge(n) ohne Position gemeldet; ohne Menge, mit Grund: ${withoutQuantity.join(' ') || 'keine'}`,
  );
  h.hint(
    `Preise Bodenbelag: ${prices.priced} von ${prices.total} Positionen mit Preis (Preisliste 08, Lücken aus den Kalkulationsansätzen 06: ${fills.length}); ohne Preis, gemeldet: ${prices.open.join('; ') || 'keine'}.`,
  );
  return track;
}
