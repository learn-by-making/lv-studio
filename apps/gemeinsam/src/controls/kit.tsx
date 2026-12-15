/**
 * The small kit every window is built of: its head, and the controls inside it. Each part writes
 * only `data-*` attributes and the words it is handed; the layout's stylesheet draws it (the frame:
 * `frame.css`, from the tokens of its skin). No class name, no colour, no word of its own: a sign is
 * a drawn line (`currentColor`), a name always comes from the caller.
 *
 * - `WindowHead`: top left in a window's head, very small, what the window shows — its name and,
 *   quieter beside it, the thing it shows now (`data-window-title` with `data-window-name` and
 *   `data-window-subject`).
 * - `Button`: `primary` (at most one per window, the main action), `secondary` (light, with a line)
 *   or `link` (a quiet word); `small` for a button in a field's row (`data-kit-button`).
 * - `Segments`: two or more choices side by side, the pressed one by weight and ground; `wide` fills
 *   its row (`data-kit-segments`, `data-kit-segment` with `aria-pressed`).
 * - `Bar`: the row under a head that carries a window's switch or search (`data-kit-bar`).
 * - `Tabs`: tabs under a head (`data-kit-tabs`, `data-kit-tab` with `aria-selected`).
 * - `Fields` with `Field`, `FieldGroup`, `FieldText`, `FieldChoice`: name right, value left; a value
 *   to edit stands in a white field with a line, a value that is set or computed on grey ground in
 *   the plain ink (`data-kit-fields`, `data-kit-field`, `data-kit-field-name`, `data-kit-field-value`
 *   = `edit` or `set`, `data-kit-field-group`).
 * - `Tree` with `TreeRow`: one row of a tree, indented by depth, with its fold sign, an optional
 *   family mark, its name (a button when it opens something) and a quiet note at the right
 *   (`data-kit-tree`, `data-kit-tree-row` = `item` or `head`, `data-depth`, `data-kit-current`, `data-kit-marked`,
 *   `data-kit-tree-toggle`, `data-kit-tree-space`, `data-kit-tree-mark` with `data-fam`,
 *   `data-kit-tree-label`, `data-kit-tree-meta`).
 * - `TypeRow`: the first line of „Eigenschaften“, above its tabs — the kind, its number (a position's
 *   OZ, strong), the name (`data-kit-type`, `data-kit-type-kind`, `data-kit-type-number`,
 *   `data-kit-type-name`). No family plaque: a Kürzel stands only in the Baukasten.
 * - `Note`: a quiet line inside a window (`data-kit-note`).
 * - `SearchField`: the one search — a field with the magnifier in it, and the number of hits after
 *   it while it searches (`data-kit-search`, `data-kit-search-sign`, `data-kit-search-count`). It is
 *   placed only where it searches something.
 *
 * Status is never colour alone: the pressed segment and the open tab are bold, the current tree row
 * has a line at its left and is bold too, a button that cannot act is drawn with a dashed line.
 */
import type { KeyboardEvent, ReactNode } from 'react';
import type { Data } from './design.js';

/**
 * The head's words: the window's name (bold) and what it shows now (quiet, after it). Either may be
 * left out: the middle has no name of its own and says only what it shows.
 */
export function WindowHead({ name, subject }: { name?: string; subject?: ReactNode }) {
  return (
    <span data-window-title="">
      {name ? <span data-window-name="">{name}</span> : null}
      {subject ? <span data-window-subject="">{subject}</span> : null}
    </span>
  );
}

/* ---------- buttons ---------- */

export interface KitButtonProps {
  /** `primary`: the one main action of a window; `secondary` (default): any other; `link`: a quiet word. */
  kind?: 'primary' | 'secondary' | 'link';
  /** The height of a field, for a button in a field's row or a tree's line. */
  small?: boolean;
  onClick: () => void;
  children: ReactNode;
  /** The accessible name and tooltip when the visible word or sign alone does not say it. */
  label?: string;
  /**
   * What the button does, as its tooltip and accessible description; the visible word stays its name (NF8a: the
   * explanation of a control is its tooltip, never a sentence beside it). `label`'s tooltip wins.
   */
  tip?: string;
  disabled?: boolean;
  /** A button that opens something stays pressed while it is open. */
  pressed?: boolean;
  data?: Data;
}

