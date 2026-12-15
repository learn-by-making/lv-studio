/**
 * The window „Demo“ (NE5.4, NF4): the guided demo of an example opened by „Demo starten“. It lists the
 * example's steps (`demoSteps`), shows the current step's title, and offers „Zeig mir, wo“, „zurück“,
 * „weiter“ and „Demo beenden“. Which steps are done comes from the state alone (`demoProgress` over
 * `demoStateNow()` and the windows the layout says are open): „weiter“ never marks a step.
 *
 * „weiter“ does the step (NF4b, the maintainer 13 Dec 2026: „Wer zu faul ist, kann einfach weiter klicken.“):
 * while the step is open it carries out the step's action (`DemoStep.action`, `performDemoAction`) through the
 * same actions the planner's click calls, lets the result stand a moment (shorter with `prefers-reduced-motion`),
 * and goes on only once the state says the step is done; then the next step's place opens. A step done by hand
 * is not done again: „weiter“ only goes on. An action that cannot run says why in a few words, at the box and in
 * the window, and „weiter“ stays (`demoWeiter`).
 *
 * The place to click is marked (NF4): a step names its place and, where it is more precise, its spot
 * (`DemoStep.mark`); `demoMarkSelector` finds it by an attribute the parts write (a window's sign in a rail or
 * the top bar, ↻ of a Baustein in „Eigenschaften“, „LV erzeugen“, the Prüfpunkt's settings, the middle).
 * `DemoPointer` draws a ring around it and the step's text in a box whose arrow points at it, following the
 * spot when the layout moves. While nothing is on screen there, no ring and no box: the window shows the text
 * itself (never a box pointing at nothing).
 *
 * Choosing a step (the list, „zurück“, „weiter“) shows its place once, as „Zeig mir, wo“ does: a window
 * through the layout (`onShowWindow`), a page by the one navigation, a Baustein's Workflow and page opened and
 * the Baustein chosen for „Eigenschaften“ (`select`). A step whose place is a window's sign opens nothing:
 * opening that window is the step. The demo is not an explanation of a Baustein. Ending it leaves the project as it is. Which demo runs and its step are
 * kept here, for this session: never in the project. The switch „Hinweise“ does not touch the demo either.
 *
 * Built of the kit, like every shared part without a class, a colour or a word of its own:
 * `data-demo` with `data-demo-steps` (each `data-demo-step`, its state in a word), `data-demo-current`
 * (`data-demo-title`, `data-demo-text`, `data-demo-state`), `data-demo-actions` with `data-demo-show`,
 * `data-demo-back`, `data-demo-next`, `data-demo-end`; the mark `data-demo-ring` and the box
 * `data-demo-pointer` (`data-demo-pointer-side`: where the box stands beside the spot, `innen` inside a large
 * one) with `data-demo-pointer-arrow`, `data-demo-pointer-title`, `data-demo-pointer-text`,
 * `data-demo-pointer-next`. Their places are inline (`left`, `top`), as a floating window's are. While „weiter“
 * does the step: `data-demo-working`; why it could not: `data-demo-refused` (in the window and the box).
 *
 * The box can be moved and closed (the maintainer, 14 Dec 2026): dragged by its ground or its title line
 * (`data-demo-pointer-handle`, which takes the focus and moves by the arrow keys; Enter, Space or a double-click puts it back), with mouse
 * or touch, kept on screen, Escape giving a drag up; once moved it has no arrow (`data-demo-pointer-moved`), the
 * ring still marks the place. Its ✕ (`data-demo-pointer-close`) closes it: the demo goes on, the window says the
 * step, „Zeig mir, wo“ brings it back. Both hold for the step shown: the next step's box stands at its place.
 */
