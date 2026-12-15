/**
 * How the Wandler hands out a file it saves, the way LV-Studio saves its project (`BrowserStorage` of app-state, which
 * the tool does not load): where the browser has the File System Access API, the save dialog of the system and, after
 * a first save, the same file again (`handle`); elsewhere a download (`download` of gemeinsam, as the PDF tool saves its
 * marking file). Nothing leaves the computer.
 */
import { download } from '@lv-studio/gemeinsam/converter';

/** The part of a file handle the Wandler uses. */
export interface SaveHandle {
  readonly name: string;
  createWritable(): Promise<{ write(data: Uint8Array | string): Promise<void>; close(): Promise<void> }>;
}

/** What saving did: written into a file (its handle and name), handed out as a download, cancelled, or not done. */
export type Saved =
  | { way: 'datei'; handle: SaveHandle; name: string }
  | { way: 'download'; name: string }
  | { way: 'abgebrochen' }
  | { way: 'fehler' };

/** The kind of file for the save dialog. */
export interface SaveKind {
  description: string;
  mime: string;
  ending: string;
}

type Picker = (o: unknown) => Promise<SaveHandle>;

const pickerOf = (): Picker | null => {
  const p = (window as { showSaveFilePicker?: unknown }).showSaveFilePicker;
  return typeof p === 'function' ? (p as Picker) : null;
};

const isAbort = (e: unknown) => e instanceof Error && e.name === 'AbortError';

async function writeInto(handle: SaveHandle, content: Uint8Array | string): Promise<void> {
  const w = await handle.createWritable();
  await w.write(content);
  await w.close();
}

/**
 * Save `content` as `name`. With `handle` (the file of a first save) it is written there again; when that is no
 * longer allowed, or without a handle, the system's save dialog asks where (a new handle), else a download. Never throws.
 */
export async function saveFile(name: string, content: Uint8Array | string, kind: SaveKind, handle: SaveHandle | null = null): Promise<Saved> {
  if (handle) {
    try {
      await writeInto(handle, content);
      return { way: 'datei', handle, name: handle.name };
    } catch {
      // the permission is gone (after a reload): ask again where
    }
  }
  const picker = pickerOf();
  if (picker) {
    try {
      const chosen = await picker({ suggestedName: name, types: [{ description: kind.description, accept: { [kind.mime]: [kind.ending] } }] });
      await writeInto(chosen, content);
      return { way: 'datei', handle: chosen, name: chosen.name };
    } catch (e) {
      if (isAbort(e)) return { way: 'abgebrochen' };
      // anything else (a blocked API, an opaque origin): the download
    }
  }
  try {
    download(name, content, kind.mime);
    return { way: 'download', name };
  } catch {
    return { way: 'fehler' };
  }
}
