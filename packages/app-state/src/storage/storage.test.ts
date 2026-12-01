// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { serializeProject } from '@lv-studio/core';
import { emptyProject, type Project } from '@lv-studio/lv-model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserStorage } from './browser.js';
import { closeDb } from './idb.js';

/**
 * The storage adapter against a fake IndexedDB and a fake file picker.
 *
 * The point of these tests is one sentence: **work that was saved comes back.**
 * Everything else here is about the ways a browser can refuse — no picker, no
 * permission, a deleted file — and that none of them lose data silently.
 */

function sampleProject(name = 'Testprojekt'): Project {
  return {
    ...emptyProject(name),
    module: 'flaechen',
    sourceFile: 'Raumliste.xlsx',
    titles: [{ key: '01', name: 'Estricharbeiten' }],
    positions: [
      {
        key: 'flaechen:screed',
        oz: '1.01.0010',
        title: '01',
        unit: 'm²',
        source: { shortText: 'Zementestrich', longText: 'lang', quantity: 688.8 },
        unitPrice: 28.5,
        contributions: [],
        skipped: [],
        formula: 'Menge = Bodenfläche',
        overrides: {},
        unlocked: {},
        conflicts: {},
        changes: {},
        flags: {},
      },
    ],
  };
}

/** A file handle backed by a string, standing in for a real file on disk. */
function fakeHandle(name: string, initial = '') {
  const state = { name, content: initial, permission: 'granted' as PermissionState };
  const handle = {
    name,
    kind: 'file' as const,
    getFile: async () => ({ name, text: async () => state.content }),
    createWritable: async () => ({
      write: async (data: string) => {
        state.content = data;
      },
      close: async () => undefined,
    }),
    queryPermission: async () => state.permission,
    requestPermission: async () => state.permission,
  };
  return { handle: handle as unknown as FileSystemFileHandle, state };
}

/** The pickers are optional globals; this keeps the casts in one place. */
const win = window as unknown as Record<string, unknown>;
const originalSave = win.showSaveFilePicker;
const originalOpen = win.showOpenFilePicker;

/** Every test starts from an empty database, or rows leak between them. */
async function freshDatabase(): Promise<void> {
  await closeDb();
  await new Promise<void>((resolve) => {
    const request = indexedDB.deleteDatabase('growbyneed');
    request.onsuccess = () => resolve();
    request.onerror = () => resolve();
    request.onblocked = () => resolve();
  });
}

beforeEach(async () => {
  await freshDatabase();
});

afterEach(() => {
  win.showSaveFilePicker = originalSave;
  win.showOpenFilePicker = originalOpen;
  vi.restoreAllMocks();
});

describe('with the File System Access API', () => {
  it('writes back into the same file on a second save', async () => {
    const file = fakeHandle('Testprojekt.gbn');
    const picker = vi.fn().mockResolvedValue(file.handle);
    win.showSaveFilePicker = picker;

    const storage = new BrowserStorage();
    const project = sampleProject();

    await storage.saveAs(project);
    expect(picker).toHaveBeenCalledTimes(1);
    expect(file.state.content).toContain('"name": "Testprojekt"');

    // The second save must not ask again — that is the whole point of a handle.
    await storage.save({ ...project, name: 'Umbenannt' });
    expect(picker).toHaveBeenCalledTimes(1);
    expect(file.state.content).toContain('"name": "Umbenannt"');
    expect(storage.mode).toBe('file');
  });

  it('opens a file and reads the project back', async () => {
    const project = sampleProject('Bürohaus');
    const file = fakeHandle('Buerohaus.gbn', serializeProject(project));
    win.showSaveFilePicker = vi.fn();
    win.showOpenFilePicker = vi.fn().mockResolvedValue([file.handle]);

    const opened = await new BrowserStorage().open();
    expect(opened?.fileName).toBe('Buerohaus.gbn');
    expect(opened?.writable).toBe(true);
    expect(opened?.project.positions[0]?.oz).toBe('1.01.0010');
    expect(opened?.project).toEqual(project);
  });

  it('treats a cancelled picker as "nothing happened", not as an error', async () => {
    const abort = new DOMException('cancelled', 'AbortError');
    win.showSaveFilePicker = vi.fn().mockRejectedValue(abort);
    win.showOpenFilePicker = vi.fn().mockRejectedValue(abort);

    const storage = new BrowserStorage();
    await expect(storage.saveAs(sampleProject())).resolves.toBeUndefined();
    await expect(storage.open()).resolves.toBeNull();
  });

  it('asks for a destination again when the permission is gone', async () => {
    const file = fakeHandle('Alt.gbn');
    const picker = vi.fn().mockResolvedValue(file.handle);
    win.showSaveFilePicker = picker;

    const storage = new BrowserStorage();
    await storage.saveAs(sampleProject());

    // The browser forgets permissions across sessions.
    file.state.permission = 'denied';
    await storage.save(sampleProject('Neu'));
    expect(picker).toHaveBeenCalledTimes(2);
  });

  it('falls back to a download when the picker is blocked outright', async () => {
    win.showSaveFilePicker = vi.fn().mockRejectedValue(new Error('not allowed in this context'));
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();

    await new BrowserStorage().saveAs(sampleProject());
    expect(click).toHaveBeenCalled();
  });
});

