/**
 * The files of IN or OUT in place (NF1, answer D1): a click on IN or OUT in the Fahrplan or the window
 * „Workflow“ no longer leads into the Baukasten; it lists the files of that block by name, right where it
 * was clicked. A name opens the file's preview (`openFilePreview`), „in der Ablage zeigen“ opens the page
 * of the Ablage. Nothing loaded or nothing run yet: „keine Dateien“, nothing made up. The Baukasten is
 * reached only by its own sign.
 *
 * Which files: `boundaryFilesOf` in app-state, the one answer. Like every shared part it writes no class
 * and no colour: the list `data-boundary-files` (the block's id) with `data-boundary-place` (where it
 * stands: `fahrplan`, `fenster`), a file `data-boundary-file`, `data-boundary-files-none`,
 * `data-boundary-files-ablage`, `data-boundary-files-close`; the words are the design's (`texts.results`).
 * Escape or a press outside closes it.
 */
import { boundaryFilesOf, resultContextNow, type ResultFile, useFileNamePattern, useStore } from '@lv-studio/app-state';
import { instanceLabel } from '@lv-studio/workflow';
import { type CSSProperties, useEffect, useMemo, useRef } from 'react';
import { useDesign } from '../controls/design.js';
import { openFilePreview } from './file-preview.js';
import { navigate } from './frame.js';
import type { ShownLevel } from './shown-level.js';

/** The page the button „in der Ablage zeigen“ opens. */
export const ABLAGE_PAGE = 'ablage';

/** The files of IN or OUT `id` on the shown level, made once per run, file and pattern. */
export function useBoundaryFiles(level: ShownLevel | null, id: string): ResultFile[] {
  const root = useStore((s) => s.workflow);
  const report = useStore((s) => s.runReport);
  const blockFiles = useStore((s) => s.blockFiles);
  const pattern = useFileNamePattern().pattern;
  const path = level?.path;
  return useMemo(
    () => (path ? boundaryFilesOf({ root, path, id, blockFiles, report, ctx: { ...resultContextNow(), pattern } }) : []),
    [root, path, id, blockFiles, report, pattern],
  );
}

export function BoundaryFiles({
  level,
  id,
  place,
  onClose,
  at,
}: {
  level: ShownLevel;
  id: string;
  /** Where the list stands: under a stop of the Fahrplan, or under the row of the window „Workflow“. */
  place: 'fahrplan' | 'fenster';
  onClose: () => void;
  /** In the Fahrplan: the place under the stop, in the map's pixels. */
  at?: { left: number; top: number };
}) {
  const { ui, texts } = useDesign();
  const t = texts.results;
  const files = useBoundaryFiles(level, id);
  const root = useRef<HTMLDivElement>(null);
  const block = level.view.blocks.find((b) => b.id === id);
  const label = block ? instanceLabel(block) : id;
  useEffect(() => {
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
      } else if (root.current?.contains(e.target as Node)) return;
      // The press on IN or OUT itself toggles the list there.
      else if ((e.target as Element | null)?.closest?.(`[data-stop="${id}"], [data-lv-station="${id}"]`)) return;
      onClose();
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', away);
    };
  }, [id, onClose]);
  const style: CSSProperties | undefined = at ? { left: Math.round(at.left), top: Math.round(at.top) } : undefined;
  return (
    <div ref={root} data-boundary-files={id} data-boundary-place={place} role="dialog" aria-label={t.boundaryFiles(label)} style={style}>
      {files.length === 0 ? <p data-boundary-files-none="">{t.boundaryNone}</p> : null}
      {files.length > 0 ? (
        <ul>
          {files.map((f) => (
            <li key={f.name}>
              <button type="button" data-boundary-file={f.name} title={`${f.name} · ${t.openPreview}`} onClick={() => openFilePreview(f)}>
                {f.name}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <ui.Row kind="aktionen">
        <ui.Button
          kind="link"
          data={{ 'data-boundary-files-ablage': '' }}
          onClick={() => {
            onClose();
            navigate({ kind: 'werkzeug', id: ABLAGE_PAGE });
          }}
        >
          {t.boundaryToAblage}
        </ui.Button>
        <ui.Button kind="link" data={{ 'data-boundary-files-close': '' }} onClick={onClose}>
          {t.boundaryClose}
        </ui.Button>
      </ui.Row>
    </div>
  );
}
