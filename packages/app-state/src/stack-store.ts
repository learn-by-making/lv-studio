/**
 * The project stack in the app: which Spur is open, and the bridge between
 * the stack (`@lv-studio/stapel`, pure) and the one-LV engine (`useStore`).
 *
 * `useStore` keeps holding exactly one project — the open Spur's. Switching
 * Spur writes that project (and its workflow) back into the stack and loads
 * the next one, so every existing action, the log, locks and manual values
 * keep working unchanged inside a Spur. Nothing here re-implements engine
 * behaviour; the stack is changed only through the package's functions.
 */
import { sha256Text } from '@lv-studio/archive';
import { appendLog, parseProject, serializeProject } from '@lv-studio/core';
import { countConflicts, type Project, type SlotSourceKind } from '@lv-studio/lv-model';
import {
  type OutputName,
  acknowledge,
  addTrack,
  createStack,
  fileKind,
  type Result,
  type TradeInput,
  withLog,
  type CatchUp,
  type PhaseDirection,
  createPhase,
  removePhase,
  renamePhase,
  renameTrade,
  movePhase,
  type ProjectStack,
  setWorkflowPhase,
  setWorkflowPhaseLock,
  type ProjectTemplateKey,
  parse,
  publish,
  sourceBlocks,
  type Step,
  serialize,
  setContent,
  setLastRun,
  setModule,
  setSteps,
  setWorkflow,
  trackById,
  type RunMemory,
  trackTitle,
  type When,
  type WorkflowFacts,
  wrapGbn,
  lvTracks,
  isLvTrack,
} from '@lv-studio/stapel';
import { addDefaultWorkflow, addEmptyWorkflow, blockFingerprint, innerWorkflow, WORKFLOW_NODE_ID, type Workflow } from '@lv-studio/workflow';
import { create } from 'zustand';
import { folderHooks } from './folder-hooks.js';
import { graphLockProblem } from './graph-lock.js';
import { projectWithWorkState } from './work-state.js';
import { contractFromContent, constructionSave, constructionMoveSources, emptyConstruction } from './construction/construction.js';
import { stepsForTrack } from './fahrplan.js';
import { nodeStates, runMarksOf } from './node-state.js';
import { fingerprintFilesNow, slotOfBlock } from './stands.js';
import { useStore } from './store.js';

export type ProjectView = 'stapel' | 'matrix' | 'aufgaben';

type EngineState = ReturnType<typeof useStore.getState>;

/** Why `workflowAddEmpty` refuses outside an LV track. */
export const EMPTY_WORKFLOW_NOT_LV = 'Ein leerer Workflow lässt sich nur in der LV-Erstellung eines Gewerks anlegen.';

export interface StackState {
  stack: ProjectStack | null;
  activeTrack: string | null;
  activeTrade: string | null;
  /**
   * The workflow (Workflow node) of the open LV track whose tab is shown (`lvprojekt/4`), or null:
   * then the first. Set by `openTrack(id, [node])`, which also opens the Baukasten there.
   */
  activeNode: string | null;
  projectView: ProjectView;
  /** The open Spur's project as it was loaded into `useStore`, to tell an edit from a visit. */
  loaded: string | null;
  /** The last refusal or problem, in German, for the app to show. */
  message: string | null;
  /** Who acts, for the log. */
  who: string;
  /** The clock. Replaceable so tests are deterministic. */
  now: () => string;

