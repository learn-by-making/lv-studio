/**
 * The Projekt-Browser: every Workflow of the project as a tree, by VE („nach VE“, left in the switch) or by
 * phase („nach AVA“, right; NF6), from the pure model `projectBrowser` in app-state. A click on a Workflow opens it, a
 * click on a VE opens that VE (its Workflows become the top bar's tabs), a double-click on its name renames it in
 * place (`onRenameVe`, NF6: Enter or leaving the field takes the name, Escape keeps the old one; a refusal stands
 * under the field in the engine's words and the field stays), „+ VE“ creates a VE. Above the
 * tree stands the project's name; a click on it is the layout's (`onProject`: its settings). It lists
 * Workflows only, never their blocks. The line of a VE's LV-Erstellung (`isLvTrack`) goes to `onLvTrack` where
 * the layout gives one (15 Dec 2026: the way to the LV-Erstellung itself in „Eigenschaften“). A Workflow's phase is set in „Eigenschaften“, not here. What
 * happens is the layout's (`on…`); this part only shows the tree and asks.
 *
 * Built of the kit: the order as a segmented switch filling the row under the head, each line a tree
 * row (a phase as a heading, a VE and a Workflow by their name, the open ones current), „+ VE“ a small
 * button. Like every shared part it writes no class, no colour and no word of its own:
 * `data-project-browser` (with `data-browser-order`), the switch `data-browser-order-switch`, list
 * items `data-browser-node` (the kind) with their line `data-browser-row`, `data-browser-name`,
 * `data-browser-ve`, the field renaming a VE `data-browser-ve-name-field` (the VE's id) and its refusal
 * `data-browser-ve-refusal`, `data-browser-workflow` (`aria-current` for the open one), `data-browser-add-ve`,
 * `data-browser-empty`, the project's line `data-browser-project`; the words come from the layout.
 */
import { type BrowserNode, type BrowserOrder, projectBrowser, useStack } from '@lv-studio/app-state';
import { isLvTrack } from '@lv-studio/stapel';
import { useRef, useState } from 'react';
import { Bar, Button, Segments, TreeRow } from '../controls/kit.js';

export interface ProjectBrowserWords {
  /** The accessible name of the tree. */
  tree: string;
  /** The switch of the order and its two words. */
  order: string;
  byAva: string;
  byVe: string;
  /** The project-wide Workflows (the phase „projektweit“ has its own name; this heads them by VE). */
  wide: string;
  /** The project-wide Workflows put into a phase. */
  all: string;
  /** A VE's line: „VE 352 Bodenbelag“. */
  ve: (name: string, costGroup: string | null) => string;
  /** The open/close sign of a group: its name. */
  open: (name: string) => string;
  close: (name: string) => string;
  /** „+ VE“. */
  addVe: string;
  /** The name of the field renaming a VE: „Name der VE Bodenbelag“. */
  rename: (name: string) => string;
  /** A group without a Workflow. */
  empty: string;
}

export interface ProjectBrowserProps {
  words: ProjectBrowserWords;
  order: BrowserOrder;
  onOrder: (order: BrowserOrder) => void;
  /** Open a Workflow (its track). */
  onWorkflow: (track: string) => void;
  /** Open the LV-Erstellung of a VE (an LV track) from its line; without it, `onWorkflow`. */
  onLvTrack?: (track: string) => void;
  /** Open a VE (its trade). */
  onVe: (trade: string) => void;
  /** Create a VE; without it no „+ VE“. */
  onAddVe?: () => void;
  /** Rename a VE: the refusal in words, or null. Without it a double-click does not rename. */
  onRenameVe?: (trade: string, name: string) => string | null;
  /** The VE open now (its trade). */
  openVe?: string | null;
  /** A click on the project's name above the tree; without it the name is not shown. */
  onProject?: () => void;
  /** The project is what the layout shows the settings of now: its line is current. */
  projectSelected?: boolean;
}

