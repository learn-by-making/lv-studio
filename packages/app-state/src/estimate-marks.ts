/**
 * Schätzpreise bestätigen, pure part.
 *
 * A Schätzpreise block (SCH) proposes a price per position; on a cable into an LVZ the proposals
 * fill the empty prices. Such a price is in the LV but nobody has stood behind it yet, so it
 * is shown as „geschätzt, unbestätigt“ until the planner confirms it in that SCH — one, a selection
 * or all at once — and as „geschätzt ✓“ after.
 *
 * - A confirmation lives on the SCH block (`BlockInstance.priceConfirmations`, by position key):
 *   who, when and **for which price**. A run that proposes another price opens it again, like a
 *   Prüfpunkt whose basis changed.
 * - Which prices in an LV are Schätzpreise comes from the run (`PriceFill.estimate`); for the main LV
 *   they are also kept on its block (`estimateFills`), so a file opened again shows them before the
 *   next run. So are the SCH block's proposals (`estimateProposals`): its page lists them after
 *   opening, and the confirmations kept beside them hold.
 * - A price by hand is no Schätzpreis any more, and neither is a price changed since it was filled.
 *
 * Both fields are outside `config` and the fingerprint: confirming changes no run.
 */
import type { Position } from '@lv-studio/lv-model';
import {
  allBlocks,
  type BlockInstance,
  blockAt,
  blockWithId,
  changeBlock,
  changeBlockAt,
  type EstimateFill,
  instanceLabel,
  mainLvBlock,
  type PriceConfirmation,
  reportId,
  type RunReport,
  valuesOf,
  type Workflow,
} from '@lv-studio/workflow';
import type { LvWithFills, PriceFill } from './price-fill.js';
import type { EstimatedPricesPayload } from './module-results.js';

export type EstimateState = 'open' | 'confirmed';

/** A Schätzpreis in an LV, with its state. */
export interface EstimateMark {
  positionKey: string;
  unitPrice: number;
  /** The SCH block's plain id. */
  block: string;
  /** The SCH block's name, as the planner sees it. */
  blockName: string;
  state: EstimateState;
  confirmed?: PriceConfirmation;
}

/** One proposal of a SCH block as its page lists it. `state` null: no proposal, nothing to confirm. */
export interface EstimateRow {
  positionKey: string;
  oz: string;
  shortText: string;
  unit: string | null;
  unitPrice: number | null;
  min: number | null;
  max: number | null;
  reason: string;
  state: EstimateState | null;
  confirmed?: PriceConfirmation;
}

/* ---------- pure ---------- */

/** The confirmation of `positionKey` in block `block`, when it holds for `unitPrice`. */
export function confirmationOf(
  workflow: Workflow,
  block: string,
  positionKey: string,
  unitPrice: number,
): PriceConfirmation | undefined {
  const c = blockWithId(workflow, block)?.block.priceConfirmations?.[positionKey];
  return c && c.unitPrice === unitPrice ? c : undefined;
}

/** The Schätzpreise among the fills of a run: only fills no other source backs. */
export function estimateFillsOf(fills: readonly PriceFill[] | undefined): EstimateFill[] {
  return (fills ?? []).flatMap((f) =>
    f.estimate ? [{ positionKey: f.positionKey, unitPrice: f.unitPrice, block: f.estimate }] : [],
  );
}

/**
 * The Schätzpreise of an LV by position key: a fill counts while the position is there, not
 * removed, has no price by hand and still has the price filled.
 */
export function estimateMarks(
  workflow: Workflow,
  fills: readonly EstimateFill[],
  positions: readonly Position[],
): Map<string, EstimateMark> {
  const out = new Map<string, EstimateMark>();
  if (fills.length === 0) return out;
  const byKey = new Map(positions.map((p) => [p.key, p]));
  for (const f of fills) {
    const p = byKey.get(f.positionKey);
    if (!p || p.flags.isRemoved || p.manualPrice !== undefined || p.unitPrice !== f.unitPrice)
      continue;
    const found = blockWithId(workflow, f.block);
    const confirmed = confirmationOf(workflow, f.block, f.positionKey, f.unitPrice);
    out.set(f.positionKey, {
      positionKey: f.positionKey,
      unitPrice: f.unitPrice,
      block: f.block,
      blockName: found ? instanceLabel(found.block) : f.block,
      state: confirmed ? 'confirmed' : 'open',
      ...(confirmed ? { confirmed } : {}),
    });
  }
  return out;
}