  newProject: (
    template: ProjectTemplateKey,
    name: string,
    trades: (string | TradeInput)[],
  ) => void;
  /** Open a `.lvstudio` (or older `.lvprojekt`) — or a classic `.gbn`, wrapped into a new stack. */
  loadStack: (text: string, fileName?: string) => Result;
  /** The `.lvstudio` text, with the open Spur written back first. */
  saveStack: () => string;
  /**
   * Open a Spur. `nodePath`: where to stand inside its graph — the Baukasten path (`kitPath`) is
   * set to it and its first id becomes `activeNode` (a workflow of the LV track). Without it, a
   * switch to another Spur forgets the node; staying on the same Spur keeps it.
   */
  openTrack: (trackId: string, nodePath?: readonly string[]) => boolean;
  /** Write the open Spur's project and workflow back into the stack (no switch). */
  zurueckschreiben: () => void;
  /**
   * Add an empty workflow with a free name to the open LV track (`addEmptyWorkflow`): a
   * Workflow node without a kind, only Eingang and Ausgang inside, at the end of the tabs. Written
   * into the engine and back into the stack, like „+ Workflow“. Does not open its tab. Refused,
   * with the reason in `message`, outside an LV track, while the graph is locked, or without a name.
   */
  workflowAddEmpty: (name: string) => { ok: true; id: string } | { ok: false; reason: string };
  /**
   * Add the fertigen Workflow `id` (`addDefaultWorkflow`, NE6.1) to the open LV track as a Workflow node
   * without a kind, at the end of the tabs, not wired outside; as `workflowAddEmpty` otherwise.
   */
  workflowAddDefault: (id: string) => { ok: true; id: string } | { ok: false; reason: string };
  /** Hand the open Spur's LV on as a new revision. Call after an LV recompute. False when nothing changed. */
  publishCurrentTrack: (output: OutputName, occasion: string) => Promise<boolean>;
  nachgezogen: (trackId: string, output?: OutputName) => void;
  /**
   * Take an incoming output into the open Spur, where the engine knows how: the
   * Gewerk's LV into its Vergabe, the Vergabe's Auftrag into the Abrechnung. Logged, then marked
   * as caught up. `null` when this output is not one the engine takes (the layout decides).
   */
  inflowAdopt: (n: CatchUp) => { ok: true; text: string } | { ok: false; reason: string } | null;
  /** The Gewerk's Bau Spur (the Abrechnung), created when missing. Returns its id, or null with `meldung` set. */
  constructionTrackFor: (trade: string) => string | null;
  setStepsActive: (steps: Step[]) => void;
  setProjectView: (view: ProjectView) => void;
  setActiveTrade: (trade: string | null) => void;
  /**
   * Switch a module on or off for the project: its blocks leave (or come back
   * into) every Spur's workflow, rewired through `connectionProblem()`.
   * Returns the German report lines, or the refusal.
   */
  moduleSwitch: (module: string, on: boolean) => { ok: boolean; report: string[] };
  /**
   * The IFC text read in each Spur this session. Not saved (a project keeps
   * what was taken from a model, not the model); used to hand the model back
   * when the Spur is opened again.
   */
  ifcPerTrack: Record<string, { name: string; text: string }>;
  /**
   * Apply any pure function of the package, e.g.
   * `aendere((s, w) => addNotiz(s, spur, { text }, w))`. Returns the refusal
   * reason, or null. The one door for changes the store has no action for.
   *
   * A change is the planner's work on project level (a Gewerk, a phase, an Offener Punkt, a date, the
   * Ablage …), so it marks the project unsaved (`markUnsaved`): the one flag the browser's question
   * before closing and the backup read (NB2). `{ edit: false }` for bookkeeping that is no change of
   * the planner's (a revision passed on after a run, the folder's manifest read back).
   */
  aendere: (fn: (stack: ProjectStack, when: When) => ProjectStack | Result, how?: { edit?: boolean }) => string | null;
  /*
   * The phases of the project: each a pure function of `@lv-studio/stapel`, one
   * log line each. A refusal comes back as its German reason and stands in `meldung`. Changes to
   * the stack have no undo stack (the LV's undo lives in the open Spur's project); the log keeps
   * every step.
   */
  /** Add a phase (at the end, or after `nach`). Returns its id, or `null` with `meldung` set. */
  phaseCreate: (name: string, after?: string) => string | null;
  /** Rename a phase. Returns the refusal reason, or null. */
  phaseUmbenennen: (id: string, name: string) => string | null;
  /** Move a phase one place. Returns the refusal reason, or null. */
  phaseMove: (id: string, direction: PhaseDirection) => string | null;
  /** Remove an empty phase. Returns the refusal reason („enthält 3 Workflows: …“), or null. */
  phaseRemove: (id: string) => string | null;
  /**
   * Rename a Vergabeeinheit (`renameTrade`, NF6): one log line, the project unsaved. Everything that shows
   * the name reads it from the stack; the engine's note of the open Workflow (`trackContext`: its VE and
   * title, which exports and file names carry) follows at once, and so does the VE's folder in a connected
   * project folder (`followTradeRenames`). Returns the refusal reason (an empty name,
   * one another VE has), or null.
   */
  tradeRename: (id: string, name: string) => string | null;
  /** Put a workflow (Spur) into a phase of the project. Returns the refusal reason, or null. */
  workflowPhaseSet: (trackId: string, phaseId: string) => string | null;
  /** Lock or unlock a workflow's phase (`setWorkflowPhaseLock`). Returns the refusal reason, or null. */
  workflowPhaseLockSet: (trackId: string, locked: boolean) => string | null;
}

/**
 * The project has work that is not saved: the one flag (`useStore.dirty`) every change goes through,
 * of the LV and of the project level alike. The browser asks before the tab closes, and the backup is written.
 */
export function markUnsaved(): void {
  useStore.setState({ dirty: true, saved: false });
}

function isResult(x: ProjectStack | Result): x is Result {
  return 'ok' in x;
}

/** The project as a plain JSON value, the form a Spur keeps as `inhalt`. */
export function contentFrom(project: Project): unknown {
  return JSON.parse(serializeProject(project));
}

/** Parse and migrate a Spur's `inhalt` back into a project. Throws `ProjectFormatError`. */
export function projectFrom(content: unknown): Project {
  return parseProject(JSON.stringify(content));
}