export function Button({ kind = 'secondary', small = false, onClick, children, label, tip, disabled, pressed, data }: KitButtonProps) {
  return (
    <button
      type="button"
      data-kit-button={kind}
      data-kit-size={small ? 'small' : undefined}
      title={label ?? tip}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
      {...data}
    >
      {children}
    </button>
  );
}

/* ---------- a segmented switch ---------- */

export interface SegmentsProps<T extends string> {
  /** The group's accessible name. */
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChoose: (value: T) => void;
  /** Fill the row, each choice equally wide (a window's switch under its head, a field's value). */
  wide?: boolean;
  data?: Data;
  /** An attribute every choice carries with its value, for a test or a layout's hook (`data-frame-x-button`). */
  each?: `data-${string}`;
  /** What the choice means, as the group's tooltip and accessible description (NF8). */
  tip?: string;
}

export function Segments<T extends string>({ label, value, options, onChoose, wide = false, data, each, tip }: SegmentsProps<T>) {
  return (
    <span role="group" aria-label={label} title={tip} data-kit-segments={wide ? 'wide' : ''} {...data}>
      {options.map(([v, word]) => (
        <button key={v} type="button" data-kit-segment="" aria-pressed={value === v} onClick={() => onChoose(v)} {...(each ? { [each]: v } : {})}>
          {word}
        </button>
      ))}
    </span>
  );
}

/** The row under a window's head that carries its switch or its search, set off by a fine line. */
export function Bar({ children, data }: { children: ReactNode; data?: Data }) {
  return (
    <div data-kit-bar="" {...data}>
      {children}
    </div>
  );
}

/* ---------- tabs ---------- */

export interface TabsProps<T extends string> {
  label: string;
  tabs: readonly (readonly [T, string])[];
  value: T;
  onChoose: (value: T) => void;
  data?: Data;
  /** An attribute every tab carries with its value (`data-properties-tab`), for tests and the inventory. */
  each?: `data-${string}`;
}

export function Tabs<T extends string>({ label, tabs, value, onChoose, data, each }: TabsProps<T>) {
  return (
    <div role="tablist" aria-label={label} data-kit-tabs="" {...data}>
      {tabs.map(([v, word]) => (
        <button key={v} type="button" role="tab" data-kit-tab={v} aria-selected={value === v} onClick={() => onChoose(v)} {...(each ? { [each]: v } : {})}>
          {word}
        </button>
      ))}
    </div>
  );
}

/* ---------- fields: name right, value left ---------- */

/**
 * A block of fields, the names in one column at the right, the values left beside them. `names`
 * sets that column's width: `narrow` for short names (a project's facts), `wide` for long ones
 * (Einstellungen), the default between.
 */
export function Fields({ children, names, label, data }: { children: ReactNode; names?: 'narrow' | 'wide'; label?: string; data?: Data }) {
  return (
    <div data-kit-fields={names ?? ''} {...(label ? { role: 'group', 'aria-label': label } : {})} {...data}>
      {children}
    </div>
  );
}

/** A heading across a block of fields („Darstellung“, „Layout“). */
export function FieldGroup({ children, data }: { children: ReactNode; data?: Data }) {
  return (
    <div data-kit-field-group="" role="heading" aria-level={3} {...data}>
      {children}
    </div>
  );
}

/**
 * One field: its name at the right of the name column, its value at the left. `set`: a value that is
 * set or computed here (grey ground, plain ink); otherwise the value is a control to edit (a field, a
 * choice, a switch), drawn white with a line. `data` marks the value, so a test reads the value alone.
 */
export function Field({ name, set = false, children, data }: { name: string; set?: boolean; children: ReactNode; data?: Data }) {
  return (
    <div data-kit-field="">
      <span data-kit-field-name="">{name}</span>
      <span data-kit-field-value={set ? 'set' : 'edit'} {...data}>
        {children}
      </span>
    </div>
  );
}

/**
 * A text to edit in a field: handed over on every keystroke (`onChange`) and on leaving it or Enter (`onDone`).
 * `after`: what stands beside the field in the same row (a refusal in words).
 */
