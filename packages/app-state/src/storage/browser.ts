import {
  type OpenedProject,
  parseProject,
  projectFileName,
  type RecentProject,
  type SaveMode,
  type Storage,
  serializeProject,
} from '@lv-studio/core';
import type { Project } from '@lv-studio/lv-model';
import { download } from '../download.js';
import {
  idbAvailable,
  idbDelete,
  idbGet,
  idbGetAll,
  idbPut,
  STORE_AUTOSAVE,
  STORE_RECENT,
} from './idb.js';

/**
 * The browser implementation of the storage contract.
 *
 * Three capabilities, each of which may be missing, and the app says which it
 * got rather than pretending:
 *
 *  - **File System Access API** (Chrome/Edge, secure context): Save writes
 *    back into the same file the planner opened. This is the only mode that
 *    feels like a desktop application.
 *  - **Download + file input** (Firefox, Safari, and anywhere the API is
 *    blocked): Save produces a new file in the downloads folder. Honest, but
 *    the planner has to tidy up after it.
 *  - **IndexedDB**: autosave and the recent list. Independent of the two
 *    above — without it there is no crash safety, which the UI must say.
 *
 * Nothing here throws for a missing capability. A browser that refuses
 * everything degrades to "export only", and that still beats a blank error.
 */

interface RecentRow {
  id: string;
  name: string;
  edited: string;
  modules: string[];
  fileName: string;
  /** Kept so "open recent" can go back to the real file. Chrome only. */
  handle?: FileSystemFileHandle;
  /** The project itself, so reopening works without any file at all. */
  snapshot: string;
}

const AUTOSAVE_KEY = 'current';

interface AutosaveRow {
  project: string;
  fileName: string;
  ts: string;
}

/** Feature detection, deliberately narrow: presence is not permission. */
function hasFileSystemAccess(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function'
  );
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch {
      // Secure-context restrictions; fall through.
    }
  }
  return `p-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e6).toString(36)}`;
}

const GBN_PICKER = {
  types: [
    {
      description: 'LV-Studio-Projekt',
      accept: { 'application/json': ['.gbn'] as string[] },
    },
  ],
};

export class BrowserStorage implements Storage {
  /** Set once a file has been opened or saved with a handle. */
  private handle: FileSystemFileHandle | null = null;
  /** The recent-list entry of the open project, so saving updates it. */
  private currentId: string | null = null;
  private currentFileName = '';
  private indexedDbUsable: boolean | null = null;

  get mode(): SaveMode {
    if (this.handle) return 'file';
    if (hasFileSystemAccess()) return 'file';
    return 'download';
  }

  /** What this browser actually offers — for the honest note in the UI. */
  async capabilities(): Promise<{ writeBack: boolean; autosave: boolean }> {
    if (this.indexedDbUsable === null) this.indexedDbUsable = await idbAvailable();
    return { writeBack: hasFileSystemAccess(), autosave: this.indexedDbUsable };
  }

  async open(): Promise<OpenedProject | null> {
    if (hasFileSystemAccess()) {
      const picker = (
        window as unknown as {
          showOpenFilePicker: (o: unknown) => Promise<FileSystemFileHandle[]>;
        }
      ).showOpenFilePicker;
      let handles: FileSystemFileHandle[];
      try {
        handles = await picker({ ...GBN_PICKER, multiple: false });
      } catch {
        return null; // the planner cancelled — not an error
      }
      const handle = handles[0];
      if (!handle) return null;
      const file = await handle.getFile();
      const project = parseProject(await file.text());
      this.handle = handle;
      this.currentFileName = file.name;
      await this.remember(project, file.name, handle);
      return { project, fileName: file.name, writable: true };
    }

    // Fallback: a hidden file input. No handle, so Save becomes a download.
    const file = await pickFileViaInput();
    if (!file) return null;
    const project = parseProject(await file.text());
    this.handle = null;
    this.currentFileName = file.name;
    await this.remember(project, file.name, undefined);
    return { project, fileName: file.name, writable: false };
  }

  async save(project: Project): Promise<void> {
    if (this.handle) {
      const permitted = await ensureWritable(this.handle);
      if (permitted) {
        const writable = await this.handle.createWritable();
        await writable.write(serializeProject(project));
        await writable.close();
        await this.remember(project, this.currentFileName, this.handle);
        return;
      }
      // Permission withdrawn (e.g. after a reload): ask for a destination again.
      this.handle = null;
    }
    await this.saveAs(project);
  }

  async saveAs(project: Project): Promise<void> {
    const fileName = projectFileName(project.name);

    if (hasFileSystemAccess()) {
      const picker = (
        window as unknown as {
          showSaveFilePicker: (o: unknown) => Promise<FileSystemFileHandle>;
        }
      ).showSaveFilePicker;
      try {
        const handle = await picker({ ...GBN_PICKER, suggestedName: fileName });
        const writable = await handle.createWritable();
        await writable.write(serializeProject(project));
        await writable.close();
        this.handle = handle;
        this.currentFileName = handle.name;
        await this.remember(project, handle.name, handle);
        return;
      } catch (error) {
        if (isAbort(error)) return; // cancelled
        // Anything else (blocked API, opaque origin): fall through to download.
      }
    }

    download(fileName, serializeProject(project), 'application/json;charset=utf-8');
    this.currentFileName = fileName;
    await this.remember(project, fileName, undefined);
  }

