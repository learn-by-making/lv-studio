/**
 * The Wandler's Ablage: a folder of this computer the person linked (File System Access API, Chrome and
 * Edge), shown as its tree, with two folders of the Wandler inside it: `Quelldateien` (what goes in, a
 * file there is taken as a source from the tree) and `Umgewandelt` (what comes out, a conversion is saved
 * there). Neither is created silently on linking: `createFolders` is a deliberate action, and the first
 * save creates `Umgewandelt` when it is missing (and says so).
 *
 * Any file can become the source (13 Dec 2026): a file of the linked folder outside `Quelldateien` is moved
 * there as soon as it serves as a source (`moveToSources`), a file chosen from outside the folder is copied
 * there (`copyToSources`; a browser cannot move it). Both create `Quelldateien` when it is missing.
 *
 * Pure: the browser's directory handle comes in from outside (`link(pick)`), described by the small part
 * of the API used here, so a test hands in a fake one. Nothing here replaces a file: a save or a move under
 * a name that is taken gets the next free one („LV (2).xlsx“). Nothing is removed but the original of a
 * move, and that only once its copy was read back complete (or the browser moved it itself), and a copy of
 * this module's own that failed.
 */

/** The folder for what goes into the Wandler, inside the linked one (its name on disk, shown as it is). */
export const SOURCE_FOLDER = 'Quelldateien';
/** The folder for what the Wandler writes, inside the linked one. */
export const RESULT_FOLDER = 'Umgewandelt';
/** The Wandler's two folders, in the order they are shown and created. */
export const CONVERTER_FOLDERS: readonly string[] = [SOURCE_FOLDER, RESULT_FOLDER];

/* ------------------------------------------------- the part of the File System Access API used */

export interface FolderFileLike {
  readonly size: number;
  readonly lastModified: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

export interface FolderWritable {
  write(data: Uint8Array | string): Promise<void>;
  close(): Promise<void>;
}

export interface LinkFileHandle {
  readonly kind: 'file';
  readonly name: string;
  getFile(): Promise<FolderFileLike>;
  createWritable(): Promise<FolderWritable>;
  /** Move (and rename) the file; not in every browser, so it is asked for before it is used. */
  move?(destination: LinkDirectoryHandle, name: string): Promise<void>;
}

export interface LinkDirectoryHandle {
  readonly kind: 'directory';
  readonly name: string;
  getDirectoryHandle(name: string, options?: { create?: boolean }): Promise<LinkDirectoryHandle>;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<LinkFileHandle>;
  values(): AsyncIterable<LinkFileHandle | LinkDirectoryHandle>;
  removeEntry?(name: string): Promise<void>;
  queryPermission?(d: { mode: 'read' | 'readwrite' }): Promise<string>;
  requestPermission?(d: { mode: 'read' | 'readwrite' }): Promise<string>;
}

/* ------------------------------------------------------------------------------ the tree */

/** One entry of the linked folder: a folder with its entries, or a file. `path` is inside the linked folder, with `/`. */
export type FolderNode =
  | { kind: 'folder'; name: string; path: string; children: FolderNode[] }
  | { kind: 'file'; name: string; path: string; size: number; modified: number };

/** The linked folder as read: its own name, its entries, how many files, and how many entries were not read (beyond the limit). */
export interface FolderTree {
  name: string;
  children: FolderNode[];
  files: number;
  cut: number;
}

/** How many entries a tree reads at most: a huge folder is shown in part, and says how much is left out. */
export const TREE_LIMIT = 2000;

const byName = (a: FolderNode, b: FolderNode): number => {
  if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
  return a.name.localeCompare(b.name, 'de', { numeric: true, sensitivity: 'base' });
};

/** At the top the Wandler's two folders first (in their order), then the other folders, then the files. */
const topOrder = (a: FolderNode, b: FolderNode): number => {
  const at = (n: FolderNode) => (n.kind === 'folder' ? CONVERTER_FOLDERS.indexOf(n.name) : -1);
  const ia = at(a);
  const ib = at(b);
  if (ia >= 0 || ib >= 0) return ia < 0 ? 1 : ib < 0 ? -1 : ia - ib;
  return byName(a, b);
};

/**
 * Read the folder's tree, at any depth, folders before files, by name. A hidden entry (its name starting
 * with a dot) is left out; a file that cannot be opened is left out, not guessed; after `limit` entries
 * the rest is counted in `cut`.
 */
export async function readFolderTree(
  root: LinkDirectoryHandle,
  limit: number = TREE_LIMIT,
): Promise<FolderTree> {
  let seen = 0;
  let cut = 0;
  let files = 0;
  const walk = async (dir: LinkDirectoryHandle, prefix: string): Promise<FolderNode[]> => {
    const out: FolderNode[] = [];
    for await (const entry of dir.values()) {
      if (entry.name.startsWith('.')) continue;
      if (seen >= limit) {
        cut++;
        continue;
      }
      seen++;
      const path = `${prefix}${entry.name}`;
      if (entry.kind === 'directory') {
        out.push({
          kind: 'folder',
          name: entry.name,
          path,
          children: await walk(entry, `${path}/`),
        });
      } else {
        try {
          const f = await entry.getFile();
          out.push({
            kind: 'file',
            name: entry.name,
            path,
            size: f.size,
            modified: f.lastModified,
          });
          files++;
        } catch {
          // A file that cannot be opened is left out of the tree.
        }
      }
    }
    return out.sort(byName);
  };
  const children = (await walk(root, '')).sort(topOrder);
  return { name: root.name, children, files, cut };
}

/** Which of the Wandler's two folders the tree does not have (as a folder at its top). */
export function missingFolders(tree: FolderTree | null): string[] {
  if (!tree) return [];
  return CONVERTER_FOLDERS.filter(
    (name) => !tree.children.some((n) => n.kind === 'folder' && n.name === name),
  );
}

/** `name`, or the next free one beside `taken` („LV.xlsx“ → „LV (2).xlsx“); compared without case, as Windows does. */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  if (!used.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; ; i++) {
    const next = `${stem} (${i})${ext}`;
    if (!used.has(next.toLowerCase())) return next;
  }
}

