/**
 * The Baukasten's right-click menu and what it asks (14 Dec 2026), in every layout that draws the shared graph:
 *
 * - `KitMenu`: the shared `ContextMenu` on one Baustein („Seite öffnen“, „Im eigenen Fenster öffnen“, „Aktualisieren ↻“,
 *   „Ergebnis festhalten“ / „Festhalten lösen“, „Umbenennen“, „Prüfpunkt setzen / entfernen“, „Löschen“), on a Workflow („Öffnen“, „Aufklappen“, „Umbenennen“,
 *   „Löschen“) or on two and more chosen ones („Zu einem Workflow zusammenfassen …“, „Löschen“). An entry that cannot
 *   act now stays, with its reason as tooltip; the graph's lock gives its own reason to what would change the graph.
 * - `KitAsk`: what it asks then, at the menu's place or in place in „Eigenschaften“: a name (the new Workflow's, a
 *   new name), „… löschen?“, and for a Workflow on the top level the question of its tab's cross
 *   (`RemoveWorkflowConfirm`, with the refusal for the Workflow with the only LV).
 * - `ChosenBlocksProperties`: „Eigenschaften“ of two and more chosen Bausteine, the visible place of what the menu
 *   offers for them (everything in the menu also stands at a visible place).
 *
 * Every action is the one that exists (`surfaceTarget`, `openSurfaceWindow`, `refreshNode`, `switchHeld`, `renameNode`,
 * `switchCheckpoint` — „Eigenschaften“ calls the same two —, `kitCollapse`, `kitExpand`, `removeNode`, `removeWorkflow`); no reason is derived here
 * (`removeNodesProblem`, `useRemoveWorkflowProblem`, `workflowInWorkflowProblem`, the graph's lock). No class, no
 * colour, no word: the layout draws `[data-menu]` and `[data-kit-ask]`.
 */
import { graphLockProblem, refreshNode, useGraphLock, useRunProgress, useStore } from '@lv-studio/app-state';
import {
  type BlockInstance,
  definitionOf,
  INPUT_NODE_ID,
  innerWorkflow,
  instanceLabel,
  isBuilt,
  OUTPUT_NODE_ID,
  reportId,
  WORKFLOW_NODE_ID,
  workflowAtPath,
  workflowInWorkflowProblem,
} from '@lv-studio/workflow';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { Field, Fields, TypeRow } from '../controls/kit.js';
import { ContextMenu, type MenuClose, MenuHead, MenuItem, MenuLine } from '../controls/menu.js';
import { removeNode, removeNodes, removeNodesProblem, renameNode } from '../motor.js';
import { navigate } from './frame.js';
import { openSurfaceWindow, surfaceTarget } from './level.js';
import { expandWorkflowNode, NodeGeneral, openWorkflowNode } from './node.js';
import { switchCheckpoint, switchHeld } from './refresh.js';
import { select, selectionNow, type Selection } from './selection.js';
import { RemoveWorkflowConfirm, useRemoveWorkflowProblem } from './workflow-tabs.js';

/** What the Baukasten asks after its menu, the Entf key or „Eigenschaften“. */
export type KitAsking =
  | { kind: 'rename'; id: string }
  | { kind: 'collapse'; ids: readonly string[] }
  | { kind: 'remove'; ids: readonly string[] }
  | { kind: 'remove-workflow'; node: string };

/** Where a menu or a question stands: screen coordinates. */
export interface KitPoint {
  x: number;
  y: number;
}

const levelNow = () => workflowAtPath(useStore.getState().workflow, useStore.getState().kitPath);

/** Is block `id` a Workflow on the top level: then it goes as its tab's cross lets it go, with the same question. */
export function isTopWorkflow(id: string): boolean {
  return useStore.getState().kitPath.length === 0 && levelNow().blocks.some((b) => b.id === id && b.definition === WORKFLOW_NODE_ID);
}

/** The question before blocks `ids` are deleted: one Workflow on the top level asks as its tab does. */
export function askToRemove(ids: readonly string[]): KitAsking {
  return ids.length === 1 && isTopWorkflow(ids[0] as string) ? { kind: 'remove-workflow', node: ids[0] as string } : { kind: 'remove', ids };
}

/** After a block went or was folded away: nothing chosen may point at it. */
function forget(ids: readonly string[]): void {
  const sel = selectionNow();
  if ((sel?.kind === 'block' && ids.includes(sel.id)) || (sel?.kind === 'blocks' && sel.ids.some((id) => ids.includes(id)))) select(null);
}