import {
  type DemoHands,
  type DemoRefusal,
  type DemoStep,
  type DemoTarget,
  type DemoWindowKey,
  demoProgress,
  demoStateNow,
  demoSteps,
  demoTarget,
  type ExampleId,
  performDemoAction,
  useStack,
  useStore,
} from '@lv-studio/app-state';
import { reportId } from '@lv-studio/workflow';
import {
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { type AnchorRect, type AnchorSide, anchorPlace, visibleRect } from '../controls/anchor-place.js';
import { useDesign } from '../controls/design.js';
import { Bar, Button, Note, Tree, TreeRow } from '../controls/kit.js';
import { addBlockNow } from '../motor.js';
import { navigateDone } from './frame.js';
import { reasonOf } from './node.js';
import { select } from './selection.js';

/* ---------- the session: which demo runs, at which step ---------- */

export interface DemoSession {
  /** The example whose demo runs; null: none. */
  example: ExampleId | null;
  /** The step shown (an index into `demoSteps(example)`). */
  at: number;
  /**
   * The windows a step names that were open at some time since the demo began (NF4): the left side holds one
   * window at a time, so opening the next closes the one before, and its step stays done.
   */
  seen: readonly DemoWindowKey[];
  /** „weiter“ is doing the step now (NF4b). */
  busy: boolean;
  /** Why „weiter“ could not do the step shown; cleared when another step is chosen. */
  refused: DemoRefused | null;
  /** The box at the marked spot, for the step shown: closed by its ✕, or moved by the planner (14 Dec 2026). */
  box: DemoBox;
}

/**
 * What the planner did to the step's box: `closed` by its ✕ (the demo goes on, „Zeig mir, wo“ brings it
 * back), `at` where it was dragged (its top left corner on screen; null: at its place beside the spot). Both
 * hold for the step shown only: the next step's box stands at its place again.
 */
export interface DemoBox {
  closed: boolean;
  at: { x: number; y: number } | null;
}

/** Why „weiter“ could not do a step: the action's refusal, or the step still open after it (`nochOffen`). */
export type DemoRefused = DemoRefusal | { kind: 'nochOffen' };

const BOX_AT_PLACE: DemoBox = { closed: false, at: null };
const NONE: DemoSession = { example: null, at: 0, seen: [], busy: false, refused: null, box: BOX_AT_PLACE };
let session: DemoSession = NONE;
const listeners = new Set<() => void>();

function change(next: DemoSession): void {
  // Another step (or demo): its box stands at its place again, shown.
  const moved = next.at !== session.at || next.example !== session.example;
  session = moved ? { ...next, box: BOX_AT_PLACE } : next;
  for (const l of listeners) l();
}

/** Close the step's box (its ✕): the demo goes on, the window „Demo“ says the step. */
export function closeDemoBox(): void {
  if (session.example !== null && !session.box.closed) change({ ...session, box: { ...session.box, closed: true } });
}

/** „Zeig mir, wo“: the step's box shown again, at its place beside the spot. */
export function showDemoBox(): void {
  if (session.example !== null && (session.box.closed || session.box.at !== null)) change({ ...session, box: BOX_AT_PLACE });
}

/** Where the planner moved the step's box (its top left corner on screen); null: back to its place. */
export function moveDemoBox(at: { x: number; y: number } | null): void {
  if (session.example === null) return;
  const was = session.box.at;
  if (was === at || (was && at && was.x === at.x && was.y === at.y)) return;
  change({ ...session, box: { ...session.box, at } });
}

/** Start the guided demo of an example (its project is open: `startDemoFiles`), at its first step. */
export function startGuidedDemo(example: ExampleId): void {
  change({ ...NONE, example });
}

/** End the demo. The project stays as it is. */
export function endDemo(): void {
  if (session.example !== null) change(NONE);
}

/** Show step `at` (clamped to the steps). */
export function demoGo(at: number): void {
  if (session.example === null) return;
  const n = demoSteps(session.example).length;
  change({ ...session, at: Math.max(0, Math.min(n - 1, at)), refused: null });
}

/** Whether the step shown is done now, by the state and the windows seen open (`noteDemoWindows`). */
function shownStepDone(): boolean {
  if (session.example === null) return false;
  const steps = demoSteps(session.example);
  return demoProgress(steps, { ...demoStateNow(), windows: session.seen }).done[session.at] === true;
}

/** How long the result of „weiter“ stands before the next step's place opens: a moment, less with reduced motion. */
export function demoResultPause(): number {
  const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  return reduced ? 150 : 700;
}

const wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/**
 * „weiter“ (NF4b): an open step is done first by its action, its result stands a moment, and only a step the
 * state then says is done is left for the next; a step done already only moves on. On the last step it does
 * the step and stays. A refusal stays at the step with its reason. Never twice at once.
 */
export async function demoWeiter(hands: DemoHands, pause: number = demoResultPause()): Promise<void> {
  const start = session;
  if (start.example === null || start.busy) return;
  const steps = demoSteps(start.example);
  const step = steps[start.at];
  if (!step) return;
  const last = start.at >= steps.length - 1;
  if (shownStepDone()) {
    if (!last) demoGo(start.at + 1);
    return;
  }
  change({ ...session, busy: true, refused: null });
  const acted = await performDemoAction(step.action, hands);
  // The result stands a moment; meanwhile the layout draws what the action opened.
  if (acted.ok) await wait(pause);
  const still = session.example === start.example && session.at === start.at;
  if (!still) {
    // Another step was chosen meanwhile, or the demo ended: nothing more to do here.
    if (session.busy) change({ ...session, busy: false });
    return;
  }
  if (!acted.ok) return change({ ...session, busy: false, refused: acted.why });
  if (!shownStepDone()) return change({ ...session, busy: false, refused: { kind: 'nochOffen' } });
  change({ ...session, busy: false, refused: null, at: last ? session.at : session.at + 1 });
}

/** What „weiter“ needs from the layout: its windows, the Baukasten's way to add, its services. */
function useDemoHands(onShowWindow?: (window: DemoWindowKey) => void): DemoHands {
  const { services } = useDesign();
  return {
    openWindow: (window) => onShowWindow?.(window),
    addBlock: (definition) => addBlockNow(definition, { level: true }),
    recalculate: () => services.recalculate(),
    exampleFiles: () => services.exampleFiles(),
  };
}

/** Why „weiter“ could not do the step, in a few words. */
function useRefusalText(refused: DemoRefused | null, words: DemoWords): string | null {
  const { texts } = useDesign();
  if (!refused) return null;
  switch (refused.kind) {
    case 'kannNicht':
      return words.refused.cannot(reasonOf(refused.state, texts.node));
    case 'abgelehnt':
      return words.refused.cannot(refused.text);
    case 'fehlt':
      return words.refused.missing;
    default:
      return words.refused[refused.kind];
  }
}

/** The layout says which windows a step names are open now; those not seen before are kept as seen. */
export function noteDemoWindows(open: readonly DemoWindowKey[]): void {
  if (session.example === null) return;
  const fresh = open.filter((w) => !session.seen.includes(w));
  if (fresh.length > 0) change({ ...session, seen: [...session.seen, ...fresh] });
}

/** The session now, outside React. */
export function demoNow(): DemoSession {
  return session;
}

function subscribe(h: () => void): () => void {
  listeners.add(h);
  return () => listeners.delete(h);
}

/** The session, redrawn when it changes. */
export function useDemo(): DemoSession {
  return useSyncExternalStore(subscribe, () => session, () => session);
}

/** The progress of the demo running, redrawn with the stores it reads and the windows seen open (`windows`). */
export function useDemoProgress(
  example: ExampleId | null,
  windows: readonly DemoWindowKey[] = [],
): { steps: readonly DemoStep[]; done: readonly boolean[]; count: number; finished: boolean } {
  // What the conditions read: the stores' parts behind `demoStateNow()`.
  const stack = useStack((s) => s.stack);
  const workflow = useStore((s) => s.workflow);
  const report = useStore((s) => s.runReport);
  const project = useStore((s) => s.project);
  const files = useStore((s) => s.blockFiles);
  const prices = useStore((s) => s.priceDetermination);
  const seen = useDemo().seen;
  const open = [...new Set([...seen, ...windows])].join(' ');
  // biome-ignore lint/correctness/useExhaustiveDependencies: `demoStateNow()` reads these stores; they say when to read again
  return useMemo(() => {
    const steps = example ? demoSteps(example) : [];
    const p = demoProgress(steps, { ...demoStateNow(), windows: open ? (open.split(' ') as DemoWindowKey[]) : [] });
    return { steps, done: p.done, count: p.count, finished: p.finished };
  }, [example, stack, workflow, report, project, files, prices, open]);
}

/* ---------- „Zeig mir, wo“ ---------- */

/** The windows a step may name, as the layout's dock knows them. */
export type DemoWindowName = DemoWindowKey;

/** The layout's id of each window a step may name (its dock's). */
export type DemoWindowIds = Record<DemoWindowKey, string>;

/**
 * Show a step's place: a window through the layout, a page by the one navigation, a Baustein by opening
 * its Workflow and page and choosing it for „Eigenschaften“ (with its settings to change when the step
 * asks for one, `settings`). A window's sign opens nothing: the planner opens the window.
 */
export async function showDemoPlace(target: DemoTarget, onShowWindow: (window: DemoWindowName) => void): Promise<void> {
  if (target.kind === 'schalter') return;
  if (target.kind === 'fenster') {
    onShowWindow(target.window);
    return;
  }
  if (target.kind === 'seite') {
    await navigateDone({ kind: 'werkzeug', id: target.page });
    return;
  }
  const { stack, activeTrack } = useStack.getState();
  const track = stack?.tracks.find((t) => t.id === activeTrack);
  if (!track) return;
  const node = target.path[0] ?? null;
  await navigateDone({ kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade ?? null, node, station: target.id });
  select({
    kind: 'block',
    track: track.id,
    node,
    id: target.id,
    reportId: reportId(target.path, target.id),
    ...(target.settings ? { view: 'kit' as const } : {}),
  });
  onShowWindow('eigenschaften');
}

/* ---------- the marked spot ---------- */

/**
 * The selector of the spot a step's box points at, by the attributes the parts write: a window's sign (in a
 * rail, or the Baukasten's in the top bar), ↻ of the step's Baustein in „Eigenschaften“, „LV erzeugen“, the
 * area „Prüfpunkt“ in „Eigenschaften“, the middle, or a window as a whole. Null: nothing to mark.
 */
export function demoMarkSelector(step: DemoStep, target: DemoTarget | null, ids: DemoWindowIds): string | null {
  if (!target) return null;
  if (target.kind === 'schalter') return `[data-rail-item="${ids[target.window]}"], [data-dock-toggle="${ids[target.window]}"]`;
  switch (step.mark) {
    case 'aktualisieren':
      return target.kind === 'baustein' ? `[data-node-refresh-now-button="${target.id}"]` : null;
    case 'lv-erzeugen':
      return '[data-lv-create-button]';
    case 'pruefpunkt':
      return '[data-node-checkpoint-settings]';
    case 'mitte':
      return '[data-dock-middle-body]';
  }
  return target.kind === 'fenster' ? `[data-window="${ids[target.window]}"]` : null;
}

/** The part of the marked spot on screen (the shared geometry of a floating box, `controls/anchor-place.ts`). */
export type DemoRect = AnchorRect;

/** The first element the selector finds that is seen, and what of it is seen. */
function markedNow(selector: string): { el: HTMLElement; rect: DemoRect } | null {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    // A spot inside the demo's own window or box is never the place to click.
    if (el.closest('[data-demo], [data-demo-pointer]')) continue;
    const rect = visibleRect(el);
    if (rect) return { el, rect };
  }
  // Not seen yet: brought into sight once, where it lies in a scrolled window.
  const first = [...document.querySelectorAll<HTMLElement>(selector)].find((el) => !el.closest('[data-demo], [data-demo-pointer]'));
  first?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  return null;
}

