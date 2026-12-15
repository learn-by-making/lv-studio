/**
 * The steps of a block's surface, one shared part (KA6.5a): one bar at the top of the surface that
 * stays the same — the steps the block's definition names (`definition.steps`) as tabs, by their names
 * alone (not numbered, NF5a), and at the right a switch of three signs „Tabs | nebeneinander |
 * übereinander“ (no word; the tooltip names it). Under it the steps; while several stand on screen
 * (nebeneinander, übereinander) each has a small head: its name in the skin's one title size; what is done
 * there is the tooltip of its name and of its tab, never a sentence beside it (NF8b). One step on screen
 * has no head: its pressed tab names it. A block with a single step has neither the bar nor the step's
 * head (NF5a, Befund 20): its content stands right under the page's head.
 *
 * - **Tabs** (stored as `reiter`): one step at a time; its tab is the chosen one.
 * - **nebeneinander / übereinander**: every step whose tab is chosen is shown, and every shown step's
 *   tab is marked as chosen at once, so the bar says what is on screen. A tab shows or hides its step;
 *   at least one stays. The tabs stay in the bar.
 *
 * Every division moves with the mouse (and the arrow keys; „Pos1“ or a double click puts it back): the
 * one between two steps (the frame's gap between docked windows) and, inside a step, the one between
 * its two halves (`StepHalves`, a hairline). The arrangement and the divisions are **one program
 * setting for all blocks**, kept in this browser (`lvs.frame.schritte`), not in the project;
 * „Layout zurücksetzen“ calls `resetBlockSteps()`. Which step is in front and which are shown belong to
 * the surface while it is open.
 *
 * Like every shared part it writes no class, no colour and no word of its own: the words are the
 * Design's (`texts.blockSteps`), the look is the layout's, by attribute: `data-block-surface` (the
 * whole), `data-block-steps-bar`, `data-block-steps-tabs`, `data-block-step-tab` (`aria-pressed`),
 * `data-block-steps-single` (a single step), `data-block-steps-switch`,`data-block-steps-art` (`aria-pressed`),
 * `data-block-steps-area` (the arrangement), `data-block-step`, `data-block-step-head`,
 * `data-block-step-title`, `data-block-step-body`, `data-block-steps-divider`
 * (`x`/`y`), `data-block-step-halves`, `data-block-step-half`, `data-block-step-half-divider`;
 * a step in windows (`StepWindows`, B5.24): `data-block-windows`, `data-block-window` (its name),
 * `data-block-window-head`, `data-block-window-tools`, `data-block-window-body`, `data-block-window-divider`.
 */
import { shippedBlock } from '@lv-studio/workflow';
import {
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useDesign } from '../controls/design.js';
import { WindowHead } from '../controls/kit.js';

/** How the steps stand: one at a time, side by side, or one above the other. */
export type StepsArt = 'reiter' | 'neben' | 'ueber';
export const STEPS_ARTS: readonly StepsArt[] = ['reiter', 'neben', 'ueber'];

/** The arrangement, one for all blocks: the art, the share of the first of two steps, each step's halves. */
export interface StepsLayout {
  art: StepsArt;
  /** The first step's share of the area in percent, when two steps are shown. */
  split: number;
  /** Per step name: the first half's share in percent. */
  halves: Readonly<Record<string, number>>;
}

export const STEPS_KEY = 'lvs.frame.schritte';
export const STEPS_START: StepsLayout = { art: 'reiter', split: 50, halves: {} };
/** A division never closes a side: between these shares. */
const LEAST = 15;
const MOST = 85;

const share = (value: unknown, fallback: number): number =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(MOST, Math.max(LEAST, Math.round(value)))
    : fallback;

/** The arrangement this browser remembers; without one (or a broken one) the start. */
export function rememberedSteps(): StepsLayout {
  try {
    const raw = JSON.parse(
      localStorage.getItem(STEPS_KEY) ?? 'null',
    ) as Partial<StepsLayout> | null;
    if (!raw || typeof raw !== 'object') return STEPS_START;
    const halves: Record<string, number> = {};
    if (raw.halves && typeof raw.halves === 'object') {
      for (const [name, value] of Object.entries(raw.halves))
        if (typeof value === 'number') halves[name] = share(value, 50);
    }
    return {
      art: STEPS_ARTS.includes(raw.art as StepsArt) ? (raw.art as StepsArt) : STEPS_START.art,
      split: share(raw.split, STEPS_START.split),
      halves,
    };
  } catch {
    return STEPS_START;
  }
}