/**
 * The menu of the Bausteine `ids` (one, or the chosen ones) at `at`. `onAsk` opens what an entry asks; `onClose`
 * closes the menu (after an action, Escape, a press outside: the caller gives the focus back).
 */
export function KitMenu({ at, ids, onClose, onAsk }: { at: KitPoint; ids: readonly string[]; onClose: (how?: MenuClose) => void; onAsk: (asking: KitAsking) => void }) {
  const { texts, services } = useDesign();
  const t = texts.level.menu;
  const level = useStore((s) => workflowAtPath(s.workflow, s.kitPath));
  const path = useStore((s) => s.kitPath);
  const locked = useGraphLock((g) => g.locked) ? graphLockProblem() : null;
  const running = useRunProgress((s) => s.progress !== null);
  const removeWorkflowProblem = useRemoveWorkflowProblem();
  const blocks = ids.flatMap((id) => level.blocks.filter((b) => b.id === id));
  if (blocks.length === 0) return null;
  // An entry: a refused one says its reason when chosen and stays; any other closes the menu, then acts.
  const entry = (id: string, label: string, refused: string | null, act: () => void) => (
    <MenuItem
      key={id}
      id={id}
      label={label}
      refused={refused}
      onClick={() => {
        if (refused) return services.reportMessage(refused);
        onClose();
        act();
      }}
    />
  );
  const say = services.reportMessage;
  const menu = (label: string, head: ReactNode, items: ReactNode) => (
    <ContextMenu at={at} label={label} data={{ 'data-kit-menu': ids.join(' ') }} onClose={onClose}>
      <MenuHead>{head}</MenuHead>
      {items}
    </ContextMenu>
  );

  if (blocks.length > 1) {
    const chosen = blocks.map((b) => b.id);
    const collapseProblem = locked ?? workflowInWorkflowProblem(path, blocks);
    return menu(
      t.labelChosen(chosen.length),
      t.chosen(chosen.length),
      <>
        {entry('collapse', t.collapse, collapseProblem, () => onAsk({ kind: 'collapse', ids: chosen }))}
        <MenuLine />
        {entry('remove', t.remove, removeNodesProblem(chosen), () => onAsk(askToRemove(chosen)))}
      </>,
    );
  }

  const block = blocks[0] as (typeof blocks)[number];
  const id = block.id;
  const name = instanceLabel(block);
  if (block.definition === WORKFLOW_NODE_ID) {
    const top = path.length === 0;
    return menu(
      t.label(name),
      name,
      <>
        {entry('open', t.open, null, () => openWorkflowNode(id))}
        {entry('expand', t.expand, locked, () => expandWorkflowNode(id, say, texts.level.expanded))}
        {entry('rename', t.rename, null, () => onAsk({ kind: 'rename', id }))}
        <MenuLine />
        {top
          ? entry('remove', t.remove, removeWorkflowProblem(id), () => onAsk({ kind: 'remove-workflow', node: id }))
          : entry('remove', t.remove, locked, () => {
              forget([id]);
              void removeNode(id);
            })}
      </>,
    );
  }

  const def = definitionOf(block);
  const boundary = block.definition === INPUT_NODE_ID || block.definition === OUTPUT_NODE_ID;
  const target = surfaceTarget(id);
  const inWindow = target?.kind === 'workflow' && !!target.node;
  const refreshProblem = boundary ? t.noRefresh : def && !isBuilt(def) ? t.planned : block.frozen ? texts.refresh.frozen : running ? t.running : null;
  // „Ergebnis festhalten“ and the Prüfpunkt: what „Eigenschaften“ offers, with the same refusal (the graph's lock).
  const holdProblem = boundary ? t.noRefresh : def && !isBuilt(def) ? t.planned : locked;
  const checkpointProblem = boundary || innerWorkflow(block) ? t.noCheckpoint : locked;
  const rid = reportId(path, id);
  return menu(
    t.label(name),
    name,
    <>
      {entry('open-page', t.openPage, target ? null : t.noPage, () => target && navigate(target))}
      {entry('open-window', t.openWindow, target ? (inWindow ? null : t.noPageWindow) : t.noPage, () => openSurfaceWindow(id))}
      {entry('refresh', t.refresh(texts.refresh.refreshSign), refreshProblem, () => {
        void refreshNode(rid).catch((error: unknown) => say(error instanceof Error ? error.message : String(error)));
      })}
      {entry('hold', block.frozen ? texts.refresh.release : texts.refresh.freeze, holdProblem, () => switchHeld(rid, !block.frozen, texts.refresh, say))}
      {entry('rename', t.rename, null, () => onAsk({ kind: 'rename', id }))}
      {entry('checkpoint', block.checkpoint ? t.checkpointOff : t.checkpointOn, checkpointProblem, () => switchCheckpoint(rid, !block.checkpoint))}
      <MenuLine />
      {entry('remove', t.remove, locked, () => {
        forget([id]);
        void removeNode(id);
      })}
    </>,
  );
}

