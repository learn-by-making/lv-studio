/**
 * Hints instead of sentences (NF8a, finding 34): no explaining sentence stands on the surface; where one is
 * needed, it comes in a small floating box at the place where something happens, when it happens. One switch
 * „Hinweise“ governs every explaining text (these boxes and the explanations the parts still show while it is on:
 * `useHintsOn()`); it is remembered in this browser (`hints-model.ts`), on at the first start.
 *
 * A page shows a hint by its stable id at an element, at the moment of the trigger:
 *
 *     onClick={(e) => { if (!folderSupported()) showHint('ablage.ordner-browser', e.currentTarget, t.noFolder); }}
 *
 * Triggers are: an action that could not do what was asked, a first arrival at a place, an input that needs a
 * format. A disabled control stays silent (it is grey and has its tooltip); a hint never replaces a state word.
 *
 * One hint at a time; a newer one replaces it. The box (`FloatingHint`, drawn once by the layout over its frame)
 * points at its element with the demo's geometry (`anchor-place.ts`) and follows it; it closes on Escape, on a
 * press outside it, and when its element goes away. It never takes the focus: it is announced politely, and Tab
 * from its element leads into its two actions, „ausblenden“ (this hint, remembered by its id) and „alle
 * ausblenden“ (the switch off). ☰ → „Hinweise zeigen“, the command and Einstellungen switch it on again, which
 * shows the hints hidden one by one again too.
 *
 * Built of the kit: no class, no colour, no word of its own (`HintWords` from the layout). Attributes:
 * `data-hint-layer` (the polite live region, always there), the box `data-hint` (its id) with `data-hint-side`
 * (`rechts`/`links`/`unten`/`oben`/`innen`), `data-hint-arrow`, `data-hint-text`, `data-hint-actions` with
 * `data-hint-hide` and `data-hint-hide-all`. Its place is inline (`left`, `top`).
 */
import { type CSSProperties, type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { type AnchorRect, anchorPlace, visibleRect } from './anchor-place.js';
import { hintShows, type HintStorage, readHiddenHints, readHintsOn, withHidden, writeHiddenHints, writeHintsOn } from './hints-model.js';
import { Button } from './kit.js';

/* ---------- the store ---------- */

/** The hint shown now: its id, the element it points at, its words; `n` tells a hint shown again from the last. */
export interface ShownHint {
  id: string;
  at: Element;
  text: string;
  n: number;
}

interface HintState {
  on: boolean;
  hidden: readonly string[];
  shown: ShownHint | null;
}

function storage(): HintStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

let state: HintState = { on: readHintsOn(storage()), hidden: readHiddenHints(storage()), shown: null };
let count = 0;
const listeners = new Set<() => void>();

function change(next: HintState): void {
  state = next;
  for (const l of listeners) l();
}

function subscribe(h: () => void): () => void {
  listeners.add(h);
  return () => listeners.delete(h);
}

/** Read the switch and the hidden hints from this browser again (a test, another tab's change). */
export function rereadHints(): void {
  change({ on: readHintsOn(storage()), hidden: readHiddenHints(storage()), shown: null });
}

/** Whether hints are switched on now, outside React. */
export function hintsOn(): boolean {
  return state.on;
}

/**
 * Whether hints are switched on: the parts show an explanation only while this is true (the help of a Baustein,
 * the sentence of a step). Redrawn when the switch changes.
 */
export function useHintsOn(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => state.on,
    () => state.on,
  );
}

/**
 * Switch hints on or off and remember it in this browser. On shows the hints hidden one by one again too
 * („Hinweise zeigen“ brings all back); off closes the hint shown.
 */
export function setHintsOn(on: boolean): void {
  writeHintsOn(storage(), on);
  if (on) writeHiddenHints(storage(), []);
  change({ on, hidden: on ? [] : state.hidden, shown: on ? state.shown : null });
}

/**
 * Show the hint `id` with `text` at the element `at`, now. Nothing happens while hints are off, for a hint hidden
 * by its id, without an element, or for an empty text; true when it shows. A newer hint replaces the one shown.
 */
export function showHint(id: string, at: Element | null | undefined, text: string): boolean {
  if (!at || !text || !hintShows(state.on, state.hidden, id)) return false;
  count += 1;
  change({ ...state, shown: { id, at, text, n: count } });
  return true;
}

/** Close the hint shown (only `id`, when given). It may come again at its next trigger. */
export function closeHint(id?: string): void {
  if (!state.shown || (id !== undefined && state.shown.id !== id)) return;
  change({ ...state, shown: null });
}

/** „ausblenden“: this hint does not come again in this browser, until hints are switched on again. */
export function hideHint(id: string): void {
  const hidden = withHidden(state.hidden, id);
  writeHiddenHints(storage(), hidden);
  change({ ...state, hidden, shown: state.shown?.id === id ? null : state.shown });
}

/** „alle ausblenden“: the switch off. */
export function hideAllHints(): void {
  setHintsOn(false);
}