/** `a/b/c.csv` → `['a', 'b'], 'c.csv'`; null for an empty part, `.` or `..`. */
function splitPath(path: string): { dirs: string[]; file: string } | null {
  const parts = path.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..') || path.includes('\\')) return null;
  const file = parts.pop() as string;
  return { dirs: parts, file };
}

/** Whether a path of the linked folder lies in `Quelldateien` (at any depth there): such a file is not moved. */
export function inSourceFolder(path: string): boolean {
  return path.startsWith(`${SOURCE_FOLDER}/`);
}

/** The file's name of a path inside the linked folder („Quelldateien/Raumliste.csv“ → „Raumliste.csv“). */
export function fileNameOf(path: string): string {
  return path.slice(path.lastIndexOf('/') + 1);
}

/* ------------------------------------------------------------------------- the link */

/** What linking gave: a folder linked, the dialog cancelled, or the folder not allowed (no permission). */
export type LinkOutcome = 'verknuepft' | 'abgebrochen' | 'verweigert';

/** The state of the Ablage: no folder, or a folder with its tree (null while it is read the first time). */
export interface LinkState {
  status: 'kein' | 'verknuepft';
  /** The linked folder's own name (never a path). */
  name: string;
  tree: FolderTree | null;
  /** The tree could not be read (the browser took the permission back, the folder went). */
  failed: boolean;
}

/** A save into `Umgewandelt`: where it went, and whether the folder had to be created for it. */
export interface Saved {
  path: string;
  createdFolder: boolean;
}

/**
 * A file brought into `Quelldateien`: moved there, copied there (from outside the folder), already there
 * (in `Quelldateien` before, or a file of the same name and the same bytes there), or not brought.
 * `path` is where the file is now inside the linked folder: after a failed move where it was, after a
 * failed copy null (it is in no folder of the Ablage).
 */
export type IntoSources =
  | { outcome: 'verschoben' | 'kopiert' | 'schon-da'; path: string; createdFolder: boolean }
  | { outcome: 'fehlgeschlagen'; path: string | null; createdFolder: boolean };

type Listener = () => void;

/** The Ablage of one Wandler window: at most one linked folder. */
export class LinkedFolder {
  private handle: LinkDirectoryHandle | null = null;
  private state: LinkState = { status: 'kein', name: '', tree: null, failed: false };
  private readonly listeners = new Set<Listener>();

  get(): LinkState {
    return this.state;
  }

  subscribe = (l: Listener): (() => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };

  private set(patch: Partial<LinkState>): void {
    this.state = { ...this.state, ...patch };
    for (const l of this.listeners) l();
  }

  /**
   * Link a folder: `pick` asks the person (the browser's dialog; it rejects when cancelled). Reading and
   * writing is asked for once here; a folder the browser does not allow is not linked. Nothing is created.
   */
  async link(pick: () => Promise<LinkDirectoryHandle>): Promise<LinkOutcome> {
    let handle: LinkDirectoryHandle;
    try {
      handle = await pick();
    } catch (e) {
      return (e as { name?: string } | null)?.name === 'AbortError' ? 'abgebrochen' : 'verweigert';
    }
    if (!(await allowed(handle))) return 'verweigert';
    this.handle = handle;
    this.set({ status: 'verknuepft', name: handle.name, tree: null, failed: false });
    await this.refresh();
    return 'verknuepft';
  }

