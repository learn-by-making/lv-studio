/**
 * Tips („Tipps“) on screen: `TipBox` draws the one tip of the current context as a floating box, `TipsSwitch` turns
 * all tips off and on. A shared part like the kit: no class name, no colour, no word of its own (the words come in
 * as `words`, a layout's `texts.tips`), only `data-*` attributes; it needs neither the engine nor `useDesign()`.
 * Which tip shows is the pure model's answer (`tips-model.ts`); nothing here knows an app.
 *
 * The box (`data-tip-box`, the tip's id) holds the title (`data-tip-title`), the text (`data-tip-text`) and the
 * actions (`data-tip-actions`: „Verstanden“ `data-tip-understood`, the quiet „Keine Tipps mehr zeigen“
 * `data-tip-no-more`, drawn as the kit's buttons by `data-kit-button`). It stands beside the element with
 * `data-tip-anchor="<the tip's anchor>"` (`data-tip-placement`: `unten`, `oben`, `rechts`, `links`), or without one in
 * the bottom right corner of its container (`ecke`); until it is measured it has no placement. Its place is geometry
 * (`left`, `top` in viewport pixels, inline); `position: fixed` and the look come from the layout's stylesheet, so
 * the box never shifts the layout. It follows the anchor on resize and scroll.
 *
 * Accessibility: the box is a `note` (supplementary content), not a modal and not a live region. A tip appears on
 * nearly every change of mode or tool: an announcement would talk over the name of the control just pressed, every
 * time. It never takes the focus; its buttons are real buttons in the tab order where the host mounts it; Escape
 * while the focus is inside marks the tip seen, and the focus goes back to where it came from when the box closes.
 * Outside its own rectangle it takes no click.
 *
 * The state (on or off, the tips seen) is one per browser for every app (`localStorage` key `lvs-tipps`): the PDF
 * tool's tips and LV-Studio's share one switch, told apart by their ids.
 */