/** What the LV checksum is taken over: titles and positions, not the log or the settings. */
export function lvText(project: Project): string {
  return JSON.stringify({ titles: project.titles, positions: project.positions });
}

/**
 * The counted facts of the open workflow, from the engine state. Counted
 * the way the process line of the LV counts, so the
 * Fahrplan of a Spur and the process line of the LV say the same thing.
 */
export function factsFromStore(s: EngineState): WorkflowFacts {
  const live = (s.project?.positions ?? []).filter((p) => !p.flags.isRemoved);
  const liveKeys = new Set(live.map((p) => p.key));
  const rules = Object.values(s.settings.rules).filter(
    (r) => r.value != null && !r.confirmed,
  ).length;
  const checks = s.workflow.blocks.some((b) => b.definition === 'mengencheck')
    ? Object.values(s.checkRules).filter((r) => r.value != null && !r.confirmed).length
    : 0;
  const notes = s.notes.filter((n) => n.active);
  return {
    sourcesLoaded: sourcesLoaded(s),
    presetsOpen: rules + checks,
    positions: live.length,
    conflicts: countConflicts(live),
    findings: (s.checkResult?.findings ?? []).filter((f) => liveKeys.has(f.at.positionKey)).length,
    withoutPrice: live.filter((p) => p.unitPrice == null).length,
    textsFilled: notes.filter((n) => n.text.trim()).length,
    textsEmpty: notes.filter((n) => !n.text.trim()).length,
  };
}

/**
 * Whether the engine holds data for a slot. A full record, so a new slot kind without an answer is
 * a compile error. Door rows read from the model do not count: the IFC slot has its own answer.
 */
const SLOT_LOADED: Readonly<Record<SlotSourceKind, (s: EngineState) => boolean>> = {
  raumliste: (s) => s.rooms.length > 0,
  tuerliste: (s) => s.openings.some((o) => o.source !== 'ifc'),
  einbauten: (s) => s.fixtures.length > 0,
  ifc: (s) => s.bim.data !== null,
  // Since KA6 no list is held per project: „Listen → Positionen“ reads the Liste on its wire.
  liste: () => false,
  // Since B5.24 nor is a component list: the Mengenfächer reads the Liste on its wire.
  mengenfaecher: () => false,
};

/**
 * Source blocks that hold data. Counted over `quellBloecke()` of the package,
 * so a „Listen → LV" or Mengenfächer block that reads its own file counts as a
 * source.
 */
export function sourcesLoaded(s: EngineState): number {
  let n = 0;
  for (const b of sourceBlocks(s.workflow)) {
    const slot = slotOfBlock(b);
    // A block that holds its file: loaded when it holds one; a „Liste“ also by the list of its kind.
    const held = (s.blockFiles[b.id]?.length ?? 0) > 0;
    const loaded = slot ? SLOT_LOADED[slot](s) || (b.definition === 'liste' && held) : held;
    if (loaded) n += 1;
  }
  return n;
}

/**
 * The stack with the open Spur's project and workflow folded in, as `zurueckschreiben` writes it back;
 * `loaded` is the open project's text after the fold. Writes nothing.
 */
function foldOpenTrack(stack: ProjectStack, activeTrack: string, loaded: string | null, w: When): { stack: ProjectStack; loaded: string | null } {
  const engine = useStore.getState();
  let out = stack;
  let now = loaded;
  const project = projectWithWorkState(engine);
  if (project) {
    const text = serializeProject(project);
    // A visit is not an edit: an untouched fresh project is not stored as content.
    if (text !== loaded) {
      out = setContent(out, activeTrack, contentFrom(project), w);
      now = text;
    }
  }
  return { stack: setWorkflow(out, activeTrack, engine.workflow, w), loaded: now };
}

/**
 * The whole project as `saveStack` would write it (every Gewerk, Workflow and LV, the open Spur folded
 * in), without writing anything back into the store: what the backup keeps (NB2). Null without a project.
 */
export function stackWithOpenTrack(): ProjectStack | null {
  const { stack, activeTrack, loaded, now, who } = useStack.getState();
  if (!stack) return null;
  if (!activeTrack || !stack.tracks.some((t) => t.id === activeTrack)) return stack;
  return foldOpenTrack(stack, activeTrack, loaded, { now: now(), who }).stack;
}

/** The open project as a Spur keeps it: with the working state folded in. */
function folded(): string | null {
  const project = projectWithWorkState(useStore.getState());
  return project ? serializeProject(project) : null;
}

