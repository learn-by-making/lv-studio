import type { ModuleMemory, Workflow } from '@lv-studio/workflow';

/**
 * The project as a stack of Spuren.
 *
 * A project is not one workflow. Per Gewerk there is a stack of Spuren that
 * run at the same time and feed each other in a fixed order: Grundlagen →
 * Produkte → Vorlagen → Mengen & Preise → Texte → Übergeordnet → Export →
 * Lese-LV, plus „Offene Punkte" across all of them. A Spur is one workflow
 * with its own Fahrplan (steps). Spuren hand data on through named outputs;
 * a new revision of an output marks every Spur that consumed an older one as
 * „nachziehen" — it is reported, never applied silently.
 *
 * This file is the contract the apps code against. Keep it stable; extend,
 * don't rename.
 */

/**
 * The project file's format (the number goes on from `lvprojekt/4`). `lvstudio/7` (KA2, 08.12.2026):
 * every table is one Datenart Liste and one block „Liste“; Raumliste, Türliste, Einbauten,
 * „Excel → Tabelle“, Leitfabrikat-Liste and „Kostenberechnung lesen“ are gone. An older file is
 * refused, not migrated (08.12.2026: there are no old projects). `lvstudio/8` (GL.1, 09.12.2026):
 * the LV inside is `gbn/23`, an outline of up to four levels without a Los of its own; a file of
 * `lvstudio/7` (Beta 0.2) is refused, not migrated (09.12.2026; decision 0070). `lvstudio/9`
 * (NE9, 10.12.2026): the LV inside is `gbn/24`, which keeps the Stände of each LV block; a file of
 * `lvstudio/8` (never released) is refused, not migrated (09.12.2026; decision 0071).
 */
export const STACK_FORMAT = 'lvstudio/9' as const;

export type PhaseKey =
  /**
   * The one LV track of a Gewerk: every workflow of the LV-Erstellung is a nested
   * Workflow node in its graph. The old LV kinds below (`produkte` … `leselv`) stay readable
   * (`OLD_LV_KINDS`); from `lvprojekt/4` on they are merged into it.
   */
  | 'lv-erstellung'
  | 'grundlagen'
  | 'produkte'
  | 'vorlagen'
  | 'mengen'
  | 'texte'
  | 'uebergeordnet'
  | 'export'
  | 'leselv'
  | 'vergabe'
  | 'bau'
  | 'offen';

/**
 * A phase of the work: LV-Erstellung, Vergabe, Bau, and what is project-wide. It
 * groups workflows; a workflow belongs to the phase it was put into (`Track.phaseId`), else to
 * its kind's (`processPhaseOfTrack`). The project file keeps the list, so an office can name and
 * order them; the app edits it through `phases-edit.ts` (create, rename, move,
 * remove, `setWorkflowPhase`).
 */
export interface ProcessPhase {
  id: string;
  name: string;
  order: number;
}

/**
 * Whether a phase exists once for the project or once per Gewerk.
 * Grundlagen (including the Kostenberechnung) and Offene
 * Punkte are project-wide. Übergeordnete Positionen are **a title inside each
 * Gewerk's LV**, not an LV of their own, so that phase is
 * per Gewerk.
 */
export type PhaseScope = 'projekt' | 'gewerk';

export interface PhaseStep {
  id: string;
  label: string;
}

export interface PhaseDefinition {
  key: PhaseKey;
  /** Two-digit folder-tab number, "01" … "09". */
  nr: string;
  label: string;
  scope: PhaseScope;
  /** The default steps of this phase's Fahrplan. A workflow may add more. */
  steps: PhaseStep[];
  /** The long name („Produkte & Neutralisierung“), for headings. */
  langLabel?: string;
}

/** Named data a Spur hands on. Free strings are allowed for own blocks. */
export type OutputName =
  | 'grundlagen'
  | 'raeume'
  | 'modell'
  | 'kostenrahmen'
  | 'leitfabrikate'
  | 'gliederung'
  | 'mengen'
  | 'lv'
  | 'texte'
  | 'export'
  | 'hinweise'
  /** The contract of a Vergabe, handed to the Gewerk's Abrechnung (0058). */
  | 'auftrag'
  | (string & {});

export type StepState = 'erledigt' | 'offen' | 'fehlt' | 'wartet';

export interface Step {
  id: string;
  label: string;
  state: StepState;
  /** A count shown with the step, e.g. "2 von 3", "1 Konflikt". */
  count?: string;
}

