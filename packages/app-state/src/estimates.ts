/**
 * Schätzpreise bestätigen in the app: the pure answers are in `estimate-marks.ts`;
 * here confirming and taking back on the open track, who and when from the stack.
 */
import { blockWithId } from '@lv-studio/workflow';
import { confirmPrices, estimatedPricesOf, revokePrices } from './estimate-marks.js';
import type { LvResult } from './lv-actions.js';
import { markUnsaved, useStack } from './stack-store.js';
import { useStore } from './store.js';

export * from './estimate-marks.js';

/**
 * Confirm Schätzpreise of the SCH block at report id `rid`: the given positions, or every proposal
 * with a price. Who and when from the stack, like a Prüfpunkt. Returns how many were confirmed.
 */
export function confirmEstimatedPrices(rid: string | undefined, keys?: readonly string[]): number {
  const s = useStore.getState();
  const payload = estimatedPricesOf(s, rid);
  if (!payload?.block) return 0;
  const wanted = keys ? new Set(keys) : null;
  const entries = payload.vorschlaege
    .filter((v) => v.vorschlag !== null && (!wanted || wanted.has(v.positionKey)))
    .map((v) => ({ positionKey: v.positionKey, unitPrice: v.vorschlag as number }));
  if (entries.length === 0) return 0;
  const st = useStack.getState();
  useStore.setState({
    workflow: confirmPrices(s.workflow, payload.block, entries, { at: st.now(), by: st.who }),
    dirty: true,
    saved: false,
  });
  return entries.length;
}

/**
 * „Schätzpreise übernehmen“ for the SCH block at report id `rid`: its confirmed proposals into the
 * open LV as EPs by hand (`estimatedPricesAdopt`). What went in is the planner's work, so the project
 * is unsaved (`markUnsaved`). Returns the store's answer; its text is the one sentence to show.
 */
export function adoptEstimatedPrices(rid: string | undefined, keys?: readonly string[]): LvResult {
  const r = useStore.getState().estimatedPricesAdopt(keys, rid);
  if (r.ok) markUnsaved();
  return r;
}

/** Take back the confirmation of these positions in the SCH block at report id `rid`. */
export function revokeEstimatedPrices(rid: string | undefined, keys: readonly string[]): number {
  const s = useStore.getState();
  const payload = estimatedPricesOf(s, rid);
  if (!payload?.block || keys.length === 0) return 0;
  const there = blockWithId(s.workflow, payload.block)?.block.priceConfirmations ?? {};
  const n = keys.filter((k) => there[k] !== undefined).length;
  if (n === 0) return 0;
  useStore.setState({
    workflow: revokePrices(s.workflow, payload.block, keys),
    dirty: true,
    saved: false,
  });
  return n;
}