export const useStack = create<StackState>((set, get) => {
  const when = (): When => ({ now: get().now(), who: get().who });

  /** Read a Spur's model again and put the takeoff picks back. */
  function ifcBack(ifc: { name: string; text: string }): void {
    const selection = useStore.getState().workStateBim;
    // Read back, not loaded: no Stand; the call stays synchronous then.
    void useStore.getState().readIfc(ifc.text, ifc.name, { restore: true });
    const bim = useStore.getState().bim;
    if (selection && bim.model) {
      if (selection.pickedType) useStore.getState().setBimType(selection.pickedType);
      useStore.setState((st) => ({
        bim: {
          ...st.bim,
          pickedFields: selection.pickedFields,
          filters: selection.filters,
          includeUnclear: selection.includeUnclear,
        },
      }));
    }
    // Reading back is not news for the planner.
    useStore.setState({ toasts: [] });
  }

  /** Load a Spur's content into the engine. */
  function load(stack: ProjectStack, trackId: string): void {
    const track = trackById(stack, trackId);
    const title = trackTitle(stack, track);
    // No Spur is active while the engine changes, so a Fahrplan subscription
    // cannot write the incoming project's steps onto the Spur just left.
    set({ activeTrack: null });
    const engine = useStore.getState();
    if (track.content !== undefined) {
      const project = projectFrom(track.content);
      engine.loadProject(project, `${title}.gbn`);
      // loadProject fills a missing sourceFile with the file name; a Spur is no
      // file, and that field names the source list, so keep it as it was.
      const loadedProject = useStore.getState().project;
      if (project.sourceFile === undefined && loadedProject) {
        const { sourceFile: _ohne, ...rest } = loadedProject;
        useStore.setState({ project: rest });
      }
    } else {
      engine.newProject();
      const fresh = useStore.getState().project;
      if (fresh) useStore.setState({ project: { ...fresh, name: stack.name } });
    }
    useStore.setState({
      workflow: track.workflow,
      // The Baukasten starts on the new Spur's top level: tracks share node ids
      // (`wf-texts` in every Gewerk), so the old path would name a node here.
      kitPath: [],
      // The last run belonged to the Spur just left; this Spur's own is in `spur.lastRun`.
      runReport: null,
      runFingerprints: null,
      // Which Spur and Gewerk the engine now holds: Kosten names its LV by it,
      // the Hinweistabelle fills its „Spur" column.
      trackContext: {
        track: trackId,
        trade: stack.trades.find((g) => g.id === track.trade)?.name ?? null,
        name: title,
      },
    });
    // The model read in this Spur earlier in the session comes back; after a
    // reopen there is none, and the store says „IFC erneut laden".
    const ifc = get().ifcPerTrack[trackId];
    if (ifc) ifcBack(ifc);
    set({
      activeTrack: trackId,
      // The open tab of the Spur just left is no tab here.
      activeNode: null,
      activeTrade: track.trade ?? get().activeTrade,
      loaded: folded(),
      message: null,
    });
    if (track.phase === 'bau' && track.trade) constructionMove(track.id, track.trade);
  }

  /**
   * The Gewerk's Abrechnung moves into its Bau Spur on the first opening: exactly one
   * other Spur with a state, and an empty Bau Spur. Anything else moves nothing and is said.
   */
  function constructionMove(trackId: string, trade: string): void {
    const stack = get().stack;
    if (!stack) return;
    const sources = constructionMoveSources(stack.tracks, trade);
    if (sources.length === 0) return;
    const title = (id: string) => trackTitle(stack, trackById(stack, id));
    const own = constructionSave(useStore.getState());
    const q = sources[0];
    if (sources.length === 1 && q && !own) {
      const text = `Abrechnung aus „${title(q.id)}“ in den Workflow Abrechnung umgezogen`;
      const engine = useStore.getState();
      useStore.setState({
        construction: { ...emptyConstruction(), ...q.bau },
        constructionHint: text,
        dirty: true,
        saved: false,
        ...(engine.project ? { project: { ...engine.project, log: appendLog(engine.project.log, 'edit', `Abrechnung: ${text}`, get().now()) } } : {}),
      });
      const source = trackById(stack, q.id);
      // Read through the project format, so a content of an older `.gbn` comes under today's names.
      const content = projectFrom(source.content);
      const { billing: _weg, ...rest } = content.workState;
      const out = withLog(setContent(stack, q.id, { ...content, workState: rest }, when()), when(), text, trackId);
      set({ stack: out });
      get().zurueckschreiben();
      return;
    }
    const names = sources.map((x) => `„${title(x.id)}“`).join(', ');
    useStore.setState({
      constructionHint: own
        ? `Auch ${names} ${sources.length === 1 ? 'hat' : 'haben'} einen Abrechnungsstand. Er bleibt dort; nichts wurde zusammengeführt.`
        : `${names} haben je einen Abrechnungsstand. Keiner wurde übernommen, nichts wurde zusammengeführt: bitte prüfen, welcher gilt.`,
    });
  }

  return {
    stack: null,
    activeTrack: null,
    activeTrade: null,
    activeNode: null,
    projectView: 'stapel',
    loaded: null,
    message: null,
    who: 'Testnutzer',
    now: () => new Date().toISOString(),
    ifcPerTrack: {},

    newProject: (template, name, trades) => {
      const stack = createStack({ name, template: template, trades: trades, now: get().now(), who: get().who });
      set({
        stack,
        activeTrack: null,
        activeTrade: stack.trades[0]?.id ?? null,
        activeNode: null,
        loaded: null,
        projectView: 'stapel',
        ifcPerTrack: {},
      });
      const first = lvTracks(stack)[0] ?? stack.tracks[0];
      if (first) load(stack, first.id);
    },

    loadStack: (text, fileName) => {
      let stack: ProjectStack;
      try {
        if (fileKind(text) === 'gbn') {
          // Validate and migrate with the .gbn reader first; the stack keeps the migrated project.
          const project = parseProject(text);
          stack = wrapGbn(contentFrom(project), {
            now: get().now(),
            who: get().who,
            ...(fileName ? { filename: fileName } : {}),
          });
        } else {
          stack = parse(text);
        }
      } catch (error) {
        const reason =
          error instanceof Error ? error.message : 'Die Datei konnte nicht gelesen werden.';
        set({ message: reason });
        return { ok: false, reason: reason };
      }
      set({
        stack,
        activeTrack: null,
        activeTrade: stack.trades[0]?.id ?? null,
        activeNode: null,
        loaded: null,
        ifcPerTrack: {},
      });
      const first =
        lvTracks(stack).find((s) => s.content !== undefined) ??
        lvTracks(stack)[0] ??
        stack.tracks[0];
      if (first) {
        try {
          load(stack, first.id);
        } catch (error) {
          set({
            message: error instanceof Error ? error.message : 'Der Inhalt des Workflows ist unlesbar.',
          });
        }
      }
      return { ok: true, stack: get().stack ?? stack };
    },

    zurueckschreiben: () => {
      const { stack, activeTrack, loaded } = get();
      if (!stack || !activeTrack) return;
      const engine = useStore.getState();
      let out = stack;
      // The model text stays in memory for this Spur, never in the file.
      if (engine.ifcSource && get().ifcPerTrack[activeTrack]?.text !== engine.ifcSource.text) {
        set({ ifcPerTrack: { ...get().ifcPerTrack, [activeTrack]: engine.ifcSource } });
      }
      const folded = foldOpenTrack(out, activeTrack, loaded, when());
      if (folded.loaded !== loaded) set({ loaded: folded.loaded });
      out = folded.stack;
      if (out !== stack) set({ stack: out });
    },

    workflowAddEmpty: (name) => {
      const refuse = (reason: string) => {
        set({ message: reason });
        return { ok: false as const, reason };
      };
      const { stack, activeTrack } = get();
      const track = stack?.tracks.find((t) => t.id === activeTrack);
      if (!track || !isLvTrack(track)) return refuse(EMPTY_WORKFLOW_NOT_LV);
      const locked = graphLockProblem();
      if (locked) return refuse(locked);
      const r = addEmptyWorkflow(useStore.getState().workflow, name);
      if (!r.ok) return refuse(r.reason);
      useStore.setState({ workflow: r.workflow, dirty: true, saved: false });
      get().zurueckschreiben();
      set({ message: null });
      return { ok: true, id: r.id };
    },

    workflowAddDefault: (id) => {
      const refuse = (reason: string) => {
        set({ message: reason });
        return { ok: false as const, reason };
      };
      const { stack, activeTrack } = get();
      const track = stack?.tracks.find((t) => t.id === activeTrack);
      if (!track || !isLvTrack(track)) return refuse(EMPTY_WORKFLOW_NOT_LV);
      const locked = graphLockProblem();
      if (locked) return refuse(locked);
      const r = addDefaultWorkflow(useStore.getState().workflow, id);
      if (!r.ok) return refuse(r.reason);
      useStore.setState({ workflow: r.workflow, dirty: true, saved: false });
      get().zurueckschreiben();
      set({ message: null });
      return { ok: true, id: r.id };
    },

    saveStack: () => {
      get().zurueckschreiben();
      const { stack } = get();
      if (!stack) throw new Error('Kein Projekt geöffnet.');
      return serialize(stack);
    },

    openTrack: (trackId, nodePath) => {
      const { stack, activeTrack } = get();
      if (!stack) return false;
      const target = stack.tracks.find((s) => s.id === trackId);
      if (!target) {
        set({ message: 'Dieser Workflow ist nicht im Projekt.' });
        return false;
      }
      // Where to stand in the graph: the node becomes the shown workflow, the Baukasten opens there.
      const standIn = () => {
        if (nodePath === undefined) return;
        set({ activeNode: nodePath[0] ?? null });
        useStore.getState().kitJump(nodePath);
      };
      if (trackId === activeTrack) {
        standIn();
        return true;
      }
      if (target.content !== undefined) {
        // Refuse before writing anything back: a broken target must not cost the open Spur.
        try {
          projectFrom(target.content);
        } catch (error) {
          set({
            message: error instanceof Error ? error.message : 'Der Inhalt des Workflows ist unlesbar.',
          });
          return false;
        }
      }
      // A switch of the Spur is no save: unsaved work of the Spur just left stays unsaved in the project.
      const unsaved = useStore.getState().dirty;
      get().zurueckschreiben();
      load(get().stack ?? stack, trackId);
      if (unsaved) useStore.setState({ dirty: true, saved: false });
      set({ activeNode: null });
      standIn();
      return true;
    },

    publishCurrentTrack: async (output, occasion) => {
      const { stack, activeTrack } = get();
      const project = useStore.getState().project;
      if (!stack || !activeTrack || !project) return false;
      const checksum = await sha256Text(lvText(project));
      // The stack may have moved on while hashing; publish onto the current one.
      const current = get().stack ?? stack;
      const out = publish(current, {
        track: activeTrack,
        output: output,
        occasion: occasion,
        checksum: checksum,
        at: get().now(),
        who: get().who,
      });
      if (out === current) return false;
      set({ stack: out });
      return true;
    },

    nachgezogen: (trackId, output) => {
      const { stack } = get();
      if (!stack) return;
      set({
        stack: acknowledge(stack, {
          track: trackId,
          ...(output ? { output: output } : {}),
          at: get().now(),
          who: get().who,
        }),
      });
    },

    inflowAdopt: (n) => {
      const { stack, activeTrack } = get();
      if (!stack || n.track !== activeTrack) return null;
      const track = trackById(stack, n.track);
      const from = stack.tracks.find((x) => x.id === n.from);
      const engine = useStore.getState();
      if (n.output === 'lv' && track.phase === 'vergabe') {
        if (!from || from.content === undefined || !engine.project) return { ok: false, reason: 'Das LV dieser Fassung ist nicht gespeichert.' };
        const lv = projectFrom(from.content);
        const text = `LV aus „${trackTitle(stack, from)}“ übernommen, Fassung ${n.current}: ${lv.positions.filter((p) => !p.flags.isRemoved).length} Positionen`;
        useStore.setState({
          project: { ...engine.project, info: lv.info, titles: lv.titles, positions: lv.positions, log: appendLog(engine.project.log, 'import', text, get().now()) },
          dirty: true,
          saved: false,
        });
        get().nachgezogen(n.track, n.output);
        return { ok: true, text };
      }
      if (n.output === 'auftrag' && track.phase === 'bau') {
        if (!from) return { ok: false, reason: 'Diese Vergabe gibt es nicht mehr.' };
        const v = contractFromContent(from.content);
        if (!v) {
          // Withdrawn: heard and logged; the contract stays until the planner removes or
          // replaces it, and the Abrechnung keeps saying so (`vergabeOhneAuftrag`).
          const title = trackTitle(stack, from);
          const text = engine.construction.vertrag
            ? `Die Vergabe ${title} hat den Auftrag zurückgenommen. Das Auftrags-LV an ${engine.construction.vertrag.auftragnehmer} bleibt, bis es entfernt oder ein neuer Auftrag übernommen wird.`
            : `Die Vergabe ${title} hat den Auftrag zurückgenommen; hier war keiner übernommen.`;
          if (engine.project) {
            useStore.setState({ project: { ...engine.project, log: appendLog(engine.project.log, 'edit', `Abrechnung: ${text}`, get().now()) }, dirty: true, saved: false });
          }
          get().nachgezogen(n.track, n.output);
          return { ok: true, text };
        }
        const r = engine.constructionContractFromAward(v, trackTitle(stack, from), from.id);
        if (r.ok) get().nachgezogen(n.track, n.output);
        return r.ok ? { ok: true, text: r.text } : r;
      }
      return null;
    },

    constructionTrackFor: (trade) => {
      const { stack } = get();
      if (!stack) return null;
      const there = stack.tracks.find((x) => x.phase === 'bau' && x.trade === trade);
      if (there) return there.id;
      if (get().aendere((s, w) => addTrack(s, { phase: 'bau', trade: trade }, w))) return null;
      return get().stack?.tracks.find((x) => x.phase === 'bau' && x.trade === trade)?.id ?? null;
    },

    setStepsActive: (steps) => {
      const { stack, activeTrack } = get();
      if (!stack || !activeTrack) return;
      const out = setSteps(stack, activeTrack, steps, when());
      if (out !== stack) set({ stack: out });
    },

    moduleSwitch: (module, on) => {
      const { stack, activeTrack } = get();
      if (!stack) return { ok: false, report: ['Kein Projekt geöffnet.'] };
      get().zurueckschreiben();
      const r = setModule(get().stack ?? stack, module, on, when());
      if (!r.ok) {
        set({ message: r.reason });
        return { ok: false, report: [r.reason] };
      }
      set({ stack: r.stack, message: null });
      // The open Spur's workflow changed underneath the engine: hand it over.
      const open = activeTrack ? r.stack.tracks.find((x) => x.id === activeTrack) : undefined;
      if (open) useStore.setState({ workflow: open.workflow });
      markUnsaved();
      return {
        ok: true,
        report: (r.report ?? []).flatMap((b) => {
          const track = r.stack.tracks.find((x) => x.id === b.track);
          const title = track ? trackTitle(r.stack, track) : b.track;
          return b.rows.map((z) => `${title}: ${z}`);
        }),
      };
    },

    setProjectView: (projectView) => set({ projectView }),
    setActiveTrade: (activeTrade) => set({ activeTrade }),

    aendere: (fn, how) => {
      const { stack } = get();
      if (!stack) return 'Kein Projekt geöffnet.';
      const r = fn(stack, when());
      if (isResult(r) && !r.ok) {
        set({ message: r.reason });
        return r.reason;
      }
      const out = isResult(r) ? r.stack : r;
      set({ stack: out, message: null });
      if (out !== stack && how?.edit !== false) markUnsaved();
      return null;
    },
    phaseCreate: (name, after) => {
      let id: string | null = null;
      get().aendere((stack, w) => {
        const r = createPhase(stack, { name, ...(after !== undefined ? { after: after } : {}) }, w);
        if (r.ok) id = r.id;
        return r;
      });
      return id;
    },
    phaseUmbenennen: (id, name) => get().aendere((stack, w) => renamePhase(stack, id, name, w)),
    tradeRename: (id, name) => {
      const reason = get().aendere((stack, w) => renameTrade(stack, id, name, w));
      if (reason) return reason;
      const { stack, activeTrack } = get();
      const track = stack && activeTrack ? stack.tracks.find((t) => t.id === activeTrack) : undefined;
      const context = useStore.getState().trackContext;
      if (stack && track && track.trade === id && context?.track === track.id) {
        useStore.setState({ trackContext: { ...context, trade: stack.trades.find((g) => g.id === id)?.name ?? null, name: trackTitle(stack, track) } });
      }
      // The VE's folder in a connected project folder follows the new name.
      void folderHooks.followRenames?.();
      return null;
    },
    phaseMove: (id, direction) => get().aendere((stack, w) => movePhase(stack, id, direction, w)),
    phaseRemove: (id) => get().aendere((stack, w) => removePhase(stack, id, w)),
    workflowPhaseSet: (trackId, phaseId) => get().aendere((stack, w) => setWorkflowPhase(stack, trackId, phaseId, w)),
    workflowPhaseLockSet: (trackId, locked) => get().aendere((stack, w) => setWorkflowPhaseLock(stack, trackId, locked, w)),
  };
});

