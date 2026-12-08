/**
 * The Gliederung of an LV: its titles in LV order, indented by their depth, each with its OZ, its name
 * and how many positions it holds; a title opens to show its positions. A click on a title or a
 * position shows it in the table (`onPosition`, the layout's jump: a title jumps to its first
 * position). The rows come from the one authority of the table's outline (`outlineGroups`), so the
 * Gliederung never says something the table does not.
 *
 * Built of the kit's tree rows: a title's fold sign, its OZ (quiet) and name, how many positions it
 * holds at the right. Like every shared part it writes no class, no colour and no word:
 * `data-lv-outline` with `data-lv-outline-title` (`data-depth`), its toggle `data-lv-outline-toggle`
 * with `aria-expanded`, `data-lv-outline-jump`, `data-lv-outline-position`, `data-lv-outline-oz`,
 * `data-lv-outline-name`, `data-lv-outline-empty`; the words come from the layout.
 */
import { outlineGroups, titleOz, useStore } from '@lv-studio/app-state';
import { shortTextOf } from '@lv-studio/lv-model';
import { useMemo, useState } from 'react';
import { Note, TreeRow } from '../controls/kit.js';

export interface LvOutlineWords {
  /** The accessible name of the tree. */
  tree: string;
  /** How many positions a title holds (with those of its Untertitel). */
  count: (n: number) => string;
  /** The open/close sign of a title: its name. */
  open: (name: string) => string;
  close: (name: string) => string;
  /** The LV has no title and no position yet. */
  empty: string;
  /** A position without a short text. */
  noText: string;
}

export function LvOutline({ words, onPosition }: { words: LvOutlineWords; onPosition: (key: string) => void }) {
  const project = useStore((s) => s.project);
  const lvOptions = useStore((s) => s.lvOptions);
  const sourceValues = useStore((s) => s.sourceValues);
  const groups = useMemo(() => outlineGroups({ project, lvOptions, sourceValues }), [project, lvOptions, sourceValues]);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  if (groups.length === 0) return <Note data={{ 'data-lv-outline-empty': '' }}>{words.empty}</Note>;
  // A title's first position, its own or the first of a title below it.
  const firstOf = (key: string) => groups.find((g) => (g.title.key === key || g.title.key.startsWith(`${key}.`)) && g.positions.length > 0)?.positions[0]?.key;
  return (
    <ul data-lv-outline="" aria-label={words.tree}>
      {groups.map((g) => {
        const key = g.title.key;
        const isOpen = open[key] === true;
        const first = firstOf(key);
        return (
          <li key={key}>
            <TreeRow
              item={false}
              depth={g.depth}
              {...(g.positions.length > 0
                ? {
                    open: isOpen,
                    onToggle: () => setOpen((o) => ({ ...o, [key]: !isOpen })),
                    toggleLabel: isOpen ? words.close(g.title.name) : words.open(g.title.name),
                    toggleData: { 'data-lv-outline-toggle': '' },
                  }
                : {})}
              {...(first ? { onOpen: () => onPosition(first) } : {})}
              labelData={{ 'data-lv-outline-jump': '' }}
              meta={words.count(g.count)}
              data={{ 'data-lv-outline-title': key }}
            >
              <span data-lv-outline-oz="">{titleOz(key)}</span> <span data-lv-outline-name="">{g.title.name}</span>
            </TreeRow>
            {isOpen ? (
              <ul>
                {g.positions.map((p) => (
                  <li key={p.key}>
                    <TreeRow item={false} depth={g.depth + 1} onOpen={() => onPosition(p.key)} labelData={{ 'data-lv-outline-position': p.key }}>
                      <span data-lv-outline-oz="">{p.oz}</span> <span data-lv-outline-name="">{shortTextOf(p) || words.noText}</span>
                    </TreeRow>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}