describe('without the File System Access API', () => {
  beforeEach(() => {
    win.showSaveFilePicker = undefined;
    win.showOpenFilePicker = undefined;
  });

  it('reports the download mode honestly', () => {
    expect(new BrowserStorage().mode).toBe('download');
  });

  it('saves by downloading', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();

    await new BrowserStorage().save(sampleProject('Bürohaus Lindenhof'));
    expect(click).toHaveBeenCalled();
  });
});

describe('autosave and recovery', () => {
  it('restores exactly what was autosaved', async () => {
    const storage = new BrowserStorage();
    const project = sampleProject('Zwischenstand');
    await storage.autosave(project);
    expect(await storage.loadAutosave()).toEqual(project);
  });

  it('survives a corrupt autosave instead of blocking startup', async () => {
    const storage = new BrowserStorage();
    await storage.autosave(sampleProject());
    // Write nonsense over it, as a half-finished write would.
    const { idbPut, STORE_AUTOSAVE } = await import('./idb.js');
    await idbPut(STORE_AUTOSAVE, { project: '{ not json', fileName: '', ts: '' }, 'current');
    expect(await storage.loadAutosave()).toBeNull();
  });

  it('forgets the autosave when the planner discards it', async () => {
    const storage = new BrowserStorage();
    await storage.autosave(sampleProject());
    await storage.clearAutosave();
    expect(await storage.loadAutosave()).toBeNull();
  });
});

describe('the recent list', () => {
  beforeEach(() => {
    win.showSaveFilePicker = undefined;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    URL.createObjectURL = vi.fn(() => 'blob:x');
    URL.revokeObjectURL = vi.fn();
  });

  it('remembers a saved project and reopens it without any file', async () => {
    const storage = new BrowserStorage();
    await storage.save(sampleProject('Lindenhof'));

    const recent = await storage.recent();
    expect(recent).toHaveLength(1);
    expect(recent[0]).toMatchObject({ name: 'Lindenhof', modules: ['flaechen'] });

    // Download mode keeps no handle, so the stored copy is what comes back.
    const reopened = await storage.openRecent(recent[0]!.id);
    expect(reopened?.project.name).toBe('Lindenhof');
    expect(reopened?.writable).toBe(false);
  });

  it('updates the entry instead of adding one on every save', async () => {
    const storage = new BrowserStorage();
    await storage.save(sampleProject('Erst'));
    await storage.save(sampleProject('Dann'));
    const recent = await storage.recent();
    expect(recent).toHaveLength(1);
    expect(recent[0]?.name).toBe('Dann');
  });

  it('starts a new entry after reset, so a new project is its own row', async () => {
    const storage = new BrowserStorage();
    await storage.save(sampleProject('Projekt A'));
    storage.reset();
    await storage.save(sampleProject('Projekt B'));
    const names = (await storage.recent()).map((r) => r.name).sort();
    expect(names).toEqual(['Projekt A', 'Projekt B']);
  });

  it('drops an entry the planner removes', async () => {
    const storage = new BrowserStorage();
    await storage.save(sampleProject());
    const [entry] = await storage.recent();
    await storage.forgetRecent(entry!.id);
    expect(await storage.recent()).toEqual([]);
  });

  it('falls back to the stored copy when the file is gone', async () => {
    const file = fakeHandle('Weg.gbn');
    win.showSaveFilePicker = vi.fn().mockResolvedValue(file.handle);

    const storage = new BrowserStorage();
    await storage.saveAs(sampleProject('Verschoben'));

    // The file disappeared from disk since.
    (file.handle as unknown as { getFile: () => Promise<never> }).getFile = () => {
      throw new Error('NotFoundError');
    };

    const [entry] = await storage.recent();
    const reopened = await storage.openRecent(entry!.id);
    expect(reopened?.project.name).toBe('Verschoben');
    expect(reopened?.writable).toBe(false);
  });
});