export function FieldText({
  name,
  value,
  onChange,
  onDone,
  placeholder,
  tip,
  after,
  data,
}: {
  name: string;
  value: string;
  onChange: (value: string) => void;
  onDone?: () => void;
  placeholder?: string;
  /** What the field is for, as its tooltip and accessible description (never a sentence under it). */
  tip?: string;
  after?: ReactNode;
  data?: Data;
}) {
  return (
    <Field name={name} {...(data ? { data } : {})}>
      <input
        aria-label={name}
        title={tip}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={onDone}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onDone?.();
        }}
      />
      {after}
    </Field>
  );
}

/**
 * One of several values, chosen in a list (the browser's select). `disabled`: the value is set and cannot
 * change now (drawn grey). `after`: a small control beside the list, in the same row (a lock).
 */
export function FieldChoice<T extends string>({
  name,
  value,
  options,
  onChoose,
  disabled,
  tip,
  after,
  data,
}: {
  name: string;
  value: T;
  options: readonly (readonly [T, string])[];
  onChoose: (value: T) => void;
  disabled?: boolean;
  /** What the choice means, as its tooltip and accessible description (never a sentence under it). */
  tip?: string;
  after?: ReactNode;
  data?: Data;
}) {
  return (
    <Field name={name} {...(data ? { data } : {})}>
      <select aria-label={name} title={tip} value={value} disabled={disabled} onChange={(e) => onChoose(e.target.value as T)}>
        {options.map(([v, word]) => (
          <option key={v} value={v}>
            {word}
          </option>
        ))}
      </select>
      {after}
    </Field>
  );
}

/* ---------- a tree ---------- */

/** The list a tree's rows stand in. */
export function Tree({ children, label, data }: { children: ReactNode; label: string; data?: Data }) {
  return (
    <div role="list" aria-label={label} data-kit-tree="" {...data}>
      {children}
    </div>
  );
}

/** The fold sign: a small triangle, pointing right while closed and down while open (a tree's group, a folding window). */
export function FoldSign({ open }: { open: boolean }) {
  return (
    <svg viewBox="0 0 8 8" width="8" height="8" aria-hidden="true" fill="currentColor">
      <path d={open ? 'M0.5 2h7L4 6.5z' : 'M2 0.5v7L6.5 4z'} />
    </svg>
  );
}

export interface TreeRowProps {
  /** 1 for the top level. */
  depth?: number;
  /**
   * A list item of `Tree` (default). False where the caller nests its own list (`ul` and `li` around
   * each row and its children): the row is then only the line.
   */
  item?: boolean;
  /** A group: open or closed, with its fold sign; leave out for a leaf (it keeps the sign's room). */
  open?: boolean;
  onToggle?: () => void;
  /** The fold sign's name („VE 352 öffnen“), from the caller. */
  toggleLabel?: string;
  /** Attributes of the fold sign (tests and a layout's hooks). */
  toggleData?: Data;
  /** A group's heading (bold, quieter ink), or an item. */
  head?: boolean;
  /** The row of what is open now: ground, a line at its left, bold. */
  current?: boolean;
  /** What holds the open thing (its VE, its group): bold only, without the ground. */
  marked?: boolean;
  /** The data family whose colour marks the row (a short bar before the name). */
  family?: string;
  /** What a click on the name does; without it the name is plain text. */
  onOpen?: () => void;
  /** What a double-click on the name does (rename it in place); only with `onOpen`. */
  onDoubleOpen?: () => void;
  /** Attributes of the name (the button or the text): tests and a layout's hooks find the row by them. */
  labelData?: Data;
  /** A quiet note at the right (a count, a state). */
  meta?: ReactNode;
  /** The whole line in words, shown on pointing, where the row may cut its name. */
  hint?: string;
  children: ReactNode;
  data?: Data;
}