/** The hint shown now, redrawn when it changes. */
export function useShownHint(): ShownHint | null {
  return useSyncExternalStore(
    subscribe,
    () => state.shown,
    () => state.shown,
  );
}

/* ---------- the box ---------- */

/** The layout's words of the box. */
export interface HintWords {
  /** The box's accessible name („Hinweis“). */
  label: string;
  hide: string;
  hideTip: string;
  hideAll: string;
  hideAllTip: string;
}

const BOX_W = 260;

/** The part of the element on screen; while it is not laid out (a document without layout), its own box. */
function placeOf(el: Element): AnchorRect {
  const seen = visibleRect(el);
  if (seen) return seen;
  const r = el.getBoundingClientRect();
  return { x: r.left, y: r.top, w: r.width, h: r.height };
}

/**
 * The floating hint, drawn once by the layout over its frame (it stands fixed, at the element of the hint shown).
 * The live region is always there, so a hint that appears is announced.
 */
export function FloatingHint({ words }: { words: HintWords }) {
  const shown = useShownHint();
  const on = useHintsOn();
  const hint = on ? shown : null;
  const box = useRef<HTMLElement>(null);
  const [rect, setRect] = useState<AnchorRect | null>(null);
  const [height, setHeight] = useState(64);
  // Tab from the element led through the box once: the next Tab from the element goes on as usual.
  const passed = useRef(false);

  // Follow the element every frame; close when it goes away.
  useEffect(() => {
    passed.current = false;
    if (!hint) {
      setRect(null);
      return;
    }
    let frame = 0;
    let last = '';
    const tick = () => {
      if (!hint.at.isConnected) {
        closeHint(hint.id);
        return;
      }
      const r = placeOf(hint.at);
      const key = `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.w)},${Math.round(r.h)}`;
      if (key !== last) {
        last = key;
        setRect(r);
      }
      if (typeof requestAnimationFrame === 'function') frame = requestAnimationFrame(tick);
    };
    tick();
    return () => {
      if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(frame);
    };
  }, [hint]);

  // Escape closes (and does nothing else); a press outside the box closes; Tab from the element leads in.
  useEffect(() => {
    if (!hint) return;
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        closeHint(hint.id);
        return;
      }
      if (e.key !== 'Tab' || e.shiftKey || passed.current) return;
      const focus = document.activeElement;
      if (!focus || !(hint.at === focus || hint.at.contains(focus))) return;
      const first = box.current?.querySelector<HTMLElement>('button');
      if (!first) return;
      e.preventDefault();
      first.focus({ preventScroll: true });
    };
    const press = (e: Event) => {
      if (box.current?.contains(e.target as Node)) return;
      closeHint(hint.id);
    };
    document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', press, true);
    return () => {
      document.removeEventListener('keydown', key, true);
      document.removeEventListener('pointerdown', press, true);
    };
  }, [hint]);

  useLayoutEffect(() => {
    const h = box.current?.offsetHeight ?? 0;
    if (h > 0 && Math.abs(h - height) > 1) setHeight(h);
  });

  // Shift+Tab from the first action and Tab from the last go back to the element.
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Tab' || !hint) return;
    const buttons = [...(box.current?.querySelectorAll<HTMLElement>('button') ?? [])];
    const at = buttons.indexOf(document.activeElement as HTMLElement);
    const out = e.shiftKey ? at === 0 : at === buttons.length - 1;
    if (!out || !(hint.at instanceof HTMLElement)) return;
    e.preventDefault();
    passed.current = !e.shiftKey;
    hint.at.focus({ preventScroll: true });
  };

  const place = hint && rect ? anchorPlace(rect, BOX_W, height, globalThis.innerWidth || 1280, globalThis.innerHeight || 800) : null;
  const arrow: CSSProperties =
    !place || place.side === 'innen' ? {} : place.side === 'rechts' || place.side === 'links' ? { top: place.arrow } : { left: place.arrow };
  return (
    <div data-hint-layer="" aria-live="polite">
      {hint && place ? (
        <aside
          key={hint.n}
          ref={box}
          data-hint={hint.id}
          data-hint-side={place.side}
          aria-label={words.label}
          style={{ left: place.x, top: place.y, width: BOX_W }}
          onKeyDown={keys}
        >
          {place.side === 'innen' ? null : <span data-hint-arrow="" aria-hidden="true" style={arrow} />}
          <p data-hint-text="">{hint.text}</p>
          <span data-hint-actions="">
            <Button kind="link" small tip={words.hideTip} data={{ 'data-hint-hide': '' }} onClick={() => hideHint(hint.id)}>
              {words.hide}
            </Button>
            <Button kind="link" small tip={words.hideAllTip} data={{ 'data-hint-hide-all': '' }} onClick={hideAllHints}>
              {words.hideAll}
            </Button>
          </span>
        </aside>
      ) : null}
    </div>
  );
}