/**
 * What the Baukasten asks: at `at` (fixed, the menu's place; a press outside or Escape is „Abbrechen“) or, without
 * it, in place (in „Eigenschaften“). `onDone` after the action did what was asked: the Workflow made by
 * „Zusammenfassen“ (its id), or nothing.
 */
export function KitAsk({ asking, at, onClose, onDone }: { asking: KitAsking; at?: KitPoint; onClose: () => void; onDone?: (made: string | null) => void }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.level.ask;
  const level = useStore((s) => workflowAtPath(s.workflow, s.kitPath));
  // Redrawn when the lock changes: the question then says why not.
  useGraphLock((g) => g.locked);
  const ref = useRef<HTMLDivElement>(null);
  const preset = asking.kind === 'rename' ? nameOf(level.blocks, asking.id) : texts.level.namePreset;
  const [name, setName] = useState(preset);
  // Kept on screen, as the menu it comes from.
  const [place, setPlace] = useState(at);
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed once, where it opens
  useLayoutEffect(() => {
    const el = ref.current;
    const view = el?.ownerDocument.defaultView;
    if (!at || !el || !view) return;
    const r = el.getBoundingClientRect();
    setPlace({ x: Math.max(0, Math.min(at.x, view.innerWidth - r.width)), y: Math.max(0, Math.min(at.y, view.innerHeight - r.height)) });
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a press outside closes it while it stands
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (asking.kind === 'remove' || asking.kind === 'remove-workflow') el.querySelector<HTMLElement>('button')?.focus();
    if (!at) return;
    const view = el.ownerDocument.defaultView ?? window;
    const away = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    view.addEventListener('pointerdown', away);
    return () => view.removeEventListener('pointerdown', away);
  }, []);
  const frame = (label: string, children: ReactNode) => (
    <div
      ref={ref}
      role="dialog"
      aria-label={label}
      data-kit-ask={asking.kind}
      data-kit-ask-at={at ? '' : undefined}
      style={place ? { left: `${place.x}px`, top: `${place.y}px` } : undefined}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }}
    >
      {children}
    </div>
  );
  const buttons = (yes: string, act: (() => void) | null, data: `data-${string}`, no: string) => (
    <ui.Row kind="aktionen">
      {act ? (
        <ui.Button kind="haupt" data={{ [data]: '' }} onClick={act}>
          {yes}
        </ui.Button>
      ) : null}
      <ui.Button kind="link" data={{ 'data-kit-ask-no': '' }} onClick={onClose}>
        {no}
      </ui.Button>
    </ui.Row>
  );

  if (asking.kind === 'remove-workflow') {
    return frame(
      texts.workflowTabs.remove,
      <RemoveWorkflowConfirm
        node={asking.node}
        onClose={onClose}
        onRemoved={() => {
          forget([asking.node]);
          onDone?.(null);
        }}
      />,
    );
  }

  if (asking.kind === 'rename') {
    const old = nameOf(level.blocks, asking.id);
    const take = () => {
      renameNode(asking.id, name);
      onClose();
      onDone?.(null);
    };
    return frame(
      t.renameLabel(old),
      <>
        <ui.Input label={t.name} value={name} onChange={setName} onEnter={take} fokus />
        {buttons(t.rename, take, 'data-kit-ask-yes', t.cancel)}
      </>,
    );
  }

  if (asking.kind === 'collapse') {
    const take = () => {
      const n = name.trim() || texts.level.namePreset;
      const reason = useStore.getState().kitCollapse(asking.ids, n);
      services.reportMessage(reason ?? texts.level.collapsed(n));
      if (reason) return;
      onClose();
      forget(asking.ids);
      onDone?.(useStore.getState().selectedBlock ?? null);
    };
    return frame(
      t.collapseLabel(asking.ids.length),
      <>
        <ui.Input label={texts.level.nameQuestion} value={name} placeholder={texts.level.namePreset} onChange={setName} onEnter={take} fokus />
        {buttons(t.collapse, take, 'data-kit-ask-yes', t.cancel)}
      </>,
    );
  }

  const ids = asking.ids.filter((id) => level.blocks.some((b) => b.id === id));
  const problem = removeNodesProblem(ids);
  const names = ids.map((id) => nameOf(level.blocks, id));
  const wires = level.connections.filter((c) => ids.includes(c.from) || ids.includes(c.to)).length;
  const take = () => {
    onClose();
    forget(ids);
    void removeNodes(ids).then((reason) => {
      services.reportMessage(reason ?? t.removed(ids.length));
      if (!reason) onDone?.(null);
    });
  };
  return frame(
    t.removeLabel,
    <>
      <p className={problem ? classes.warning : undefined}>{problem ?? t.remove(names, wires)}</p>
      {buttons(t.removeYes, problem || ids.length === 0 ? null : take, 'data-kit-ask-yes', problem ? t.close : t.removeNo)}
    </>,
  );
}