export interface Trade {
  id: string;
  name: string;
  /** Lot number in the tender, if known. Missing stays missing. */
  lot?: string;
  /** DIN 276 cost group(s) as text, e.g. "352". */
  costGroup?: string;
}

export interface Track {
  id: string;
  /** The workflow's kind. Without `phaseId` it also says the phase (`PROCESS_PHASE_OF`). */
  phase: PhaseKey;
  /**
   * The phase (`ProcessPhase.id`) this workflow was put into, when it is not its kind's.
   * Missing: the kind's phase. Set through `setWorkflowPhase`. Never stored on an LV-Erstellung,
   * whose phase is its kind's always (`phaseIdOfTrack`).
   */
  phaseId?: string;
  /**
   * The phase is locked („gesperrt“, `lvstudio/6`): `setWorkflowPhase` refuses to move the workflow.
   * Missing: not locked. Set and cleared through `setWorkflowPhaseLock`. An LV-Erstellung is locked
   * by its kind whatever this says (`phaseLockOf`).
   */
  phaseLocked?: boolean;
  /** `null` for project-wide phases. */
  trade: string | null;
  name: string;
  workflow: Workflow;
  /**
   * The Spur's own project content (a serialised `.gbn` Project from
   * @lv-studio/lv-model) when the Spur has an LV. Kept opaque here so this
   * package does not depend on the LV schema version.
   */
  content?: unknown;
  /** The Fahrplan as last reported by the app. */
  steps: Step[];
  /** Revision of each incoming output this Spur last worked with. */
  processed: Record<string, number>;
  /**
   * Contents that could not be merged when the old LV kinds became one LV track (`lvprojekt/4`):
   * kept here with where they came from and why, never dropped. Each one also is an open item.
   */
  carried?: CarriedContent[];
  /** Free notes in this Spur ("Notizen"). */
  notes: Note[];
  /**
   * What the last run of this Spur left on its nodes: kept in the file so the
   * Fahrplan knows every Spur's state, not only the open one's. Missing: no run remembered.
   */
  lastRun?: RunMemory;
  created: string;
  changed: string;
}

/** A content kept aside on merging LV tracks (`Track.carried`). */
export interface CarriedContent {
  /** The id of the track it came from. */
  from: string;
  /** What it is, in words („Positionen aus Texte“). */
  name: string;
  /** The content as it was, opaque. */
  content: unknown;
  /** Why it was not merged, in German. */
  reason: string;
}

/** A node's state as a run left it (the app's six states). */
export type NodeState = 'fehler' | 'veraltet' | 'warnung' | 'wartet' | 'gut' | 'offen' | 'geplant';

export const NODE_STATES: readonly NodeState[] = ['fehler', 'veraltet', 'warnung', 'wartet', 'offen', 'gut', 'geplant'];

export interface RunMemoryNode {
  state: NodeState;
  /** The reason in the run's words (the error, the first warning), when there is one. */
  reason?: string;
  /**
   * The live positions of the LV the block gave, for a block with an LV output: the station's
   * „n Pos.“ of a part LV, which is not the Gewerk's LV.
   */
  positions?: number;
}

export interface RunMemory {
  /** When the run was made (ISO). */
  at: string;
  /** Top-level nodes by id. */
  nodes: Record<string, RunMemoryNode>;
  /** Each block's fingerprint at the run (`blockFingerprints`), to tell what changed since. */
  fingerprints: Record<string, string>;
}

export interface Output {
  track: string;
  name: OutputName;
  revision: number;
  /** SHA-256 of what was handed on, when known. */
  checksum?: string;
  /** One line: what changed ("Raumliste Stand 14.10.: 2 neu, 5 geändert"). */
  occasion: string;
  at: string;
}

export interface Inflow {
  from: { track: string; output: OutputName };
  to: { track: string };
}

export interface Note {
  id: string;
  text: string;
  by: string;
  at: string;
  /** Hint from the own settings or a module vs. one written here. */
  origin: 'eigene' | 'modul' | 'planer';
  /** A question to somebody, or a plain note. Missing reads as „notiz“. */
  kind?: 'notiz' | 'frage';
  /** The position it is about, when there is one. */
  oz?: string;
}

/**
 * Where a Hinweis applies: everywhere („alle Spuren“), in one Spur
 * („diese Spur“), or in one phase of every Gewerk (how the own settings and
 * the modules file their hints).
 */
export type HintScope = 'alle' | { track: string } | { phase: PhaseKey };

