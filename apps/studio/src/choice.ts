/**
 * What a layout and its host share (decision 0030): the shape of a layout module and the context
 * a layout's menu asks for the layout switch (`useLayoutChoice()`). In the Beta the studio hosts
 * only the frame and provides no switch, so the context is `null` there, as in a layout's own
 * development build: no entry is shown. The layouts before the Beta keep using these types in
 * their own builds.
 */
import { type ComponentType, createContext, useContext } from 'react';
import { T } from './strings.js';

export type LayoutKey = 'stapel' | 'reiter' | 'tabelle' | 'klassisch' | 'explorer' | 'frame';
export type LightDark = 'light' | 'dark';

export interface LayoutInfo {
  key: LayoutKey;
  name: string;
  row: string;
  /**
   * False while the layout has no workflow tabs yet: it shows grey with
   * „in Vorbereitung" in the first-start question and in the switch, and cannot be chosen.
   */
  ready: boolean;
}

/** The frame (`apps/frame`): in the Beta the one layout the studio shows. */
export const FRAME_LAYOUT: LayoutInfo = { key: 'frame', name: T.frame.name, row: T.frame.row, ready: true };

/** What a layout's menu shows: „Layout: Stapel / Reiter / Tabelle …". */
export interface LayoutChoice {
  title: string;
  current: LayoutKey;
  layouts: LayoutInfo[];
  toggle: (target: LayoutKey) => void;
}

export const LayoutChoiceContext = createContext<LayoutChoice | null>(null);

/** The switch, or null when the layout runs on its own (its development build). */
export function useLayoutChoice(): LayoutChoice | null {
  return useContext(LayoutChoiceContext);
}

/**
 * The layout's view state that is not engine state but should survive a
 * switch: the door and fixture lists read from a file this session, with
 * their mapping (both layouts keep them in the same shape).
 */
export interface Handover {
  lists: Record<string, unknown>;
}

/** What a layout gives its host. Each layout exports one from `src/layout.tsx`. */
export interface LayoutModule {
  key: LayoutKey;
  Component: ComponentType<{ search?: string }>;
  /** The first-start answer, in the layout's own terms (Stapel: theme, Reiter: palette). */
  lightDark: (value: LightDark) => void;
  /** Called on the layout being left. */
  submit: () => Handover;
  /** Called before the layout is shown: align its view with the engine's open Spur. */
  adopt: (u: Handover) => void;
  /**
   * The layout draws full screen and light/dark in its own top bar (the frame): the host's
   * fixed switch then carries only the layout choice. Default off: every other layout keeps the switch
   * as it was.
   */
  ownScreenButtons?: boolean;
}
