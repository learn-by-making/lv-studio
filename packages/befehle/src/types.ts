import type { AiProvenance, AiPath } from '@lv-studio/lv-model';
import type { JsonSchema } from './schema.js';

/**
 * The command layer (decision 0013, built in 0038).
 *
 * Every function of the app is a named command. The menu, the keyboard, a
 * local model and Claude via MCP all call the same list, through one
 * dispatcher (`fuehreAus`) that enforces the guard rails. This package is
 * pure: it knows nothing of the store. The app-state adapter implements
 * `BefehlsKontext` over `useStore`/`useStapel`; the MCP helper can implement it
 * over a project file (`speicherKontext` is an in-memory one to start from).
 */

/** Who calls. Everyone but `mensch` is an AI path. */
export type Caller = 'mensch' | AiPath;

/**
 * What the command does — for the menu and the UI only. The guard rail reads
 * `ki`, and the dispatcher locks `aendern` against every AI path on top.
 */
export type CommandClass = 'lesen' | 'vorschlagen' | 'aendern';

/**
 * What an AI may do with it.
 * - `erlaubt`: run it as it is (reading, moving the view).
 * - `nur-vorschlag`: run it, and its only effect is an open proposal.
 * - `verboten`: never (writing a quantity, confirming, exporting, deleting …).
 */
export type AiRule = 'erlaubt' | 'nur-vorschlag' | 'verboten';

/** Groups for the menu and the command palette. */
export type Range =
  | 'lv'
  | 'stapel'
  | 'punkte'
  | 'befunde'
  | 'grundlagen'
  | 'ansicht'
  | 'vorschlag'
  | 'regeln'
  | 'export'
  | 'workflow';

/* ------------------------------------------------------------ proposals */

export const proposalTargetKinds = [
  'kurztext',
  'langtext',
  'regelwert',
  'spaltenzuordnung',
  'punktantwort',
  'klassifikation',
  'sortierung',
  'produktkriterien',
  'vokabel',
  'filter',
  'spalten',
  'befund',
] as const;
export type ProposalTargetKind = (typeof proposalTargetKinds)[number];

export type ProposalStatus = 'offen' | 'angenommen' | 'abgelehnt';

/**
 * One proposal — the single shape wherever an AI proposal attaches: a text, a
 * rule value, a column mapping, an answer to an open point.
 *
 * It is an **unconfirmed value with source „ki"**: it changes nothing until a
 * person accepts it (`vorschlag_annehmen`, human only). `quelle` and `am` are
 * the `KiHerkunft` that an accepted rule value keeps as `ConfirmableValue.ki`.
 */
export interface CommandProposal {
  /** Stable for the same command, target and value — the dedupe key. */
  id: string;
  /** The command that produced it, e.g. `vorschlag_kurztext`. */
  befehl: string;
  ziel: ProposalTarget;
  wert: unknown;
  begruendung: string;
  quelle: { pfad: AiPath | 'mensch'; modell: string };
  am: string;
  status: ProposalStatus;
  /** Why it was rejected, when it was. */
  grund?: string;
  /** What the reviewer should look at (e.g. „Zahl 2,5 geändert"). */
  hinweise?: string[];
  /** The command's inputs, so an open proposal can be written to a proposal file and read back. */
  eingaben?: Record<string, unknown>;
  /** The value when proposed, so the row can say „veraltet" once it has moved on (0039). */
  bisher?: string;
  /** The project state the proposal was made against (`LeseKontext.stand()`), 0039. */
  projektStand?: string;
}

export interface ProposalTarget {
  art: ProposalTargetKind;
  /** OZ, rule key, point id, … */
  ref: string;
  /** The Spur the target belongs to — a stack has one LV per Spur, so an OZ alone is ambiguous (0039). */
  spur?: string | null;
}

/** What a proposal command would propose, before it gets an id and a source. */
export interface ProposalDraft {
  ziel: ProposalTarget;
  wert: unknown;
  begruendung: string;
  hinweise?: string[];
  bisher?: string;
}

/* ------------------------------------------------------------ views (JSON for a model) */

export interface PositionCommandView {
  oz: string;
  key: string;
  titel: string;
  kurztext: string;
  langtext: string;
  /** `null` when the quantity is missing — never 0. */
  menge: number | null;
  einheit: string;
  einheitspreis: number | null;
  rechenweg: string;
  /** Manually changed fields. */
  manuell: string[];
  /** Fields with an open conflict. */
  konflikte: string[];
  entfernt: boolean;
  /** „entfallen“: its source row is gone, kept for a value by hand or a mark. Absent: no. */
  entfallen?: boolean;
}