/** A Spur hint: guidance, not an open point. It is never collected as one. */
export interface TrackHint {
  id: string;
  text: string;
  scope: HintScope;
  by: string;
  at: string;
  origin: 'eigene' | 'modul' | 'planer';
  oz?: string;
}

export type ItemKind = 'frage' | 'notiz' | 'konflikt' | 'hinweis' | 'kommentar';

/** An open point, collected from all Spuren or written by hand. */
export interface OpenItem {
  id: string;
  kind: ItemKind;
  topic: string;
  /** Spur it belongs to, or null for the project. */
  track: string | null;
  oz?: string;
  by: string;
  at: string;
  answer?: string;
  done: boolean;
  /** Running number, the „Nr.“ column of an exported list. Stable once given. */
  nr?: number;
  /** Where a collected point came from (`notiz:<spur>:<id>` or the app's key), for de-duplication. */
  source?: string;
}

/** A frozen collection of open points, e.g. before a meeting with the client. */
export interface Snapshot {
  id: string;
  name: string;
  at: string;
  items: OpenItem[];
}

export type TrackState =
  | 'fertig'
  | 'zu tun'
  | 'fehlt'
  | 'nachziehen'
  | 'wartet'
  | 'nicht angelegt';

export interface CatchUp {
  track: string;
  output: OutputName;
  from: string;
  has: number;
  current: number;
  occasion: string;
}

export type TaskGroup = 'haelt auf' | 'nachziehen' | 'lese-lv' | 'offen';

export interface Task {
  id: string;
  group: TaskGroup;
  text: string;
  track: string;
  trade: string | null;
  phase: PhaseKey;
  /** What waits on this, in words. Empty when nothing does. */
  effect: string;
}

export type ProjectTemplateKey = 'bim' | '2d' | 'vorlagen' | 'ava-rueckimport' | 'leer';

export interface LogEntry {
  at: string;
  who: string;
  what: string;
  track?: string;
}

export interface ProjectStack {
  format: typeof STACK_FORMAT;
  id: string;
  name: string;
  template: ProjectTemplateKey;
  /** The phases the workflows are grouped in, since `lvprojekt/2`. */
  phases: ProcessPhase[];
  trades: Trade[];
  tracks: Track[];
  inflows: Inflow[];
  outputs: Output[];
  openItems: OpenItem[];
  snapshots: Snapshot[];
  /** Data of the tools that live on project level, opaque to this package. */
  tools: {
    dates?: unknown;
    bimCheck?: unknown;
    filing?: unknown;
    /** The Grundlagenregister (`@lv-studio/plaene` Register), project-wide. */
    register?: unknown;
    /** The Postfach (`@lv-studio/post`, lvstudio-post/1), project-wide. */
    mailbox?: unknown;
    /** What a plan from Bauablauf-Studio brought beside the schedule: Soll/Ist, the planner's lead times, its cost file. */
    constructionPlan?: unknown;
    /** The project's part of the index chain (`ProjektIndexwahl` of `@lv-studio/preisdatenbank`). */
    priceIndex?: unknown;
  };
  /** Spur hints („Hinweise“). Optional so older files stay valid. */
  hints?: TrackHint[];
  /**
   * The pattern of result file names for this project (`{datum}_{projekt}_…`), the
   * level `projekt` above the own one and ours. Optional: without it the own pattern applies.
   */
  fileNamePattern?: string;
  /**
   * The naming rule of loaded files in the project folder (`{datum}_{name}` …, brief „verknüpfter
   * Projektordner“), the level `projekt` above the own one and ours. Optional, no format step.
   */
  inputNamePattern?: string;
  /**
   * Module switches per project: module id → on/off. A module
   * not listed is on. Optional so older files stay valid.
   */
  modules?: Record<string, boolean>;
  /**
   * What switching a module off took out of each Spur's workflow, so switching
   * it on restores the chain: spur id → module id → memory.
   */
  moduleMemory?: Record<string, Record<string, ModuleMemory>>;
  /** Append-only. There is no delete path. */
  log: LogEntry[];
  created: string;
  changed: string;
}

/** When and by whom a mutation happens. Timestamps are injected, never read from a clock. */
export interface When {
  now: string;
  /** Who, for the log. Defaults to „planer“. */
  who?: string;
}

/** A mutation that can be refused: the refusal carries the reason in German. */
export type Result = { ok: true; stack: ProjectStack } | { ok: false; reason: string };
