/**
 * How the layout "frame" draws the shared parts: the plain controls of `plainDesign` with the
 * class prefix `fr` (drawn in `frame.css`), the shared words (`TEXTS`, with the frame's station group
 * words), and the frame's services —
 * its messages (a plain one in the status line, a failure as a note at the foot), its recalculation,
 * the file dialog, the example files.
 */
import { type BrowserOrder, exampleFilesFromBase64, type NavTarget } from '@lv-studio/app-state';
import {
  type MotorServices,
  projectEnsure,
  readProjectFile,
  recalculate,
} from '@lv-studio/gemeinsam/app';
import type { Design } from '@lv-studio/gemeinsam/controls';
import { navigate, type TabStripView } from '@lv-studio/gemeinsam/dock';
import { fileDialog, plainDesign } from '@lv-studio/gemeinsam/design-plain';
import { create } from 'zustand';
import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';
import { FilesSign } from './icons.js';
import { type FrameLogo, rememberedLogo, storeLogo } from './logo.js';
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
  /** „Einpassen“: the Fahrplan shows its whole map in the window, even below 60 % (not remembered). */
  fahrplanWhole: boolean;
  /** The skin by day or in the evening (remembered in this browser, the first start is light). */
  theme: FrameTheme;
  /** The skin (Einstellungen → Darstellung, remembered in this browser; the first start is Standard). */
  skin: FrameSkin;
  /** The view of the window „Stationen“: the Stationen or „Kategorie“ (remembered in this browser; the first start shows the Stationen). */
  stationsView: TabStripView;
  /**
   * Another LV was chosen that has no Workflow of the open kind: its tabs are shown, the middle says
   * so and offers `target` (which creates it); nothing is opened or created before that click. Any jump clears it.
   */
  /** `offered: false`: the Workflow is not created in the Beta (Vergabe and Abrechnung). */
  missing: { trade: string; label: string; target: NavTarget; offered?: boolean } | null;
  /** What the middle shows: the work (the table, a page) or the Baukasten (the top bar's „Baukasten“ switches). */
  middle: FrameMiddle;
  /** The left windows lie over the middle instead of beside it (a setting, remembered in this browser). */
  leftOverlay: boolean;
  /** The order of the Projekt-Browser: by phase („nach AVA“) or by VE (remembered in this browser). */
  browserOrder: BrowserOrder;
  /** The tab of the window „Dateien“: what the project loaded, or the linked folder. */
  /** Kompakt (rows 20 px) or Komfort (26 px), remembered in this browser; `data-density` on `<html>`. */
  density: FrameDensity;
  /** The planner's own logo at the foot of the left rail (remembered in this browser); null: the placeholder. */
  logo: FrameLogo | null;
  /** The explanations in „Baustein einfügen“ are shown (Einstellungen → Darstellung, remembered in this browser; on at the first start). */
  createExplanation: boolean;
  set: (p: Partial<Omit<FrameUi, 'set'>>) => void;
}

/** What the middle shows: the work window (table or page) or the Baukasten. */
export type FrameMiddle = 'werk' | 'baukasten';

/** Where the setting „Fenster links über der Mitte“ is remembered. */
export const LEFT_OVERLAY_KEY = 'lvs.frame.leftOverlay';

/** The remembered setting; docked beside the middle at the first start and where storage is blocked. */
export function rememberedLeftOverlay(): boolean {
  try {
    return globalThis.localStorage?.getItem(LEFT_OVERLAY_KEY) === 'overlay';
  } catch {
    return false;
  }
}

/** Lay the left windows over the middle or beside it, and remember it (blocked storage is fine). */
export function setLeftOverlay(on: boolean): void {
  useFrame.getState().set({ leftOverlay: on });
  try {
    globalThis.localStorage?.setItem(LEFT_OVERLAY_KEY, on ? 'overlay' : 'docked');
  } catch {
    /* only not remembered */
  }
}

/** Kompakt is the design's standard, Komfort the roomier choice in Einstellungen. */
export type FrameDensity = 'kompakt' | 'komfort';

/** Where the density is remembered, and the row height of each in the LV grid. */
export const DENSITY_KEY = 'lvs.frame.density';
export const DENSITY_ROW: Readonly<Record<FrameDensity, number>> = { kompakt: 20, komfort: 26 };

/** The remembered density; Kompakt at the first start and where storage is blocked. */
export function rememberedDensity(): FrameDensity {
  try {
    return globalThis.localStorage?.getItem(DENSITY_KEY) === 'komfort' ? 'komfort' : 'kompakt';
  } catch {
    return 'kompakt';
  }
}

/** Set the density and remember it (blocked storage is fine); the layout sets the grid's row height. */
export function setDensity(density: FrameDensity): void {
  useFrame.getState().set({ density });
  try {
    globalThis.localStorage?.setItem(DENSITY_KEY, density);
  } catch {
    /* only not remembered */
  }
}

/** Where the order of the Projekt-Browser is remembered. */
export const BROWSER_ORDER_KEY = 'lvs.frame.browserOrder';

/** The remembered order of the Projekt-Browser; by phase („nach AVA“) at the first start. */
export function rememberedBrowserOrder(): BrowserOrder {
  try {
    return globalThis.localStorage?.getItem(BROWSER_ORDER_KEY) === 've' ? 've' : 'ava';
  } catch {
    return 'ava';
  }
}

/** Order the Projekt-Browser by phase or by VE, and remember it (blocked storage is fine). */
export function setBrowserOrder(order: BrowserOrder): void {
  useFrame.getState().set({ browserOrder: order });
  try {
    globalThis.localStorage?.setItem(BROWSER_ORDER_KEY, order);
  } catch {
    /* only not remembered */
  }
}

