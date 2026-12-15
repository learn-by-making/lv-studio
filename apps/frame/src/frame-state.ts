/**
 * The frame's own view state, never the project: what the middle shows, the messages, and the look
 * remembered in this browser (skin, light or dark, density, logo, the person's initials). Loads no
 * engine: the frame for the standalone tools (`tool-frame.tsx`) reads the same store and the same
 * keys, so a skin is one authority. `design.tsx` re-exports all of it.
 */
import type { BrowserOrder, NavTarget } from '@lv-studio/app-state';
import type { TabStripView } from '@lv-studio/gemeinsam/dock';
import { create } from 'zustand';
import { type FrameLogo, rememberedLogo, storeLogo } from './logo.js';

/* ---------- the frame's own view state (never the project) ---------- */

export interface FrameUi {
  /** A tool page in the middle instead of the station (`werkzeug` targets, a block's page from the Baukasten). */
  page: string | null;
  /** The page the shown `page` was opened from (`eigene-einstellungen`): its „zurück“ goes there; `null`: back to the work. */
  pageFrom: string | null;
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
  /** The sorting of the window „Workflow“: Ablauf, Art or Zustand (remembered in this browser; the first start shows Ablauf). */
  stationsView: TabStripView;
  /**
   * Another LV was chosen that has no Workflow of the open kind: its tabs are shown, the middle says
   * so and offers `target` (which creates it); nothing is opened or created before that click. Any jump clears it.
   */
  /** `offered: false`: the Workflow is not created in the Beta (Vergabe and Abrechnung). */
  missing: { trade: string; label: string; target: NavTarget; offered?: boolean } | null;
  /**
   * The Baukasten fills the middle: its window is large (NF2). A mirror of the dock's arrangement, set by the frame
   * from it and read by what follows the middle (the Gliederung, the commands); never set anywhere else.
   */
  kitLarge: boolean;
  /**
   * The middle shows a page that was opened while the Baukasten filled it (a double-click on a Baustein, „Seite
   * öffnen“): the middle's head offers „zurück zum Baukasten“ (D5). Any other jump, or the Baukasten shown again, clears it.
   */
  kitBack: boolean;
  /** The order of the Projekt-Browser: by phase („nach AVA“) or by VE (remembered in this browser). */
  browserOrder: BrowserOrder;
  /** The tab of the window „Dateien“: what the project loaded, or the linked folder. */
  /** Kompakt (rows 20 px) or Komfort (26 px), remembered in this browser; `data-density` on `<html>`. */
  density: FrameDensity;
  /** The planner's own logo at the foot of the left rail (remembered in this browser); null: the placeholder. */
  logo: FrameLogo | null;
  set: (p: Partial<Omit<FrameUi, 'set'>>) => void;
}

/*
 * The setting „Fenster links: neben der Mitte | über der Mitte“ went on 14 Dec 2026: windows at the left always
 * stand beside the middle. Its stored value (`lvs.frame.leftOverlay`) is no longer read; it does no harm where it is.
 */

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

/** The remembered order of the Projekt-Browser; by VE („nach VE“) at the first start. */
export function rememberedBrowserOrder(): BrowserOrder {
  try {
    return globalThis.localStorage?.getItem(BROWSER_ORDER_KEY) === 'ava' ? 'ava' : 've';
  } catch {
    return 've';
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

/** Where the sorting of the window „Workflow“ is remembered, beside the legend and light/dark. */
export const STATIONS_VIEW_KEY = 'lvs.frame.stationsView';

/**
 * The remembered sorting of „Workflow“: „Ablauf“ at the first start and where storage is blocked. A
 * browser that remembers a sorting of before NE2.2 keeps its meaning: „Bausteinart“ (`kategorie`) is
 * „Art“; „Reihenfolge“ and „Datenart“, which is gone, are „Ablauf“.
 */
export function rememberedStationsView(): TabStripView {
  try {
    const v = globalThis.localStorage?.getItem(STATIONS_VIEW_KEY);
    return v === 'art' || v === 'kategorie' ? 'art' : v === 'zustand' ? 'zustand' : 'ablauf';
  } catch {
    return 'ablauf';
  }
}

/** Sort the window „Workflow“ by „Ablauf“, „Art“ or „Zustand“, and remember it (blocked storage is fine). */
export function setStationsView(view: TabStripView): void {
  useFrame.getState().set({ stationsView: view });
  try {
    globalThis.localStorage?.setItem(STATIONS_VIEW_KEY, view);
  } catch {
    /* only not remembered */
  }
}

export const FRAME_START: Omit<FrameUi, 'set' | 'legend' | 'theme' | 'skin' | 'stationsView' | 'browserOrder' | 'density' | 'logo'> = {
  page: null,
  pageFrom: null,
  station: null,
  messages: [],
  said: null,
  palette: false,
  missing: null,
  kitLarge: false,
  kitBack: false,
  fahrplanWhole: false,
};

export const useFrame = create<FrameUi>((set) => ({
  ...FRAME_START,
  legend: rememberedLegend(),
  theme: rememberedTheme(),
  skin: rememberedSkin(),
  stationsView: rememberedStationsView(),
  browserOrder: rememberedBrowserOrder(),
  density: rememberedDensity(),
  logo: rememberedLogo(),
  set: (p) => set(p),
}));

let next = 1;

/** A plain message: it goes to the status line (the last one stands there), not to a note at the foot. */
export function say(text: string): void {
  if (!text) return;
  useFrame.setState({ said: text });
}

/** Take a plain message back from the status line, if it is still the one standing there (a newer one stays). */
export function unsay(text: string): void {
  if (useFrame.getState().said === text) useFrame.setState({ said: null });
}

/** A failure: a short note at the foot that goes after a while (and the status line keeps the last plain message). */
export function warn(text: string): void {
  if (!text) return;
  const id = next++;
  useFrame.setState((s) => ({ messages: [...s.messages.slice(-2), { id, text }] }));
  setTimeout(() => useFrame.setState((s) => ({ messages: s.messages.filter((m) => m.id !== id) })), 9000);
}

/* ---------- the person's initials (Kürzel) ---------- */

/** Where the person's initials are remembered: a setting of this browser, never of a file. */
export const INITIALS_KEY = 'lvs.frame.kuerzel';

/** The longest Kürzel taken. */
export const INITIALS_MAX = 6;

/** The remembered initials, trimmed; '' at the first start and where storage is blocked. */
export function rememberedInitials(): string {
  try {
    return (globalThis.localStorage?.getItem(INITIALS_KEY) ?? '').trim().slice(0, INITIALS_MAX);
  } catch {
    return '';
  }
}

const useInitialsStore = create<{ initials: string }>(() => ({ initials: rememberedInitials() }));

/** Set the person's initials (Einstellungen → Benutzerdefiniert) and remember them (blocked storage is fine). */
export function setInitials(initials: string): void {
  const v = initials.slice(0, INITIALS_MAX);
  useInitialsStore.setState({ initials: v });
  try {
    if (v.trim()) globalThis.localStorage?.setItem(INITIALS_KEY, v.trim());
    else globalThis.localStorage?.removeItem(INITIALS_KEY);
  } catch {
    /* only not remembered */
  }
}

/** The person's initials as a hook ('' when none are set: missing, never made up). */
export function useInitials(): string {
  return useInitialsStore((s) => s.initials.trim());
}

/** The person's initials now, outside React ('' when none are set). */
export function initialsNow(): string {
  return useInitialsStore.getState().initials.trim();
}
