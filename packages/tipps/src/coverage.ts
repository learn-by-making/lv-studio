import { ALL_PHASES as PHASES } from '@lv-studio/stapel';
import { BLOCKS } from '@lv-studio/workflow';
import {
  VIEWS,
  type Anchor,
  anchorFor,
  anchorParts,
  TERMS,
  FILE_PARTS,
  AI_PARTS,
  LV_PARTS,
  REITER_PARTS,
  SWITCH_PARTS,
  STATUS_WORDS,
  TOOLS,
  STATES,
} from './anchors.js';
import { fitsLayout, TIPS, tipsAt } from './catalogue.js';
import type { Layout } from './types.js';

/**
 * Coverage (0044 §1): every anchor the app has must have a tip. The list of
 * anchors is built from the catalogues themselves — `PHASES`, `BLOCKS` and the
 * fixed lists in `anker.ts` — so a new step, block or tool without a text
 * fails the test that calls `tipCoverage(requiredAnchors())`.
 */

/** Every anchor that must have a tip, with the layout it must have one in. */
export function requiredAnchors(): { anchor: Anchor; layout?: Layout }[] {
  const out: { anchor: Anchor; layout?: Layout }[] = [];
  for (const phase of PHASES) {
    out.push({ anchor: anchorFor.spur(phase.key) });
    for (const step of phase.steps) out.push({ anchor: anchorFor.schritt(phase.key, step.id) });
  }
  for (const block of BLOCKS) out.push({ anchor: anchorFor.block(block.id) });
  for (const a of VIEWS) {
    const stapelOnly = a === 'stapel' || a === 'matrix' || a === 'aufgaben' || a === 'projektnetz';
    out.push({ anchor: anchorFor.ansicht(a), ...(stapelOnly ? { layout: 'stapel' as const } : {}) });
  }
  for (const s of SWITCH_PARTS) out.push({ anchor: anchorFor.schalter(s), layout: 'stapel' });
  for (const r of REITER_PARTS) out.push({ anchor: anchorFor.reiter(r), layout: 'reiter' });
  for (const s of STATUS_WORDS) out.push({ anchor: anchorFor.status(s) });
  for (const z of STATES) out.push({ anchor: anchorFor.zustand(z) });
  for (const l of LV_PARTS) out.push({ anchor: anchorFor.lv(l) });
  for (const w of TOOLS) out.push({ anchor: anchorFor.werkzeug(w) });
  for (const k of AI_PARTS) out.push({ anchor: anchorFor.ki(k) });
  for (const d of FILE_PARTS) out.push({ anchor: anchorFor.datei(d) });
  for (const b of TERMS) out.push({ anchor: anchorFor.begriff(b) });
  return out;
}

/**
 * The anchors from the list that have no tip (in the given layout, or in
 * either when none is given). Empty means fully covered.
 */
export function tipCoverage(anchor: readonly string[], layout?: Layout): string[] {
  return anchor.filter((a) => !tipsAt(a).some((t) => fitsLayout(t, layout)));
}

/** Tips whose anchor names a step or block that no longer exists (a renamed id). */
export function orphanedTips(): string[] {
  const valid = new Set<string>(requiredAnchors().map((p) => p.anchor));
  return TIPS.filter((t) => {
    const parts = anchorParts(t.target);
    return parts !== null && !valid.has(t.target);
  }).map((t) => t.id);
}