export function ProjectBrowser({ words, order, onOrder, onWorkflow, onLvTrack, onVe, onAddVe, onRenameVe, openVe = null, onProject, projectSelected = false }: ProjectBrowserProps) {
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  // The VE being renamed: its id, the name typed and the last refusal.
  const [renaming, setRenaming] = useState<{ trade: string; draft: string; refusal: string | null } | null>(null);
  // Escape leaves the field: the blur that may follow takes nothing.
  const kept = useRef(false);
  if (!stack) return null;
  const take = () => {
    if (kept.current) {
      kept.current = false;
      return;
    }
    if (!renaming || !onRenameVe) return;
    const refusal = onRenameVe(renaming.trade, renaming.draft);
    setRenaming(refusal ? { ...renaming, refusal } : null);
  };
  const tree = projectBrowser(stack, order);

  const groupName = (n: BrowserNode): string =>
    n.kind === 'phase' ? n.name : n.kind === 've' ? words.ve(n.name, n.costGroup) : n.kind === 'all' ? words.all : n.kind === 'wide' ? words.wide : n.name;
  const keyOf = (n: BrowserNode, path: string): string =>
    `${path}/${n.kind === 'phase' ? n.phase : n.kind === 've' ? n.trade : n.kind === 'workflow' ? n.track : n.kind}`;

  const node = (n: BrowserNode, path: string, depth: number) => {
    const key = keyOf(n, path);
    if (n.kind === 'workflow') {
      const lv = onLvTrack && isLvTrack(stack.tracks.find((t) => t.id === n.track)) ? onLvTrack : null;
      return (
        <li key={key} data-browser-node="workflow" data-depth={depth}>
          <TreeRow
            item={false}
            depth={depth}
            current={n.track === active}
            onOpen={() => (lv ? lv(n.track) : onWorkflow(n.track))}
            labelData={{ 'data-browser-workflow': n.track }}
            data={{ 'data-browser-row': '' }}
          >
            {n.name}
          </TreeRow>
        </li>
      );
    }
    const name = groupName(n);
    const isClosed = closed[key] === true;
    const children = n.children as readonly BrowserNode[];
    const edit = n.kind === 've' && renaming?.trade === n.trade ? renaming : null;
    const ve = n.kind === 've' ? n : null;
    return (
      <li key={key} data-browser-node={n.kind} data-depth={depth}>
        <TreeRow
          item={false}
          depth={depth}
          open={!isClosed}
          onToggle={() => setClosed((c) => ({ ...c, [key]: !isClosed }))}
          toggleLabel={isClosed ? words.open(name) : words.close(name)}
          head={n.kind !== 've'}
          marked={n.kind === 've' && n.trade === openVe}
          {...(ve
            ? {
                ...(edit ? {} : { onOpen: () => onVe(ve.trade) }),
                ...(onRenameVe && !edit
                  ? {
                      onDoubleOpen: () => {
                        kept.current = false;
                        setRenaming({ trade: ve.trade, draft: ve.name, refusal: null });
                      },
                    }
                  : {}),
                labelData: { 'data-browser-ve': ve.trade },
              }
            : { labelData: { 'data-browser-name': '' } })}
          data={{ 'data-browser-row': '' }}
        >
          {edit ? (
            <input
              aria-label={words.rename(ve?.name ?? '')}
              aria-invalid={edit.refusal ? true : undefined}
              // biome-ignore lint/a11y/noAutofocus: the field opens on the planner's double-click to take the name
              autoFocus
              value={edit.draft}
              onChange={(e) => setRenaming({ ...edit, draft: e.target.value, refusal: null })}
              onBlur={take}
              onKeyDown={(e) => {
                if (e.key === 'Enter') take();
                if (e.key === 'Escape') {
                  kept.current = true;
                  setRenaming(null);
                }
              }}
              data-browser-ve-name-field={edit.trade}
            />
          ) : (
            name
          )}
        </TreeRow>
        {edit?.refusal ? (
          <p role="alert" data-browser-ve-refusal="" data-depth={depth + 1}>
            {edit.refusal}
          </p>
        ) : null}
        {isClosed ? null : children.length === 0 ? (
          <p data-browser-empty="" data-depth={depth + 1}>
            {words.empty}
          </p>
        ) : (
          <ul>{children.map((c) => node(c, key, depth + 1))}</ul>
        )}
      </li>
    );
  };

  return (
    <div data-project-browser="" data-browser-order={order}>
      <Bar>
        <Segments
          label={words.order}
          value={order}
          options={[
            ['ve', words.byVe],
            ['ava', words.byAva],
          ]}
          onChoose={onOrder}
          wide
          data={{ 'data-browser-order-switch': '' }}
        />
      </Bar>
      {onProject ? (
        <div data-browser-project="">
          <TreeRow item={false} head current={projectSelected} onOpen={onProject} labelData={{ 'data-browser-project-name': '' }} data={{ 'data-browser-row': '' }}>
            {stack.name}
          </TreeRow>
        </div>
      ) : null}
      <ul data-browser-tree="" aria-label={words.tree}>
        {tree.map((n) => node(n, '', 1))}
      </ul>
      {onAddVe ? (
        <div data-browser-foot="">
          <Button small onClick={onAddVe} data={{ 'data-browser-add-ve': '' }}>
            {words.addVe}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
