/**
 * The guided demo's state, read from the stores (NE5.2): the snapshot `demoProgress()` reads. Each
 * part comes from its authority: the Ablage from `ablageOf`, the Prüfpunkte from `runMarksOf()`, the
 * result files from `resultFilesOf()`. Nothing of the demo is kept in the project.
 *
 * NF4b: `performDemoAction()` carries out a step's action for „weiter“, through the same actions of the store
 * the planner's own click calls (↻ `refreshNode`, „LV erzeugen“ `refreshAll`, the Prüfpunkt's switch and
 * „bestätigen“, the manual layer, „Schätzpreise übernehmen“). What only the layout can do (open a window, add
 * a Baustein as the Baukasten does, recalculate after a change of the LV, the example files) comes in as
 * `DemoHands`. It never throws: what cannot run is answered with why (`DemoRefusal`).
 */
import { mainLvBlock, type RunReport, reportId, workflowAtPath } from '@lv-studio/workflow';
import { ablageOf } from './ablage.js';
import { type DemoAction, type DemoBlock, type DemoState, type DemoWindowKey, demoBlocksIn } from './demo.js';
import { adoptEstimatedPrices, confirmEstimatedPrices, estimatedPricesOf } from './estimates.js';
import { useRunProgress } from './frozen-output.js';
import { type NodeState, nodeState } from './node-state.js';
import { confirmBlockCheckpoint, refreshAll, refreshNode, runMarksNow, setBlockCheckpoint } from './refresh.js';
import { lvCreationOf } from './source-loaded.js';
import { resultFilesNow } from './result-files.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/** Result file kinds by report id, kept per run report: writing a GAEB file or a PDF is not free. */
const kindsKept = new WeakMap<RunReport, Map<string, readonly string[]>>();

function resultKindsNow(report: RunReport | null, rid: string): readonly string[] {
  if (!report) return [];
  if (!report.ran.includes(rid)) return [];
  let kept = kindsKept.get(report);
  if (!kept) {
    kept = new Map();
    kindsKept.set(report, kept);
  }
  const hit = kept.get(rid);
  if (hit) return hit;
  const kinds = resultFilesNow(rid).map((f) => f.kind);
  kept.set(rid, kinds);
  return kinds;
}

/** The demo's state now. */
export function demoStateNow(): DemoState {
  const s = useStore.getState();
  const stack = useStack.getState().stack;
  const report = s.runReport;
  return {
    projectName: stack?.name ?? null,
    units: stack?.trades.map((t) => t.name) ?? [],
    workflow: s.workflow,
    report,
    ablage: ablageOf(s.workflow, s.blockFiles).map((e) => e.name),
    positions: s.project?.positions ?? [],
    priceDetermination: s.priceDetermination,
    checkpoints: runMarksNow().checkpoints,
    resultKinds: (rid) => resultKindsNow(report, rid),
    // The frame's dock knows which windows are open; the stores do not.
    windows: [],
  };
}

/* ---------- „weiter“ does the step (NF4b) ---------- */

/** What only the layout can do for a step's action. */
export interface DemoHands {
  /** Open a window, as its sign does. */
  openWindow: (window: DemoWindowKey) => void;
  /** Add a Baustein as the Baukasten's tile does (on the level it shows); a refusal's sentence, or null. */
  addBlock: (definition: string) => Promise<string | null>;
  /** What the layout does after a change of the LV (as after „Schätzpreise übernehmen“). */
  recalculate: () => Promise<void>;
  /** The example files of this build (the Preisdatenbank's example prices). */
  exampleFiles: () => Readonly<Record<string, Uint8Array>>;
}

/** Why a step's action could not run: the layout says it in a few words. */
export type DemoRefusal =
  /** A run is going. */
  | { kind: 'laeuft' }
  /** The project has no such Baustein. */
  | { kind: 'fehlt'; definition: string }
  /** ↻ cannot help this Baustein (its input not wired), or it did not run: its node's state says why (⊗). */
  | { kind: 'kannNicht'; state: NodeState }
  /** The Baustein is frozen („festgehalten“ on screen): ↻ does not run it. */
  | { kind: 'eingefroren' }
  /** „LV erzeugen“ has nothing loaded to read. */
  | { kind: 'keinEingang' }
  /** The LV has no position with a quantity to change. */
  | { kind: 'keinePosition' }
  /** „Schätzpreise“ has no proposal with a price. */
  | { kind: 'keinVorschlag' }
  /** An action said no: its own sentence. */
  | { kind: 'abgelehnt'; text: string };

export type DemoActed = { ok: true } | { ok: false; why: DemoRefusal };

const OK: DemoActed = { ok: true };
const no = (why: DemoRefusal): DemoActed => ({ ok: false, why });

