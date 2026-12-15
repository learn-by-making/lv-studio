/**
 * Gemeinsame Bausteine: a screen is built **once**, here, and every layout shows
 * it in its own look.
 *
 * A building block never writes a class name, a colour or a wording of its own. It asks the
 * layout's `Design` for three things:
 * - `ui`: the controls (button, switch, choice, table …), each drawn the way that layout draws it —
 *   Stapel a select and a switch, Reiter radios and a checkbox. So the parts look exactly as the
 *   layout's own pages, and a third layout is mostly a new `Design`;
 * - `texte`: the words, in the layout's voice (Reiter writes lower case);
 * - `dienste`: what the layout does around an action (its toast, its recalculation, its file
 *   dialog).
 *
 * What a part *does* still goes through `@lv-studio/app-state` — no part computes what the engine
 * answers. Where a part is placed is the layout's choice: it arranges parts like blocks.
 */
import type { ReactNode } from 'react';
import { DesignContext } from './design-core.js';
import { type MotorServices, setMotor } from '../motor.js';
import type { SharedTexts } from '../texts.js';

/** Extra attributes for tests and for a layout's CSS hooks, e.g. `{ 'data-ps-druck': '' }`. */
export type Data = Readonly<Record<`data-${string}`, string>>;

export interface ButtonProps {
  /**
   * `haupt` for the one main action of a part, `link` for the others; `ziel` for the one action a
   * whole page leads up to (Exportieren) — the layout's filled button.
   */
  kind?: 'haupt' | 'link' | 'ziel';
  onClick: () => void;
  children: ReactNode;
  data?: Data;
  /** The accessible name when the visible word alone is ambiguous („bearbeiten" of which form). */
  label?: string;
  /** Not available right now (nothing to download, no name typed). */
  disabled?: boolean;
  /** A button that opens something stays pressed while it is open. */
  pressed?: boolean;
  /**
   * What the button does, as its tooltip and accessible description; the visible word or `label` stays its name
   * (NF8: the explanation of a control is its tooltip, never a sentence beside it). The tooltip shows `tip`
   * where both are given.
   */
  tip?: string;
}

export interface SwitchProps {
  on: boolean;
  label: string;
  /** The block config field it switches (layouts mark it for tests). */
  field: string;
  onSwitch: () => void;
  /** What the switch does, as its tooltip and accessible description (NF8). */
  tip?: string;
  /** Cannot be switched right now (the graph's lock); `tip` then says why. */
  disabled?: boolean;
}

export interface Option<T extends string> {
  value: T;
  label: string;
  /** Shown but not choosable (a planned format with its reason in the label). */
  disabled?: boolean;
  /** The group it stands in, by its word (`optionGroups`: options of one group follow each other). */
  group?: string;
  /** Drawn bold: the options that come first in their meaning (the files that came in through IN). */
  strong?: boolean;
}

/** Choose one of a few options (a select, radios … — the layout's call). */
export interface ChoiceProps<T extends string> {
  label: string;
  /** Unique within the page (radio group name). */
  name: string;
  value: T;
  options: readonly Option<T>[];
  onChoice: (value: T) => void;
  /** Many options or a list that grows (bidders, Gewerke): the layout draws a list, never a row of radios. */
  list?: boolean;
  /** What the choice means, as its tooltip and accessible description (NF8). */
  tip?: string;
}

export interface TickProps {
  label: string;
  on: boolean;
  onSwitch: () => void;
  /** Only the box, in a table cell whose column already says what it is; `label` stays its name. */
  onlyBox?: boolean;
  /** What ticking it does, as its tooltip and accessible description (NF8). */
  tip?: string;
}

export interface InputProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Leaving the field or pressing Enter: where a value is saved only once it is typed out. */
  onDone?: () => void;
  /** Shown while empty, when it differs from the label („unbekannt"). */
  placeholder?: string;
  /** Long text (search words, a source). */
  wide?: boolean;
  /** A date field (the browser's date input), or a secret (a token). */
  kind?: 'text' | 'datum' | 'passwort';
  /** Enter only — not on leaving the field (a chat line, a search). Wins over `onDone` on Enter. */
  onEnter?: () => void;
  /** Takes the focus when it appears (the search of a dialog opened on purpose). */
  fokus?: boolean;
  /** What the field is for, as its tooltip and accessible description (NF8). */
  tip?: string;
}

/** Several lines of text (synonyms, an index series). */
export interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  placeholder?: string;
  /** Leaving the field. */
  onDone?: () => void;
  /** What the field is for, as its tooltip and accessible description (NF8). */
  tip?: string;
}

/** Something to open on demand (the placeholders of a formula). */
export interface ExpandProps {
  title: string;
  children: ReactNode;
}

/** A part's section: heading, a quiet lead, its content. */
export interface SectionProps {
  title: string;
  lead?: string;
  children: ReactNode;
  data?: Data;
}