/** How many Schätzpreise are not confirmed. */
export function openEstimateCount(marks: ReadonlyMap<string, EstimateMark>): number {
  let n = 0;
  for (const m of marks.values()) if (m.state === 'open') n += 1;
  return n;
}

/** Confirm prices in block `block` (who, when); the price each one holds for comes with it. */
export function confirmPrices(
  workflow: Workflow,
  block: string,
  entries: readonly { positionKey: string; unitPrice: number }[],
  who: { at: string; by: string },
): Workflow {
  if (entries.length === 0) return workflow;
  return changeBlock(workflow, block, (b) => ({
    ...b,
    priceConfirmations: {
      ...(b.priceConfirmations ?? {}),
      ...Object.fromEntries(
        entries.map((e) => [e.positionKey, { unitPrice: e.unitPrice, at: who.at, by: who.by }]),
      ),
    },
  }));
}

/** Take the confirmation of these positions back; the field goes when none is left. */
export function revokePrices(workflow: Workflow, block: string, keys: readonly string[]): Workflow {
  const drop = new Set(keys);
  return changeBlock(workflow, block, (b) => {
    if (!b.priceConfirmations) return b;
    const rest = Object.fromEntries(
      Object.entries(b.priceConfirmations).filter(([k]) => !drop.has(k)),
    );
    const { priceConfirmations: _, ...without } = b;
    return Object.keys(rest).length > 0 ? { ...without, priceConfirmations: rest } : without;
  });
}

/** `workflow` with the main LV's Schätzpreise kept on block `id`; the same object when nothing changed. */
export function keepEstimateFills(
  workflow: Workflow,
  id: string,
  fills: readonly EstimateFill[],
): Workflow {
  const now = blockWithId(workflow, id)?.block;
  if (!now) return workflow;
  if (JSON.stringify(now.estimateFills ?? []) === JSON.stringify(fills)) return workflow;
  return changeBlock(workflow, id, (b) => {
    const { estimateFills: _, ...without } = b;
    return fills.length > 0 ? { ...without, estimateFills: [...fills] } : without;
  });
}

/** The proposals of a SCH block's payload as rows with their state. */
export function estimateRows(
  workflow: Workflow,
  payload: EstimatedPricesPayload | undefined,
): EstimateRow[] {
  if (!payload) return [];
  return payload.vorschlaege.map((v) => {
    const confirmed =
      payload.block && v.vorschlag !== null
        ? confirmationOf(workflow, payload.block, v.positionKey, v.vorschlag)
        : undefined;
    return {
      positionKey: v.positionKey,
      oz: v.oz,
      shortText: v.kurztext,
      unit: v.einheit,
      unitPrice: v.vorschlag,
      min: v.min,
      max: v.max,
      reason: v.grund,
      state: v.vorschlag === null ? null : confirmed ? 'confirmed' : 'open',
      ...(confirmed ? { confirmed } : {}),
    };
  });
}

/**
 * What „Schätzpreise übernehmen“ does with the proposals of one SCH block in the open LV: only a
 * confirmed proposal goes in, as an EP by hand with its reason (the source it names). A position
 * whose EP is already by hand — the planner's own, or an earlier adoption with another price — is
 * left as it is and counted, never overwritten; a position without a proposal is not touched.
 */
export interface EstimateAdoption {
  /**
   * Confirmed proposals whose position takes the price now; `replaces` another EP the position had
   * from its source (kept as the manual value's original), `null` when it had none or the same.
   */
  take: { positionKey: string; oz: string; unitPrice: number; reason: string; replaces: number | null }[];
  /** Confirmed, but the position has an EP by hand or a price conflict: left as it is (OZ). */
  ownPrice: string[];
  /** Confirmed and already in the LV as this EP by hand: nothing to do (OZ). */
  done: string[];
  /** Confirmed, but the position is no longer in the LV (OZ). */
  gone: string[];
  /** Proposals with a price that are not confirmed (for their price): not taken. */
  open: number;
}