/** Whether the box stands at the marked spot now: then the window does not repeat the step's text. */
let pointing = false;
const pointingListeners = new Set<() => void>();
function setPointing(on: boolean): void {
  if (pointing === on) return;
  pointing = on;
  for (const l of pointingListeners) l();
}
function usePointing(): boolean {
  return useSyncExternalStore(
    (h) => {
      pointingListeners.add(h);
      return () => pointingListeners.delete(h);
    },
    () => pointing,
    () => pointing,
  );
}

/** The box's width. */
const BOX_W = 280;

export type DemoPointerSide = AnchorSide;

/** Where the box stands beside the spot: the shared rule of a floating box (`anchorPlace`). */
export const pointerPlace = anchorPlace;

/** A box moved by the planner, kept wholly on the screen (8 px from its edges, as at its place). */
export function boxOnScreen(at: { x: number; y: number }, h: number, vw: number, vh: number): { x: number; y: number } {
  const keep = (v: number, hi: number) => Math.round(Math.max(8, Math.min(Math.max(8, hi), v)));
  return { x: keep(at.x, vw - BOX_W - 8), y: keep(at.y, vh - h - 8) };
}

/** Focus the marked spot once it is there (a few frames after the place was shown), for the keyboard. */
function focusMarkSoon(selector: string | null): void {
  if (!selector) return;
  let tries = 30;
  const look = () => {
    const found = markedNow(selector);
    if (found) {
      found.el.focus?.({ preventScroll: true });
      return;
    }
    if (--tries > 0) requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

/* ---------- the window ---------- */

export interface DemoWords {
  /** The accessible name of the list of steps. */
  steps: string;
  /** How far the demo is: „3 von 11 erledigt“. */
  progress: (done: number, all: number) => string;
  /** A step's state in a word. */
  done: string;
  open: string;
  /** The number before a step's title. */
  number: (n: number) => string;
  show: string;
  showTip: string;
  back: string;
  next: string;
  end: string;
  endTip: string;
  /** Every step is done. */
  finished: string;
  /** No demo runs (the window opened by hand). */
  none: string;
  /** The current step's place is not in the project (a Baustein taken out). */
  nowhere: string;
  /** The accessible name of the box at the marked spot: „Demo, Schritt 4“. */
  pointer: (n: number) => string;
  /** The box's title line as the handle to move it: what it is, and its tooltip (drag, arrow keys, Enter). */
  move: string;
  moveTip: string;
  /** The tooltip of „weiter“ (NF4b): it does the step if it is open, then goes on. */
  nextTip: string;
  /** While „weiter“ does the step. */
  working: string;
  /** Why „weiter“ could not do the step (NF4b), a few words each. */
  refused: {
    /** The action's own reason (the node's ⊗, a refusal's sentence). */
    cannot: (reason: string) => string;
    laeuft: string;
    missing: string;
    eingefroren: string;
    keinEingang: string;
    keinePosition: string;
    keinVorschlag: string;
    nochOffen: string;
  };
}

/** The step shown once when it is chosen (the window may be drawn again, the place is not shown again). */
let shownStep = '';

export function DemoWindow({
  words,
  onShowWindow,
  ids,
  windows = [],
}: {
  words: DemoWords;
  onShowWindow: (window: DemoWindowName) => void;
  ids: DemoWindowIds;
  /** The windows a step may name that are open now (the layout's dock). */
  windows?: readonly DemoWindowKey[];
}) {
  const demo = useDemo();
  const { steps, done, count, finished } = useDemoProgress(demo.example, windows);
  const workflow = useStore((s) => s.workflow);
  const pointed = usePointing();
  const hands = useDemoHands(onShowWindow);
  const refusal = useRefusalText(demo.refused, words);
  const open = windows.join(' ');
  // biome-ignore lint/correctness/useExhaustiveDependencies: `open` says the windows
  useEffect(() => noteDemoWindows(windows), [open]);
  // A step chosen in the list further down: its title at the top comes back into sight.
  const top = useRef<HTMLDivElement>(null);
  const at = Math.min(demo.at, Math.max(0, steps.length - 1));
  const step = steps[at];
  const target = step ? demoTarget(step.place, workflow) : null;
  const show = () => {
    if (!step || !target) return;
    // The box comes back at its place, also after its ✕ or a drag.
    showDemoBox();
    void showDemoPlace(target, onShowWindow).then(() => focusMarkSoon(demoMarkSelector(step, target, ids)));
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: only a step newly chosen shows its place
  useEffect(() => {
    top.current?.scrollIntoView?.({ block: 'start' });
    const key = `${demo.example}:${demo.at}`;
    if (demo.example === null || shownStep === key) return;
    const first = shownStep === '' || !shownStep.startsWith(`${demo.example}:`);
    shownStep = key;
    // The demo's start shows nothing: its first step is a window's sign.
    if (!first) show();
  }, [demo.example, demo.at]);
  if (demo.example === null || !step) {
    shownStep = '';
    return (
      <div data-demo="">
        <Note data={{ 'data-demo-none': '' }}>{words.none}</Note>
      </div>
    );
  }
  const state = (i: number) => (done[i] ? words.done : words.open);
  return (
    <div data-demo="" data-demo-example={demo.example} ref={top}>
      <Note data={{ 'data-demo-progress': `${count}/${steps.length}` }}>{finished ? words.finished : words.progress(count, steps.length)}</Note>
      <section data-demo-current={step.id} aria-live="polite">
        <Note data={{ 'data-demo-title': '' }}>
          <strong>{`${words.number(at + 1)} ${step.title}`}</strong> <span data-demo-state={done[at] ? 'erledigt' : 'offen'}>{`(${state(at)})`}</span>
        </Note>
        {/* The text stands in the box at the marked spot; here only while no box shows it (none marked, or its ✕). */}
        {pointed ? null : <Note data={{ 'data-demo-text': '' }}>{step.text}</Note>}
        {target ? null : <Note data={{ 'data-demo-nowhere': '' }}>{words.nowhere}</Note>}
        {demo.busy ? <Note data={{ 'data-demo-working': '' }}>{words.working}</Note> : null}
        {refusal ? <Note data={{ 'data-demo-refused': demo.refused?.kind ?? '' }}>{refusal}</Note> : null}
      </section>
      <Bar data={{ 'data-demo-actions': '' }}>
        <Button kind="primary" small label={words.showTip} disabled={!target} data={{ 'data-demo-show': '' }} onClick={show}>
          {words.show}
        </Button>
        <Button small disabled={at === 0} data={{ 'data-demo-back': '' }} onClick={() => demoGo(at - 1)}>
          {words.back}
        </Button>
        <Button
          small
          label={words.nextTip}
          disabled={demo.busy || (at === steps.length - 1 && done[at] === true)}
          data={{ 'data-demo-next': '' }}
          onClick={() => void demoWeiter(hands)}
        >
          {words.next}
        </Button>
        <Button kind="link" small label={words.endTip} data={{ 'data-demo-end': '' }} onClick={endDemo}>
          {words.end}
        </Button>
      </Bar>
      <Tree label={words.steps} data={{ 'data-demo-steps': '' }}>
        {steps.map((s, i) => (
          <TreeRow
            key={s.id}
            current={i === at}
            onOpen={() => demoGo(i)}
            labelData={{ 'data-demo-step': s.id, 'data-demo-step-state': done[i] ? 'erledigt' : 'offen' }}
            meta={<span data-demo-step-word="">{state(i)}</span>}
          >
            {`${words.number(i + 1)} ${s.title}`}
          </TreeRow>
        ))}
      </Tree>
    </div>
  );
}

/* ---------- the ring and the box at the marked spot ---------- */

/**
 * The ring around the marked spot and the box with the step's text beside it, its arrow pointing at the
 * spot. It follows the spot every frame while one is marked (a window moved, a column resized, a list
 * scrolled); while the spot is not on screen, neither is drawn and the window shows the text.
 */
export function DemoPointer({
  words,
  ids,
  windows = [],
  onShowWindow,
}: {
  words: DemoWords;
  ids: DemoWindowIds;
  windows?: readonly DemoWindowKey[];
  /** How „weiter“ opens a window (NF4b), as the window „Demo“ does. */
  onShowWindow?: (window: DemoWindowName) => void;
}) {
  const demo = useDemo();
  const hands = useDemoHands(onShowWindow);
  const refusal = useRefusalText(demo.refused, words);
  const { steps, done } = useDemoProgress(demo.example, windows);
  const workflow = useStore((s) => s.workflow);
  const at = Math.min(demo.at, Math.max(0, steps.length - 1));
  const step = demo.example === null ? undefined : steps[at];
  const target = step ? demoTarget(step.place, workflow) : null;
  const selector = step ? demoMarkSelector(step, target, ids) : null;
  // The box's ✕ is a window's: its sign and its word („Schließen“).
  const shut = useDesign().texts.window;
  const [rect, setRect] = useState<DemoRect | null>(null);
  const box = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(120);
  useEffect(() => {
    if (!selector || typeof requestAnimationFrame !== 'function') {
      setRect(null);
      return;
    }
    let frame = 0;
    let last = '';
    const tick = () => {
      const found = markedNow(selector);
      const r = found?.rect ?? null;
      const key = r ? `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}` : '';
      if (key !== last) {
        last = key;
        setRect(r);
      }
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [selector]);
  const closed = demo.box.closed;
  useEffect(() => {
    setPointing(rect !== null && step !== undefined && !closed);
    return () => setPointing(false);
  }, [rect, step, closed]);
  useLayoutEffect(() => {
    const h = box.current?.offsetHeight ?? 0;
    if (h > 0 && Math.abs(h - height) > 1) setHeight(h);
  });
  if (!rect || !step) return null;
  const vw = globalThis.innerWidth || 1280;
  const vh = globalThis.innerHeight || 800;
  const ring = <div data-demo-ring="" aria-hidden="true" style={{ left: rect.x - 3, top: rect.y - 3, width: rect.w + 6, height: rect.h + 6 }} />;
  // Its ✕ closes the box for this step; the ring stays at the place, the window „Demo“ says the step.
  if (closed) return ring;
  const place = pointerPlace(rect, BOX_W, height, vw, vh);
  // Moved by the planner: where it was put (kept on screen), without the arrow, which would point nowhere.
  const moved = demo.box.at;
  const { x, y } = moved ? boxOnScreen(moved, height, vw, vh) : place;
  const arrow: CSSProperties = place.side === 'rechts' || place.side === 'links' ? { top: place.arrow } : place.side === 'innen' ? {} : { left: place.arrow };
  const drag = (e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    e.preventDefault();
    const view = e.currentTarget.ownerDocument.defaultView ?? window;
    const el = e.currentTarget;
    // Where the box stood at the press and where the pointer was: the drag adds the pointer's way to it.
    const sx = e.clientX;
    const sy = e.clientY;
    const ox = x;
    const oy = y;
    const before = demo.box.at;
    let going = false;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - sx;
      const dy = ev.clientY - sy;
      // A press that hardly moves is no drag: the box stays at its place, its arrow with it.
      if (!going && Math.abs(dx) < 4 && Math.abs(dy) < 4) return;
      going = true;
      // The box's height and the screen as they are now, not as at the press.
      moveDemoBox(boxOnScreen({ x: ox + dx, y: oy + dy }, el.offsetHeight || height, view.innerWidth || vw, view.innerHeight || vh));
    };
    const end = () => {
      view.removeEventListener('pointermove', move);
      view.removeEventListener('pointerup', end);
      view.removeEventListener('pointercancel', giveUp);
      view.removeEventListener('keydown', onEscape, true);
    };
    const giveUp = () => {
      moveDemoBox(before);
      end();
    };
    // Escape gives the drag up: the box goes back to where it stood before, and nothing else hears this Escape
    // (no large window, panel, menu or hint closes with it).
    const onEscape = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      giveUp();
    };
    view.addEventListener('pointermove', move);
    view.addEventListener('pointerup', end);
    view.addEventListener('pointercancel', giveUp);
    view.addEventListener('keydown', onEscape, true);
  };
  // The title line is a button whose action is „back to its place“ (Enter, Space, Home, a double-click); the arrow
  // keys move the box from it (Shift: farther).
  const keys = (e: ReactKeyboardEvent<HTMLElement>) => {
    const d = e.shiftKey ? 48 : 16;
    const ways: Record<string, readonly [number, number]> = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d], ArrowDown: [0, d] };
    const by = ways[e.key];
    if (by) moveDemoBox(boxOnScreen({ x: x + by[0], y: y + by[1] }, height, vw, vh));
    else if (e.key === 'Enter' || e.key === ' ' || e.key === 'Home') moveDemoBox(null);
    else return;
    e.preventDefault();
  };
  return (
    <>
      {ring}
      <aside
        ref={box}
        data-demo-pointer={step.id}
        data-demo-pointer-side={place.side}
        data-demo-pointer-moved={moved ? '' : undefined}
        aria-label={words.pointer(at + 1)}
        aria-live="polite"
        style={{ left: x, top: y, width: BOX_W }}
        onPointerDown={drag}
      >
        {place.side === 'innen' || moved ? null : <span data-demo-pointer-arrow="" aria-hidden="true" style={arrow} />}
        <div
          data-demo-pointer-handle=""
          role="button"
          tabIndex={0}
          aria-roledescription={words.move}
          title={words.moveTip}
          onKeyDown={keys}
          onDoubleClick={() => moveDemoBox(null)}
        >
          <Note data={{ 'data-demo-pointer-title': '' }}>
            <strong>{`${words.number(at + 1)} ${step.title}`}</strong> <span data-demo-state={done[at] ? 'erledigt' : 'offen'}>{`(${done[at] ? words.done : words.open})`}</span>
          </Note>
        </div>
        <button type="button" data-demo-pointer-close="" aria-label={shut.close} title={shut.close} onClick={closeDemoBox}>
          {shut.closeSign}
        </button>
        <Note data={{ 'data-demo-pointer-text': '' }}>{step.text}</Note>
        {demo.busy ? <Note data={{ 'data-demo-working': '' }}>{words.working}</Note> : null}
        {refusal ? <Note data={{ 'data-demo-refused': demo.refused?.kind ?? '' }}>{refusal}</Note> : null}
        <Bar>
          <Button
            small
            kind={done[at] ? 'primary' : 'secondary'}
            label={words.nextTip}
            disabled={demo.busy || (at === steps.length - 1 && done[at] === true)}
            data={{ 'data-demo-pointer-next': '' }}
            onClick={() => void demoWeiter(hands)}
          >
            {words.next}
          </Button>
        </Bar>
      </aside>
    </>
  );
}