// The engine reaches the stack through this door: the Grundlagenregister,
// the Postfach and the Terminplan live on project level, and `store.ts` must not
// import this module (it imports the store).
useStore.setState({
  stackAccess: {
    read: () => useStack.getState().stack,
    activeTrack: () => useStack.getState().activeTrack,
    activeNode: () => useStack.getState().activeNode,
    change: (fn) => useStack.getState().aendere(fn),
    pass: async (output, occasion, track) => {
      const st = useStack.getState();
      if (track === undefined || track === st.activeTrack) {
        return st.publishCurrentTrack(output, occasion);
      }
      if (!st.stack) return false;
      const before = st.stack;
      // Passing a revision on is bookkeeping of a run, not the planner's change.
      st.aendere((s, w) => publish(s, { track: track, output: output, occasion: occasion, at: w.now, who: w.who }), { edit: false });
      return useStack.getState().stack !== before;
    },
  },
});

/*
 * The Baukasten's place (`kitPath`) and the open tab (`activeNode`) move together. Both
 * directions live here, the one module that sees both stores. Each side only writes when the other
 * is not already where it should be, so one change settles after one pass:
 * - the kit enters a Workflow node of the open LV track → that node's tab opens;
 * - a tab opens → the kit stands in its node, unless it already stands in it or deeper.
 * Stepping out to the top level leaves the tab as it is: the top level is no tab of its own.
 */