let layout: StepsLayout = rememberedSteps();
const listeners = new Set<() => void>();

function publish(next: StepsLayout): void {
  layout = next;
  for (const h of listeners) h();
  try {
    if (next === STEPS_START) localStorage.removeItem(STEPS_KEY);
    else localStorage.setItem(STEPS_KEY, JSON.stringify(next));
  } catch {
    /* only not remembered */
  }
}

/** The arrangement now (without drawing), e.g. in tests. */
export function stepsLayout(): StepsLayout {
  return layout;
}

export function useStepsLayout(): StepsLayout {
  return useSyncExternalStore(
    (h) => {
      listeners.add(h);
      return () => listeners.delete(h);
    },
    () => layout,
  );
}

/** Change the arrangement and remember it (a locked storage is fine: only not remembered). */
export function placeSteps(patch: Partial<StepsLayout>): void {
  publish({ ...layout, ...patch });
}

/** „Layout zurücksetzen“: the steps as at the first start, the divisions in the middle. */
export function resetBlockSteps(): void {
  publish(STEPS_START);
}

/**
 * A movable division: dragged with the mouse, stepped with the arrow keys, put back by „Pos1“ or a
 * double click. It reports the share of the side before it, read from its parent's box.
 */
function Divider({
  direction,
  value,
  label,
  onMove,
  data,
}: {
  direction: 'x' | 'y';
  value: number;
  label: string;
  onMove: (share: number) => void;
  data: Readonly<Record<`data-${string}`, string>>;
}) {
  const dragging = useRef(false);
  const at = (e: PointerEvent<HTMLDivElement>): number | null => {
    const box = e.currentTarget.parentElement?.getBoundingClientRect();
    if (!box) return null;
    const size = direction === 'x' ? box.width : box.height;
    if (size <= 0) return null;
    return ((direction === 'x' ? e.clientX - box.left : e.clientY - box.top) / size) * 100;
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging.current) return;
    const p = at(e);
    if (p !== null) onMove(share(p, value));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    dragging.current = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const back = direction === 'x' ? 'ArrowLeft' : 'ArrowUp';
    const on = direction === 'x' ? 'ArrowRight' : 'ArrowDown';
    if (e.key === back) onMove(share(value - 5, value));
    else if (e.key === on) onMove(share(value + 5, value));
    else if (e.key === 'Home') onMove(50);
    else return;
    e.preventDefault();
  };
  return (
    <div
      {...data}
      role="separator"
      aria-orientation={direction === 'x' ? 'vertical' : 'horizontal'}
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={LEAST}
      aria-valuemax={MOST}
      title={label}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={() => onMove(50)}
      onKeyDown={key}
    />
  );
}

/** The signs of the switch: one frame, split left/right, split top/bottom. Lines in the current colour. */
function ArtSignOf({ art }: { art: StepsArt }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.3"
      aria-hidden="true"
    >
      <rect x="2.5" y="2.5" width="11" height="11" />
      {art === 'reiter' ? (
        <path d="M2.5 5.5h11" />
      ) : art === 'neben' ? (
        <path d="M8 2.5v11" />
      ) : (
        <path d="M2.5 8h11" />
      )}
    </svg>
  );
}

/** One step's content: what is done there (the tooltip of its tab and its name, NF8b) and what it shows. */
export interface StepContent {
  lead?: string;
  content: ReactNode;
}

/**
 * The surface of a block in its steps. `definition` is the block's id: its steps come from its
 * definition (`steps`), in that order; `steps` gives each one's content by name.
 */
