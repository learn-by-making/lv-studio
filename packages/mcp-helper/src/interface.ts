/**
 * ADAPTER — the shape the helper expects from `@lv-studio/befehle`.
 *
 * The command layer (0013, built as 0038) was being written in parallel. Its
 * types (`typen.ts`: Klasse, KiRegel, Aufrufer, Vorschlag) had landed when
 * this was written, its registry and dispatcher had not. These local types
 * mirror the landed ones field for field, plus what a helper working on a
 * whole project stack needs (marked „Erweiterung"). `befehle-quelle.ts` is
 * the one place that decides where the registry comes from.
 */
import type { AiPath } from '@lv-studio/lv-model';
import type { ProjectStack } from '@lv-studio/stapel';

/** The JSON-Schema subset a command's inputs are written in; exported 1:1 as MCP `inputSchema`. */
export interface JsonSchema {
  type?: 'object' | 'string' | 'number' | 'integer' | 'boolean' | 'array';
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  additionalProperties?: boolean;
  items?: JsonSchema;
  enum?: readonly (string | number)[];
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
}

/** As befehle `Klasse`: what the command does to the project. */
export type CommandClass = 'lesen' | 'vorschlagen' | 'aendern';

/** As befehle `KiRegel`: what an AI may do with it. */
export type AiRule = 'erlaubt' | 'nur-vorschlag' | 'verboten';

/** As befehle `Aufrufer`: everyone but `mensch` is an AI path. */
export type Caller = 'mensch' | AiPath;

/** As befehle `VorschlagZielArt`. */
export type ProposalTargetKind =
  | 'kurztext'
  | 'langtext'
  | 'regelwert'
  | 'spaltenzuordnung'
  | 'punktantwort'
  | 'klassifikation'
  | 'sortierung'
  | 'produktkriterien'
  | 'vokabel'
  | 'filter'
  | 'spalten'
  | 'befund';

/** One proposal, as befehle `Vorschlag`, as it is written to the proposal file. */
export interface CommandProposal {
  /** `v-<fnv32>` of command, target and value: the same proposal twice is one proposal. */
  id: string;
  befehl: string;
  ziel: {
    art: ProposalTargetKind;
    /** The OZ for a position; empty for a project-wide finding. */
    ref: string;
    /** Erweiterung: the Spur the OZ belongs to — a stack has one LV per Spur. */
    spur?: string | null;
  };
  wert: unknown;
  begruendung: string;
  quelle: { pfad: Caller; modell: string };
  am: string;
  status: 'offen' | 'angenommen' | 'abgelehnt';
  grund?: string;
  /** Erweiterung: the value when proposed, so the app can tell the row moved on. */
  bisher?: string;
  /** Erweiterung: `geaendert` of the project file the proposal was made against. */
  projektStand?: string;
}

export const PROPOSAL_FORMAT = 'lvstudio-vorschlaege/1' as const;

/** The proposal file `<projekt>.vorschlaege.json`. Append-only; the helper is its only writer. */
export interface ProposalFile {
  format: typeof PROPOSAL_FORMAT;
  projekt: { id: string; name: string; datei: string };
  vorschlaege: CommandProposal[];
}

/** What a command sees in the helper. The project is a read-only snapshot. */
export interface CommandContext {
  stapel: Readonly<ProjectStack>;
  /** Proposals already in the proposal file. */
  vorschlaege: readonly CommandProposal[];
  aufrufer: Caller;
  /** The model, when the client says (MCP `clientInfo` is the client, not the model: empty). */
  modell: string;
  /** Injected so commands stay pure. */
  jetzt: string;
}

/** As befehle `BefehlsErgebnis`. */
export type CommandResult =
  | { ok: true; text: string; daten?: unknown; vorschlaege?: CommandProposal[] }
  | {
      ok: false;
      grund: string;
      art?: 'leitplanke' | 'eingabe' | 'unbekannt' | 'fehler' | 'abgelehnt';
    };

export interface Command {
  /** `[a-z][a-z0-9_]*`, usable as MCP tool name. */
  id: string;
  titel: string;
  beschreibung: string;
  eingaben: JsonSchema;
  klasse: CommandClass;
  ki: AiRule;
  zielArt?: ProposalTargetKind;
  ausfuehren: (
    ctx: CommandContext,
    args: Record<string, unknown>,
  ) => CommandResult | Promise<CommandResult>;
}

/** The registry as the helper uses it. */
export interface CommandRegistry {
  /** Every command the guard rails allow for this caller, in a stable order. */
  erlaubteBefehle: (caller: Caller) => readonly Command[];
  /** Run a command; refuses (ok:false) what the guard rails forbid for the caller. */
  fuehreAus: (
    commandId: string,
    args: Record<string, unknown>,
    ctx: CommandContext,
  ) => CommandResult | Promise<CommandResult>;
}