/** The Workflow node `id` on the top level of the open LV track's live graph, or false. */
function isOpenLvNode(id: string | undefined): id is string {
  if (id === undefined) return false;
  const { stack, activeTrack } = useStack.getState();
  const track = stack?.tracks.find((t) => t.id === activeTrack);
  if (!isLvTrack(track)) return false;
  return useStore.getState().workflow.blocks.some((b) => b.id === id && b.definition === WORKFLOW_NODE_ID);
}

useStore.subscribe((s, before) => {
  if (s.kitPath === before.kitPath) return;
  const top = s.kitPath[0];
  if (!isOpenLvNode(top)) return;
  if (useStack.getState().activeNode !== top) useStack.setState({ activeNode: top });
});

useStack.subscribe((s, before) => {
  if (s.activeNode === before.activeNode || s.activeNode === null) return;
  if (useStore.getState().kitPath[0] === s.activeNode) return;
  if (!isOpenLvNode(s.activeNode)) return;
  useStore.getState().kitJump([s.activeNode]);
});

/** The open Spur's Fahrplan, derived from the engine state. Pure given the state. */
export function stepsFromStore(s: EngineState, stack: ProjectStack, trackId: string): Step[] {
  // Every phase from the facts the engine and the stack can count.
  return stepsForTrack(s, stack, trackId);
}

