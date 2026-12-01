/**
 * How the layout "frame" draws the shared parts (0055): the plain controls of `plainDesign` with the
 * class prefix `fr` (drawn in `frame.css`), the shared words (`TEXTS`, with the frame's station group
 * words), and the frame's services —
 * its messages (a plain one in the status line, a failure as a note at the foot), its recalculation,
 * the file dialog, the example files.
 */
import { exampleFilesFromBase64, type NavTarget } from '@lv-studio/app-state';
import { type Design, type MotorServices, navigate, projectEnsure, readProjectFile, recalculate, type TabStripView } from '@lv-studio/gemeinsam';
import { fileDialog, plainDesign } from '@lv-studio/gemeinsam/design-plain';
import { create } from 'zustand';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';
import { STATION_GROUP_WORDS, T } from './strings.js';

/* ---------- the frame's own view state (never the project) ---------- */

export interface FrameUi {
  /** A tool page in the middle instead of the station (`werkzeug` targets, a block's page from the Baukasten). */
  page: string | null;
  /** The station of a track that is not the LV track (its page, if it has one). */
  station: string | null;
  /** Failures, as short notes at the foot (`warn`); they go after a while. */
  messages: { id: number; text: string }[];
  /** The last plain message (`say`): it stands in the status line until the next one. */
  said: string | null;
  /** The command palette (Strg+K, „Suchen und Befehle“) is open. */
  palette: boolean;
  /** The Fahrplan's legend is open (remembered in this browser). */
  legend: boolean;
  /** Bogen by day or in the evening (remembered in this browser, the first start is light). */
  theme: FrameTheme;
  /** The view of the window „Stationen“: the Stationen or „Kategorie“ (remembered in this browser; the first start shows the Stationen). */
  stationsView: TabStripView;
  /**
   * Another LV was chosen that has no Workflow of the open kind: its tabs are shown, the middle says
   * so and offers `target` (which creates it); nothing is opened or created before that click. Any jump clears it.
   */
  /** `offered: false`: the Workflow is not created in the Beta (Vergabe and Abrechnung). */
  missing: { trade: string; label: string; target: NavTarget; offered?: boolean } | null;
  set: (p: Partial<Omit<FrameUi, 'set'>>) => void;
}

/* ---------- light and dark ---------- */

export type FrameTheme = 'hell' | 'dunkel';

/** Where the frame's light or dark is remembered, beside `lvs.dock.frame`. */
export const THEME_KEY = 'lvs.frame.theme';

/** The attribute on `<html>` the dark block of frame.css asks for. */
export const THEME_ATTR = 'data-frame-theme';

/** The remembered choice; light at the first start and where storage is blocked. */
export function rememberedTheme(): FrameTheme {
  try {
    return globalThis.localStorage?.getItem(THEME_KEY) === 'dunkel' ? 'dunkel' : 'hell';
  } catch {
    return 'hell';
  }
}

/**
 * The address's light or dark (`?theme=dark|light`, the host's word for review links; it passes it on
 * after a layout switch too): it holds for this visit and is not remembered. null: the address says nothing.
 */
export function addressTheme(search: string): FrameTheme | null {
  const t = new URLSearchParams(search).get('theme');
  return t === 'dark' ? 'dunkel' : t === 'light' ? 'hell' : null;
}

/** Set light or dark; `remember: false` for the address, which must not overwrite the planner's choice. */
export function setTheme(theme: FrameTheme, remember = true): void {
  useFrame.getState().set({ theme });
  if (!remember) return;
  try {
    globalThis.localStorage?.setItem(THEME_KEY, theme);
  } catch {
    /* only not remembered */
  }
}

const LEGEND_KEY = 'lvs.frame.legend';

/** Whether the Fahrplan's legend was left open in this browser; closed at the start. */
export function rememberedLegend(): boolean {
  try {
    return globalThis.localStorage?.getItem(LEGEND_KEY) === 'open';
  } catch {
    return false;
  }
}

/** Open or close the Fahrplan's legend, and remember it (blocked storage is fine). */
export function setLegend(open: boolean): void {
  useFrame.getState().set({ legend: open });
  try {
    globalThis.localStorage?.setItem(LEGEND_KEY, open ? 'open' : 'closed');
  } catch {
    /* only not remembered */
  }
}

/** Where the view of the window „Stationen“ is remembered, beside the legend and light/dark. */
export const STATIONS_VIEW_KEY = 'lvs.frame.stationsView';

/** The remembered view of „Stationen“; the Stationen at the first start and where storage is blocked. */
export function rememberedStationsView(): TabStripView {
  try {
    return globalThis.localStorage?.getItem(STATIONS_VIEW_KEY) === 'kategorie' ? 'kategorie' : 'stationen';
  } catch {
    return 'stationen';
  }
}

/** Show the Stationen or „Kategorie“ in the window „Stationen“, and remember it (blocked storage is fine). */
export function setStationsView(view: TabStripView): void {
  useFrame.getState().set({ stationsView: view });
  try {
    globalThis.localStorage?.setItem(STATIONS_VIEW_KEY, view);
  } catch {
    /* only not remembered */
  }
}

export const FRAME_START: Omit<FrameUi, 'set' | 'legend' | 'theme' | 'stationsView'> = { page: null, station: null, messages: [], said: null, palette: false, missing: null };

export const useFrame = create<FrameUi>((set) => ({
  ...FRAME_START,
  legend: rememberedLegend(),
  theme: rememberedTheme(),
  stationsView: rememberedStationsView(),
  set: (p) => set(p),
}));

let next = 1;

/** A plain message: it goes to the status line (the last one stands there), not to a note at the foot. */
export function say(text: string): void {
  if (!text) return;
  useFrame.setState({ said: text });
}

/** A failure: a short note at the foot that goes after a while (and the status line keeps the last plain message). */
export function warn(text: string): void {
  if (!text) return;
  const id = next++;
  useFrame.setState((s) => ({ messages: [...s.messages.slice(-2), { id, text }] }));
  setTimeout(() => useFrame.setState((s) => ({ messages: s.messages.filter((m) => m.id !== id) })), 9000);
}

/* ---------- the Design ---------- */

let examples: Record<string, Uint8Array> | null = null;
const exampleFiles = () => {
  examples ??= exampleFilesFromBase64(BEISPIEL_DATEIEN);
  return examples;
};

export const MOTOR: MotorServices = {
  reportMessage: say,
  recalculate: () => recalculate(T.occasion),
  projectEnsure: () => projectEnsure(T.empty.newName, T.empty.newTrade),
  openProjectFile: async (f) => {
    const r = await readProjectFile(f);
    if (r.ok) say(T.message.opened(f.name));
    else warn(T.message.notOpened(f.name, r.reason));
  },
  lvChanged: () => void recalculate(T.occasion),
  // The frame has no question „Was soll daraus werden?“ yet; the file is named and left alone.
  fileQuestions: (f) => {
    if (f) warn(T.message.notOpened(f.name, T.notYet.page(f.name)));
  },
};

const plain = plainDesign('frame', 'fr');

export const FRAME_DESIGN: Design = {
  ...plain,
  // The shared words, with the frame's station group words: input, data, work, output.
  texts: { ...plain.texts, stationGroups: STATION_GROUP_WORDS },
  services: {
    reportMessage: say,
    recalculate: () => recalculate(T.occasion),
    chooseFile: fileDialog,
    exampleFiles,
    toPosition: (key) => navigate({ kind: 'position', key }),
  },
  motor: MOTOR,
};
