/**
 * What is loaded in the project: per LV the active version of each input —
 * the kind, the file's name, when it was loaded. „Grundlagen“ is project-wide; its page asked the open
 * track's sources (none: Grundlagen's graph has no source blocks) and the engine's project (Grundlagen's
 * own content), and so said „Noch nichts geladen“ with Lindenhof loaded. This reads the Stände of every
 * LV (`loadedStandsOf`) and says „nothing loaded“ only when no LV has one. Read only.
 *
 * Like every shared part it writes no class and no colour of its own: the root `data-loaded-stands`
 * (with `data-loaded-none` when nothing is loaded), one `data-loaded-lv` (the track's id) per LV with
 * `data-loaded-lv-name`, one `data-loaded-stand` (the Stand's id) per input with `data-loaded-kind`; a
 * block's file names the Baustein that holds it (two may read the same file).
 * The words are the layout's (`LoadedStandsWords`).
 */
import { loadedStandsOf, useStack, useStore } from '@lv-studio/app-state';
import type { SourceStand } from '@lv-studio/lv-model';
import { useMemo } from 'react';
import { useDesign } from './design.js';

/** The words of the loaded inputs, from the layout. */
export interface LoadedStandsWords {
  /** The heading of the page. */
  title: string;
  /** Nothing is loaded in any LV. */
  none: string;
  /** The word for a source's kind (`SourceRef.kind`). */
  kind: Record<SourceStand['source']['kind'], string>;
  /** A Stand without a file name. */
  noFileName: string;
  /** „im Baustein „…““: which Baustein holds a block's file. */
  inBlock: (block: string) => string;
  /** „geladen am …“ from an ISO time; null: the time was not recorded. */
  loaded: (iso: string | null) => string;
}

/** The active inputs of every LV of the project, read from the Stände. */
export function LoadedStands({ words }: { words: LoadedStandsWords }) {
  const { ui, classes } = useDesign();
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const project = useStore((s) => s.project);
  const lvs = useMemo(() => loadedStandsOf(stack, active, project), [stack, active, project]);
  return (
    <div data-loaded-stands="" data-loaded-none={lvs.length === 0 ? '' : undefined}>
      <ui.Subheading>{words.title}</ui.Subheading>
      {lvs.length === 0 ? <p className={classes.quiet}>{words.none}</p> : null}
      {lvs.map((lv) => (
        <section key={lv.track} data-loaded-lv={lv.track} aria-label={lv.name}>
          <p className={classes.strong} data-loaded-lv-name="">
            {lv.name}
          </p>
          <ul>
            {lv.stands.map(({ stand: s, block }) => (
              <li key={s.id} data-loaded-stand={s.id} data-loaded-kind={s.source.kind}>
                {[words.kind[s.source.kind], s.fileName ?? words.noFileName, ...(block ? [words.inBlock(block)] : []), words.loaded(s.loadedAt ?? null)].join(' · ')}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
