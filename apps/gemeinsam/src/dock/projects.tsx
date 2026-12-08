/**
 * The window „Projekte“: the projects this browser knows (the storage's recent list, the open one
 * marked) and under them the short facts of the open project — its name, its VEs, its phases and its
 * linked folder. Only here: no other place repeats them. Opening is the store's (`openRecentProject`);
 * a fact the project does not hold is not shown.
 *
 * Built of the kit: the projects as tree rows (the open one current, when it was edited as the quiet
 * note), the facts as set fields, names right and values left. Like every shared part it writes no
 * class, no colour and no word of its own: `data-projects` with `data-projects-list`,
 * `data-project-entry` (`aria-current` for the open one), `data-project-facts` with
 * `data-project-fact` (its key); the words come from the layout.
 */
import { useProjectFolder, useStack, useStore } from '@lv-studio/app-state';
import { phasesOf } from '@lv-studio/stapel';
import { useEffect } from 'react';
import { Field, Fields, Note, Tree, TreeRow } from '../controls/kit.js';

export interface ProjectsWords {
  list: string;
  /** No project known to this browser yet. */
  none: string;
  /** When a project was last edited. */
  edited: (date: string) => string;
  facts: string;
  name: string;
  ves: string;
  phases: string;
  folder: string;
  /** No folder linked. */
  noFolder: string;
}

export function Projects({ words }: { words: ProjectsWords }) {
  const recent = useStore((s) => s.recent);
  const stack = useStack((s) => s.stack);
  const folder = useProjectFolder((f) => (f.status === 'verbunden' ? f.name : null));
  useEffect(() => {
    void useStore.getState().refreshRecent();
  }, []);
  return (
    <div data-projects="">
      <Tree label={words.list} data={{ 'data-projects-list': '' }}>
        {recent.length === 0 ? <Note data={{ 'data-projects-none': '' }}>{words.none}</Note> : null}
        {recent.map((r) => (
          <TreeRow
            key={r.id}
            current={r.name === stack?.name}
            onOpen={() => void useStore.getState().openRecentProject(r.id)}
            labelData={{ 'data-project-entry': r.id }}
            meta={<span data-project-entry-edited="">{words.edited(r.edited.slice(0, 10))}</span>}
          >
            <span data-project-entry-name="">{r.name}</span>
          </TreeRow>
        ))}
      </Tree>
      {stack ? (
        <Fields names="narrow" label={words.facts} data={{ 'data-project-facts': '' }}>
          <Field name={words.name} set data={{ 'data-project-fact': 'name' }}>
            {stack.name}
          </Field>
          <Field name={words.ves} set data={{ 'data-project-fact': 'ves' }}>
            {stack.trades.map((g) => g.name).join(', ')}
          </Field>
          <Field name={words.phases} set data={{ 'data-project-fact': 'phases' }}>
            {phasesOf(stack).map((p) => p.name).join(', ')}
          </Field>
          <Field name={words.folder} set data={{ 'data-project-fact': 'folder' }}>
            {folder ?? words.noFolder}
          </Field>
        </Fields>
      ) : null}
    </div>
  );
}
