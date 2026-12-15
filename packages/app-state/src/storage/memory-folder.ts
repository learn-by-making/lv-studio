/**
 * A folder in memory, shaped like the File System Access API gives one (`FileSystemDirectoryHandle`):
 * the shared fake for tests of the project folder (app-state) and of the Ablage page (gemeinsam).
 * Files are bytes with a modified time; the test can change, remove or add a file „outside“ the app
 * and set what the browser would answer when asked for permission.
 */
import type { DirectoryHandle, FileHandle, FileLike, FolderRow, HandleStore, WritableLike } from './folder.js';

export interface MemoryFile {
  bytes: Uint8Array;
  modified: number;
}

export interface MemoryFolder {
  /** The root handle, to connect. */
  handle: DirectoryHandle;
  /** Every file by its path inside the folder (forward slashes). */
  files: Map<string, MemoryFile>;
  /** What `queryPermission` answers; `requestPermission` answers `granted` and sets it. */
  permission: PermissionState;
  /** The clock of the folder (ms); every write takes the next tick. */
  now: number;
  /** Put a file there as somebody outside the app would (a later modified time by default). */
  put(path: string, data: Uint8Array | string, modified?: number): void;
  /** The text of a file (UTF-8), or undefined. */
  text(path: string): string | undefined;
  /** Paths whose removal the folder refuses (a file held open on a share). */
  refuseRemove: Set<string>;
  /** Paths whose written bytes arrive altered (a write that went wrong on the way). */
  alterWrites: Set<string>;
  /** Folders that exist, also empty ones (`a/b/`). */
  dirs(): string[];
}

const encode = (d: Uint8Array | string) => (typeof d === 'string' ? new TextEncoder().encode(d) : d);

