/**
 * The guided demo (NE5.2): its steps are data, its progress is derived. `demoSteps(example)` names
 * the steps of an example — each with a German sentence, the place it points to (a window, a
 * Baustein, a page) and a condition read from the state. `demoProgress(steps, state)` says which are
 * done. Nothing here keeps a step as done: a step is done only while the state says so, so a click on
 * „weiter“ never marks one. NF4b: each step also names its action (`DemoStep.action`), what „weiter“ does
 * for the planner when she has not done the step; `performDemoAction()` in `demo-now.ts` carries it out
 * through the same actions of the store her own click calls.
 *
 * Pure: the state comes in as a snapshot (`DemoState`, read from the stores by `demoStateNow()` in
 * `demo-now.ts`); the answers come from the authorities (`nodeState()`, `mainLvBlock()`, the
 * Prüfpunkte of `runMarksOf()`, the result files of `resultFilesOf()`), never re-derived here.
 */
import type { PriceDetermination } from '@lv-studio/kosten';
import type { Position } from '@lv-studio/lv-model';
import {
  allBlocks,
  type FoundBlock,
  mainLvBlock,
  type PortKind,
  reportId,
  type RunReport,
  type Workflow,
  workflowAtPath,
} from '@lv-studio/workflow';
import type { ExampleId } from './examples.js';
import { nodeState } from './node-state.js';

/** A Baustein a step is about: by its definition, and where an example has several, by its config. */
export interface DemoBlock {
  definition: string;
  /** A „Liste“: its Listenart (`config.listType`). */
  listType?: string;
  /** A „Listen → Positionen“ of a Gliederungspunkt: its name (`config.title`). */
  title?: string;
}

/** The windows a step may name: the frame maps each to its own (a rail's sign, the Baukasten's in the top bar). */
export type DemoWindowKey = 'projekt' | 'workflow' | 'dateien' | 'eigenschaften' | 'baukasten';

/** Where a step points; „Zeig mir, wo“ shows it with the means the app has (a window, a page, a choice). */
export type DemoPlace =
  /**
   * The sign that opens a window (NF4): nothing is opened for the planner, the sign is marked, and opening
   * the window is the step.
   */
  | { kind: 'schalter'; window: DemoWindowKey }
  /** A window of the frame's rails. */
  | { kind: 'fenster'; window: DemoWindowKey }
  /**
   * A Baustein: its Workflow and page open, the Baustein chosen for „Eigenschaften“. `settings`: chosen
   * in the Baukasten's view of „Eigenschaften“ (with its lock ticks); no step needs it since the Prüfpunkt is set
   * in every view (14 Dec 2026). `orElse`: where to point while
   * the project has no such Baustein yet.
   */
  | { kind: 'baustein'; block: DemoBlock; settings?: true; orElse?: DemoPlace }
  /** A page of the app (the Preisdatenbank). */
  | { kind: 'seite'; page: string };

/**
 * The spot of the place the step's box points at (NF4), where it is more than the place itself: ↻ of the
 * Baustein in „Eigenschaften“, „LV erzeugen“, the area „Prüfpunkt“ in „Eigenschaften“, or the middle where a value is
 * entered. The layout finds each by an attribute its parts write; not on screen, nothing is marked.
 */
export type DemoMark = 'aktualisieren' | 'lv-erzeugen' | 'pruefpunkt' | 'mitte';

/**
 * What „weiter“ does when the step is not done yet (NF4b), as data: the same action the planner's own click
 * calls, carried out by `performDemoAction()` (`demo-now.ts`). The chain runs only through `runWorkflow()`.
 */