export function BlockSteps({
  definition,
  steps,
  data,
  only,
}: {
  definition: string;
  steps: Readonly<Record<string, StepContent>>;
  data?: Readonly<Record<`data-${string}`, string>>;
  /** The steps shown, where the surface has fewer than the definition names (a page without choices: one). */
  only?: readonly string[];
}) {
  const { texts, classes } = useDesign();
  const t = texts.blockSteps;
  const names = only ?? shippedBlock(definition)?.steps ?? Object.keys(steps);
  const { art, split } = useStepsLayout();
  const [front, setFront] = useState(0);
  const [hidden, setHidden] = useState<readonly string[]>([]);

  const shownNames =
    art === 'reiter'
      ? names.filter((_, i) => i === Math.min(front, names.length - 1))
      : names.filter((n) => !hidden.includes(n));
  const choose = (name: string, index: number) => {
    if (art === 'reiter') {
      setFront(index);
      return;
    }
    if (hidden.includes(name)) setHidden(hidden.filter((n) => n !== name));
    // At least one step stays shown.
    else if (shownNames.length > 1) setHidden([...hidden, name]);
  };
  const two = shownNames.length === 2;
  // A single step (NF5a, Befund 20): no bar of tabs and no step head — its name would only repeat the
  // window's head; the step's content stands right under the page's head.
  const single = names.length === 1;

  if (single) {
    const name = names[0] ?? '';
    const step = steps[name];
    return (
      <div data-block-surface={definition} data-block-steps-single="" {...data}>
        <div data-block-steps-area="reiter">
          <section data-block-step={name} aria-label={name}>
            <div data-block-step-body="">
              {step ? step.content : <p className={classes.quiet}>{t.noContent}</p>}
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div data-block-surface={definition} {...data}>
      <div data-block-steps-bar="">
        <div data-block-steps-tabs="" role="group" aria-label={t.steps}>
          {names.map((name, i) => {
            const shown = shownNames.includes(name);
            return (
              <button
                key={name}
                type="button"
                data-block-step-tab={name}
                aria-pressed={shown}
                title={art === 'reiter' ? (steps[name]?.lead ?? name) : t.toggle(name)}
                onClick={() => choose(name, i)}
              >
                {name}
              </button>
            );
          })}
        </div>
        <div data-block-steps-switch="" role="group" aria-label={t.arrangement}>
          {STEPS_ARTS.map((a) => (
            <button
              key={a}
              type="button"
              data-block-steps-art={a}
              aria-pressed={art === a}
              aria-label={t.arts[a]}
              title={t.arts[a]}
              onClick={() => {
                if (a !== 'reiter' && art === 'reiter') setHidden([]);
                if (a === 'reiter' && art !== 'reiter') {
                  const first = names.findIndex((n) => !hidden.includes(n));
                  setFront(Math.max(0, first));
                }
                placeSteps({ art: a });
              }}
            >
              <ArtSignOf art={a} />
            </button>
          ))}
        </div>
      </div>
      <div data-block-steps-area={art}>
        {shownNames.map((name, i) => {
          const step = steps[name];
          const grow = two ? (i === 0 ? split : 100 - split) : 1;
          return [
            i > 0 && two ? (
              <Divider
                key={`${name}-divider`}
                direction={art === 'ueber' ? 'y' : 'x'}
                value={split}
                label={t.divider}
                onMove={(s) => placeSteps({ split: s })}
                data={{ 'data-block-steps-divider': art === 'ueber' ? 'y' : 'x' }}
              />
            ) : null,
            <section key={name} data-block-step={name} aria-label={name} style={{ flexGrow: grow }}>
              {/* A head only while several steps stand on screen: one step alone is named by its pressed tab (NF5a). */}
              {shownNames.length > 1 ? (
                <div data-block-step-head="">
                  <span data-block-step-title="" title={step?.lead}>
                    {name}
                  </span>
                </div>
              ) : null}
              <div data-block-step-body="">
                {step ? step.content : <p className={classes.quiet}>{t.noContent}</p>}
              </div>
            </section>,
          ];
        })}
      </div>
    </div>
  );
}

/**
 * The two halves of a step side by side (columns | positions, Vorlage | preview), the line between
 * them movable; its place is kept with the arrangement under the step's name. `start` is the first
 * half's share until the line is moved.
 */
export function StepHalves({
  step,
  first,
  second,
  start = 50,
}: {
  step: string;
  first: ReactNode;
  second: ReactNode;
  start?: number;
}) {
  const { texts } = useDesign();
  const { halves } = useStepsLayout();
  const value = halves[step] ?? start;
  return (
    <div data-block-step-halves={step}>
      <div data-block-step-half="1" style={{ flexGrow: value }}>
        {first}
      </div>
      <Divider
        direction="x"
        value={value}
        label={texts.blockSteps.halves(step)}
        onMove={(s) => placeSteps({ halves: { ...stepsLayout().halves, [step]: s } })}
        data={{ 'data-block-step-half-divider': '' }}
      />
      <div data-block-step-half="2" style={{ flexGrow: 100 - value }}>
        {second}
      </div>
    </div>
  );
}

/** One window of a step in windows: its name, what it shows (quiet, after the name), its tools at the right. */
export interface StepWindow {
  name: string;
  subject?: ReactNode;
  tools?: ReactNode;
  content: ReactNode;
}

/** A window never gets narrower than this share of the step. */
const WINDOW_LEAST = 12;

/**
 * A step in windows side by side (B5.24, the Mengenfächer's Eingang · Filter · Ausgang): each an
 * ordinary window of the frame (a head with its name, what it shows and its tools; a body that
 * scrolls), the dock's gap between two of them movable by mouse and keys like every division of the
 * steps („Pos1“ or a double click shares the two equally). The shares are kept with the arrangement,
 * one per window, under `<step>:<n>` (`n` from 1), so they hold for every block with this step name.
 * `start` gives each window's share until a line is moved.
 */
export function StepWindows({
  step,
  windows,
  start,
}: {
  step: string;
  windows: readonly StepWindow[];
  start?: readonly number[];
}) {
  const { texts } = useDesign();
  const { halves } = useStepsLayout();
  const area = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  const shares = windows.map((_, i) => halves[`${step}:${i + 1}`] ?? start?.[i] ?? 100 / windows.length);
  const total = shares.reduce((a, b) => a + b, 0) || 1;
  const pct = shares.map((s) => (s / total) * 100);

  /** Move the line after window `i` to `at` percent of the step (or share the two equally with `null`). */
  const place = (i: number, at: number | null) => {
    const left = pct.slice(0, i).reduce((a, b) => a + b, 0);
    const pair = (pct[i] ?? 0) + (pct[i + 1] ?? 0);
    const first = at === null ? pair / 2 : Math.min(pair - WINDOW_LEAST, Math.max(WINDOW_LEAST, at - left));
    const next = { ...stepsLayout().halves };
    pct.forEach((p, k) => {
      next[`${step}:${k + 1}`] = Math.round(k === i ? first : k === i + 1 ? pair - first : p);
    });
    placeSteps({ halves: next });
  };
  const at = (e: PointerEvent<HTMLDivElement>): number | null => {
    const box = area.current?.getBoundingClientRect();
    if (!box || box.width <= 0) return null;
    return ((e.clientX - box.left) / box.width) * 100;
  };

  return (
    <div data-block-windows={step} ref={area}>
      {windows.map((w, i) => [
        i > 0 ? (
          <div
            key={`${w.name}-divider`}
            data-block-window-divider=""
            role="separator"
            aria-orientation="vertical"
            aria-label={texts.blockSteps.windows(windows[i - 1]?.name ?? '', w.name)}
            aria-valuenow={Math.round(pct.slice(0, i).reduce((a, b) => a + b, 0))}
            title={texts.blockSteps.windows(windows[i - 1]?.name ?? '', w.name)}
            tabIndex={0}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              dragging.current = i - 1;
              e.currentTarget.setPointerCapture?.(e.pointerId);
              e.preventDefault();
            }}
            onPointerMove={(e) => {
              if (dragging.current === null) return;
              const p = at(e);
              if (p !== null) place(dragging.current, p);
            }}
            onPointerUp={(e) => {
              dragging.current = null;
              e.currentTarget.releasePointerCapture?.(e.pointerId);
            }}
            onPointerCancel={() => {
              dragging.current = null;
            }}
            onDoubleClick={() => place(i - 1, null)}
            onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
              const line = pct.slice(0, i).reduce((a, b) => a + b, 0);
              if (e.key === 'ArrowLeft') place(i - 1, line - 5);
              else if (e.key === 'ArrowRight') place(i - 1, line + 5);
              else if (e.key === 'Home') place(i - 1, null);
              else return;
              e.preventDefault();
            }}
          />
        ) : null,
        <section key={w.name} data-block-window={w.name} aria-label={w.name} style={{ flexGrow: pct[i] }}>
          <div data-block-window-head="">
            <WindowHead name={w.name} {...(w.subject ? { subject: w.subject } : {})} />
            {w.tools ? <span data-block-window-tools="">{w.tools}</span> : null}
          </div>
          <div data-block-window-body="">{w.content}</div>
        </section>,
      ])}
    </div>
  );
}
