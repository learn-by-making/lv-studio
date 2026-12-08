/**
 * A side rail of the frame: a narrow column of signs at the left or the right of the work area, one
 * per window or place, that can be opened to show their names beside the signs.
 *
 * - The first button opens and closes the rail (`data-rail-expand`, `aria-expanded`); the open rail
 *   shows each item's name beside its sign (`data-rail-open`). The button is its sign alone, closed or
 *   open: its name („Ausklappen“, „Einklappen“) is its accessible name and its tooltip
 *   (`data-rail-label`, drawn by the layout as a tooltip only). The sign points where the rail goes: the
 *   left rail » closed and « open, the right rail mirrored.
 * - An item is marked (`aria-pressed`, `data-rail-marked`) only while what it opens is visible; the
 *   layout says when (`RailItem.marked`).
 * - Items stand in sections, with a line between two (`data-rail-line`); items with `end` stand at the
 *   foot, and the layout's `foot` (a logo) under them.
 * - A closed rail shows an item's name when it is pointed at or focused (`data-rail-label`; when, and
 *   after how long, is the layout's CSS). The name is the item's accessible name in either state.
 * - An entry may be the layout's own element (`node`), for a button that brings its own list (the
 *   notices): it stands in its section like an item.
 *
 * Like every shared part it writes no class, no colour and no word of its own: everything is
 * `data-*`, the names and signs come from the layout.
 */
import type { ReactNode } from 'react';

/** An item of the rail: a button with its sign and its name. */
export interface RailItem {
  id: string;
  /** The name: beside the sign in the open rail, its tooltip in the closed one, and its accessible name. */
  label: string;
  /** The sign (an inline SVG). */
  icon: ReactNode;
  /** What it opens is visible now. */
  marked: boolean;
  onPress: () => void;
  /** Items of one section stand together; a line between two sections (default 0). */
  section?: number;
  /** At the foot of the rail. */
  end?: boolean;
  /** Its key (`aria-keyshortcuts`, e.g. „Control+K“). */
  keys?: string;
  /** Opens a dialog or a list rather than a window. */
  popup?: 'dialog' | 'menu';
  /** Further attributes of the button (e.g. `data-dock-toggle` for a window of the dock). */
  data?: Readonly<Record<string, string>>;
}

/** The layout's own element standing in the rail (a button that brings its own list). */
export interface RailNode {
  id: string;
  node: ReactNode;
  section?: number;
  end?: boolean;
}

export type RailEntry = RailItem | RailNode;

/** The words of a rail, from the layout. */
export interface RailWords {
  /** The accessible name of the rail. */
  name: (side: 'left' | 'right') => string;
  /** The first button: opens the rail (names beside the signs) or closes it. */
  expand: string;
  collapse: string;
}

const isNode = (e: RailEntry): e is RailNode => 'node' in e;

/**
 * The open and close sign: two chevrons pointing where the rail goes (left: » closed, « open; right
 * mirrored); `data-rail-sign` says the way they point.
 */
function ExpandSign({ side, open }: { side: 'left' | 'right'; open: boolean }) {
  const inward = (side === 'left') === open;
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" data-rail-sign={inward ? 'left' : 'right'} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d={inward ? 'M12 4 8 8l4 4M7 4 3 8l4 4' : 'M4 4l4 4-4 4M9 4l4 4-4 4'} />
    </svg>
  );
}

function Entry({ entry }: { entry: RailEntry }) {
  if (isNode(entry)) return <div data-rail-slot={entry.id}>{entry.node}</div>;
  return (
    <button
      type="button"
      {...entry.data}
      data-rail-item={entry.id}
      data-rail-marked={entry.marked ? '' : undefined}
      aria-pressed={entry.popup ? undefined : entry.marked}
      aria-expanded={entry.popup ? entry.marked : undefined}
      aria-haspopup={entry.popup}
      aria-label={entry.label}
      aria-keyshortcuts={entry.keys}
      onClick={entry.onPress}
    >
      {entry.icon}
      <span data-rail-label="" aria-hidden="true">
        {entry.label}
      </span>
    </button>
  );
}

/** One group of entries: the sections in order, a line between two. */
function Sections({ entries }: { entries: readonly RailEntry[] }) {
  const out: ReactNode[] = [];
  let section: number | null = null;
  for (const e of entries) {
    const s = e.section ?? 0;
    if (section !== null && s !== section) out.push(<span key={`line:${e.id}`} data-rail-line="" aria-hidden="true" />);
    section = s;
    out.push(<Entry key={e.id} entry={e} />);
  }
  return <>{out}</>;
}

export function Rail({
  side,
  entries,
  open,
  onOpen,
  words,
  foot,
  canOpen = true,
}: {
  side: 'left' | 'right';
  entries: readonly RailEntry[];
  /** The names stand beside the signs. */
  open: boolean;
  onOpen: (open: boolean) => void;
  words: RailWords;
  /** Under the items at the foot (the planner's logo). */
  foot?: ReactNode;
  /** Whether the rail can be opened (not at half width: there it stays a column of signs). */
  canOpen?: boolean;
}) {
  const shown = open && canOpen;
  const top = entries.filter((e) => !e.end);
  const end = entries.filter((e) => e.end);
  return (
    <nav data-rail={side} data-rail-open={shown ? '' : undefined} aria-label={words.name(side)}>
      {canOpen ? (
        <button type="button" data-rail-expand="" aria-expanded={shown} aria-label={shown ? words.collapse : words.expand} onClick={() => onOpen(!shown)}>
          <ExpandSign side={side} open={shown} />
          <span data-rail-label="" aria-hidden="true">
            {shown ? words.collapse : words.expand}
          </span>
        </button>
      ) : null}
      <span data-rail-line="" aria-hidden="true" />
      <Sections entries={top} />
      <span data-rail-space="" />
      <Sections entries={end} />
      {foot ? <div data-rail-foot="">{foot}</div> : null}
    </nav>
  );
}