export type DemoAction =
  /** The window opened, as by its sign. */
  | { kind: 'fenster'; window: DemoWindowKey }
  /**
   * ↻ at each Baustein named that has not run yet (`refreshNode`), the first of its kind or, with `all`, every
   * one; refused with the node's own reason where ↻ is disabled (⊗).
   */
  | { kind: 'aktualisieren'; blocks: readonly DemoBlock[]; all?: true }
  /** „LV erzeugen“: the whole Workflow, as the button (`refreshAll`), only with something loaded to read. */
  | { kind: 'lv-erzeugen' }
  /** A quantity by hand with its reason, on the first position of the LV with a quantity (the example's value). */
  | { kind: 'vonHand'; value: number; reason: string }
  /** The Prüfpunkt at the Baustein set and confirmed, as its switch and „bestätigen“ in „Eigenschaften“. */
  | { kind: 'pruefpunkt'; block: DemoBlock }
  /** The Baukasten opened on the Workflow of the main LV and the Baustein added there, as its tile does. */
  | { kind: 'einfuegen'; definition: string }
  /**
   * „Beispiel ansehen“ of the Preisdatenbank, ↻ at the Baustein, its first proposal confirmed and
   * „Schätzpreise übernehmen“.
   */
  | { kind: 'schaetzpreis'; block: DemoBlock };

/** What says that a step is done, read from the state. */
export type DemoCondition =
  /** The window is open (the frame's dock says so: `DemoState.windows`). */
  | { kind: 'fenster'; window: DemoWindowKey }
  /** The project holds such a Baustein. */
  | { kind: 'eingefuegt'; block: DemoBlock }
  /** The example's project is open with its Vergabeeinheit. */
  | { kind: 'projekt'; name: string; unit: string }
  /** The Ablage holds these files. */
  | { kind: 'ablage'; files: readonly string[] }
  /** Every Baustein named has run in the last run and gave something on `gives` (`nodeState`). */
  | { kind: 'gelaufen'; blocks: readonly DemoBlock[]; gives: PortKind; all?: true }
  /** The main LV (`mainLvBlock`) ran and the LV holds positions. */
  | { kind: 'lv' }
  /**
   * A value of a position changed by hand, in the LV the main LV block gave: the manual layer is the
   * planner's, and `carryManual()` keeps it on every new run.
   */
  | { kind: 'vonHand' }
  /** A Prüfpunkt is set and confirmed (`runMarksOf().checkpoints`). */
  | { kind: 'pruefpunkt' }
  /** A Schätzpreis was taken over into the LV (its price determination says so). */
  | { kind: 'schaetzpreis' }
  /** The Baustein's result files include one file of each group of kinds (`resultFilesOf`). */
  | { kind: 'dateien'; block: DemoBlock; kinds: readonly (readonly string[])[] };

export interface DemoStep {
  /** Stable, English. */
  id: string;
  /** Short, German: the step's line in the list. */
  title: string;
  /** What the step shows and asks, German: two short sentences at most (the box at the marked place). */
  text: string;
  place: DemoPlace;
  /** The spot inside the place the box points at; without it the place itself (a sign, a window). */
  mark?: DemoMark;
  /** What „weiter“ does when the step is not done (NF4b). */
  action: DemoAction;
  done: DemoCondition;
}

/** What the conditions read: a snapshot of the stores (`demoStateNow()`). */
export interface DemoState {
  /** The open project's name, null without one. */
  projectName: string | null;
  /** Its Vergabeeinheiten (the Gewerke of the stack), by name. */
  units: readonly string[];
  /** The live graph of the open Spur (`useStore.workflow`). */
  workflow: Workflow;
  report: RunReport | null;
  /** The names of the files in the Ablage (`ablageOf`). */
  ablage: readonly string[];
  /** The positions of the open LV. */
  positions: readonly Position[];
  priceDetermination: PriceDetermination;
  /** Every Prüfpunkt and its state, by report id (`runMarksOf().checkpoints`). */
  checkpoints: ReadonlyMap<string, 'open' | 'confirmed'>;
  /** The kinds of a block's result files (`resultFilesOf`), by report id; asked only for blocks that ran. */
  resultKinds: (rid: string) => readonly string[];
  /** The windows open now: the frame's dock, not a store (`demoStateNow()` knows none). */
  windows: readonly DemoWindowKey[];
}

export interface DemoProgress {
  /** Per step, in order: done by the state. */
  done: readonly boolean[];
  /** How many are done. */
  count: number;
  /** The first step not done; `steps.length` when all are. */
  next: number;
  /** Every step is done. */
  finished: boolean;
}

/* ---------- the steps of the two examples ---------- */

