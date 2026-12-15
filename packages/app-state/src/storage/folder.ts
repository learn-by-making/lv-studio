import { sha256 } from '@lv-studio/archive';
import { idbDelete, idbGet, idbPut, STORE_AUTOSAVE } from './idb.js';

/**
 * The project folder, the browser part.
 *
 * The folder is the Ablage: `packages/ablage` says what lies where (layout, names, plan, manifest,
 * check); this class only does what a browser can do with a folder the planner chose — keep its
 * handle **per project** (`ProjectStack.id`), write bytes at a relative path, read bytes, list.
 * Everything is bytes: nothing goes through `file.text()`, because a binary file put through a
 * string is damaged on the way. Nothing here moves or deletes a file, and a write never replaces a
 * file that is there unless the caller says `replace` (the project file and the directory files
 * of the Ablage, which `planFiling` alone plans as `ersetzen`).
 *
 * The folder is optional: without one the app keeps working, a save is a download and a loaded
 * file has no link (its version says „nicht im Ordner“).
 *
 * What the app produces goes through the same writes: `fileOutput` in
 * `project-folder.ts` places it by the Ablage (`<Gewerk>/1_Ausschreibung/LV/<Datum_Fassung>/`,
 * `…/Mengenermittlung`). Nothing is written to `eingang/`, `ausgang/`, `versendet/` or
 * `schnittstelle/`.
 */

/** Where the handle of a project's folder is kept, by project id. */
export interface HandleStore {
  get(key: string): Promise<FolderRow | null>;
  put(key: string, row: FolderRow): Promise<boolean>;
  delete(key: string): Promise<void>;
}

export interface FolderRow {
  handle: DirectoryHandle;
  name: string;
}

/**
 * The handles live in IndexedDB beside the autosave, keyed `project-folder:<id>`. Not in the store
 * of the recent projects: that one is listed as it is, and a folder row there would show up as a
 * project.
 */
export const IDB_HANDLES: HandleStore = {
  get: (key) => idbGet<FolderRow>(STORE_AUTOSAVE, key),
  put: (key, row) => idbPut(STORE_AUTOSAVE, row, key),
  delete: (key) => idbDelete(STORE_AUTOSAVE, key),
};

/** The key of a project's folder handle. */
export const folderKey = (projectId: string): string => `project-folder:${projectId}`;

/* ------------------------------------------------- the part of the File System Access API used */

export interface FileLike {
  readonly name: string;
  readonly size: number;
  readonly lastModified: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface WritableLike {
  write(data: Uint8Array | ArrayBuffer | Blob | string): Promise<void>;
  seek?(position: number): Promise<void>;
  close(): Promise<void>;
}

export interface FileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<FileLike>;
  createWritable(options?: { keepExistingData?: boolean }): Promise<WritableLike>;
}