  /** Read the tree again (after a change on disk, or after a save). */
  async refresh(): Promise<void> {
    const handle = this.handle;
    if (!handle) return;
    try {
      const tree = await readFolderTree(handle);
      if (this.handle === handle) this.set({ tree, failed: false });
    } catch {
      if (this.handle === handle) this.set({ failed: true });
    }
  }

  /** Let go of the folder: the Ablage shows none. Nothing in the folder changes. */
  unlink(): void {
    this.handle = null;
    this.set({ status: 'kein', name: '', tree: null, failed: false });
  }

  /** Which of the Wandler's two folders are missing in the linked folder. */
  missing(): string[] {
    return missingFolders(this.state.tree);
  }

  /** Create the Wandler's folders that are missing (the deliberate action); the names created, null when it failed. */
  async createFolders(): Promise<string[] | null> {
    const handle = this.handle;
    if (!handle) return null;
    const missing = this.missing();
    try {
      for (const name of missing) await handle.getDirectoryHandle(name, { create: true });
    } catch {
      await this.refresh();
      return null;
    }
    await this.refresh();
    return missing;
  }

  /** The bytes of one file of the folder, exactly as they are; null when it is not there or cannot be read. */
  async read(path: string): Promise<Uint8Array | null> {
    const parts = splitPath(path);
    if (!this.handle || !parts) return null;
    try {
      let dir = this.handle;
      for (const name of parts.dirs) dir = await dir.getDirectoryHandle(name);
      const file = await (await dir.getFileHandle(parts.file)).getFile();
      return new Uint8Array(await file.arrayBuffer());
    } catch {
      return null;
    }
  }

  /**
   * Save a written file into `Umgewandelt`, creating that folder when it is missing; a name that is taken
   * there gets the next free one, so no file is replaced. Null when the folder does not allow it.
   */
  async saveResult(name: string, content: Uint8Array | string): Promise<Saved | null> {
    const handle = this.handle;
    if (!handle || !splitPath(name) || name.includes('/')) return null;
    const createdFolder = !(await has(handle, RESULT_FOLDER));
    try {
      const dir = await handle.getDirectoryHandle(RESULT_FOLDER, { create: true });
      const taken: string[] = [];
      for await (const entry of dir.values()) taken.push(entry.name);
      const free = freeName(name, taken);
      const writable = await (await dir.getFileHandle(free, { create: true })).createWritable();
      await writable.write(content);
      await writable.close();
      await this.refresh();
      return { path: `${RESULT_FOLDER}/${free}`, createdFolder };
    } catch {
      await this.refresh();
      return null;
    }
  }

  /**
   * Move a file of the folder into `Quelldateien`, as it becomes the source; a file there already stays.
   * `Quelldateien` is created when it is missing; a name that is taken there gets the next free one. The
   * browser's own `move()` where it has it; otherwise (or when it refuses) a copy is written, read back
   * and compared with the original, and only then is the original removed. Whatever fails, the file is
   * where it was (a copy of its own is taken away again). The tree is read again.
   */
  async moveToSources(path: string): Promise<IntoSources> {
    const handle = this.handle;
    const parts = splitPath(path);
    const failed: IntoSources = { outcome: 'fehlgeschlagen', path, createdFolder: false };
    if (!handle || !parts) return failed;
    if (inSourceFolder(path)) return { outcome: 'schon-da', path, createdFolder: false };
    let from: LinkDirectoryHandle;
    let file: LinkFileHandle;
    let original: Uint8Array;
    try {
      from = await dirAt(handle, parts.dirs);
      file = await from.getFileHandle(parts.file);
      original = await bytesOf(file);
    } catch {
      return failed;
    }
    const createdFolder = !(await has(handle, SOURCE_FOLDER));
    const result = await (async (): Promise<IntoSources> => {
      let dir: LinkDirectoryHandle;
      try {
        dir = await handle.getDirectoryHandle(SOURCE_FOLDER, { create: true });
      } catch {
        return failed;
      }
      const moved = (name: string): IntoSources => ({
        outcome: 'verschoben',
        path: `${SOURCE_FOLDER}/${name}`,
        createdFolder,
      });
      // The browser's own move: one step, nothing to clean up.
      if (typeof file.move === 'function') {
        const free = freeName(parts.file, await namesIn(dir));
        try {
          await file.move(dir, free);
          return moved(free);
        } catch {
          // Refused: if the original is gone after all and the moved file is complete, it moved.
          const stays = await sameBytes(from, parts.file, original);
          if (!stays) return (await sameBytes(dir, free, original)) ? moved(free) : failed;
        }
      }
      // Copy, read back, compare; only then remove the original.
      const free = freeName(parts.file, await namesIn(dir));
      if (!(await writeChecked(dir, free, original))) return failed;
      const unchanged = await sameBytes(from, parts.file, original);
      try {
        if (!unchanged || typeof from.removeEntry !== 'function') throw new Error('kept');
        await from.removeEntry(parts.file);
      } catch {
        // The original stays: take the copy away again, so the file is only where it was.
        await removeQuietly(dir, free);
        return failed;
      }
      return moved(free);
    })();
    await this.refresh();
    return result;
  }