const ROOMS: DemoBlock = { definition: 'liste', listType: 'raeume' };
const DOORS: DemoBlock = { definition: 'liste', listType: 'tueren' };
const OTHERS: DemoBlock = { definition: 'liste', listType: 'andere' };
const AREAS: DemoBlock = { definition: 'flaechengewerke' };
const FAN: DemoBlock = { definition: 'list2lv' };
const LV: DemoBlock = { definition: 'lv' };
const OUTPUT: DemoBlock = { definition: 'lv-ausgeben' };
const ESTIMATES: DemoBlock = { definition: 'schaetzpreise' };

/** NF4b: the value „weiter“ writes by hand, fictional, as a site measurement would give it. */
const BY_HAND: DemoAction = { kind: 'vonHand', value: 12.5, reason: 'Aufmaß auf der Baustelle' };

/** A GAEB file and a PDF. */
const GAEB_AND_PDF: readonly (readonly string[])[] = [['x81', 'x82', 'x83', 'x84', 'x86'], ['pdf']];

/** NF4: the left windows are closed when a demo starts; its first steps open them, each by its sign. */
const OPEN_WINDOWS = (): DemoStep[] => [
  {
    id: 'projekt',
    title: 'Den Projekt-Browser öffnen',
    text: 'Der Projekt-Browser zeigt das offene Projekt als Baum: seine Vergabeeinheiten und unter jeder ihre Workflows. Öffne ihn mit dem markierten Zeichen links.',
    place: { kind: 'schalter', window: 'projekt' },
    action: { kind: 'fenster', window: 'projekt' },
    done: { kind: 'fenster', window: 'projekt' },
  },
  {
    id: 'workflow',
    title: 'Das Fenster „Workflow“ öffnen',
    text: 'Das Fenster „Workflow“ listet die Bausteine des Workflows, der oben als Tab gewählt ist. Öffne es mit dem markierten Zeichen links.',
    place: { kind: 'schalter', window: 'workflow' },
    action: { kind: 'fenster', window: 'workflow' },
    done: { kind: 'fenster', window: 'workflow' },
  },
  {
    id: 'ablage',
    title: 'Das Fenster „Dateien“ öffnen',
    text: 'Das Fenster „Dateien“ zeigt die Ablage: die Dateien des Projekts, jede an IN eines Workflows. Öffne es links: die Dateien der Demo liegen schon darin.',
    place: { kind: 'schalter', window: 'dateien' },
    action: { kind: 'fenster', window: 'dateien' },
    done: { kind: 'fenster', window: 'dateien' },
  },
];

