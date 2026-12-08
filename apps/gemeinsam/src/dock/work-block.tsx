/**
 * The form of an Arbeitsbaustein in the Baukasten: a block that is also a
 * surface of the app (LVZ, MFA, PSP, RIM; LTL and UEB once they have a page) looks different at first sight — like a small
 * window, with a title bar and „Oberfläche öffnen“. The button and a double-click on the node lead to
 * the surface (`openSurface`: its page, at its node in the LV track; with Shift in a window of its
 * own, 732); a block without a page of its own opens its node window, where its settings are, and
 * says so. Since F a double-click opens the page of every block the same way (`openBlock`).
 *
 * Shared by every graph (Stapel, Reiter and the shared `KitGraph`). Like every shared part it writes
 * no class and no colour: `data-work-bar`, `data-work-sign` and `data-work-open`, the layout's CSS
 * draws them. The marks on the node's border (↻ ❄ ◆ „ungeprüft“ top left, ⤓ top right, the state
 * sign) stay where they are; the bar sits below them.
 */
import { useStore } from '@lv-studio/app-state';
import { definitionOf, instanceLabel, isWorkBlock, WORKFLOW_NODE_ID, workflowAtPath } from '@lv-studio/workflow';
import type { SyntheticEvent } from 'react';
import { useDesign } from '../controls/design.js';
import { openSurface, openSurfaceWindow, surfaceTarget } from './level.js';
import { showNodeView } from './node.js';

const stop = (e: SyntheticEvent) => e.stopPropagation();

/** The words `openBlock` says (from the layout's `texts.node`). */
export interface OpenBlockWords {
  noSurface: (name: string) => string;
  noPageWindow: (name: string) => string;
}

/**
 * A double-click on any block of the level shown: its page (`openSurface`), with
 * `inWindow` (Shift) in a window of its own (`openSurfaceWindow`), the Baukasten staying. A block
 * without a page opens its node window on „Einstellungen“ (`inKit`); an Arbeitsbaustein says so,
 * because its bar promised a surface. A Workflow node is not opened here: the graph steps into it.
 */
export function openBlock(id: string, inKit: () => void, say: (text: string) => void, words: OpenBlockWords, inWindow = false): void {
  const s = useStore.getState();
  const block = workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id);
  if (!block || block.definition === WORKFLOW_NODE_ID) return;
  if (inWindow && openSurfaceWindow(id)) return;
  if (inWindow && surfaceTarget(id)) say(words.noPageWindow(instanceLabel(block)));
  if (openSurface(id)) return;
  showNodeView('einstellungen');
  inKit();
  if (isWorkBlock(block.definition)) say(words.noSurface(instanceLabel(block)));
}

/** „Oberfläche öffnen“: `openBlock` for an Arbeitsbaustein; false for any other block. */
export function openWorkBlock(id: string, inKit: () => void, say: (text: string) => void, words: OpenBlockWords, inWindow = false): boolean {
  const s = useStore.getState();
  const block = workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id);
  if (!block || !isWorkBlock(block.definition)) return false;
  openBlock(id, inKit, say, words, inWindow);
  return true;
}

/** The title bar of an Arbeitsbaustein; nothing for any other block. `onKit` opens the node's window. */
export function WorkBlockBar({ id, onKit }: { id: string; onKit: () => void }) {
  const { texts, services } = useDesign();
  const t = texts.node;
  const block = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id));
  const def = block ? definitionOf(block) : undefined;
  if (!block || !def || !isWorkBlock(def.id)) return null;
  const name = instanceLabel(block);
  return (
    <div data-work-bar="" onPointerDown={stop} onDoubleClick={stop}>
      <span data-work-sign="" role="img" title={t.workBlock} aria-label={t.workBlock}>
        {t.workSign}
      </span>
      <span data-work-title="">{t.workBar}</span>
      <button
        type="button"
        data-work-open={id}
        title={t.openSurfaceTitle(name)}
        onClick={(e) => openWorkBlock(id, onKit, services.reportMessage, t, e.shiftKey)}
      >
        {t.openSurface}
      </button>
    </div>
  );
}

/**
 * „Oberfläche öffnen“ alone, at the foot of an Arbeitsbaustein (the shared `KitGraph`, as the design's
 * Baustein has it); nothing for any other block. The kind of the block is said by its sign (□ Arbeit)
 * in the node's head, so it needs no title bar. `onKit` opens the node's window.
 */
export function WorkBlockOpen({ id, onKit }: { id: string; onKit: () => void }) {
  const { texts, services } = useDesign();
  const t = texts.node;
  const block = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id));
  const def = block ? definitionOf(block) : undefined;
  if (!block || !def || !isWorkBlock(def.id)) return null;
  return (
    <div data-work-foot="" onPointerDown={stop} onDoubleClick={stop}>
      <button type="button" data-work-open={id} title={t.openSurfaceTitle(instanceLabel(block))} onClick={(e) => openWorkBlock(id, onKit, services.reportMessage, t, e.shiftKey)}>
        {t.openSurface}
      </button>
    </div>
  );
}