export function TreeRow({ depth = 1, item = true, open, onToggle, toggleLabel, head = false, current = false, marked = false, family, onOpen, onDoubleOpen, labelData, meta, hint, toggleData, children, data }: TreeRowProps) {
  return (
    <div
      {...(item ? { role: 'listitem' } : {})}
      title={hint}
      data-kit-tree-row={head ? 'head' : 'item'}
      data-depth={depth}
      data-kit-current={current ? '' : undefined}
      data-kit-marked={marked && !current ? '' : undefined}
      {...data}
    >
      {open !== undefined && onToggle ? (
        <button type="button" data-kit-tree-toggle="" aria-expanded={open} aria-label={toggleLabel} title={toggleLabel} onClick={onToggle} {...toggleData}>
          <FoldSign open={open} />
        </button>
      ) : (
        <span data-kit-tree-space="" aria-hidden="true" />
      )}
      {family ? <span data-kit-tree-mark="" data-fam={family} aria-hidden="true" /> : null}
      {onOpen ? (
        <button type="button" data-kit-tree-label="" aria-current={current || marked ? 'true' : undefined} onClick={onOpen} onDoubleClick={onDoubleOpen} {...labelData}>
          {children}
        </button>
      ) : (
        <span data-kit-tree-label="" {...labelData}>
          {children}
        </span>
      )}
      {meta !== undefined && meta !== null && meta !== '' ? <span data-kit-tree-meta="">{meta}</span> : null}
    </div>
  );
}

/* ---------- the type line of „Eigenschaften“, and a quiet note ---------- */

/**
 * The first line of „Eigenschaften“, above its tabs, so every tab shows what it is about: the kind of
 * thing („Position“, „Tabelle“, „Baustein“), its number where it has one (a position's OZ: strong,
 * tabular figures) and its name, quiet. It carries no family plaque and no Kürzel: those stand only in
 * the Baukasten (the maintainer, 07.12.2026); the kind is said in words.
 */
export function TypeRow({ kind, number, name, hint, data }: { kind: ReactNode; number?: ReactNode; name?: ReactNode; hint?: string; data?: Data }) {
  return (
    <div data-kit-type="" title={hint} {...data}>
      <span data-kit-type-kind="">{kind}</span>
      {number ? <span data-kit-type-number="">{number}</span> : null}
      {name ? <span data-kit-type-name="">{name}</span> : null}
    </div>
  );
}

/** A quiet line inside a window: what is missing, what a click would show; `hint` is its explanation, shown on pointing. */
export function Note({ children, data, hint }: { children: ReactNode; data?: Data; hint?: string }) {
  return (
    <p data-kit-note="" title={hint} {...data}>
      {children}
    </p>
  );
}

/* ---------- the search ---------- */

export interface SearchFieldProps {
  /** The field's accessible name and its placeholder („In der Tabelle suchen“). */
  label: string;
  /** Shown while empty, when it differs from the name („Name, Kürzel oder Stichwort“). */
  placeholder?: string;
  value: string;
  onChange: (value: string) => void;
  /** Escape in the field: the caller clears the search (and may give the focus back). */
  onEscape?: () => void;
  /** Further keys in the field (arrows, Enter of a list the search filters). */
  onKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  /** The hits while it searches („3 Treffer“), quiet after the field. */
  count?: ReactNode;
  /** Attributes of the input itself (`data-search`, `aria-controls`, …). */
  inputData?: Readonly<Record<string, string | undefined>>;
  /** Take the focus when drawn (a search opened on purpose). */
  focus?: boolean;
  data?: Data;
}

/** The magnifier: a circle and its handle. */
function SearchSign() {
  return (
    <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" data-kit-search-sign="">
      <circle cx="7" cy="7" r="4.2" />
      <path d="m10.2 10.2 3.3 3.3" />
    </svg>
  );
}

export function SearchField({ label, placeholder, value, onChange, onEscape, onKeyDown, count, inputData, focus = false, data }: SearchFieldProps) {
  return (
    <span data-kit-search="" role="search" {...data}>
      <SearchSign />
      <input
        type="search"
        aria-label={label}
        placeholder={placeholder ?? label}
        value={value}
        // biome-ignore lint/a11y/noAutofocus: only a search opened on purpose asks for it (`focus`)
        autoFocus={focus}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && onEscape) {
            e.preventDefault();
            onEscape();
            return;
          }
          onKeyDown?.(e);
        }}
        {...inputData}
      />
      {count !== undefined && count !== null && count !== '' ? <span data-kit-search-count="">{count}</span> : null}
    </span>
  );
}
