import type { PhaseKey } from '@lv-studio/stapel';
import type { Anchor, HelpChapterId } from './anchors.js';

/** The two layouts of the one app (0030). */
export type Layout = 'stapel' | 'reiter';

/**
 * How a tip appears.
 * - `hover`: a short bubble on hover and on keyboard focus of its element.
 * - `erstbesuch`: a small, non-modal window on the first visit of the view
 *   its anchor names; no bubble.
 * - `beides`: both.
 */
export type TipKind = 'hover' | 'erstbesuch' | 'beides';

export interface Tip {
  /** Stable, unique; derived from the anchor (`spur-mengen`). Stored in nobody's settings. */
  id: string;
  /** The element or view the tip explains. */
  target: Anchor;
  kind: TipKind;
  /** Heading of the popup and of the Hilfe entry. */
  title: string;
  /** ≤ 80 characters, shown on hover. */
  short: string;
  /** 2–4 sentences, shown in the popup and on the Hilfe page. */
  long: string;
  /** Key for switching tips off per module (`tipModules()` lists them). */
  module: string;
  /** The Spur (phase) the tip belongs to, for per-Spur lists. */
  track?: PhaseKey;
  /** The step id inside that Spur, for step tips. */
  step?: string;
  /** Absent means both layouts. */
  layout?: Layout | 'beide';
  /** Where „mehr“ leads: another anchor or a Hilfe chapter (`hilfe:…`). Default: the tip's chapter. */
  more?: Anchor;
  /** The Hilfe chapter (derived from the anchor kind). */
  area: HelpChapterId;
}
