/**
 * The Workflow tabs of a top bar (frame, step 2 of 23 Nov 2026): one tab per Workflow (track) of the open
 * LV and of the project (`workflowTabsOf` in app-state; the Stationen are not tabs, they stay in the
 * window „Stationen“). The open tab is `aria-selected` and `aria-current`; a tab that needs work carries
 * the layout's sign (`data-top-tab-work`, by `NavTab.needsWork`, never derived here) and says so in its name.
 *
 * Narrow: the tabs shrink like a browser's (the layout's CSS, down to its smallest width
 * `--top-tab-min`); the ones that still do not fit go into a list behind the last visible tab
 * (`data-top-tabs-more`). The open tab is never in that list. How many fit is measured on the row, whose
 * width must not follow its content (the layout gives it `flex: 1 1 0`), and decided by `fitTabs` (pure),
 * with the layout's sizes `--top-tab-min`, `--top-tabs-more` and `--top-tab-group` (the gap before a new phase).
 * `after` stands right behind the tabs (the layout's plus).
 *
 * Like every shared part it writes no class, no colour and no word of its own: the row is
 * `data-top-tabs`, the tabs `data-top-tab` (the phase) with `data-track`, `data-group-start`,
 * `data-needs-work`, the label `data-top-tab-label`; the list `data-top-tabs-more` with its button and
 * `data-top-tabs-more-list`. The words are the layout's (`TopTabsWords`).
 */