/**
 * A line that must be seen: `beispiel` says the shown data is fictional and not saved,
 * `meldung` is the answer of the last action that stays on the page.
 */
export interface HintProps {
  kind: 'beispiel' | 'meldung';
  children: ReactNode;
  data?: Data;
}

/** Produce one of several outputs (a select with a button, or one button each). */
export interface OutputProps<T extends string> {
  label: string;
  /** The word on the single button, where the layout uses one. */
  button: string;
  options: readonly Option<T>[];
  onOutput: (value: T) => void;
}

/** Controls side by side: `aktionen` (buttons) or `auswahl` (choices, ticks). */
export interface RowProps {
  kind: 'aktionen' | 'auswahl';
  children: ReactNode;
  data?: Data;
}

export interface Column {
  key: string;
  label: string;
  /** Right-aligned figures. */
  count?: boolean;
}

export interface TableProps {
  columns: readonly Column[];
  rows: readonly { key: string; cells: Readonly<Record<string, ReactNode>> }[];
  /** Show at most this many rows; the layout says how many there were. */
  max?: number;
  data?: Data;
}

export interface Controls {
  Button: (p: ButtonProps) => ReactNode;
  Switch: (p: SwitchProps) => ReactNode;
  Choice: <T extends string>(p: ChoiceProps<T>) => ReactNode;
  Tick: (p: TickProps) => ReactNode;
  Input: (p: InputProps) => ReactNode;
  TextField: (p: TextFieldProps) => ReactNode;
  Section: (p: SectionProps) => ReactNode;
  Hint: (p: HintProps) => ReactNode;
  Expand: (p: ExpandProps) => ReactNode;
  Output: <T extends string>(p: OutputProps<T>) => ReactNode;
  Row: (p: RowProps) => ReactNode;
  Table: (p: TableProps) => ReactNode;
  /**
   * A list of records with the same columns as a table: the layout draws it its own way —
   * Stapel as a table, Reiter as its row list. Used where Reiter kept rows (sources, values, forms).
   */
  List: (p: TableProps) => ReactNode;
  /** A heading inside a part („Drucken und weitergeben"). */
  Subheading: (p: { children: ReactNode }) => ReactNode;
  /**
   * An empty place said without a paragraph (KB5): the layout's sign of the thing (`folder`: the
   * project folder, `files`: the Ablage) followed by „…“; `label` is its accessible name and tooltip.
   */
  Empty: (p: EmptyProps) => ReactNode;
}

export interface EmptyProps {
  sign: 'folder' | 'files';
  label: string;
  data?: Data;
}

export interface AppServices {
  /** A short message for the planner (the layout's toast). */
  reportMessage: (text: string) => void;
  /**
   * Take a message back once it no longer fits what is shown (the Wandler's, when another conversion is
   * shown); a newer message stays. Without it a message stands until the next one.
   */
  withdrawMessage?: (text: string) => void;
  /**
   * A notice or warning in a note of its own that pops up and can be closed (the frame's `warn`), not a
   * sentence on the surface. Without it the message goes where `reportMessage` puts it.
   */
  reportWarning?: (text: string) => void;
  /** Walk the chain again after an input changed (the layout's `regen`). */
  recalculate: () => Promise<void>;
  /** Open the file dialog. */
  chooseFile: (accept: string, onFile: (f: File) => void) => void;
  /** The fictional example files the layout ships (name → bytes), for „Beispiel ansehen". */
  exampleFiles: () => Record<string, Uint8Array>;
  /** Show one position in the layout's LV table (its row opened, the cursor on it). */
  toPosition: (positionKey: string) => void;
  /**
   * Ask before removing something. Where the layout gives it (Reiter: the browser dialog), a
   * removal asks there; without it the part asks once more in the row.
   */
  confirm?: (question: string) => boolean;
}

/** Text roles every layout styles: quiet, small, bold, figures; a value replaced and its successor. */
export interface Classes {
  quiet: string;
  small: string;
  strong: string;
  count: string;
  /** The value before a change (Reiter strikes it through). */
  before: string;
  /** The value a source brought (Reiter marks it like a source value). */
  after: string;
  /** A warning the planner must not miss (a missing price, a replacement price): red, and always with a word. */
  warning: string;
}

export interface Design {
  /** `stapel`, `reiter` … */
  layout: string;
  ui: Controls;
  texts: SharedTexts;
  services: AppServices;
  classes: Classes;
  /** What the layout does around a shared action (`motor.ts`); the layout on screen answers. */
  motor?: MotorServices;
}

/** Each layout wraps its root in this, with its own `Design`. */
export function DesignFrame({ value, children }: { value: Design; children: ReactNode }) {
  if (value.motor) setMotor(value.motor);
  return <DesignContext.Provider value={value}>{children}</DesignContext.Provider>;
}

export { PlainFrame, useDesign } from './design-core.js';
