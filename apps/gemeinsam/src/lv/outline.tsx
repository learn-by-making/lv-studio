/**
 * The Gliederung of an LV in the window „Gliederung“ (GL.4): the same tree as the table, from the same
 * derivation (`outlineEntries` of lv-model): every Gliederungspunkt in reading order, indented by its
 * level, with its OZ, its name and how many positions it and those below it hold; the texts beside
 * Gliederungspunkte where they stand; a Gliederungspunkt that holds positions opens to show them. A click
 * goes to the row in the table (`onTitle`, `onPosition`: the layout's jump), on a text it opens the text's
 * page (`onText`, GL.5).
 *
 * The same moves as the table: a Gliederungspunkt, a position or a text is dragged onto a Gliederungspunkt
 * (before it, into it, after it) or beside a position or a text, the plan asked before the drop and a refused
 * target shown as refused with its reason; on a focused row Alt+↑/↓ moves it up or down and
 * Alt+Umschalt+←/→ a Gliederungspunkt one level higher or deeper. Every move is one undo step, said
 * through `say` (the status line).
 *
 * Built of the kit's tree rows. Like every shared part it writes no class, no colour and no word:
 * `data-lv-outline` with `data-lv-outline-title` (`data-depth`), its toggle `data-lv-outline-toggle`
 * with `aria-expanded`, `data-lv-outline-jump`, `data-lv-outline-position`, `data-lv-outline-oz`,
 * `data-lv-outline-name`, `data-lv-outline-text` (a text beside Gliederungspunkte: its id), `data-lv-outline-empty`;
 * a row that can be dragged is wrapped in `data-lv-outline-row` (`gliederungspunkt` | `position` | `text`) with
 * `data-drop` (before | after | into) and `data-drop-refused` while something is dragged over it; the
 * note `data-lv-outline-drop-note` (`ok` | `refused`, role status) says the plan or the reason. The words
 * come from the layout.
 */
import { type LvResult, titleOz, useStore } from '@lv-studio/app-state';
import type { OutlineDrag } from '@lv-studio/core';
import { firstLine } from '@lv-studio/core';
import { outlineEntries, parentTitleKey, type Position, shortTextOf } from '@lv-studio/lv-model';
import { textFieldsOf } from '@lv-studio/projekt';
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { Note, TreeRow } from '../controls/kit.js';
import {
  dropAt,
  dropNow,
  type DropZone,
  dropZone,
  endOutlineDrag,
  type OutlineMoveWords,
  outlineDragNow,
  overTarget,
  planDropNow,
  showDropNote,
  startOutlineDrag,
  stepInOutline,
  stepOfKey,
  useDropNote,
} from './outline-move.js';

export interface LvOutlineWords {
  /** The accessible name of the tree. */
  tree: string;
  /** How many positions a Gliederungspunkt holds (with those below it). */
  count: (n: number) => string;
  /** The open/close sign of a Gliederungspunkt: its name. */
  open: (name: string) => string;
  close: (name: string) => string;
  /** The LV has no Gliederungspunkt and no position yet. */
  empty: string;
  /** A position without a short text. */
  noText: string;
  /** A text beside Gliederungspunkte (no OZ): its word before the first line. */
  text: string;
  /** A text beside Gliederungspunkte that is empty: said, never a blank row. */
  emptyText: string;
  /** The tooltip of a row that can be moved: drag and keys. */
  keys: string;
  /** The steps, their keys and the signs of a drop target. */
  moves: OutlineMoveWords;
}

const NO_POSITIONS: readonly Position[] = [];

