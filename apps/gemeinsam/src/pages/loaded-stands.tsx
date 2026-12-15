/**
 * What is loaded in the project: per LV the active version of each input —
 * the kind, the file's name, when it was loaded. „Grundlagen“ is project-wide; its page asked the open
 * track's sources (none: Grundlagen's graph has no source blocks) and the engine's project (Grundlagen's
 * own content), and so said „Noch nichts geladen“ with Lindenhof loaded. This reads the Stände of every
 * LV (`loadedStandsOf`) and says „nothing loaded“ only when no LV has one. Read only.
 *
 * Built of the kit: each LV a heading row („Dateien“; with files in several VEs the VE's name, NF6), each
 * input a row (its file's name, its kind as the quiet note at the right; the whole line with the Baustein
 * that holds it and when it was loaded on pointing).
 * Like every shared part it writes no class and no colour of its own: the root `data-loaded-stands`
 * (with `data-loaded-none` when nothing is loaded), one `data-loaded-lv` (the track's id) per LV with
 * `data-loaded-lv-name`, one `data-loaded-stand` (the Stand's id) per input with `data-loaded-kind`; a
 * block's file names the Baustein that holds it in its tooltip (two may read the same file).
 * The words are the layout's (`LoadedStandsWords`).
 */
import { loadedStandsOf, useStack, useStore } from '@lv-studio/app-state';
import type { SourceStand } from '@lv-studio/lv-model';
import { useMemo } from 'react';
import { useDesign } from '../controls/design.js';
import { Tree, TreeRow } from '../controls/kit.js';

/** The words of the loaded inputs, from the layout. */
export interface LoadedStandsWords {
  /** The heading of the page. */
  title: string;
  /** The heading of the files while one VE has any (with several, each VE's name heads its own). */
  files: string;
  /** Nothing is loaded in any LV. */
  none: string;
  /** The word for a source's kind (`SourceRef.kind`). */
  kind: Record<SourceStand['source']['kind'], string>;
  /** A Stand without a file name. */
  noFileName: string;
  /** „im Baustein „…““: which Baustein holds a block's file (in the row's tooltip). */
  inBlock: (block: string) => string;
  /** „geladen am …“ from an ISO time; null: the time was not recorded. */
  loaded: (iso: string | null) => string;
}

/** The active inputs of every LV of the project, read from the Stände. */
export function LoadedStands({ words }: { words: LoadedStandsWords }) {
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const project = useStore((s) => s.project);
  const lvs = useMemo(() => loadedStandsOf(stack, active, project), [stack, active, project]);
  const { ui } = useDesign();
  return (
    <div data-loaded-stands="" data-loaded-none={lvs.length === 0 ? '' : undefined}>
      {/* Nothing loaded: the layout's sign and „…“, the words its name (KB5). */}
      {lvs.length === 0 ? <ui.Empty sign="files" label={words.none} /> : null}
      {lvs.map((lv) => (
        <section key={lv.track} data-loaded-lv={lv.track} aria-label={lv.name}>
          <Tree label={`${words.title}: ${lv.name}`}>
            <TreeRow head labelData={{ 'data-loaded-lv-name': '' }}>
              {lvs.length === 1 ? words.files : lv.name}
            </TreeRow>
            {lv.stands.map(({ stand: s, block }) => {
              const file = s.fileName ?? words.noFileName;
              const whole = [words.kind[s.source.kind], file, ...(block ? [words.inBlock(block)] : []), words.loaded(s.loadedAt ?? null)].join(' · ');
              return (
                <TreeRow key={s.id} depth={2} meta={words.kind[s.source.kind]} hint={whole} data={{ 'data-loaded-stand': s.id, 'data-loaded-kind': s.source.kind }}>
                  {file}
                </TreeRow>
              );
            })}
          </Tree>
        </section>
      ))}
    </div>
  );
}