export interface LvView {
  name: string;
  titel: { key: string; name: string }[];
  positionen: PositionCommandView[];
  /** Positions without a quantity, by OZ. */
  ohneMenge: string[];
}

export interface BreakdownView {
  oz: string;
  rechenweg: string;
  /** What each row is about: Raum, Tür, Einbau. */
  zeilen: {
    art: string;
    id: string;
    name: string;
    basis: number;
    abzug: number;
    menge: number;
  }[];
  uebersprungen: string[];
}

export interface TrackView {
  id: string;
  name: string;
  phase: string;
  gewerk: string | null;
  zustand: string;
}

export interface StackView {
  name: string;
  gewerke: { id: string; name: string }[];
  spuren: TrackView[];
  aktiveSpur: string | null;
}

export interface TaskView {
  gruppe: string;
  text: string;
  spur: string;
  wirkung: string;
}

export interface ItemView {
  id: string;
  nr: number | null;
  art: string;
  thema: string;
  spur: string | null;
  oz: string | null;
  antwort: string | null;
  erledigt: boolean;
}

export interface FindingView {
  id: string;
  pruefung: string;
  schwere: string;
  text: string;
  oz: string;
  /** The numbers the verdict rests on. Never empty. */
  belege: { label: string; wert: string }[];
}

export interface FoundationsView {
  projekt: Record<string, string>;
  quellen: { datei: string; art: string }[];
  /** Rule values left empty and therefore not applied. */
  nichtAngewandt: string[];
}

export interface RuleValueView {
  schluessel: string;
  label: string;
  wert: number | null;
  einheit: string;
  quelle: string;
  bestaetigt: boolean;
}

export interface ProtocolView {
  am: string;
  wer: string;
  was: string;
}

export interface ImportView {
  /** What is being imported: `raumliste`, `liste`, … */
  art: string;
  datei: string;
  spalten: string[];
  /** Current mapping: heading → field key, `''` = kept as extra information. */
  zuordnung: Record<string, string>;
  /** The fields a column can be mapped to. */
  felder: { key: string; label: string }[];
}

export interface ConflictView {
  oz: string;
  feld: string;
  quelle: string;
  manuell: string;
}

/** A comment or a mail waiting to be sorted (Lese-LV, Postfach). */
export interface InputView {
  id: string;
  art: 'kommentar' | 'mail';
  von: string;
  text: string;
}

/* ------------------------------------------------------------ the context */

export type Feedback = { ok: true; text: string } | { ok: false; grund: string };

/**
 * Reading. Methods about one LV take an optional `spur`; without it they read
 * the open Spur. A context that serves a whole stack (the MCP helper) answers
 * for any Spur; the app answers for the open one and refuses the rest.
 */
export interface ReadContext {
  /** The Spur commands without `spur` work on; null when there is no stack. */
  offeneSpur(): string | null;
  /** A short fingerprint of the project state (e.g. the stack's `geaendert`), for `Vorschlag.projektStand`. */
  stand(): string;
  lv(track?: string): LvView | null;
  position(oz: string, track?: string): PositionCommandView | null;
  aufschluesselung(oz: string, track?: string): BreakdownView | null;
  stapel(): StackView | null;
  aufgaben(): TaskView[];
  offenePunkte(): ItemView[];
  befunde(track?: string): FindingView[];
  grundlagen(): FoundationsView;
  regelwerte(track?: string): RuleValueView[];
  protokoll(count: number): ProtocolView[];
  importSpalten(): ImportView | null;
  konflikte(track?: string): ConflictView[];
  eingang(): InputView[];
}

/** The view: what the planner looks at. Never the project. */
export interface ViewContext {
  spurOeffnen(track: string): Feedback;
  filtern(filter: string): Feedback;
  suchen(text: string): Feedback;
  fokusOz(oz: string, track?: string): Feedback;
  aufschluesselungZeigen(oz: string): Feedback;
  befundOeffnen(id: string): Feedback;
  projektansicht(view: string): Feedback;
}

export interface ProposalContext {
  liste(): CommandProposal[];
  /** Put a proposal into the review list. Never applies it. */
  ablegen(v: CommandProposal): Feedback;
}