  async autosave(project: Project): Promise<void> {
    const row: AutosaveRow = {
      project: serializeProject(project),
      fileName: this.currentFileName,
      ts: new Date().toISOString(),
    };
    await idbPut(STORE_AUTOSAVE, row, AUTOSAVE_KEY);
    if (this.currentId)
      await this.remember(project, this.currentFileName, this.handle ?? undefined);
  }

  async loadAutosave(): Promise<Project | null> {
    const row = await idbGet<AutosaveRow>(STORE_AUTOSAVE, AUTOSAVE_KEY);
    if (!row) return null;
    try {
      return parseProject(row.project);
    } catch {
      // A corrupt autosave must not block startup.
      return null;
    }
  }

  async clearAutosave(): Promise<void> {
    await idbDelete(STORE_AUTOSAVE, AUTOSAVE_KEY);
  }

  async recent(): Promise<RecentProject[]> {
    const rows = await idbGetAll<RecentRow>(STORE_RECENT);
    return rows
      .map((row) => ({
        id: row.id,
        name: row.name,
        edited: row.edited,
        modules: row.modules,
      }))
      .sort((a, b) => b.edited.localeCompare(a.edited))
      .slice(0, 12);
  }

  async openRecent(id: string): Promise<OpenedProject | null> {
    const row = await idbGet<RecentRow>(STORE_RECENT, id);
    if (!row) return null;

    // Prefer the real file: it may have changed since we last saw it.
    if (row.handle) {
      const permitted = await ensureReadable(row.handle);
      if (permitted) {
        try {
          const file = await row.handle.getFile();
          const project = parseProject(await file.text());
          this.handle = row.handle;
          this.currentId = row.id;
          this.currentFileName = file.name;
          return { project, fileName: file.name, writable: true };
        } catch {
          // File moved or deleted — fall back to the stored copy.
        }
      }
    }

    const project = parseProject(row.snapshot);
    this.handle = null;
    this.currentId = row.id;
    this.currentFileName = row.fileName;
    return { project, fileName: row.fileName, writable: false };
  }

  async forgetRecent(id: string): Promise<void> {
    await idbDelete(STORE_RECENT, id);
    if (this.currentId === id) this.currentId = null;
  }

  /** Forget the open file, e.g. when the planner starts a new project. */
  reset(): void {
    this.handle = null;
    this.currentId = null;
    this.currentFileName = '';
  }

  private async remember(
    project: Project,
    fileName: string,
    handle: FileSystemFileHandle | undefined,
  ): Promise<void> {
    const id = this.currentId ?? newId();
    this.currentId = id;
    const row: RecentRow = {
      id,
      name: project.name,
      edited: new Date().toISOString(),
      modules: project.module ? [project.module] : [],
      fileName,
      snapshot: serializeProject(project),
      ...(handle ? { handle } : {}),
    };

    const stored = await idbPut(STORE_RECENT, row);
    if (!stored && handle) {
      // The handle could not be stored — some contexts refuse to clone it.
      // Keep the entry anyway, without the link to the file: losing the way
      // back to the file is an inconvenience, losing the work is not.
      const { handle: _unstorable, ...withoutHandle } = row;
      await idbPut(STORE_RECENT, withoutHandle);
    }
  }
}

function isAbort(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

interface PermissionCapableHandle extends FileSystemFileHandle {
  queryPermission?: (d: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
  requestPermission?: (d: { mode: 'read' | 'readwrite' }) => Promise<PermissionState>;
}

/**
 * A handle restored from IndexedDB has no permission until the planner grants
 * it again — browsers deliberately forget across sessions.
 */
async function ensurePermission(
  handle: FileSystemFileHandle,
  mode: 'read' | 'readwrite',
): Promise<boolean> {
  const capable = handle as PermissionCapableHandle;
  if (typeof capable.queryPermission !== 'function') return true;
  try {
    if ((await capable.queryPermission({ mode })) === 'granted') return true;
    if (typeof capable.requestPermission !== 'function') return false;
    return (await capable.requestPermission({ mode })) === 'granted';
  } catch {
    return false;
  }
}

const ensureWritable = (handle: FileSystemFileHandle) => ensurePermission(handle, 'readwrite');
const ensureReadable = (handle: FileSystemFileHandle) => ensurePermission(handle, 'read');

/** Open a file through a hidden input, for browsers without the picker API. */
function pickFileViaInput(): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.gbn,application/json';
    input.style.display = 'none';
    // `cancel` is not supported everywhere; the element is cleaned up on change.
    input.addEventListener('change', () => {
      const file = input.files?.[0] ?? null;
      input.remove();
      resolve(file);
    });
    document.body.append(input);
    input.click();
  });
}