const LERCHENBUEHL: readonly DemoStep[] = [
  ...OPEN_WINDOWS(),
  {
    id: 'raumliste',
    title: 'Die Raumliste lesen',
    text: 'Der Baustein „Liste“ liest eine Tabelle, die an IN ankommt: hier die Raumliste. Klick in „Eigenschaften“ auf ↻, dann liest er sie.',
    place: { kind: 'baustein', block: ROOMS },
    mark: 'aktualisieren',
    action: { kind: 'aktualisieren', blocks: [ROOMS] },
    done: { kind: 'gelaufen', blocks: [ROOMS], gives: 'list' },
  },
  {
    id: 'liste',
    title: 'Die Türliste lesen',
    text: 'Auch die Türliste liest ein Baustein „Liste“; eine leere Zelle bleibt dabei leer, nie 0. Klick auf ↻.',
    place: { kind: 'baustein', block: DOORS },
    mark: 'aktualisieren',
    action: { kind: 'aktualisieren', blocks: [DOORS] },
    done: { kind: 'gelaufen', blocks: [DOORS], gives: 'list' },
  },
  {
    id: 'flaechen',
    title: '„Flächengewerke“: Positionen aus den Räumen',
    text: '„Flächengewerke“ macht aus der Raumliste Positionen, die Mengen aus Fläche und Umfang je Raum. Klick auf ↻.',
    place: { kind: 'baustein', block: AREAS },
    mark: 'aktualisieren',
    action: { kind: 'aktualisieren', blocks: [AREAS] },
    done: { kind: 'gelaufen', blocks: [AREAS], gives: 'positions' },
  },
  {
    id: 'positionsfaecher',
    title: '„Listen → Positionen“: Gruppieren, dann Text',
    text: '„Listen → Positionen“ macht aus einer Liste Positionen: unter „Gruppieren“ trennt eine Spalte oder wird Zulage, unter „Text“ steht die Vorlage. Klick auf ↻.',
    place: { kind: 'baustein', block: FAN },
    mark: 'aktualisieren',
    action: { kind: 'aktualisieren', blocks: [FAN] },
    done: { kind: 'gelaufen', blocks: [FAN], gives: 'positions' },
  },
  {
    id: 'lv',
    title: 'Das LV erzeugen',
    text: 'Der Baustein „Leistungsverzeichnis“ nimmt alle Positionen auf, die bei ihm ankommen. Klick auf „LV erzeugen“: das LV wird aus allem gerechnet, was geladen ist.',
    place: { kind: 'baustein', block: LV },
    mark: 'lv-erzeugen',
    action: { kind: 'lv-erzeugen' },
    done: { kind: 'lv' },
  },
  {
    id: 'von-hand',
    title: 'Das LV: Herkunft und Änderung von Hand',
    text: 'In der Mitte steht das LV: wähl eine Position, und „Eigenschaften“ zeigt, woher ihre Menge kommt. Ändere eine Menge von Hand, mit Grund: jeder neue Lauf behält sie.',
    place: { kind: 'baustein', block: LV },
    mark: 'mitte',
    action: BY_HAND,
    done: { kind: 'vonHand' },
  },
  {
    id: 'pruefpunkt',
    title: 'Einen Prüfpunkt setzen und bestätigen',
    text: 'Hinter einem Prüfpunkt gilt alles als „ungeprüft“, bis du sein Ergebnis bestätigst. Schalte hier „Prüfpunkt ◆ am Ausgang“ ein, dann klick auf „bestätigen“.',
    // The Prüfpunkt is set in „Eigenschaften“ wherever the block is chosen (14 Dec 2026): no Baukasten view needed.
    place: { kind: 'baustein', block: FAN },
    mark: 'pruefpunkt',
    action: { kind: 'pruefpunkt', block: FAN },
    done: { kind: 'pruefpunkt' },
  },
  {
    id: 'schaetzpreise',
    title: '„Schätzpreise“ einfügen',
    text: 'Im Baukasten setzt du Bausteine in einen Workflow. Öffne ihn oben und füg im Workflow „LV zusammenstellen“ mit „Baustein hinzufügen“ „Schätzpreise“ hinter dem LV ein.',
    place: { kind: 'schalter', window: 'baukasten' },
    action: { kind: 'einfuegen', definition: 'schaetzpreise' },
    done: { kind: 'eingefuegt', block: ESTIMATES },
  },
  {
    id: 'schaetzpreis',
    title: 'Einen Schätzpreis ins LV übernehmen',
    text: '„Schätzpreise“ schlägt Preise aus der Preisdatenbank vor; für die Demo dort „Beispiel ansehen“. Klick auf ↻, bestätige einen Vorschlag, dann „Schätzpreise übernehmen“.',
    place: { kind: 'baustein', block: ESTIMATES, orElse: { kind: 'seite', page: 'preisdatenbank' } },
    mark: 'mitte',
    action: { kind: 'schaetzpreis', block: ESTIMATES },
    done: { kind: 'schaetzpreis' },
  },
  {
    id: 'ausgeben',
    title: '„LV ausgeben“: GAEB und PDF',
    text: '„LV ausgeben“ schreibt das LV in Dateien, hier als GAEB-Datei und als PDF. Klick auf ↻.',
    place: { kind: 'baustein', block: OUTPUT },
    mark: 'aktualisieren',
    action: { kind: 'aktualisieren', blocks: [OUTPUT] },
    done: { kind: 'dateien', block: OUTPUT, kinds: GAEB_AND_PDF },
  },
];

