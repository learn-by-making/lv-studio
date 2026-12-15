/**
 * „Graph gesperrt“, the parts: the switch beside „Dateien am Knoten“ and the quiet
 * word under the graph while it is on (what it means in its tooltip, NF8b). The lock itself and the refusals are in `@lv-studio/app-state`
 * (`useGraphLock`, `graphLockProblem`); the kit window stops moving and wiring (`useKitNode`).
 */
import { GRAPH_LOCKED_REASON, useGraphLock } from '@lv-studio/app-state';
import { useDesign } from '../controls/design.js';

/** The switch „Graph gesperrt“, for the layout to place beside „Dateien am Knoten“ (in `ResultsBar`). */
export function GraphLockSwitch() {
  const { ui, texts } = useDesign();
  const locked = useGraphLock((g) => g.locked);
  return (
    <span data-graph-lock={locked ? 'on' : 'off'}>
      <ui.Tick label={texts.node.lockSwitch} on={locked} onSwitch={() => useGraphLock.getState().setLocked(!locked)} />
    </span>
  );
}

/**
 * The quiet line in the graph's footer while it is locked; nothing while it is open, or while the
 * message line `said` already speaks of the lock (a refusal), so it is not said twice.
 */
export function GraphLockNote({ said }: { said?: string | null } = {}) {
  const { texts, classes } = useDesign();
  const locked = useGraphLock((g) => g.locked);
  if (!locked || said === GRAPH_LOCKED_REASON || said === texts.node.lockedNote) return null;
  return (
    <span data-graph-locked-note="" className={classes.quiet} title={texts.node.lockedTip}>
      {' · '}
      {texts.node.lockedNote}
    </span>
  );
}
