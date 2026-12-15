/**
 * The Werkzeugkasten of the PDF tool as this browser keeps it (PW5): the sets of tools (`@lv-studio/plaene`'s
 * `toolbox.ts` decides every change; here they are only kept and told). One chest per browser, the same for the
 * standalone tool and for LV-Studio; it is not in a marking file or the project. A set goes to another office as
 * its file (`*.werkzeuge.json`).
 *
 * Where the text is kept is a small `ChestStorage` (this browser's `localStorage` by default), so a test hands
 * in its own. A kept chest that cannot be read is not overwritten silently: it starts empty and `problem` says
 * why, until the first change replaces it.
 */
import { addSet, EMPTY_CHEST, readToolChest, type ToolChest, writeToolChest } from '@lv-studio/plaene';
import { useSyncExternalStore } from 'react';

/** Where the chest's text is kept. */
export interface ChestStorage {
  read(): string | null;
  write(text: string): void;
}

const KEY = 'lvs-werkzeugkasten';

/** This browser's storage; without one (a private window that forbids it) the chest stays for the session. */
export const browserChestStorage: ChestStorage = {
  read: () => {
    try {
      return typeof localStorage === 'undefined' ? null : localStorage.getItem(KEY);
    } catch {
      return null;
    }
  },
  write: (text) => {
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, text);
    } catch {
      // only not kept
    }
  },
};

/** A storage in memory (tests, or a host that keeps nothing). */
export function memoryChestStorage(text: string | null = null): ChestStorage & { text: string | null } {
  const s = {
    text,
    read: () => s.text,
    write: (t: string) => {
      s.text = t;
    },
  };
  return s;
}

let next = 1;
/** A fresh set id. */
export const toolSetId = (): string => `s${Date.now().toString(36)}${next++}`;
/** A fresh tool id. */
export const toolId = (): string => `w${Date.now().toString(36)}${next++}`;

export interface ChestState {
  chest: ToolChest;
  /** The set shown in the window (its id), or `null`: the first. */
  chosenSet: string | null;
  /** Why the kept chest could not be read (in German), or `null`. */
  problem: string | null;
}

type Listener = () => void;

export class ToolChestStore {
  private state: ChestState;
  private readonly listeners = new Set<Listener>();
  private readonly storage: ChestStorage;

  constructor(storage: ChestStorage) {
    this.storage = storage;
    const raw = storage.read();
    const r = raw === null ? null : readToolChest(raw, () => toolSetId());
    this.state = { chest: r?.ok ? r.chest : EMPTY_CHEST, chosenSet: null, problem: r && !r.ok ? r.reason : null };
  }

  get(): ChestState {
    return this.state;
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private set(patch: Partial<ChestState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  /** A change of the chest (a function of `toolbox.ts`); kept at once. An unchanged chest is not written. */
  change(change: (chest: ToolChest) => ToolChest): void {
    const chest = change(this.state.chest);
    if (chest === this.state.chest) return;
    this.storage.write(writeToolChest(chest));
    this.set({ chest, problem: null });
  }

  /** Show set `id` in the window. */
  choose(id: string | null): void {
    if (id !== this.state.chosenSet) this.set({ chosenSet: id });
  }

  /** The set shown: the chosen one, else the first; `null` without any. */
  shownSet(): ToolChest['saetze'][number] | null {
    const { chest, chosenSet } = this.state;
    return chest.saetze.find((s) => s.id === chosenSet) ?? chest.saetze[0] ?? null;
  }

  /** A new empty set named `name` (or the next free name after it), shown; its id. */
  newSet(name: string): string {
    const id = toolSetId();
    this.change((c) => addSet(c, id, name));
    this.choose(id);
    return id;
  }
}

let shared: ToolChestStore | null = null;

/** The chest of this browser, read once. */
export function sharedToolChest(): ToolChestStore {
  shared ??= new ToolChestStore(browserChestStorage);
  return shared;
}

/** A value of the chest's state; the part draws again when it changes. */
export function useChest<T>(store: ToolChestStore, pick: (s: ChestState) => T): T {
  return useSyncExternalStore(
    store.subscribe,
    () => pick(store.get()),
    () => pick(store.get()),
  );
}
