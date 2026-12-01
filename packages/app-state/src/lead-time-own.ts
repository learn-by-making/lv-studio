/**
 * The own settings' Vorlauf je Gewerk (0062), outside every project: one table the planner fills once
 * and every project reads, under its own storage key like the Vorlagenbibliothek. A project that
 * takes a value over keeps that state (0058: a link to own settings holds its state); a later
 * change here is reported there, never applied silently.
 */
import {
  emptyLeadTimeTable,
  type LeadTimeTrade,
  type LeadTimeTable,
  readLeadTime,
  writeLeadTime,
} from '@lv-studio/termine';
import { create } from 'zustand';

/** The app's own storage key (not part of any project). */
export const LEAD_TIME_KEY = 'lv-studio:vorlauf-je-gewerk';

/** Where there is no `localStorage` the table lives for the session only. */
let inTheStorage: string | null = null;

function storage(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null;
  }
}

/** The stored table; an unreadable one is not overwritten silently — it starts empty and says so. */
export function leadTimeFromStorage(): { table: LeadTimeTable; message: string | null } {
  let text: string | null = inTheStorage;
  try {
    text = storage()?.getItem(LEAD_TIME_KEY) ?? inTheStorage;
  } catch {
    /* storage blocked: the session copy */
  }
  if (!text) return { table: emptyLeadTimeTable(), message: null };
  const r = readLeadTime(text);
  return r.ok
    ? { table: r.tabelle, message: null }
    : { table: emptyLeadTimeTable(), message: `Gespeicherte Vorlauf-Tabelle nicht lesbar: ${r.grund}` };
}

function save(t: LeadTimeTable): void {
  const text = writeLeadTime(t);
  inTheStorage = text;
  try {
    storage()?.setItem(LEAD_TIME_KEY, text);
  } catch {
    /* storage full or blocked: the session copy stays, the export still works */
  }
}

export interface LeadTimeOwn {
  table: LeadTimeTable;
  message: string | null;
  /** Change the table; it is stamped and stored. */
  change: (fn: (trades: LeadTimeTrade[]) => LeadTimeTrade[]) => void;
  /** The table as a file (`lvstudio-vorlauf/1`). */
  file: () => string;
  /** Replace the table by a file; what does not fit is named. */
  read: (text: string) => { ok: true; messages: string[] } | { ok: false; grund: string };
  /** Read the stored table again (tests, another tab). */
  newLoad: () => void;
}

export const useLeadTimeOwn = create<LeadTimeOwn>((set, get) => ({
  ...leadTimeFromStorage(),
  change: (fn) => {
    const table: LeadTimeTable = { gewerke: fn(get().table.gewerke), geaendert: new Date().toISOString() };
    save(table);
    set({ table, message: null });
  },
  file: () => writeLeadTime(get().table),
  read: (text) => {
    const r = readLeadTime(text);
    if (!r.ok) return r;
    const table: LeadTimeTable = { ...r.tabelle, geaendert: new Date().toISOString() };
    save(table);
    set({ table, message: null });
    return { ok: true, messages: r.meldungen };
  },
  newLoad: () => set(leadTimeFromStorage()),
}));