async function chunkBytes(data: Uint8Array | ArrayBuffer | Blob | string): Promise<Uint8Array> {
  // No `instanceof`: under jsdom a Uint8Array may come from another realm.
  if (typeof data === 'string') return new TextEncoder().encode(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice();
  if (typeof (data as Blob).arrayBuffer === 'function') return new Uint8Array(await (data as Blob).arrayBuffer());
  return new Uint8Array(data as ArrayBuffer);
}

/** A new folder in memory named `name`, holding `files` (text or bytes). */
export function memoryFolder(name = 'Projektordner', initial: Record<string, Uint8Array | string> = {}): MemoryFolder {
  const state: MemoryFolder = {
    handle: null as unknown as DirectoryHandle,
    files: new Map(),
    permission: 'granted',
    now: Date.parse('2026-11-19T08:00:00Z'),
    put(path, data, modified) {
      state.now += 1000;
      state.files.set(path, { bytes: encode(data), modified: modified ?? state.now });
    },
    text(path) {
      const f = state.files.get(path);
      return f ? new TextDecoder().decode(f.bytes) : undefined;
    },
    refuseRemove: new Set(),
    alterWrites: new Set(),
    dirs() {
      const out = new Set<string>(madeDirs);
      for (const p of state.files.keys()) {
        const parts = p.split('/');
        for (let i = 1; i < parts.length; i += 1) out.add(`${parts.slice(0, i).join('/')}/`);
      }
      return [...out].sort();
    },
  };
  for (const [path, data] of Object.entries(initial)) state.files.set(path, { bytes: encode(data), modified: state.now });

  const fileHandle = (path: string, fileName: string): FileHandle => ({
    kind: 'file',
    name: fileName,
    getFile: async (): Promise<FileLike> => {
      const f = state.files.get(path);
      if (!f) throw new Error(`${path} fehlt`);
      const copy = f.bytes.slice();
      return { name: fileName, size: copy.byteLength, lastModified: f.modified, arrayBuffer: async () => copy.buffer as ArrayBuffer };
    },
    createWritable: async (o): Promise<WritableLike> => {
      let content: Uint8Array = o?.keepExistingData ? (state.files.get(path)?.bytes ?? new Uint8Array()) : new Uint8Array();
      let at = o?.keepExistingData ? content.byteLength : 0;
      return {
        seek: async (n) => {
          at = n;
        },
        write: async (data) => {
          const b = await chunkBytes(data);
          const next = new Uint8Array(Math.max(content.byteLength, at + b.byteLength));
          next.set(content);
          next.set(b, at);
          content = next;
          at += b.byteLength;
        },
        close: async () => {
          state.now += 1;
          if (state.alterWrites.has(path)) content = new Uint8Array([...content, 0x21]);
          state.files.set(path, { bytes: content, modified: state.now });
        },
      };
    },
  });

  const children = (prefix: string) => {
    const dirs = new Set<string>();
    const files: string[] = [];
    for (const path of state.files.keys()) {
      if (!path.startsWith(prefix)) continue;
      const rest = path.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash < 0) files.push(rest);
      else dirs.add(rest.slice(0, slash));
    }
    return { dirs, files };
  };
  /** Folders that were created but hold no file yet. */
  const madeDirs = new Set<string>();

  const dirHandle = (prefix: string, dirName: string): DirectoryHandle => ({
    kind: 'directory',
    name: dirName,
    getDirectoryHandle: async (child, o) => {
      const p = `${prefix}${child}/`;
      const exists = madeDirs.has(p) || [...state.files.keys()].some((k) => k.startsWith(p));
      if (!exists && !o?.create) throw new Error(`${p} fehlt`);
      madeDirs.add(p);
      return dirHandle(p, child);
    },
    getFileHandle: async (child, o) => {
      const p = `${prefix}${child}`;
      if (!state.files.has(p)) {
        if (!o?.create) throw new Error(`${p} fehlt`);
        state.now += 1;
        state.files.set(p, { bytes: new Uint8Array(), modified: state.now });
      }
      return fileHandle(p, child);
    },
    values: () => ({
      async *[Symbol.asyncIterator]() {
        const { dirs, files } = children(prefix);
        for (const d of madeDirs) {
          if (d.startsWith(prefix) && d !== prefix) {
            const rest = d.slice(prefix.length, -1);
            if (!rest.includes('/')) dirs.add(rest);
          }
        }
        for (const d of [...dirs].sort()) yield dirHandle(`${prefix}${d}/`, d);
        for (const f of files.sort()) yield fileHandle(`${prefix}${f}`, f);
      },
    }),
    removeEntry: async (child, o) => {
      const p = `${prefix}${child}`;
      if (state.refuseRemove.has(p) || state.refuseRemove.has(`${p}/`)) throw new Error(`${p} gesperrt`);
      if (state.files.has(p)) {
        state.files.delete(p);
        return;
      }
      const dir = `${p}/`;
      const inside = [...state.files.keys()].some((k) => k.startsWith(dir)) || [...madeDirs].some((d) => d !== dir && d.startsWith(dir));
      if (!madeDirs.has(dir) && !inside) throw new Error(`${p} fehlt`);
      if (inside && !o?.recursive) throw new Error(`${p} ist nicht leer`);
      for (const k of [...state.files.keys()]) if (k.startsWith(dir)) state.files.delete(k);
      for (const d of [...madeDirs]) if (d.startsWith(dir)) madeDirs.delete(d);
    },
    queryPermission: async () => state.permission,
    requestPermission: async () => {
      state.permission = 'granted';
      return 'granted';
    },
  });

  state.handle = dirHandle('', name);
  return state;
}

/** A handle store in memory, for tests (IndexedDB cannot clone a handle made of functions). */
export function memoryHandles(): HandleStore & { rows: Map<string, FolderRow> } {
  const rows = new Map<string, FolderRow>();
  return {
    rows,
    get: async (key) => rows.get(key) ?? null,
    put: async (key, row) => {
      rows.set(key, row);
      return true;
    },
    delete: async (key) => {
      rows.delete(key);
    },
  };
}