import { type KeyboardEvent, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { Data } from './design.js';
import type { TipWords } from './texts-tips.js';
import { markSeen, placeTip, readTipState, switchTips, type Tip, type TipPlace, type TipRect, type TipState, type TipStorage, tipFor, writeTipState } from './tips-model.js';

const KEY = 'lvs-tipps';

/** This browser's storage, one for every app that shows tips; without one (a private window that forbids it) the state stays for the session. */
export const browserTipStorage: TipStorage = {
  read: () => {
    try {
      return typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  write: (raw) => {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, raw);
    } catch {
      // only not kept
    }
  },
};

/** A storage in memory (tests, or a host that keeps nothing). */
export function memoryTipStorage(raw: string | null = null): TipStorage & { raw: string | null } {
  const s = {
    raw,
    read: () => s.raw,
    write: (r: string) => {
      s.raw = r;
    },
  };
  return s;
}

type Listener = () => void;

/** The tips' state, read once from its storage and kept there on every change. */
export class TipStore {
  private state: TipState;
  private readonly listeners = new Set<Listener>();
  private readonly storage: TipStorage;

  constructor(storage: TipStorage) {
    this.storage = storage;
    this.state = readTipState(storage.read());
  }

  get(): TipState {
    return this.state;
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private set(next: TipState): void {
    if (next === this.state) return;
    this.state = next;
    this.storage.write(writeTipState(next));
    for (const l of this.listeners) l();
  }

  /** „Verstanden“: tip `id` is not shown again. */
  seen(id: string): void {
    this.set(markSeen(this.state, id));
  }

  /** Off: no tips; on again: every tip is shown again. */
  switch(on: boolean): void {
    this.set(switchTips(this.state, on));
  }
}

let shared: TipStore | null = null;

/** The tips' state of this browser, read once. */
export function sharedTips(): TipStore {
  shared ??= new TipStore(browserTipStorage);
  return shared;
}

/**
 * Put another store in the place of this browser's (a test starts from its own memory storage, so it never reads
 * what another test or the real browser kept); `null` reads this browser's again at the next use. Parts mounted
 * before keep the store they had: replace it before rendering.
 */
export function replaceSharedTips(store: TipStore | null): void {
  shared = store;
}

/** The tips' state; the part draws again when it changes. */
export function useTipState(store: TipStore = sharedTips()): TipState {
  return useSyncExternalStore(store.subscribe, () => store.get(), () => store.get());
}

/** The one tip to show now for `context` (most specific key first), or `null`. */
export function useTip(tips: readonly Tip[], context: readonly string[], store: TipStore = sharedTips()): Tip | null {
  return tipFor(tips, context, useTipState(store));
}

/* ---------- the box ---------- */

export interface TipBoxProps {
  /** Every tip of the host; the model picks the one for `context`. */
  tips: readonly Tip[];
  /** The context keys now, from the most to the least specific. */
  context: readonly string[];
  words: TipWords;
  store?: TipStore;
  data?: Data;
}

const rectOf = (r: DOMRect): TipRect => ({ left: r.left, top: r.top, width: r.width, height: r.height });

/** The shown element marked as anchor `name`, outside the box; `null` when none is shown. */
function anchorOf(name: string, box: HTMLElement): HTMLElement | null {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-tip-anchor]'))) {
    if (el.getAttribute('data-tip-anchor') !== name || box.contains(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 || r.height > 0) return el;
  }
  return null;
}

const later = (f: () => void): (() => void) => {
  if (typeof requestAnimationFrame === 'function') {
    const id = requestAnimationFrame(f);
    return () => cancelAnimationFrame(id);
  }
  const id = setTimeout(f, 16);
  return () => clearTimeout(id);
};

/** Draws the one tip of the context, or nothing (tips off, all seen, no tip for the context). */
export function TipBox({ tips, context, words, store, data }: TipBoxProps) {
  const s = store ?? sharedTips();
  const tip = useTip(tips, context, s);
  return tip ? <TipCard tip={tip} words={words} store={s} data={data} /> : null;
}

function TipCard({ tip, words, store, data }: { tip: Tip; words: TipWords; store: TipStore; data: Data | undefined }) {
  const box = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLElement | null>(null);
  const [place, setPlace] = useState<TipPlace | null>(null);
  const textId = useId();

  // biome-ignore lint/correctness/useExhaustiveDependencies: another tip has another size, so it is measured again
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    let alive = true;
    let cancel: (() => void) | null = null;
    const measure = () => {
      cancel = null;
      if (!alive) return;
      const target = tip.anchor ? anchorOf(tip.anchor, el) : null;
      const size = el.getBoundingClientRect();
      const parent = el.parentElement?.getBoundingClientRect();
      const viewport = { width: window.innerWidth || document.documentElement.clientWidth, height: window.innerHeight || document.documentElement.clientHeight };
      const next = placeTip(target ? rectOf(target.getBoundingClientRect()) : null, { width: size.width, height: size.height }, viewport, tip.side, parent ? rectOf(parent) : undefined);
      setPlace((p) => (p && p.left === next.left && p.top === next.top && p.placement === next.placement ? p : next));
    };
    const soon = () => {
      cancel ??= later(measure);
    };
    measure();
    // once more after the host's layout has settled (a window that opens with the same change)
    soon();
    window.addEventListener('resize', soon);
    window.addEventListener('scroll', soon, true);
    return () => {
      alive = false;
      cancel?.();
      window.removeEventListener('resize', soon);
      window.removeEventListener('scroll', soon, true);
    };
  }, [tip.id, tip.anchor, tip.side]);

  // the focus was in the box and the box went away: it goes back to where it came from
  useEffect(
    () => () => {
      const to = back.current;
      if (to?.isConnected && (document.activeElement === null || document.activeElement === document.body)) to.focus();
    },
    [],
  );

  const understood = () => store.seen(tip.id);
  const noMore = () => store.switch(false);
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    understood();
  };

  return (
    <div
      ref={box}
      role="note"
      aria-label={`${words.box}: ${tip.title}`}
      aria-describedby={textId}
      data-tip-box={tip.id}
      data-tip-placement={place?.placement}
      style={place ? { left: place.left, top: place.top } : undefined}
      onKeyDown={onKeyDown}
      onFocus={(e) => {
        const from = e.relatedTarget as HTMLElement | null;
        if (from && !e.currentTarget.contains(from)) back.current = from;
      }}
      {...data}
    >
      <p data-tip-title="">{tip.title}</p>
      <p data-tip-text="" id={textId}>
        {tip.text}
      </p>
      <div data-tip-actions="">
        <button type="button" data-kit-button="primary" data-kit-size="small" data-tip-understood="" title={words.understoodTip} onClick={understood}>
          {words.understood}
        </button>
        <button type="button" data-kit-button="link" data-kit-size="small" data-tip-no-more="" title={words.noMoreTip} onClick={noMore}>
          {words.noMore}
        </button>
      </div>
    </div>
  );
}

/* ---------- the switch ---------- */

export interface TipsSwitchProps {
  words: TipWords;
  store?: TipStore;
  /** The host's attributes, so its bar draws the switch as its own (`data-plan-sign-button`). */
  data?: Data;
}

/** „Tipps“: pressed while tips are on; turned on again, every tip is shown again. */
export function TipsSwitch({ words, store, data }: TipsSwitchProps) {
  const s = store ?? sharedTips();
  const on = useTipState(s).on;
  return (
    <button type="button" data-tips-switch="" aria-pressed={on} title={on ? words.switchTipOn : words.switchTipOff} onClick={() => s.switch(!on)} {...data}>
      {words.switchLabel}
    </button>
  );
}