export interface DirectoryHandle {
  readonly kind: 'directory';
  readonly name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<DirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle>;
  values(): AsyncIterable<FileHandle | DirectoryHandle>;
  /** Remove a child; never called with `recursive` here, so a folder that holds anything stays. */
  removeEntry?(name: string, options?: { recursive?: boolean }): Promise<void>;
  queryPermission?(d: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(d: { mode: 'read' | 'readwrite' }): Promise<PermissionState>;
}

/** One file in the folder: its path inside it (forward slashes), its size and modified time (ms). */
export interface FolderEntry {
  path: string;
  size: number;
  modified: number;
}

/** A file written: where, its SHA-256 (of exactly the bytes written) and its size. */
export interface FolderWritten {
  path: string;
  sha256: string;
  size: number;
  /** The file's modified time after the write (ms), as the folder reports it. */
  modified: number;
}

/** What the folder of the open project is: none, connected, or known but needing one click. */
export type FolderStatus = 'kein' | 'verbunden' | 'erneut-verbinden';

function hasDirectoryPicker(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

async function permission(handle: DirectoryHandle, ask: boolean): Promise<PermissionState> {
  try {
    if (typeof handle.queryPermission !== 'function') return 'granted';
    const now = await handle.queryPermission({ mode: 'readwrite' });
    if (now === 'granted' || !ask) return now;
    if (typeof handle.requestPermission !== 'function') return now;
    return await handle.requestPermission({ mode: 'readwrite' });
  } catch {
    return 'denied';
  }
}

/** `a/b/c.pdf` → `['a', 'b'], 'c.pdf'`; refuses an absolute path, `..` and empty parts. */
function splitPath(path: string): { dirs: string[]; file: string } | null {
  const parts = path.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..') || path.includes('\\') || /^[A-Za-z]:/.test(path)) return null;
  const file = parts.pop() as string;
  return { dirs: parts, file };
}

async function toBytes(data: Uint8Array | string): Promise<Uint8Array> {
  return typeof data === 'string' ? new TextEncoder().encode(data) : data;
}

export class ProjectFolder {
  private handle: DirectoryHandle | null = null;
  private boundTo: string | null = null;

  constructor(private keep: HandleStore = IDB_HANDLES) {}

  /** Keep the handles elsewhere (tests: in memory, IndexedDB cannot clone a fake handle). */
  keepHandlesIn(store: HandleStore): void {
    this.keep = store;
  }

  static get supported(): boolean {
    return hasDirectoryPicker();
  }

  /** Is a folder connected (for any project)? */
  get available(): boolean {
    return this.handle !== null;
  }

  /** The folder's own name, as the browser gives it (never a path). */
  get name(): string {
    return this.handle?.name ?? '';
  }

  /** The project id the connected folder belongs to. */
  get projectId(): string | null {
    return this.boundTo;
  }

  /** Is the folder of `projectId` connected? */
  connectedFor(projectId: string | null | undefined): boolean {
    return this.handle !== null && projectId !== null && projectId !== undefined && this.boundTo === projectId;
  }

  /** Ask for a directory (needs a click by the person) and connect it to `projectId`. */
  async pick(projectId: string): Promise<boolean> {
    if (!hasDirectoryPicker()) return false;
    const picker = (
      window as unknown as {
        showDirectoryPicker: (o?: unknown) => Promise<DirectoryHandle>;
      }
    ).showDirectoryPicker;
    try {
      return await this.attach(projectId, await picker({ mode: 'readwrite', id: 'lv-studio-projektordner' }));
    } catch {
      return false; // cancelled, or refused
    }
  }

  /** Connect `handle` as the folder of `projectId` and keep it for the next session. */
  async attach(projectId: string, handle: DirectoryHandle): Promise<boolean> {
    if ((await permission(handle, false)) === 'denied') return false;
    this.handle = handle;
    this.boundTo = projectId;
    // Keeping it needs IndexedDB; without it the folder is connected for this session only.
    await this.keep.put(folderKey(projectId), { handle, name: handle.name });
    return true;
  }

  /**
   * The kept folder of `projectId`, without asking: `verbunden` when the browser still allows it,
   * `erneut-verbinden` when it is known but the browser wants one click (`reconnect`), else `kein`.
   */
  async restore(projectId: string): Promise<FolderStatus> {
    if (this.connectedFor(projectId)) return 'verbunden';
    const row = await this.keep.get(folderKey(projectId));
    if (!row?.handle) return 'kein';
    const state = await permission(row.handle, false);
    if (state === 'granted') {
      this.handle = row.handle;
      this.boundTo = projectId;
      return 'verbunden';
    }
    return state === 'denied' ? 'kein' : 'erneut-verbinden';
  }

  /** The kept folder of `projectId` again, asking the browser (needs a click by the person). */
  async reconnect(projectId: string): Promise<boolean> {
    if (this.connectedFor(projectId)) return true;
    const row = await this.keep.get(folderKey(projectId));
    if (!row?.handle) return false;
    if ((await permission(row.handle, true)) !== 'granted') return false;
    this.handle = row.handle;
    this.boundTo = projectId;
    return true;
  }

  /** Let go of the connected folder for this session (another project was opened); it stays kept. */
  release(): void {
    this.handle = null;
    this.boundTo = null;
  }

  /** Let go and forget the kept folder of `projectId`. Nothing in the folder changes. */
  async forget(projectId: string): Promise<void> {
    if (this.boundTo === projectId) this.release();
    await this.keep.delete(folderKey(projectId));
  }

  /* --------------------------------------------------------------- paths */

  private async dirOf(dirs: readonly string[], create: boolean): Promise<DirectoryHandle | null> {
    let d = this.handle;
    if (!d) return null;
    for (const name of dirs) d = await d.getDirectoryHandle(name, { create });
    return d;
  }

  private async fileHandle(path: string, create: boolean): Promise<FileHandle | null> {
    const parts = splitPath(path);
    if (!parts) return null;
    try {
      const dir = await this.dirOf(parts.dirs, create);
      return dir ? await dir.getFileHandle(parts.file, { create }) : null;
    } catch {
      return null;
    }
  }

  /** Every file in the folder, at any depth, sorted by path. */
  async listFiles(): Promise<FolderEntry[]> {
    if (!this.handle) return [];
    const out: FolderEntry[] = [];
    const walk = async (dir: DirectoryHandle, prefix: string) => {
      for await (const entry of dir.values()) {
        if (entry.kind === 'directory') await walk(entry, `${prefix}${entry.name}/`);
        else {
          try {
            const f = await entry.getFile();
            out.push({ path: `${prefix}${entry.name}`, size: f.size, modified: f.lastModified });
          } catch {
            // A file that cannot be opened is left out of the listing, not guessed.
          }
        }
      }
    };
    try {
      await walk(this.handle, '');
    } catch {
      return out;
    }
    return out.sort((a, b) => a.path.localeCompare(b.path));
  }

  /** Size and modified time of one file; null when it is not there. */
  async statFile(path: string): Promise<FolderEntry | null> {
    const h = await this.fileHandle(path, false);
    if (!h) return null;
    try {
      const f = await h.getFile();
      return { path, size: f.size, modified: f.lastModified };
    } catch {
      return null;
    }
  }

  /** The bytes of one file, exactly as they are; null when it is not there or cannot be read. */
  async readFile(path: string): Promise<Uint8Array | null> {
    const h = await this.fileHandle(path, false);
    if (!h) return null;
    try {
      return new Uint8Array(await (await h.getFile()).arrayBuffer());
    } catch {
      return null;
    }
  }

  /**
   * Write bytes at `path`, creating the folders on the way. A file that is there is never replaced
   * unless `replace` is set (null then). The checksum is taken over exactly the bytes written.
   */
  async writeFile(path: string, data: Uint8Array | string, options: { replace?: boolean } = {}): Promise<FolderWritten | null> {
    if (!this.handle || !splitPath(path)) return null;
    if (!options.replace && (await this.statFile(path))) return null;
    const h = await this.fileHandle(path, true);
    if (!h) return null;
    try {
      const bytes = await toBytes(data);
      const w = await h.createWritable();
      await w.write(bytes);
      await w.close();
      const after = await h.getFile();
      return { path, sha256: await sha256(bytes), size: bytes.byteLength, modified: after.lastModified };
    } catch {
      return null;
    }
  }

  /** Append bytes to a file (the Ablage's log); creates it when missing. */
  async appendFile(path: string, data: Uint8Array | string): Promise<boolean> {
    const h = await this.fileHandle(path, true);
    if (!h) return false;
    try {
      const size = (await h.getFile()).size;
      const w = await h.createWritable({ keepExistingData: true });
      if (typeof w.seek === 'function') await w.seek(size);
      await w.write(await toBytes(data));
      await w.close();
      return true;
    } catch {
      return false;
    }
  }

  /** Copy a file's bytes to a new path; refused when the target is there or the source is not. */
  async copyFile(from: string, to: string): Promise<FolderWritten | null> {
    const bytes = await this.readFile(from);
    return bytes ? this.writeFile(to, bytes) : null;
  }

  /**
   * Remove one file. Only for the original of a moved file whose copy was read back and compared:
   * the one deletion the Ablage plans. False when it is not there or could not be removed.
   */
  async removeFile(path: string): Promise<boolean> {
    const parts = splitPath(path);
    if (!parts || !(await this.statFile(path))) return false;
    try {
      const dir = await this.dirOf(parts.dirs, false);
      if (!dir?.removeEntry) return false;
      await dir.removeEntry(parts.file);
      return !(await this.statFile(path));
    } catch {
      return false;
    }
  }

  /**
   * Remove the folder `path` when no file lies in it at any depth, its empty sub-folders first; a
   * folder that holds anything stays as it is. True when it is gone (or was not there).
   */
  async removeEmptyFolder(path: string): Promise<boolean> {
    const parts = splitPath(path);
    if (!parts || !this.handle) return false;
    let parent: DirectoryHandle | null;
    let dir: DirectoryHandle;
    try {
      parent = await this.dirOf(parts.dirs, false);
      if (!parent) return false;
      dir = await parent.getDirectoryHandle(parts.file);
    } catch {
      return true;
    }
    const emptyOut = async (d: DirectoryHandle): Promise<boolean> => {
      let empty = true;
      const entries: (FileHandle | DirectoryHandle)[] = [];
      for await (const entry of d.values()) entries.push(entry);
      for (const entry of entries) {
        if (entry.kind === 'file') empty = false;
        else if (await emptyOut(entry)) {
          if (!d.removeEntry) return false;
          await d.removeEntry(entry.name);
        } else empty = false;
      }
      return empty;
    };
    try {
      if (!(await emptyOut(dir)) || !parent.removeEntry) return false;
      await parent.removeEntry(parts.file);
      return true;
    } catch {
      return false;
    }
  }
}

/** The one folder of the app: connected to at most one project at a time. */
export const projectFolder = new ProjectFolder();
