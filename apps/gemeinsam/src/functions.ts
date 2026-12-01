/**
 * Jede Funktion in jedem Layout („Logik und Funktionsumfang sind in jedem Layout
 * gleich“). Der Katalog ist schlichte Daten: was man in der LV-Tabelle und im Rahmen tun
 * kann, mit der Taste oder dem Sprung, der es auslöst, und woran man sieht, dass es geschah. Jedes
 * Layout prüft ihn in seinem Test (`checkFunctions`) gegen seine echte Oberfläche — ein neues
 * Layout, das eine Funktion nicht erreicht, fällt dort auf, nicht beim Planer.
 */
import { type NavTarget, useStore } from '@lv-studio/app-state';
import type { LvTable, LvTableView } from './lv-table.js';
import { navigate } from './frame.js';
import { SHARED_PAGES } from './pages.js';

export type Effect =
  | 'cursor-runter'
  | 'cursor-rechts'
  | 'freigabe-gefragt'
  | 'editor-offen'
  | 'suche-offen'
  | 'markiert'
  | 'position-neu'
  | 'position-weg'
  | 'position-offen'
  | 'station';

export interface AppFunction {
  id: string;
  /** Was der Planer tut, in einem Satz. */
  text: string;
  region: 'lv-tabelle' | 'rahmen';
  /** Die Taste auf der Tabelle; ohne Taste ein Sprung über `navigiere`. */
  key?: { key: string; ctrl?: boolean };
  /** Wo der Cursor vorher steht: in Zeile 1 auf dem Kurztext, oder auf einer berechneten Menge. */
  preparation?: 'kurztext' | 'menge-berechnet';
  effect: Effect;
}

export const FUNCTIONS: readonly AppFunction[] = [
  { id: 'cursor-runter', text: 'Pfeil runter geht eine Zeile weiter', region: 'lv-tabelle', key: { key: 'ArrowDown' }, effect: 'cursor-runter' },
  { id: 'cursor-rechts', text: 'Pfeil rechts geht eine Spalte weiter', region: 'lv-tabelle', key: { key: 'ArrowRight' }, effect: 'cursor-rechts' },
  { id: 'tab', text: 'Tab geht zur nächsten Zelle', region: 'lv-tabelle', key: { key: 'Tab' }, effect: 'cursor-rechts' },
  { id: 'enter-text', text: 'Enter bearbeitet den Kurztext', region: 'lv-tabelle', key: { key: 'Enter' }, preparation: 'kurztext', effect: 'editor-offen' },
  {
    id: 'enter-menge',
    text: 'Enter auf einer berechneten Menge sagt erst, was sie ist',
    region: 'lv-tabelle',
    key: { key: 'Enter' },
    preparation: 'menge-berechnet',
    effect: 'freigabe-gefragt',
  },
  { id: 'suchen', text: 'Strg+F sucht in OZ, Kurz- und Langtext', region: 'lv-tabelle', key: { key: 'f', ctrl: true }, effect: 'suche-offen' },
  { id: 'markieren', text: 'Strg+A markiert den Titel', region: 'lv-tabelle', key: { key: 'a', ctrl: true }, effect: 'markiert' },
  { id: 'duplizieren', text: 'Strg+D verdoppelt die Zeile', region: 'lv-tabelle', key: { key: 'd', ctrl: true }, effect: 'position-neu' },
  { id: 'neu', text: '+ legt eine Position darunter an', region: 'lv-tabelle', key: { key: '+' }, effect: 'position-neu' },
  { id: 'loeschen', text: 'Entf löscht die Zeile (mit Rückgängig)', region: 'lv-tabelle', key: { key: 'Delete' }, effect: 'position-weg' },
  { id: 'zur-position', text: 'Ein Sprung aus einer Liste öffnet die Position im LV', region: 'rahmen', effect: 'position-offen' },
  { id: 'zur-station', text: 'Ein Sprung öffnet eine Station des Workflows', region: 'rahmen', effect: 'station' },
];

interface State {
  view: LvTableView;
  positions: number;
  station: string | null;
}

function living(): number {
  return (useStore.getState().project?.positions ?? []).filter((p) => !p.flags.isRemoved).length;
}

