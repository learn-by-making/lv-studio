/**
 * The one context menu of the shared parts (14 Dec 2026): the LV grid's row menu and the Baukasten's menu of a
 * Baustein draw it, so both look and behave alike. It opens at the pointer (`at`, screen coordinates) and is
 * kept on screen; the first entry takes the focus; ↑ ↓ (round) Home End move, Enter acts (a button's own click), Escape
 * and a press outside close it (`onClose` says which). An entry that cannot act now stays in the list with its
 * reason as tooltip (`refused`: `aria-disabled`, `data-refused`), never hidden silently.
 *
 * No class, no colour, no word: the caller gives the words, the layout draws `[data-menu]`, `[data-menu-head]`,
 * `[data-menu-item]` (the entry's key), `[data-menu-line]` and `button[data-refused]`. A caller may add its own
 * attributes (`data`) beside them.
 */
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Data } from './design.js';

/** How a menu was closed: Escape, a press outside, or an entry that acted. */
export type MenuClose = 'escape' | 'away';

/** The menu at `at`, kept inside the window it is drawn in. */
export function ContextMenu({
  at,
  label,
  onClose,
  data,
  children,
}: {
  at: { x: number; y: number };
  /** The menu's accessible name. */
  label: string;
  onClose: (how: MenuClose) => void;
  data?: Data;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState(at);
  // Kept on screen: moved left or up by what would stand over the window's edge (jsdom measures nothing).
  useLayoutEffect(() => {
    const el = ref.current;
    const view = el?.ownerDocument.defaultView;
    if (!el || !view) return;
    const r = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(at.x, view.innerWidth - r.width));
    const y = Math.max(0, Math.min(at.y, view.innerHeight - r.height));
    setPlace((p) => (p.x === x && p.y === y ? p : { x, y }));
  }, [at.x, at.y]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the focus goes to the first entry once, when the menu opens
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const view = el.ownerDocument.defaultView ?? window;
    const away = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose('away');
    };
    view.addEventListener('pointerdown', away);
    return () => view.removeEventListener('pointerdown', away);
  }, []);
  return (
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      data-menu=""
      {...data}
      style={{ left: `${place.x}px`, top: `${place.y}px` }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        const items = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
        const now = items.indexOf(e.currentTarget.ownerDocument.activeElement as HTMLElement);
        const go = (i: number) => {
          e.preventDefault();
          items[(i + items.length) % items.length]?.focus();
        };
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose('escape');
        } else if (e.key === 'ArrowDown') go(now + 1);
        else if (e.key === 'ArrowUp') go(now < 0 ? -1 : now - 1);
        else if (e.key === 'Home') go(0);
        else if (e.key === 'End') go(-1);
      }}
    >
      {children}
    </div>
  );
}

/**
 * One entry. `refused`: it cannot act now — shown with the reason as its tooltip and accessible description; a
 * click still reaches `onClick`, so the caller can say the reason (it never acts then).
 */
export function MenuItem({
  id,
  label,
  tip,
  refused = null,
  keys,
  onClick,
  data,
}: {
  id: string;
  label: string;
  tip?: string;
  refused?: string | null;
  /** The key that does the same (`aria-keyshortcuts`). */
  keys?: string;
  onClick: () => void;
  data?: Data;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      data-menu-item={id}
      {...data}
      data-refused={refused ? '' : undefined}
      aria-disabled={refused ? 'true' : undefined}
      aria-description={refused ?? undefined}
      aria-keyshortcuts={keys}
      title={refused ?? tip}
      onClick={onClick}
    >
      {label}
    </button>
  );
}

/** The menu's head: what it acts on. */
export function MenuHead({ children, data, className }: { children: ReactNode; data?: Data; className?: string }) {
  return (
    <div data-menu-head="" {...data} className={className}>
      {children}
    </div>
  );
}

/** The line between two groups of entries. */
export function MenuLine({ data }: { data?: Data }) {
  return <div data-menu-line="" role="separator" {...data} />;
}