/** The adoption of `payload`'s confirmed proposals into `positions`; `keys` narrows to those positions. */
export function estimateAdoption(
  workflow: Workflow,
  payload: EstimatedPricesPayload | undefined,
  positions: readonly Position[],
  keys?: readonly string[],
): EstimateAdoption {
  const out: EstimateAdoption = { take: [], ownPrice: [], done: [], gone: [], open: 0 };
  if (!payload) return out;
  const wanted = keys ? new Set(keys) : null;
  const byKey = new Map(positions.map((p) => [p.key, p]));
  for (const v of payload.vorschlaege) {
    if (v.vorschlag === null || (wanted && !wanted.has(v.positionKey))) continue;
    if (!payload.block || !confirmationOf(workflow, payload.block, v.positionKey, v.vorschlag)) {
      out.open += 1;
      continue;
    }
    const p = byKey.get(v.positionKey);
    if (!p || p.flags.isRemoved) out.gone.push(v.oz);
    else if (p.manualPrice?.value === v.vorschlag && p.manualPrice.reason === v.grund) out.done.push(p.oz);
    else if (p.manualPrice || p.priceConflict) out.ownPrice.push(p.oz);
    else {
      const replaces = p.unitPrice !== null && p.unitPrice !== v.vorschlag ? p.unitPrice : null;
      out.take.push({ positionKey: p.key, oz: p.oz, unitPrice: v.vorschlag, reason: v.grund, replaces });
    }
  }
  return out;
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * The one sentence after „Schätzpreise übernehmen“: how many prices went into how many positions,
 * and what was left and why. `taken` is how many were written (a position may still refuse a price).
 */
export function adoptionSentence(a: EstimateAdoption, taken: number): string {
  const head =
    taken > 0
      ? `${count(taken, 'Schätzpreis', 'Schätzpreise')} als EP in ${count(taken, 'Position', 'Positionen')} übernommen`
      : 'Kein Schätzpreis übernommen';
  const replaced = taken > 0 ? a.take.filter((t) => t.replaces !== null).length : 0;
  const rest = [
    replaced > 0
      ? `${replaced} davon ${replaced === 1 ? 'ersetzt einen EP' : 'ersetzen einen EP'} aus der Quelle, der als Ursprung vermerkt bleibt`
      : '',
    a.ownPrice.length > 0
      ? `${count(a.ownPrice.length, 'Position hat', 'Positionen haben')} schon einen EP von Hand und ${a.ownPrice.length === 1 ? 'bleibt' : 'bleiben'}, wie ${a.ownPrice.length === 1 ? 'sie ist' : 'sie sind'} (${a.ownPrice.join(', ')})`
      : '',
    a.done.length > 0 ? `${count(a.done.length, 'war', 'waren')} schon übernommen` : '',
    a.gone.length > 0 ? `${count(a.gone.length, 'Position ist', 'Positionen sind')} nicht mehr im LV` : '',
    a.open > 0 ? `${count(a.open, 'Vorschlag ist', 'Vorschläge sind')} noch nicht bestätigt` : '',
  ].filter(Boolean);
  return `${head}${rest.length > 0 ? `; ${rest.join('; ')}` : ''}.`;
}

/** The Schätzpreise payload a block gave in the run (report id), else the last one that ran. */
export function estimatedPricesOf(
  s: {
    runReport: RunReport | null;
    moduleResults: { schaetzpreise: readonly EstimatedPricesPayload[] };
    workflow?: Workflow;
  },
  rid?: string,
): EstimatedPricesPayload | undefined {
  const ran = rid
    ? valuesOf<{ kind?: unknown }>(s.runReport?.outputs.get(rid), 'prices').find(
        (v): v is EstimatedPricesPayload => v?.kind === 'schaetzpreise',
      )
    : s.moduleResults.schaetzpreise.at(-1);
  if (ran || !s.workflow) return ran;
  // Not run since the file was opened: what the block kept from its last run.
  if (rid) return keptProposals(blockAt(s.workflow, rid));
  const kept = allBlocks(s.workflow).filter((f) => f.block.estimateProposals !== undefined).at(-1);
  return keptProposals(kept?.block);
}

const keptCache = new WeakMap<object, EstimatedPricesPayload>();

/** A block's kept proposals as a payload; one object per kept list, so a store selector stays stable. */
function keptProposals(block: BlockInstance | undefined): EstimatedPricesPayload | undefined {
  const kept = block?.estimateProposals;
  if (!block || !kept || !Array.isArray(kept.vorschlaege)) return undefined;
  const hit = keptCache.get(kept);
  if (hit) return hit;
  const payload = { ansaetze: 0, ...(kept as Partial<EstimatedPricesPayload>), bericht: [], kind: 'schaetzpreise', block: block.id } as EstimatedPricesPayload;
  keptCache.set(kept, payload);
  return payload;
}

/**
 * `workflow` with the Schätzpreise proposals of a run kept on their blocks, by report id; the
 * same object when nothing changed. The report text stays with the run.
 */
export function keepEstimateProposals(
  workflow: Workflow,
  outputs: RunReport['outputs'] | undefined,
): Workflow {
  let w = workflow;
  for (const [rid, out] of outputs ?? []) {
    const payload = valuesOf<{ kind?: unknown }>(out, 'prices').find(
      (v): v is EstimatedPricesPayload => v?.kind === 'schaetzpreise',
    );
    const now = payload ? blockAt(w, rid) : undefined;
    if (!payload || !now) continue;
    const { kind: _k, block: _b, bericht: _r, ...kept } = payload;
    if (JSON.stringify(now.estimateProposals ?? null) === JSON.stringify(kept)) continue;
    w = changeBlockAt(w, rid, (b) => ({ ...b, estimateProposals: { ...kept } }));
  }
  return w;
}

type MarksInput = {
  workflow: Workflow;
  runReport: RunReport | null;
  project: { positions: Position[] } | null;
};

let mainCache: {
  workflow: Workflow;
  report: RunReport | null;
  positions: readonly Position[] | undefined;
  out: Map<string, EstimateMark>;
} | null = null;

/**
 * The Schätzpreise of the main LV (the project's LV): from the last run's main LV, else from what
 * its block kept. One map per state, so a row can ask for its own position cheaply.
 */
export function mainLvEstimates(s: MarksInput): Map<string, EstimateMark> {
  const positions = s.project?.positions;
  if (
    mainCache &&
    mainCache.workflow === s.workflow &&
    mainCache.report === s.runReport &&
    mainCache.positions === positions
  )
    return mainCache.out;
  const main = mainLvBlock(s.workflow);
  let fills: EstimateFill[] = [];
  if (main) {
    const out = s.runReport?.outputs.get(reportId(main.path, main.block.id));
    const lv = out
      ? valuesOf<LvWithFills & { kind?: unknown }>(out, 'lv').find((x) => x.kind === undefined)
      : undefined;
    fills = lv ? estimateFillsOf(lv.priceFills) : (main.block.estimateFills ?? []);
  }
  const result = estimateMarks(s.workflow, fills, positions ?? []);
  mainCache = { workflow: s.workflow, report: s.runReport, positions, out: result };
  return result;
}

const partCache = new Map<
  string,
  { workflow: Workflow; report: RunReport | null; out: Map<string, EstimateMark> }
>();

/** The Schätzpreise of the LV an LVZ (report id) gave in the last run: a part LV's page. */
export function lvEstimates(
  s: Pick<MarksInput, 'workflow' | 'runReport'>,
  rid: string,
): Map<string, EstimateMark> {
  const hit = partCache.get(rid);
  if (hit && hit.workflow === s.workflow && hit.report === s.runReport) return hit.out;
  const lv = valuesOf<LvWithFills>(s.runReport?.outputs.get(rid), 'lv')[0];
  const result = lv
    ? estimateMarks(s.workflow, estimateFillsOf(lv.priceFills), lv.positions)
    : new Map<string, EstimateMark>();
  partCache.set(rid, { workflow: s.workflow, report: s.runReport, out: result });
  return result;
}