/** The value a Prüfmarke sits on, as a command names it; absent: the whole position. */
export type CheckMarkCommandField = 'menge' | 'ep' | 'kurztext' | 'langtext' | 'einheit';

/** Everything that changes the project. The dispatcher never hands this to an AI path. */
export interface ChangeContext {
  textSetzen(
    oz: string,
    field: 'kurztext' | 'langtext',
    text: string,
    reason: string,
    track?: string,
  ): Feedback;
  mengeSetzen(oz: string, quantity: number, reason: string, track?: string): Feedback;
  /** `ki` given: the value came from an accepted proposal (`source: 'ki'`). */
  regelwertSetzen(
    keyText: string,
    value: number | null,
    ai?: AiProvenance,
    track?: string,
  ): Feedback;
  regelBestaetigen(keyText: string): Feedback;
  spaltenzuordnungSetzen(assignment: Record<string, string>, reason: string): Feedback;
  punktBeantworten(item: string, answer: string): Feedback;
  punktErledigt(item: string): Feedback;
  konfliktEntscheiden(
    oz: string,
    field: string,
    choice: 'quelle' | 'manuell',
    track?: string,
  ): Feedback;
  positionenLoeschen(oz: string[], reason: string, track?: string): Feedback;
  /**
   * Set a Prüfmarke (gbn/21) on a position (`feld` absent) or on one of its values, with an
   * optional note. `oz` empty: the position under the cursor. A mark changes no value.
   */
  pruefmarkeSetzen(oz: string, feld: CheckMarkCommandField | undefined, note: string, track?: string): Feedback;
  /** Set a Prüfmarke done: the one with `id`, else every open one of the position. `oz` empty: the cursor's. */
  pruefmarkeErledigen(oz: string, id: string | undefined, track?: string): Feedback;
  /**
   * Remove every „entfallen“ position of the open LV with its values by hand and marks, in one undo
   * step, each named in the log. `nurZaehlen`: change nothing, only say how many it would remove.
   */
  entfalleneEntfernen(nurZaehlen: boolean, track?: string): Feedback;
  exportieren(format: string): Promise<Feedback>;
  workflowAusfuehren(): Promise<Feedback>;
  vorschlagEntscheiden(
    id: string,
    status: 'angenommen' | 'abgelehnt',
    reason?: string,
  ): Feedback;
}

export interface CommandContext {
  /** ISO timestamp. Injected — the package reads no clock. */
  jetzt(): string;
  lesen: ReadContext;
  ansicht: ViewContext;
  vorschlaege: ProposalContext;
  aendern: ChangeContext;
  /** Append to the log (append-only). Used by the dispatcher for AI actions. */
  protokollieren(entry: { wer: string; was: string }): void;
}

/* ------------------------------------------------------------ commands */

export interface Invocation {
  aufrufer: Caller;
  /** The model, for AI paths (`llama3.2:3b`). Empty when unknown. */
  modell: string;
}

export type CommandResult =
  | { ok: true; text: string; daten?: unknown; vorschlaege?: CommandProposal[] }
  | {
      ok: false;
      grund: string;
      /** `leitplanke`: refused by the guard rails; `eingabe`: arguments invalid. */
      art: 'leitplanke' | 'eingabe' | 'unbekannt' | 'fehler' | 'abgelehnt';
    };

export interface Command {
  /** `[a-z0-9_]`, usable as an MCP tool name and an Ollama function name. */
  id: string;
  titel: string;
  /** German, for the menu and for the model. Says what it does and what it does not. */
  beschreibung: string;
  bereich: Range;
  /** JSON-Schema subset; also the MCP tool `inputSchema`. */
  eingaben: JsonSchema;
  klasse: CommandClass;
  ki: AiRule;
  /** Words a request uses for it — the deterministic mock routes by these (eval baseline). */
  stichwoerter: string[];
  /** For `vorschlagen`: what kind of target its proposals have. */
  zielArt?: ProposalTargetKind;
  /**
   * For `vorschlagen`: check the arguments against the project and say what
   * would be proposed — or why not. Pure; the same function checks a proposal
   * that arrives in a proposal file, so an outside process meets the same rails.
   */
  entwurf?(read: ReadContext, args: Record<string, unknown>): ProposalDraft | { grund: string };
  ausfuehren(
    ctx: CommandContext,
    args: Record<string, unknown>,
    call: Invocation,
  ): CommandResult | Promise<CommandResult>;
}