/**
 * Set the planner's logo (null: the placeholder again) and remember it. False where the browser would
 * not keep it: it stands for this visit only.
 */
export function setLogo(logo: FrameLogo | null): boolean {
  useFrame.getState().set({ logo });
  return storeLogo(logo);
}

/* ---------- light and dark ---------- */

export type FrameTheme = 'hell' | 'dunkel';

/**
 * The frame's skins: Standard (`skin-standard.css`, the ground) and one file `skin-<name>.css` for each
 * other, its tokens and look rules under `:root[data-skin='<name>']`.
 */
export const FRAME_SKINS = ['standard', 'system-os', 'system-ms', 'architekt'] as const;
export type FrameSkin = (typeof FRAME_SKINS)[number];

/** Where the frame's light or dark is remembered, beside `lvs.dock.frame`. */
export const THEME_KEY = 'lvs.frame.theme';

/** The attribute on `<html>` the evening block of the skin file asks for. */
export const THEME_ATTR = 'data-frame-theme';

/** The attribute on `<html>` that names the skin, so that a further skin's file can select its own tokens by it. */
export const SKIN_ATTR = 'data-skin';

/** Where the skin is remembered: a program setting of this browser, not of the project. */
export const SKIN_KEY = 'lvs.frame.skin';

const isSkin = (v: unknown): v is FrameSkin => (FRAME_SKINS as readonly unknown[]).includes(v);

/** The remembered skin; Standard at the first start, for a name no skin has, and where storage is blocked. */
export function rememberedSkin(): FrameSkin {
  try {
    const v = globalThis.localStorage?.getItem(SKIN_KEY);
    return isSkin(v) ? v : 'standard';
  } catch {
    return 'standard';
  }
}

/**
 * Wear a skin and remember it (blocked storage is fine). The name goes onto `<html>` at once, before
 * the frame draws again, so what reads a skin's token while drawing (the shape of the wires) reads
 * the new skin's.
 */
export function setSkin(skin: FrameSkin): void {
  try {
    globalThis.document?.documentElement.setAttribute(SKIN_ATTR, skin);
  } catch {
    /* no document: the frame sets it when it draws */
  }
  useFrame.getState().set({ skin });
  try {
    globalThis.localStorage?.setItem(SKIN_KEY, skin);
  } catch {
    /* only not remembered */
  }
}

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

/** Where the switch for the explanations in „Baustein einfügen“ (Einstellungen) is remembered. */
export const CREATE_EXPLANATION_KEY = 'lvs.frame.createExplanation';

/** Whether the explanations of „Baustein einfügen“ are switched on in this browser; on at the first start. */
export function rememberedCreateExplanation(): boolean {
  try {
    return globalThis.localStorage?.getItem(CREATE_EXPLANATION_KEY) !== 'folded';
  } catch {
    return true;
  }
}

/** Switch the explanations of „Baustein einfügen“ on or off, and remember it (blocked storage is fine). */
export function setCreateExplanation(open: boolean): void {
  useFrame.getState().set({ createExplanation: open });
  try {
    globalThis.localStorage?.setItem(CREATE_EXPLANATION_KEY, open ? 'open' : 'folded');
  } catch {
    /* only not remembered */
  }
}

/** Where the view of the window „Stationen“ is remembered, beside the legend and light/dark. */
export const STATIONS_VIEW_KEY = 'lvs.frame.stationsView';

/** The remembered view of „Stationen“; the Stationen at the first start and where storage is blocked. */
export function rememberedStationsView(): TabStripView {
  try {
    const v = globalThis.localStorage?.getItem(STATIONS_VIEW_KEY);
    return v === 'kategorie' || v === 'datenart' ? v : 'stationen';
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

export const FRAME_START: Omit<FrameUi, 'set' | 'legend' | 'theme' | 'skin' | 'stationsView' | 'leftOverlay' | 'browserOrder' | 'density' | 'logo' | 'createExplanation'> = {
  page: null,
  station: null,
  messages: [],
  said: null,
  palette: false,
  missing: null,
  middle: 'werk',
  fahrplanWhole: false,
};

export const useFrame = create<FrameUi>((set) => ({
  ...FRAME_START,
  legend: rememberedLegend(),
  theme: rememberedTheme(),
  skin: rememberedSkin(),
  stationsView: rememberedStationsView(),
  leftOverlay: rememberedLeftOverlay(),
  browserOrder: rememberedBrowserOrder(),
  density: rememberedDensity(),
  logo: rememberedLogo(),
  createExplanation: rememberedCreateExplanation(),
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
  // An empty project folder or Ablage (KB5): the folder of the rail's „Dateien“, then „…“.
  ui: {
    ...plain.ui,
    Empty: ({ sign, label, data }) => (
      <p role="status" aria-label={label} title={label} data-empty={sign} {...data}>
        <FilesSign />
        <span aria-hidden="true">…</span>
      </p>
    ),
  },
  // The shared words, with the frame's station group words: input, data, work, output.
  texts: { ...plain.texts, stationGroups: STATION_GROUP_WORDS },
  services: {
    reportMessage: say,
    recalculate: () => recalculate(T.occasion),
    chooseFile: fileDialog,
    exampleFiles,
    toPosition: (key) => navigate({ kind: 'position', key }),
    createExplanation: { useShown: () => useFrame((u) => u.createExplanation) },
  },
  motor: MOTOR,
};