export function LvOutline({
  words,
  onPosition,
  onTitle,
  onText,
  say,
}: {
  words: LvOutlineWords;
  onPosition: (key: string) => void;
  /** A click on a text beside Gliederungspunkte: open its page (GL.5). */
  onText?: (id: string) => void;
  /** A click on a Gliederungspunkt: show its row in the table. Without it: its first position. */
  onTitle?: (key: string) => void;
  /** The status line: a move's sentence (with „Rückgängig“) or its reason. Without it: the layout's message. */
  say?: (text: string, undo?: boolean) => void;
}) {
  const { services } = useDesign();
  const titles = useStore((s) => s.project?.titles);
  const outlineTexts = useStore((s) => s.project?.outlineTexts);
  // A field in a text reads with the project's value now (NE12).
  const info = useStore((s) => s.project?.info);
  const projectName = useStore((s) => s.project?.name ?? '');
  const fields = useMemo(() => textFieldsOf(info ?? {}, projectName), [info, projectName]);
  const positions = useStore((s) => s.project?.positions ?? NO_POSITIONS);
  const entries = useMemo(() => (titles ? outlineEntries({ titles, ...(outlineTexts ? { outlineTexts } : {}) }) : []), [titles, outlineTexts]);
  const live = useMemo(() => positions.filter((p) => !p.flags.isRemoved), [positions]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [drop, setDrop] = useState<{ at: string; zone: DropZone; ok: boolean } | null>(null);
  const note = useDropNote('gliederung');
  const focusNext = useRef<string | null>(null);
  const root = useRef<HTMLUListElement>(null);

  // After a move by keys the focus stays on the moved row (its new place, a Gliederungspunkt by its new key).
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the outline changed
  useEffect(() => {
    const at = focusNext.current;
    if (!at) return;
    focusNext.current = null;
    root.current?.querySelector<HTMLElement>(`[data-lv-outline-row][data-lv-outline-at="${at.replace(/["\\]/g, '\\$&')}"] [data-kit-tree-label]`)?.focus();
  }, [entries, live]);

  if (entries.length === 0 && live.length === 0) return <Note data={{ 'data-lv-outline-empty': '' }}>{words.empty}</Note>;

  const tell = (r: LvResult) => {
    const text = r.ok ? r.text : r.grund;
    if (!text) return;
    if (say) say(text, r.ok);
    else services.reportMessage(text);
  };
  const within = (key: string, title: string) => title === key || title.startsWith(`${key}.`);
  const countOf = (key: string) => live.filter((p) => within(key, p.title)).length;
  const firstOf = (key: string) => live.find((p) => within(key, p.title))?.key;
  const holds = (key: string) => live.filter((p) => p.title === key);
  const hasChildren = (key: string) => (titles ?? []).some((t) => parentTitleKey(t.key) === key);

  /** A row that can be dragged, dropped on and moved by keys. */
  const movable = (at: string, what: OutlineDrag, target: { title: string } | { position: string } | { text: string }, children: ReactNode) => {
    const kind = 'title' in target ? 'gliederungspunkt' : 'position' in target ? 'position' : 'text';
    const here = drop?.at === at ? drop : null;
    return (
      <div
        data-lv-outline-row={kind}
        data-lv-outline-at={at}
        data-drop={here?.zone}
        data-drop-refused={here && !here.ok ? '' : undefined}
        title={words.keys}
        draggable
        onDragStart={(e) => {
          startOutlineDrag(what);
          e.dataTransfer?.setData('text/plain', at);
          if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => {
          setDrop(null);
          endOutlineDrag();
        }}
        onDragOver={(e) => {
          const zone = dropZone(e, kind);
          const ok = overTarget(e, dropAt(zone, target), 'gliederung');
          if (ok === null) return;
          if (here?.zone !== zone || here.ok !== ok) setDrop({ at, zone, ok });
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrop((d) => (d?.at === at ? null : d));
        }}
        onDrop={(e) => {
          e.preventDefault();
          setDrop(null);
          showDropNote(null);
          const zone = dropZone(e, kind);
          const target2 = dropAt(zone, target);
          const plan = planDropNow(target2);
          if (!outlineDragNow() || !plan) return;
          if (!plan.ok) {
            endOutlineDrag();
            tell(plan);
            return;
          }
          const r = dropNow(target2);
          if (r) tell(r);
        }}
        onKeyDown={(e: KeyboardEvent<HTMLDivElement>) => {
          const step = stepOfKey(e);
          if (!step) return;
          e.preventDefault();
          e.stopPropagation();
          const r = stepInOutline(what, step);
          tell(r);
          if (r.ok) focusNext.current = what.kind === 'gliederungspunkt' ? (r.keys[0] ?? at) : at;
        }}
      >
        {children}
      </div>
    );
  };

  return (
    <>
      {note ? (
        <div data-lv-outline-drop-note={note.ok ? 'ok' : 'refused'} role="status">
          {note.ok ? words.moves.drop : words.moves.refused} {note.text}
        </div>
      ) : null}
      <ul data-lv-outline="" aria-label={words.tree} ref={root}>
        {entries.map((entry) => {
          if (entry.kind === 'text') {
            // A text beside Gliederungspunkte (GL.5): moved like the rest, a click opens its page.
            const id = entry.text.id;
            const first = firstLine(entry.text.text, fields);
            return (
              <li key={`text-${id}`}>
                {movable(
                  `text-${id}`,
                  { kind: 'text', id },
                  { text: id },
                  <TreeRow item={false} depth={entry.depth} {...(onText ? { onOpen: () => onText(id) } : {})} labelData={{ 'data-lv-outline-text': id }}>
                    <span data-lv-outline-oz="">{words.text}</span> <span data-lv-outline-name="">{first || words.emptyText}</span>
                  </TreeRow>,
                )}
              </li>
            );
          }
          const key = entry.title.key;
          const own = holds(key);
          const isOpen = open[key] === true && own.length > 0;
          const first = firstOf(key);
          const jump = onTitle ? () => onTitle(key) : first ? () => onPosition(first) : undefined;
          return (
            <li key={key}>
              {movable(
                key,
                { kind: 'gliederungspunkt', title: key },
                { title: key },
                <TreeRow
                  item={false}
                  depth={entry.depth}
                  {...(own.length > 0 && !hasChildren(key)
                    ? {
                        open: isOpen,
                        onToggle: () => setOpen((o) => ({ ...o, [key]: !isOpen })),
                        toggleLabel: isOpen ? words.close(entry.title.name) : words.open(entry.title.name),
                        toggleData: { 'data-lv-outline-toggle': '' },
                      }
                    : {})}
                  {...(jump ? { onOpen: jump } : {})}
                  labelData={{ 'data-lv-outline-jump': '' }}
                  meta={words.count(countOf(key))}
                  data={{ 'data-lv-outline-title': key }}
                >
                  <span data-lv-outline-oz="">{titleOz(key)}</span> <span data-lv-outline-name="">{entry.title.name}</span>
                </TreeRow>,
              )}
              {isOpen ? (
                <ul>
                  {own.map((p) => (
                    <li key={p.key}>
                      {movable(
                        p.key,
                        { kind: 'positionen', keys: [p.key] },
                        { position: p.key },
                        <TreeRow item={false} depth={entry.depth + 1} onOpen={() => onPosition(p.key)} labelData={{ 'data-lv-outline-position': p.key }}>
                          <span data-lv-outline-oz="">{p.oz}</span> <span data-lv-outline-name="">{shortTextOf(p) || words.noText}</span>
                        </TreeRow>,
                      )}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          );
        })}
      </ul>
    </>
  );
}
