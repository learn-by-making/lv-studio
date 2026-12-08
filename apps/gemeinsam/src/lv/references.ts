/**
 * Die Liste der Referenz-LVs dieses Browsers: welche LVs zum Lesen bereitstehen, welches
 * gezeigt wird, eigene Namen — in `localStorage` wie die Wahl der Positionsansicht und die Zettel;
 * die Positionen einer geladenen Datei liegen in IndexedDB (`referenzInhaltSichern` in app-state).
 * Ohne gemerkte Liste beginnt sie mit dem einen zweiten LV, das unter dem Schlüssel der
 * Positionsansicht steht (`OLD_KEY`).
 */
import {
  newReferenceId,
  type ReferenceEntry,
  type ReferenceContent,
  type References,
  referencesRead,
  referencesStart,
  referenceContentLoad,
  referenceContentDelete,
  referenceContentSave,
  referenceLvRead,
  referenceSource,
} from '@lv-studio/app-state';
import { useSyncExternalStore } from 'react';
import { detachAllFrom } from './pinned.js';

const KEY = 'lvs-referenzen';
/** Der Schlüssel der Positionsansicht: dort steht in älteren Daten das eine zweite LV (`zweitesQuelle`). */
const OLD_KEY = 'lvs-positionsansicht';

export interface ReferenceState {
  liste: References;
  /** Die gelesenen Positionen der Dateien, je Referenz-Id. */
  inhalte: Readonly<Record<string, ReferenceContent>>;
  /** Dateien, deren Positionen gerade aus dem Speicher kommen. */
  ladend: readonly string[];
  /** Dateien, die dieser Browser nicht merken konnte (kein IndexedDB): nach dem Neuladen fort. */
  nichtGemerkt: readonly string[];
}

function readFromStorage(): References {
  try {
    const remembered = referencesRead(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
    if (remembered) return remembered;
    const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? 'null') as { zweitesQuelle?: unknown } | null;
    return referencesStart(typeof old?.zweitesQuelle === 'string' ? old.zweitesQuelle : null);
  } catch {
    return referencesStart(null);
  }
}

let state: ReferenceState = { liste: readFromStorage(), inhalte: {}, ladend: [], nichtGemerkt: [] };
const listener = new Set<() => void>();

function set(patch: Partial<ReferenceState>, remember = true): void {
  state = { ...state, ...patch };
  for (const h of listener) h();
  if (!remember) return;
  try {
    localStorage.setItem(KEY, JSON.stringify(state.liste));
  } catch {
    /* nur nicht gemerkt */
  }
}

/** Die Positionen der gemerkten Dateien aus IndexedDB holen (beim Start und nach `readReferenceNew`). */
function loadContents(): void {
  const files = state.liste.eintraege.filter((e) => e.art === 'datei' && !state.inhalte[e.id]).map((e) => e.id);
  if (files.length === 0) return;
  set({ ladend: [...new Set([...state.ladend, ...files])] }, false);
  for (const id of files) {
    void referenceContentLoad(id).then((content) => {
      const loading = state.ladend.filter((x) => x !== id);
      set(content ? { inhalte: { ...state.inhalte, [id]: content }, ladend: loading } : { ladend: loading }, false);
    });
  }
}
loadContents();

export function references(): ReferenceState {
  return state;
}

export function useReferences(): ReferenceState {
  return useSyncExternalStore(
    (h) => {
      listener.add(h);
      return () => listener.delete(h);
    },
    () => state,
  );
}

/** Die Liste neu aus dem Speicher lesen (Tests; ein anderer Tab hat sie geändert). */
export function readReferenceNew(): void {
  set({ liste: readFromStorage(), inhalte: {}, ladend: [], nichtGemerkt: [] }, false);
  loadContents();
}

export function chooseReference(id: string): void {
  if (state.liste.aktiv !== id) set({ liste: { ...state.liste, aktiv: id } });
}

/** Ein LV dieses Projekts (Spur-Id, `dieses` oder `vorschlag`) als Referenz; steht es schon da, wird es gezeigt. */
export function referenceTrackAdd(track: string): void {
  const present = state.liste.eintraege.find((e) => e.art === 'spur' && e.spur === track);
  if (present) {
    chooseReference(present.id);
    return;
  }
  const id = newReferenceId(state.liste);
  set({ liste: { eintraege: [...state.liste.eintraege, { id, art: 'spur', spur: track, name: null }], aktiv: id } });
}

/**
 * Eine Datei als Referenz laden (ein `.lvstudio` oder `.lvprojekt` gibt eine Referenz je Spur mit LV). Liest nur über
 * die Leser der App (`referenzLvLesen`); die erste neue Referenz wird gezeigt.
 */
export async function referenceFileAdd(file: string, text: string): Promise<{ ok: true; namen: string[]; gemerkt: boolean } | { ok: false; grund: string }> {
  const r = referenceLvRead(file, text);
  if (!r.ok) return r;
  let list = state.liste;
  let contents = { ...state.inhalte };
  const fresh: string[] = [];
  for (const lv of r.lvs) {
    const id = newReferenceId(list, Date.now() + fresh.length);
    const e: ReferenceEntry = { id, art: 'datei', name: lv.name, datei: file, format: lv.format, hinweise: lv.hinweise };
    list = { eintraege: [...list.eintraege, e], aktiv: list.aktiv };
    contents = { ...contents, [id]: lv.inhalt };
    fresh.push(id);
  }
  set({ liste: { ...list, aktiv: fresh[0] ?? list.aktiv }, inhalte: contents });
  const backedUp = await Promise.all(fresh.map((id, i) => referenceContentSave(id, (r.lvs[i] as (typeof r.lvs)[number]).inhalt)));
  const not = fresh.filter((_, i) => !backedUp[i]);
  if (not.length > 0) set({ nichtGemerkt: [...state.nichtGemerkt, ...not] }, false);
  return { ok: true, namen: r.lvs.map((x) => x.name), gemerkt: not.length === 0 };
}

/** Ein eigener Name; leer = wieder der Name der Spur bzw. der Datei. */
export function renameReference(id: string, name: string): void {
  const n = name.trim();
  set({
    liste: {
      ...state.liste,
      eintraege: state.liste.eintraege.map((e) => (e.id !== id ? e : e.art === 'spur' ? { ...e, name: n || null } : { ...e, name: n || e.datei })),
    },
  });
}

/**
 * Eine Referenz entfernen. Bei einer Datei gehen ihre Positionen und die Zettel daraus mit (es gibt
 * sie danach nirgends mehr); Zettel aus einer Spur bleiben, die Spur ist ja noch da.
 */
export function removeReference(id: string): void {
  const e = state.liste.eintraege.find((x) => x.id === id);
  if (!e) return;
  const entries = state.liste.eintraege.filter((x) => x.id !== id);
  const { [id]: _weg, ...contents } = state.inhalte;
  set({ liste: { eintraege: entries, aktiv: state.liste.aktiv === id ? (entries[0]?.id ?? null) : state.liste.aktiv }, inhalte: contents });
  if (e.art === 'datei') {
    detachAllFrom(referenceSource(id));
    void referenceContentDelete(id);
  }
}