  /**
   * Copy a file chosen from outside the folder (a dialog, a drop) into `Quelldateien`: a browser cannot
   * move it. A file of the same name with the same bytes there is taken as it is (not copied twice); a
   * name taken by another file gets the next free one. The copy is read back and compared; one that is not
   * complete is taken away again. Null without a linked folder.
   */
  async copyToSources(name: string, bytes: Uint8Array): Promise<IntoSources | null> {
    const handle = this.handle;
    if (!handle) return null;
    const failed: IntoSources = { outcome: 'fehlgeschlagen', path: null, createdFolder: false };
    if (!splitPath(name) || name.includes('/')) return failed;
    const createdFolder = !(await has(handle, SOURCE_FOLDER));
    const result = await (async (): Promise<IntoSources> => {
      let dir: LinkDirectoryHandle;
      try {
        dir = await handle.getDirectoryHandle(SOURCE_FOLDER, { create: true });
      } catch {
        return failed;
      }
      const taken = await namesIn(dir);
      const same = taken.find((n) => n.toLowerCase() === name.toLowerCase());
      if (same !== undefined && (await sameBytes(dir, same, bytes)))
        return { outcome: 'schon-da', path: `${SOURCE_FOLDER}/${same}`, createdFolder };
      const free = freeName(name, taken);
      if (!(await writeChecked(dir, free, bytes))) return { ...failed, createdFolder };
      return { outcome: 'kopiert', path: `${SOURCE_FOLDER}/${free}`, createdFolder };
    })();
    await this.refresh();
    return result;
  }
}

/** The folder at `dirs` below `root` (without creating anything). */
async function dirAt(root: LinkDirectoryHandle, dirs: readonly string[]): Promise<LinkDirectoryHandle> {
  let dir = root;
  for (const name of dirs) dir = await dir.getDirectoryHandle(name);
  return dir;
}

async function bytesOf(file: LinkFileHandle): Promise<Uint8Array> {
  return new Uint8Array(await (await file.getFile()).arrayBuffer());
}

/** The names of the entries of `dir`. */
async function namesIn(dir: LinkDirectoryHandle): Promise<string[]> {
  const names: string[] = [];
  for await (const entry of dir.values()) names.push(entry.name);
  return names;
}

/** Whether `dir` holds a file `name` with exactly these bytes. */
async function sameBytes(dir: LinkDirectoryHandle, name: string, bytes: Uint8Array): Promise<boolean> {
  try {
    const there = await bytesOf(await dir.getFileHandle(name));
    if (there.length !== bytes.length) return false;
    for (let i = 0; i < there.length; i++) if (there[i] !== bytes[i]) return false;
    return true;
  } catch {
    return false;
  }
}

/** Write a new file `name` (free in `dir`) and read it back; one that is not complete is removed again. */
async function writeChecked(dir: LinkDirectoryHandle, name: string, bytes: Uint8Array): Promise<boolean> {
  try {
    const writable = await (await dir.getFileHandle(name, { create: true })).createWritable();
    await writable.write(bytes);
    await writable.close();
  } catch {
    await removeQuietly(dir, name);
    return false;
  }
  if (await sameBytes(dir, name, bytes)) return true;
  await removeQuietly(dir, name);
  return false;
}

/** Remove a file this module created itself (a copy that failed); nothing when it cannot. */
async function removeQuietly(dir: LinkDirectoryHandle, name: string): Promise<void> {
  try {
    await dir.removeEntry?.(name);
  } catch {
    // It stays: a copy more is no file lost.
  }
}

/** Whether `dir` holds a folder `name` (without creating it). */
async function has(dir: LinkDirectoryHandle, name: string): Promise<boolean> {
  try {
    await dir.getDirectoryHandle(name);
    return true;
  } catch {
    return false;
  }
}

/** Ask for reading and writing; a handle without the permission API (a test's) is allowed. */
async function allowed(handle: LinkDirectoryHandle): Promise<boolean> {
  try {
    if (typeof handle.queryPermission !== 'function') return true;
    if ((await handle.queryPermission({ mode: 'readwrite' })) === 'granted') return true;
    if (typeof handle.requestPermission !== 'function') return false;
    return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
  } catch {
    return false;
  }
}
