/**
 * „als Datei ausgeben“ of a text (NF5c): a text of the text editor as Word, plain text or Markdown
 * (`textFile` of `@lv-studio/qualitaet`, the writer the Word LV uses), with every field's value now and the
 * numbers of its outline at its depth. Named by the file name pattern in force (`{art}` „Text“), like a
 * result file. With a connected project folder it goes into the Ablage beside the LV files (`fileOutput`,
 * `<Gewerk>/1_Ausschreibung/LV/<Datum_Export>/`, nothing there replaced); without one it is a download.
 */
import { resultFileName } from '@lv-studio/ablage';
import { textFile, type TextFileFormat } from '@lv-studio/qualitaet';
import { downloadBytes } from './download.js';
import { fileOutput } from './project-folder.js';
import { resultContextNow } from './result-files.js';
import { useStore } from './store.js';
import { fieldsOfProject } from './text-notes.js';

export type { TextFileFormat } from '@lv-studio/qualitaet';

export interface TextFileRequest {
  /** The stored text (`rich-text.ts`): as the editor has it now. */
  text: string;
  /** What the text is („Vorbemerkungen“): the file's heading and `{baustein}` in its name. */
  name: string;
  /**
   * What stands for `{baustein}` in the file's name when it is not `name` (NF5i: a text in the LV is named
   * „Text 1.01.0015“, its file only by the OZ, „…_1.01.0015_Text.docx“).
   */
  fileSubject?: string;
  format: TextFileFormat;
  /** How many levels a number of its outline shows (default 1). */
  outlineDepth?: number;
}

export type TextFileResult =
  | { ok: true; text: string; fileName: string }
  | { ok: false; reason: string };

/** How the file leaves: into the project folder (null when there is none) or as a download. */
export interface TextFileWays {
  intoFolder: (fileName: string, bytes: Uint8Array) => Promise<{ path: string } | null>;
  download: (fileName: string, bytes: Uint8Array, mime: string) => void;
}

const WAYS: TextFileWays = {
  intoFolder: (fileName, bytes) => fileOutput('lv', fileName, bytes),
  download: (fileName, bytes, mime) => downloadBytes(fileName, bytes, mime),
};

/** The file's name under the pattern in force; a pattern that fails falls back to the text's name. */
export function textFileName(name: string, ext: string, date: Date = new Date()): string {
  const ctx = resultContextNow(date);
  const r = resultFileName(ctx.pattern, {
    date,
    project: ctx.projectName,
    track: ctx.track,
    block: name,
    kind: 'Text',
    ext,
  });
  if ('name' in r) return r.name;
  const f = resultFileName('{baustein}', {
    date,
    project: '',
    track: '',
    block: name,
    kind: '',
    ext,
  });
  return 'name' in f ? f.name : `Text.${ext}`;
}

/** Give a text out as a file; the result says where it went, in words for the status line. */
export async function textFileOut(
  request: TextFileRequest,
  ways: TextFileWays = WAYS,
): Promise<TextFileResult> {
  if (request.text.trim() === '')
    return { ok: false, reason: `${request.name}: der Text ist leer, keine Datei geschrieben.` };
  const project = useStore.getState().project;
  const fields = project ? fieldsOfProject(project) : undefined;
  const file = textFile(
    request.text,
    request.format,
    { ...(fields ? { fields } : {}), outlineDepth: request.outlineDepth ?? 1 },
    request.name,
  );
  const fileName = textFileName(request.fileSubject ?? request.name, file.ext);
  const placed = await ways.intoFolder(fileName, file.bytes).catch(() => null);
  if (placed)
    return { ok: true, fileName, text: `${request.name} als Datei in der Ablage: ${placed.path}` };
  ways.download(fileName, file.bytes, file.mime);
  return { ok: true, fileName, text: `${request.name} als Datei ausgegeben: ${fileName}` };
}
