/**
 * The Wandler inside LV-Studio (the page `wandler`, `AnsichtWandler`): the same shared parts as
 * `wandler.html` (`./converter/`), with what only a project has — the files of the project
 * the Wandler may take as a source: the main LV's result files of the last run (`resultFilesOf` through
 * `useResultFilesOf`, `mainLvId`) and the files an older project's Wandler blocks wrote. They are only
 * read: the Wandler writes nothing into the project or the LV. A PDF target is drawn by LV-Studio's
 * pdf.js display (`PdfPreview`). While the page is shown, the frame's window „Eigenschaften“ shows the
 * conversion (`useConverterShown`, `ConverterStudioProperties`).
 *
 * The conversions live in `studioConverterDesk`, outside the page: leaving the page and opening it
 * again keeps them for this session (not in the project file).
 */
import { useStore } from '@lv-studio/app-state';
import { ConverterDesk } from '@lv-studio/drehscheibe';
import { useEffect, useMemo } from 'react';
import { useDesign } from '../controls/design-core.js';
import { PdfPreview } from '../dock/file-preview.js';
import { mainLvId } from '../dock/part-lv.js';
import { useResultFilesOf } from '../dock/result-tile.js';
import { ConverterProperties } from './converter/properties.js';
import { type FileBytes, useConverter } from './converter/session.js';
import { ConverterWorkspace } from './converter/workspace.js';

/** LV-Studio's Wandler desk, for the session. */
export const studioConverterDesk = new ConverterDesk();

/** Whether the Wandler is shown now (the frame's „Eigenschaften“ then shows the conversion). */
export function useConverterShown(): boolean {
  return useConverter(studioConverterDesk, (s) => s.shown > 0);
}

/** „Eigenschaften“ while the Wandler is shown. */
export function ConverterStudioProperties() {
  return <ConverterProperties desk={studioConverterDesk} />;
}

const bytes = (content: string | Uint8Array): Uint8Array =>
  typeof content === 'string' ? new TextEncoder().encode(content) : content;

/** The files of the project the Wandler may read: the main LV's result files, then what Wandler blocks wrote. */
function useProjectFiles(): FileBytes[] {
  const { texts } = useDesign();
  const t = texts.converter;
  const workflow = useStore((s) => s.workflow);
  const filed = useStore((s) => s.filedFiles);
  const lvFiles = useResultFilesOf(mainLvId(workflow));
  return useMemo(() => {
    const blocks = new Set(
      workflow.blocks.filter((b) => b.definition === 'wandler').map((b) => b.id),
    );
    return [
      ...lvFiles.map((f) => ({ name: f.name, bytes: f.bytes, origin: t.originLv })),
      ...Object.entries(filed)
        .filter(([id]) => blocks.has(id))
        .map(([, d]) => ({ name: d.name, bytes: bytes(d.inhalt), origin: t.originBlock })),
    ];
  }, [workflow, filed, lvFiles, t]);
}

/** The page `wandler`. */
export function ConverterToolPage() {
  const projectFiles = useProjectFiles();
  useEffect(() => {
    studioConverterDesk.showing(true);
    return () => studioConverterDesk.showing(false);
  }, []);
  return (
    <ConverterWorkspace
      desk={studioConverterDesk}
      projectFiles={projectFiles}
      pdfView={(b) => <PdfPreview bytes={b} />}
    />
  );
}