/**
 * Keep the open Spur's Fahrplan current: whenever the engine state changes,
 * derive the steps of the open Spur — every phase now (`schritteFuerSpur`),
 * from what the engine and the stack can count — and report them to the
 * stack. Returns the unsubscribe function.
 */
export function followSteps(): () => void {
  const update = (s: EngineState) => {
    const { stack, activeTrack } = useStack.getState();
    if (!stack || !activeTrack) return;
    if (!stack.tracks.some((x) => x.id === activeTrack)) return;
    useStack.getState().setStepsActive(stepsForTrack(s, stack, activeTrack, activeTrack));
  };
  update(useStore.getState());
  return useStore.subscribe(update);
}

/** The live positions of the first LV on a block's `lv` output, or undefined (no LV). */
function lvPositions(values: readonly unknown[] | undefined): number | undefined {
  const lv = values?.find((v): v is { positions: { flags?: { isRemoved?: boolean } }[] } => typeof v === 'object' && v !== null && Array.isArray((v as { positions?: unknown }).positions));
  return lv ? lv.positions.filter((p) => !p.flags?.isRemoved).length : undefined;
}

/** The open Spur's run as the stack keeps it: each top-level node's state and reason. */
export function runMemoryFromStore(s: EngineState, at: string): RunMemory | undefined {
  if (!s.runReport) return undefined;
  // Without files: the stack compares a closed Spur's blocks without knowing their files, so the
  // remembered fingerprints must leave them out too, or every block holding a file looks changed.
  const fingerprints = blockFingerprintsTop(s.workflow);
  // Prüfpunkte, „ungeprüft“ and what changed on other levels.
  // The block files with the active Stände' checksums, as every fingerprint of the store.
  const files = fingerprintFilesNow(s);
  const marks = runMarksOf(s.workflow, s.runFingerprints, files);
  const states = nodeStates({
    workflow: s.workflow,
    report: s.runReport,
    path: [],
    state: s.runFingerprints ? { run: s.runFingerprints, files: (id) => files[id] ?? [] } : undefined,
    marks,
  });
  const nodes: RunMemory['nodes'] = {};
  for (const [id, z] of states) {
    const reason = z.error?.text || z.warnings[0]?.texts[0];
    nodes[id] = reason ? { state: z.stage, reason } : { state: z.stage };
  }
  // The blocks inside each top-level Workflow node too, as `knoten/baustein`: they are the stations
  // of the LV track's workflows. Only the top level keeps fingerprints.
  for (const node of s.workflow.blocks) {
    const inside = node.definition === WORKFLOW_NODE_ID ? innerWorkflow(node) : null;
    if (!inside) continue;
    const inner = nodeStates({
      workflow: inside,
      report: s.runReport,
      path: [node.id],
      state: s.runFingerprints ? { run: s.runFingerprints, files: (id) => files[id] ?? [] } : undefined,
      marks,
    });
    for (const [id, z] of inner) {
      const reason = z.error?.text || z.warnings[0]?.texts[0];
      const positions = lvPositions(s.runReport.outputs.get(`${node.id}/${id}`)?.lv);
      nodes[`${node.id}/${id}`] = { state: z.stage, ...(reason ? { reason } : {}), ...(positions !== undefined ? { positions } : {}) };
    }
  }
  return { at, nodes, fingerprints };
}

/**
 * Keep the open Spur's last run in the stack: after every run of the engine, its node states
 * go into `Track.lastRun`, so the Fahrplan shows them for this Spur when another one is open.
 * Returns the unsubscribe function.
 */
export function trackLastRun(): () => void {
  return useStore.subscribe((s, before) => {
    if (s.runReport === before.runReport || !s.runReport) return;
    const { stack, activeTrack, now } = useStack.getState();
    if (!stack || !activeTrack || !stack.tracks.some((x) => x.id === activeTrack)) return;
    const out = setLastRun(stack, activeTrack, runMemoryFromStore(s, now()));
    if (out !== stack) useStack.setState({ stack: out });
  });
}

/** Each top-level block's fingerprint without its files, as `lastRunStates` compares them. */
function blockFingerprintsTop(workflow: Workflow): Record<string, string> {
  return Object.fromEntries(workflow.blocks.map((b) => [b.id, blockFingerprint(workflow, b.id)]));
}