const KIEBITZHANG: readonly DemoStep[] = [
  ...OPEN_WINDOWS(),
  {
    id: 'raumliste',
    title: 'Die Raumliste lesen',
    text: 'Der Baustein „Liste“ liest eine Tabelle, die an IN ankommt: hier die Raumliste. Klick in „Eigenschaften“ auf ↻, dann liest er sie.',
    place: { kind: 'baustein', block: ROOMS },
    mark: 'aktualisieren',
    action: { kind: 'aktualisieren', blocks: [ROOMS] },
    done: { kind: 'gelaufen', blocks: [ROOMS], gives: 'list' },
  },
  {
    id: 'listen',
    title: 'Türliste und Treppenläufe lesen',
    text: 'Türliste und Treppenläufe liest je ein Baustein „Liste“; eine leere Zelle bleibt dabei leer, nie 0. Klick an beiden auf ↻.',
    place: { kind: 'baustein', block: DOORS },
    mark: 'aktualisieren',
    action: { kind: 'aktualisieren', blocks: [DOORS, OTHERS] },
    done: { kind: 'gelaufen', blocks: [DOORS, OTHERS], gives: 'list' },
  },
  {
    id: 'flaechen',
    title: '„Flächengewerke“: das Gewerk als Eigenschaft',
    text: '„Flächengewerke“ macht aus der Raumliste Positionen; für welches Gewerk, steht in seinen „Eigenschaften“. Klick auf ↻.',
    place: { kind: 'baustein', block: AREAS },
    mark: 'aktualisieren',
    action: { kind: 'aktualisieren', blocks: [AREAS] },
    done: { kind: 'gelaufen', blocks: [AREAS], gives: 'positions' },
  },
  {
    id: 'positionsfaecher',
    title: '„Listen → Positionen“ je Gliederungspunkt',
    text: 'Je ein Baustein „Listen → Positionen“ macht die Positionen eines Gliederungspunkts. Klick an jedem auf ↻; das Fenster „Workflow“ listet sie.',
    place: { kind: 'baustein', block: { definition: 'list2lv', title: 'Spachtelarbeiten' } },
    mark: 'aktualisieren',
    action: { kind: 'aktualisieren', blocks: [FAN], all: true },
    done: { kind: 'gelaufen', blocks: [FAN], gives: 'positions', all: true },
  },
  {
    id: 'lv',
    title: 'Das LV erzeugen',
    text: 'Der Baustein „Leistungsverzeichnis“ nimmt alle Positionen auf, die bei ihm ankommen. Klick auf „LV erzeugen“: das LV wird aus allem gerechnet, was geladen ist.',
    place: { kind: 'baustein', block: LV },
    mark: 'lv-erzeugen',
    action: { kind: 'lv-erzeugen' },
    done: { kind: 'lv' },
  },
  // B5.24: the step „Allgemeines aus dem Leistungsfächer“ went with the Leistungsfächer (postponed, it
  // does not run); the example no longer holds it.
  {
    id: 'von-hand',
    title: 'Das LV: Herkunft und Änderung von Hand',
    text: 'In der Mitte steht das LV: wähl eine Position, und „Eigenschaften“ zeigt, woher ihre Menge kommt. Ändere eine Menge von Hand, mit Grund: jeder neue Lauf behält sie.',
    place: { kind: 'baustein', block: LV },
    mark: 'mitte',
    action: BY_HAND,
    done: { kind: 'vonHand' },
  },
  {
    id: 'ausgeben',
    title: '„LV ausgeben“: GAEB und PDF',
    text: '„LV ausgeben“ schreibt das LV in Dateien, hier als GAEB-Datei und als PDF. Klick auf ↻.',
    place: { kind: 'baustein', block: OUTPUT },
    mark: 'aktualisieren',
    action: { kind: 'aktualisieren', blocks: [OUTPUT] },
    done: { kind: 'dateien', block: OUTPUT, kinds: GAEB_AND_PDF },
  },
];

const STEPS: Partial<Record<ExampleId, readonly DemoStep[]>> = {
  lerchenbuehl: LERCHENBUEHL,
  kiebitzhang: KIEBITZHANG,
};

/** The steps of an example's guided demo; empty for an example that has none. */
export function demoSteps(example: ExampleId): readonly DemoStep[] {
  return STEPS[example] ?? [];
}

/** The examples that have a guided demo. */
export function demoExamples(): ExampleId[] {
  return Object.keys(STEPS) as ExampleId[];
}