/** The node's state of a block found in the graph, as the graph shows it before ↻. */
function stateOf(path: readonly string[], id: string): NodeState {
  const s = useStore.getState();
  return nodeState({ workflow: workflowAtPath(s.workflow, path), report: s.runReport, path }, id);
}

/**
 * ↻ at the blocks named, those not run yet; the first that cannot run answers why. The gate is the block page's
 * ↻ (`BlockHead`): ↻ cannot help a planned or frozen block, nor one whose input is not wired; another error
 * may go with a new run. A block that still did not run says why (the reason of its skip).
 */
async function refreshBlocks(blocks: readonly DemoBlock[], all: boolean): Promise<DemoActed> {
  for (const which of blocks) {
    const found = demoBlocksIn(useStore.getState().workflow, which);
    if (found.length === 0) return no({ kind: 'fehlt', definition: which.definition });
    for (const f of all ? found : found.slice(0, 1)) {
      const z = stateOf(f.path, f.block.id);
      if (z.ran) continue;
      if (f.block.frozen) return no({ kind: 'eingefroren' });
      if (z.stage === 'geplant' || z.error?.kind === 'eingangFehlt') return no({ kind: 'kannNicht', state: z });
      await refreshNode(reportId(f.path, f.block.id));
      const after = stateOf(f.path, f.block.id);
      if (!after.ran) return no({ kind: 'kannNicht', state: after });
    }
  }
  return OK;
}

/** The action itself; `performDemoAction` catches what it throws. */
async function act(action: DemoAction, hands: DemoHands): Promise<DemoActed> {
  const s = () => useStore.getState();
  switch (action.kind) {
    case 'fenster':
      hands.openWindow(action.window);
      return OK;
    case 'aktualisieren':
      return refreshBlocks(action.blocks, action.all === true);
    case 'lv-erzeugen':
      // As the button: disabled without anything loaded that a run can read.
      if (!lvCreationOf(s()).hasInput) return no({ kind: 'keinEingang' });
      await refreshAll();
      return OK;
    case 'vonHand': {
      const p = (s().project?.positions ?? []).find((x) => !x.flags.isRemoved && x.source.quantity > 0);
      if (!p) return no({ kind: 'keinePosition' });
      // The manual layer as the LV's table writes it: unlock the field, then the value with its reason.
      s().requestUnlock({ positionKey: p.key, field: 'quantity' });
      s().applyManualValue(action.value, action.reason);
      return OK;
    }
    case 'pruefpunkt': {
      const f = demoBlocksIn(s().workflow, action.block)[0];
      if (!f) return no({ kind: 'fehlt', definition: action.block.definition });
      const rid = reportId(f.path, f.block.id);
      if (!f.block.checkpoint) setBlockCheckpoint(rid, true);
      confirmBlockCheckpoint(rid);
      return OK;
    }
    case 'einfuegen': {
      hands.openWindow('baukasten');
      // The Baukasten on the Workflow of the main LV, where the step says to add it.
      const main = mainLvBlock(s().workflow);
      if (main) s().kitJump(main.path);
      const refused = await hands.addBlock(action.definition);
      return refused ? no({ kind: 'abgelehnt', text: refused }) : OK;
    }
    case 'schaetzpreis': {
      if (!s().priceDatabaseExample) {
        const shown = await s().priceDatabaseExampleShow(true, hands.exampleFiles());
        if (!shown.ok) return no({ kind: 'abgelehnt', text: shown.text });
      }
      const ran = await refreshBlocks([action.block], false);
      if (!ran.ok) return ran;
      const f = demoBlocksIn(s().workflow, action.block)[0];
      if (!f) return no({ kind: 'fehlt', definition: action.block.definition });
      const rid = reportId(f.path, f.block.id);
      const proposal = estimatedPricesOf(s(), rid)?.vorschlaege.find((v) => v.vorschlag !== null);
      if (!proposal) return no({ kind: 'keinVorschlag' });
      confirmEstimatedPrices(rid, [proposal.positionKey]);
      const adopted = adoptEstimatedPrices(rid);
      if (!adopted.ok) return no({ kind: 'abgelehnt', text: adopted.grund });
      await hands.recalculate();
      return OK;
    }
  }
}

/**
 * Carry out a step's action for „weiter“ (NF4b). Nothing throws: a refusal says why. Not while a run goes,
 * as every ↻ waits for it.
 */
export async function performDemoAction(action: DemoAction, hands: DemoHands): Promise<DemoActed> {
  if (useRunProgress.getState().progress !== null) return no({ kind: 'laeuft' });
  try {
    return await act(action, hands);
  } catch (error) {
    return no({ kind: 'abgelehnt', text: error instanceof Error ? error.message : String(error) });
  }
}