import type { NavTab } from '@lv-studio/app-state';
import { type CSSProperties, type KeyboardEvent as KeyEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface TopTabsWords {
  /** The accessible name of the row of tabs. */
  row: string;
  /** The button behind the last visible tab: what it shows, and its name. */
  more: { sign: (n: number) => string; name: (n: number) => string };
  /** The sign of a tab whose Workflow needs work, and the words its name gets. */
  work: { sign: string; name: string };
}

/** What `fitTabs` needs to know, in px: the row's width, a tab's smallest width, the gap, what stands behind. */
export interface TabRoom {
  width: number;
  min: number;
  gap: number;
  /** The width of `after` (the plus), 0 without. */
  after: number;
  /** The width of the list's button. */
  more: number;
  /** The extra gap before a tab that starts another phase (not before the first one shown); 0 without. */
  group?: number;
}

/**
 * Which tabs stand in the row (their indices, in order); the others go into the list. All, when the row
 * is not measured (width 0) or when all fit at their smallest width; else as many as fit beside the list's
 * button, at least one, and the open tab (`active`, -1 for none) always among them. `groupStarts` says
 * which tabs start another phase (they need `room.group` more, unless they stand first).
 */
export function fitTabs(count: number, active: number, room: TabRoom, groupStarts: readonly boolean[] = []): number[] {
  const all = Array.from({ length: count }, (_, i) => i);
  if (room.width <= 0 || count === 0) return all;
  const behind = room.after > 0 ? room.after + room.gap : 0;
  const span = (shown: readonly number[]) =>
    shown.reduce((sum, i, k) => sum + room.min + (k > 0 && groupStarts[i] ? (room.group ?? 0) : 0), 0) + room.gap * Math.max(0, shown.length - 1);
  if (span(all) + behind <= room.width) return all;
  for (let k = count - 1; k > 1; k -= 1) {
    const shown = all.slice(0, k);
    if (active >= k) shown[k - 1] = active;
    if (span(shown) + room.gap + room.more + behind <= room.width) return shown;
  }
  return [active >= 0 ? active : 0];
}

const px = (v: string, fallback: number): number => {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : fallback;
};

export function TopTabs({ tabs, words, onTab, after }: { tabs: readonly NavTab[]; words: TopTabsWords; onTab: (t: NavTab) => void; after?: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const behind = useRef<HTMLSpanElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<TabRoom>({ width: 0, min: 0, gap: 0, after: 0, more: 0, group: 0 });
  const [opened, setOpen] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const next: TabRoom = {
        width: el.clientWidth,
        min: px(style.getPropertyValue('--top-tab-min'), 72),
        gap: px(list.current ? getComputedStyle(list.current).columnGap : '', 0),
        after: behind.current?.getBoundingClientRect().width ?? 0,
        more: moreRef.current?.getBoundingClientRect().width || px(style.getPropertyValue('--top-tabs-more'), 44),
        group: px(style.getPropertyValue('--top-tab-group'), 0),
      };
      setRoom((r) => (r.width === next.width && r.min === next.min && r.gap === next.gap && r.after === next.after && r.more === next.more && r.group === next.group ? r : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    // What stands behind the tabs can change on its own (a layout hides a piece of it as the bar gives way).
    if (behind.current) ro.observe(behind.current);
    return () => ro.disconnect();
  }, []);

  const active = tabs.findIndex((t) => t.active);
  const shown = fitTabs(
    tabs.length,
    active,
    room,
    tabs.map((t) => t.groupStart),
  );
  const hidden = tabs.filter((_, i) => !shown.includes(i));
  const open = opened && hidden.length > 0;

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        moreButton.current?.focus();
      } else if (moreRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', away);
    };
  }, [open]);
  useEffect(() => {
    if (open) (moreRef.current?.querySelector('[role="menuitem"]') as HTMLElement | null)?.focus();
  }, [open]);
  const name = (t: NavTab) => (t.needsWork ? `${t.label}: ${words.work.name}` : t.label);
  const arrows = (e: KeyEvent<HTMLElement>, selector: string) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const items = [...(e.currentTarget.querySelectorAll(selector) as NodeListOf<HTMLElement>)];
    const at = items.indexOf(document.activeElement as HTMLElement);
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : -1;
    items[(at + step + items.length) % items.length]?.focus();
    e.preventDefault();
  };
  return (
    <div ref={root} data-top-tabs="">
      <div ref={list} role="tablist" aria-label={words.row} data-top-tabs-list="" onKeyDown={(e) => arrows(e, '[role="tab"]')}>
        {shown.map((i) => {
          const t = tabs[i] as NavTab;
          return (
            <button
              key={t.key}
              type="button"
              role="tab"
              data-top-tab={t.phase}
              data-track={t.track}
              data-group-start={t.groupStart ? '' : undefined}
              data-needs-work={t.needsWork ? '' : undefined}
              aria-selected={t.active}
              aria-current={t.active ? 'true' : undefined}
              tabIndex={t.active || (active < 0 && i === shown[0]) ? 0 : -1}
              aria-label={name(t)}
              title={name(t)}
              onClick={() => onTab(t)}
            >
              <span data-top-tab-label="">{t.label}</span>
              {t.needsWork ? (
                <span data-top-tab-work="" aria-hidden="true">
                  {words.work.sign}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {hidden.length > 0 ? (
        <div ref={moreRef} data-top-tabs-more="">
          <button
            ref={moreButton}
            type="button"
            data-top-tabs-more-button=""
            aria-haspopup="menu"
            aria-expanded={open}
            aria-label={words.more.name(hidden.length)}
            title={words.more.name(hidden.length)}
            onClick={() => setOpen(!open)}
          >
            {words.more.sign(hidden.length)}
          </button>
          {open ? (
            <div
              role="menu"
              aria-label={words.more.name(hidden.length)}
              data-top-tabs-more-list=""
              style={{ left: Math.round(moreButton.current?.getBoundingClientRect().left ?? 0) } as CSSProperties}
              onKeyDown={(e) => arrows(e, '[role="menuitem"]')}
            >
              {hidden.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="menuitem"
                  data-top-tab={t.phase}
                  data-track={t.track}
                  data-needs-work={t.needsWork ? '' : undefined}
                  aria-label={name(t)}
                  onClick={() => {
                    setOpen(false);
                    onTab(t);
                  }}
                >
                  <span data-top-tab-label="">{t.label}</span>
                  {t.needsWork ? (
                    <span data-top-tab-work="" aria-hidden="true">
                      {words.work.sign}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {after ? <span ref={behind} data-top-tabs-after="">{after}</span> : null}
    </div>
  );
}