/* ---------- the conditions ---------- */

/** The blocks of the graph a step names, in the order of `allBlocks`. */
export function demoBlocksIn(root: Workflow, which: DemoBlock): FoundBlock[] {
  return allBlocks(root).filter(
    (f) =>
      f.block.definition === which.definition &&
      (which.listType === undefined || f.block.config.listType === which.listType) &&
      (which.title === undefined || f.block.config.title === which.title),
  );
}

/** Ran in the last run and gave something on `port` — the node's own state says so. */
function gave(state: DemoState, f: FoundBlock, port: PortKind): boolean {
  const z = nodeState({ workflow: workflowAtPath(state.workflow, f.path), report: state.report, path: f.path }, f.block.id);
  return z.ran && z.results.some((r) => r.port === port && r.count > 0);
}

const live = (state: DemoState) => state.positions.filter((p) => !p.flags.isRemoved);

/** Whether the state says the condition holds. */
export function demoConditionMet(condition: DemoCondition, state: DemoState): boolean {
  switch (condition.kind) {
    case 'fenster':
      return state.windows.includes(condition.window);
    case 'eingefuegt':
      return demoBlocksIn(state.workflow, condition.block).length > 0;
    case 'projekt':
      return state.projectName === condition.name && state.units.includes(condition.unit);
    case 'ablage':
      return condition.files.every((f) => state.ablage.includes(f));
    case 'gelaufen': {
      const found = condition.blocks.map((b) => demoBlocksIn(state.workflow, b));
      if (found.some((f) => f.length === 0)) return false;
      return found.every((f) => (condition.all ? f.every((x) => gave(state, x, condition.gives)) : f.some((x) => gave(state, x, condition.gives))));
    }
    case 'lv': {
      const main = mainLvBlock(state.workflow);
      return !!main && gave(state, main, 'lv') && live(state).length > 0;
    }
    case 'vonHand': {
      const main = mainLvBlock(state.workflow);
      return !!main && gave(state, main, 'lv') && live(state).some((p) => Object.keys(p.overrides).length > 0);
    }
    case 'pruefpunkt':
      return [...state.checkpoints.values()].includes('confirmed');
    case 'schaetzpreis':
      return live(state).some((p) => p.unitPrice !== null && state.priceDetermination[p.key]?.at(-1)?.art === 'schaetzpreis');
    case 'dateien': {
      const found = demoBlocksIn(state.workflow, condition.block).filter((f) => state.report?.ran.includes(reportId(f.path, f.block.id)));
      return found.some((f) => {
        const kinds = state.resultKinds(reportId(f.path, f.block.id));
        return condition.kinds.every((group) => group.some((k) => kinds.includes(k)));
      });
    }
  }
}

/** Which steps the state says are done, and the first that is not. */
export function demoProgress(steps: readonly DemoStep[], state: DemoState): DemoProgress {
  const done = steps.map((s) => demoConditionMet(s.done, state));
  const next = done.indexOf(false);
  const count = done.filter(Boolean).length;
  return { done, count, next: next === -1 ? steps.length : next, finished: steps.length > 0 && count === steps.length };
}

/* ---------- the place ---------- */

/** A step's place in the open project: a window, a page, or a Baustein found in the graph (its path and id). */
export type DemoTarget =
  | { kind: 'schalter'; window: DemoWindowKey }
  | { kind: 'fenster'; window: DemoWindowKey }
  | { kind: 'seite'; page: string }
  | { kind: 'baustein'; path: readonly string[]; id: string; settings: boolean };

/** Where „Zeig mir, wo“ goes for a step now; null when the project has nothing to point at. */
export function demoTarget(place: DemoPlace, root: Workflow): DemoTarget | null {
  if (place.kind === 'schalter' || place.kind === 'fenster') return { kind: place.kind, window: place.window };
  if (place.kind === 'seite') return { kind: 'seite', page: place.page };
  const f = demoBlocksIn(root, place.block)[0];
  if (f) return { kind: 'baustein', path: f.path, id: f.block.id, settings: place.settings === true };
  return place.orElse ? demoTarget(place.orElse, root) : null;
}