const nameOf = (blocks: readonly BlockInstance[], id: string): string => {
  const b = blocks.find((x) => x.id === id);
  return b ? instanceLabel(b) : id;
};

/**
 * „Eigenschaften“ of two and more Bausteine chosen in the Baukasten (Umschalt-Klick): how many, their names, and
 * what the menu offers for them — „Zu einem Workflow zusammenfassen …“ and „Löschen“, each asking in place.
 */
export function ChosenBlocksProperties({ sel }: { sel: Extract<Selection, { kind: 'blocks' }> }) {
  const { ui, texts } = useDesign();
  const t = texts.level;
  const level = useStore((s) => workflowAtPath(s.workflow, s.kitPath));
  const path = useStore((s) => s.kitPath);
  const locked = useGraphLock((g) => g.locked) ? graphLockProblem() : null;
  const [asking, setAsking] = useState<KitAsking | null>(null);
  const blocks = sel.ids.flatMap((id) => level.blocks.filter((b) => b.id === id));
  const here = (path[0] ?? null) === sel.node;
  if (!here || blocks.length < 2) {
    return (
      <div data-properties="" data-properties-kind="blocks">
        <TypeRow kind={t.chosen.kind} data={{ 'data-properties-head': '' }} />
        <p>{t.chosen.gone}</p>
      </div>
    );
  }
  const ids = blocks.map((b) => b.id);
  const collapseProblem = locked ?? workflowInWorkflowProblem(path, blocks);
  const removeProblem = removeNodesProblem(ids);
  return (
    <div data-properties="" data-properties-kind="blocks">
      <TypeRow kind={t.chosen.kind} name={<span data-properties-name="">{t.chosen.name(ids.length)}</span>} data={{ 'data-properties-head': '' }} />
      <Fields>
        <Field name={t.chosen.blocks} set data={{ 'data-properties-blocks': 'names' }}>
          {blocks.map((b) => instanceLabel(b)).join(', ')}
        </Field>
      </Fields>
      <ui.Row kind="aktionen">
        <ui.Button
          data={{ 'data-properties-blocks-collapse': '' }}
          disabled={collapseProblem !== null}
          {...(collapseProblem ? { tip: collapseProblem } : {})}
          onClick={() => setAsking({ kind: 'collapse', ids })}
        >
          {t.menu.collapse}
        </ui.Button>
        <ui.Button
          data={{ 'data-properties-blocks-remove': '' }}
          disabled={removeProblem !== null}
          {...(removeProblem ? { tip: removeProblem } : {})}
          onClick={() => setAsking(askToRemove(ids))}
        >
          {t.menu.remove}
        </ui.Button>
      </ui.Row>
      {asking ? <KitAsk key={asking.kind} asking={asking} onClose={() => setAsking(null)} /> : null}
    </div>
  );
}

/**
 * The general part of a Baustein in „Eigenschaften“ of the Baukasten (`NodeGeneral`), whose „Löschen“ asks first for
 * a Workflow on the top level, as its tab's cross does (the same question, with the refusal for the only LV).
 */
export function KitNodeGeneral({ id, name, facts }: { id: string; name?: boolean; facts?: boolean }) {
  const [asking, setAsking] = useState<KitAsking | null>(null);
  const top = useStore((s) => s.kitPath.length === 0 && workflowAtPath(s.workflow, s.kitPath).blocks.some((b) => b.id === id && b.definition === WORKFLOW_NODE_ID));
  return (
    <>
      <NodeGeneral
        id={id}
        {...(name === undefined ? {} : { name })}
        {...(facts === undefined ? {} : { facts })}
        {...(top ? { onRemove: () => setAsking({ kind: 'remove-workflow', node: id }) } : {})}
      />
      {asking ? <KitAsk asking={asking} onClose={() => setAsking(null)} /> : null}
    </>
  );
}
