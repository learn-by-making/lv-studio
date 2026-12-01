import { create } from 'zustand';

/**
 * What the tips system remembers (decision 0044): views whose first-visit
 * popup has been seen, all tips off, tips off per module. Per user in
 * `localStorage` (one key per user name, a shared key without one); every
 * access in try/catch — without storage the state lives for the session.
 * Both layouts read the same store, so a layout switch keeps it.
 *
 * Structurally the `TippSchalter` of `@lv-studio/tipps`: pass the store's
 * state straight to `tippFuer()` / `erstbesuchTipp()`.
 */

export const TIPS_KEY = 'lv-studio:tipps';

export interface TipsState {
  off: boolean;
  modulesOff: string[];
  /** View anchors whose first-visit popup has been shown and closed. */
  seen: string[];
}

export const TIPS_EMPTY: TipsState = { off: false, modulesOff: [], seen: [] };

function key(user: string | null): string {
  return user ? `${TIPS_KEY}:${user}` : TIPS_KEY;
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : [];
}

/**
 * Tolerant reader: anything unreadable is the empty state, never an error. Reads the names stored
 * before the format step too (`aus`, `modulAus`, `gesehen`); a new name wins where
 * both are there, and the next write stores only the new ones. The key stays.
 */
export function tipsStateRead(text: string | null): TipsState {
  if (!text) return { ...TIPS_EMPTY };
  try {
    const raw = JSON.parse(text) as Record<string, unknown>;
    if (typeof raw !== 'object' || raw === null) return { ...TIPS_EMPTY };
    return {
      off: typeof raw.off === 'boolean' ? raw.off : raw.aus === true,
      modulesOff: strings(raw.modulesOff ?? raw.modulAus),
      seen: strings(raw.seen ?? raw.gesehen),
    };
  } catch {
    return { ...TIPS_EMPTY };
  }
}

function read(user: string | null): TipsState {
  try {
    const s = (globalThis as { localStorage?: Storage }).localStorage;
    return tipsStateRead(s ? s.getItem(key(user)) : null);
  } catch {
    return { ...TIPS_EMPTY };
  }
}

function write(user: string | null, state: TipsState): void {
  try {
    const s = (globalThis as { localStorage?: Storage }).localStorage;
    s?.setItem(key(user), JSON.stringify(state));
  } catch {
    /* storage blocked: session only */
  }
}

export interface TipsStore extends TipsState {
  user: string | null;
  /** Load the state of a user (null: the shared key). */
  load: (user?: string | null) => void;
  /** The first-visit popup of this view was closed (or the view left): never again. */
  viewSeen: (anchor: string) => void;
  allFrom: () => void;
  allOn: () => void;
  /** Toggle, or set with `an`. */
  moduleSwitch: (module: string, on?: boolean) => void;
  /** „Alle Tipps wieder zeigen“: seen views, the main switch and module switches reset. */
  allAgainShow: () => void;
}

export const useTips = create<TipsStore>((set, get) => {
  const change = (part: Partial<TipsState>) => {
    const { off, modulesOff, seen, user } = { ...get(), ...part };
    set(part);
    write(user, { off, modulesOff, seen });
  };
  return {
    ...read(null),
    user: null,
    load: (user = null) => set({ user, ...read(user) }),
    viewSeen: (anchor) => {
      if (!get().seen.includes(anchor)) change({ seen: [...get().seen, anchor] });
    },
    allFrom: () => change({ off: true }),
    allOn: () => change({ off: false }),
    moduleSwitch: (module, on) => {
      const is = !get().modulesOff.includes(module);
      const target = on ?? !is;
      if (target === is) return;
      change({
        modulesOff: target ? get().modulesOff.filter((m) => m !== module) : [...get().modulesOff, module],
      });
    },
    allAgainShow: () => change({ off: false, modulesOff: [], seen: [] }),
  };
});