export interface FunctionCheck {
  /** Die LV-Tabelle des Layouts (`tabelle` aus seinem `lib/edit.ts`). */
  table: LvTable;
  /** Eine Taste so drücken, wie der Planer sie drückt (an das Dokument). */
  press: (key: { key: string; ctrl?: boolean }) => void;
  /** Die Station, die das Layout gerade zeigt. */
  station: () => string | null;
  /** Ein Workflow mit einer Station, die nicht die gezeigte ist (für `zur-station`). */
  stationsTarget: { phase: Extract<NavTarget, { kind: 'workflow' }>['phase']; track: string; station: string };
  /** Nach einem Sprung warten, bis das Layout ihn gezeigt hat. */
  wait?: () => Promise<void>;
}

/** Alle Funktionen des Katalogs in einem Layout prüfen. Gibt zurück, was nicht ankam (leer = alles da). */
export async function checkFunctions(o: FunctionCheck): Promise<string[]> {
  const t = o.table;
  const set = t.binding.set;
  const missing: string[] = [];
  for (const f of FUNCTIONS) {
    set({ editing: null, unlockAsk: null, sel: [], search: null, filter: 'alle', gewerk: null, focus: null, cur: { r: 0, c: 0 } });
    if (f.preparation === 'kurztext') set({ cur: { r: 0, c: Math.max(0, t.cols().findIndex((c) => c.k === 'short')) } });
    if (f.preparation === 'menge-berechnet') {
      const r = t.rows().findIndex((p) => !p.manual && p.contributions.length > 0 && !p.overrides.quantity);
      set({ cur: { r: Math.max(0, r), c: Math.max(0, t.cols().findIndex((c) => c.k === 'qty')) } });
    }
    const before: State = { view: t.view(), positions: living(), station: o.station() };
    const target = t.rows()[2];
    if (f.key) o.press(f.key);
    else if (f.effect === 'position-offen' && target) navigate({ kind: 'position', key: target.key });
    else if (f.effect === 'station') navigate({ kind: 'workflow', phase: o.stationsTarget.phase, track: o.stationsTarget.track, trade: null, station: o.stationsTarget.station });
    await o.wait?.();
    const after: State = { view: t.view(), positions: living(), station: o.station() };
    const n = after.view;
    const present = (() => {
      switch (f.effect) {
        case 'cursor-runter':
          return n.cur.r === before.view.cur.r + 1;
        case 'cursor-rechts':
          return n.cur.c === before.view.cur.c + 1;
        case 'freigabe-gefragt':
          return n.unlockAsk !== null && n.editing === null;
        case 'editor-offen':
          return n.editing?.field === 'shortText';
        case 'suche-offen':
          return n.search !== null;
        case 'markiert':
          return n.sel.length > 0;
        case 'position-neu':
          return after.positions === before.positions + 1;
        case 'position-weg':
          return after.positions === before.positions - 1;
        case 'position-offen':
          return !!target && t.rows()[n.cur.r]?.key === target.key && n.open[target.key]?.bd === true;
        case 'station':
          return after.station === o.stationsTarget.station;
      }
    })();
    if (!present) missing.push(`${f.id}: ${f.text}`);
    set({ editing: null, unlockAsk: null });
  }
  return missing;
}

export interface PageCheck {
  /** Die Seite so öffnen, wie der Planer es tut (Menüband, Menü, Reiter). */
  open: (id: string) => void | Promise<void>;
  /** Steht die Seite jetzt da? */
  shown: (id: string) => boolean;
  wait?: () => Promise<void>;
}

/**
 * Jede Seite aus gemeinsamen Teilen (`SHARED_PAGES`) in einem Layout öffnen.
 * Gibt zurück, was nicht ankam. Seiten, die noch je Layout sind (`PAGES` mit `gemeinsam: false`),
 * führt der Test des Layouts ausdrücklich als Lücke. Seiten nur für den Rahmen (`frameOnly`, gebaut nach
 * dem Einfrieren der älteren Layouts) prüft nur `frame: true`.
 */
export async function checkPages(o: PageCheck & { frame?: boolean }): Promise<string[]> {
  const missing: string[] = [];
  for (const s of SHARED_PAGES) {
    if (s.frameOnly && !o.frame) continue;
    await o.open(s.id);
    await o.wait?.();
    if (!o.shown(s.id)) missing.push(`${s.id}: ${s.text}`);
  }
  return missing;
}
