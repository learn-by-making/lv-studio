/**
 * The browser part of the project folder: the handle kept per project, bytes in and
 * out, the listing — against the shared folder in memory.
 */
import { sha256 } from '@lv-studio/archive';
import { describe, expect, it } from 'vitest';
import { folderKey, ProjectFolder } from './folder.js';
import { memoryFolder, memoryHandles } from './memory-folder.js';

/** Bytes that are no UTF-8: a text round trip would change them. */
const BINARY = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0xe4, 0xf6, 0xfc, 0xff, 0x00, 0x80, 0x0a]);

function connectedFolder(projectId = 'p-1') {
  const handles = memoryHandles();
  const folder = new ProjectFolder(handles);
  const disk = memoryFolder();
  return { handles, folder, disk, ready: folder.attach(projectId, disk.handle) };
}

describe('the project folder keeps its handle per project', () => {
  it('keeps the handle under the project id, never under one key for all projects', async () => {
    const { handles, folder, disk, ready } = connectedFolder('p-1');
    expect(await ready).toBe(true);
    expect([...handles.rows.keys()]).toEqual([folderKey('p-1')]);
    expect(folder.connectedFor('p-1')).toBe(true);
    expect(folder.connectedFor('p-2')).toBe(false);

    // A new session: nothing connected; the kept folder of p-1 comes back, p-2 has none.
    const later = new ProjectFolder(handles);
    expect(await later.restore('p-2')).toBe('kein');
    expect(await later.restore('p-1')).toBe('verbunden');
    expect(later.name).toBe(disk.handle.name);
  });

  it('a kept folder the browser wants confirmed waits for one click: `erneut-verbinden`, then `reconnect`', async () => {
    const { handles, disk, ready } = connectedFolder('p-1');
    await ready;
    disk.permission = 'prompt';
    const later = new ProjectFolder(handles);
    expect(await later.restore('p-1')).toBe('erneut-verbinden');
    expect(later.available).toBe(false);
    expect(await later.reconnect('p-1')).toBe(true);
    expect(later.connectedFor('p-1')).toBe(true);
  });

  it('forgetting lets go and drops the kept handle; nothing in the folder changes', async () => {
    const { handles, folder, disk, ready } = connectedFolder('p-1');
    await ready;
    await folder.writeFile('a/b.txt', 'x');
    await folder.forget('p-1');
    expect(folder.available).toBe(false);
    expect(handles.rows.size).toBe(0);
    expect(disk.text('a/b.txt')).toBe('x');
  });
});

describe('the project folder reads and writes bytes only', () => {
  it('writes bytes at a relative path, creating the folders, and reads exactly those bytes back', async () => {
    const { folder, disk, ready } = connectedFolder();
    await ready;
    const w = await folder.writeFile('01_Grundlagen/Plaene/plan.pdf', BINARY);
    expect(w).toMatchObject({ path: '01_Grundlagen/Plaene/plan.pdf', size: BINARY.byteLength, sha256: await sha256(BINARY) });
    expect(disk.files.get('01_Grundlagen/Plaene/plan.pdf')?.bytes).toEqual(BINARY);
    expect(await folder.readFile('01_Grundlagen/Plaene/plan.pdf')).toEqual(BINARY);
    expect(await folder.readFile('gibt/es/nicht.pdf')).toBeNull();
  });

  it('never replaces a file that is there, unless told to', async () => {
    const { folder, disk, ready } = connectedFolder();
    await ready;
    disk.put('00_Projekt/fremd.txt', 'von Hand');
    expect(await folder.writeFile('00_Projekt/fremd.txt', 'neu')).toBeNull();
    expect(disk.text('00_Projekt/fremd.txt')).toBe('von Hand');
    expect(await folder.writeFile('00_Projekt/fremd.txt', 'neu', { replace: true })).not.toBeNull();
    expect(disk.text('00_Projekt/fremd.txt')).toBe('neu');
  });

  it('refuses a path that is not relative inside the folder', async () => {
    const { folder, ready } = connectedFolder();
    await ready;
    for (const bad of ['/abs.txt', '../draußen.txt', 'a/../b.txt', 'C:/x.txt', 'a\\b.txt', 'a//b.txt']) {
      expect(await folder.writeFile(bad, 'x')).toBeNull();
    }
  });

  it('lists every file at any depth with its size and modified time', async () => {
    const { folder, disk, ready } = connectedFolder();
    await ready;
    await folder.writeFile('01_Grundlagen/Raumlisten/r.csv', 'a;b\n1;2\n');
    disk.put('99_eigenes/notiz.txt', 'hallo', 1234);
    const list = await folder.listFiles();
    expect(list.map((e) => e.path)).toEqual(['01_Grundlagen/Raumlisten/r.csv', '99_eigenes/notiz.txt']);
    expect(list[1]).toEqual({ path: '99_eigenes/notiz.txt', size: 5, modified: 1234 });
  });

  it('appends without rewriting, and copies a binary file unchanged', async () => {
    const { folder, disk, ready } = connectedFolder();
    await ready;
    await folder.appendFile('00_Projekt/protokoll.jsonl', 'a\n');
    await folder.appendFile('00_Projekt/protokoll.jsonl', 'b\n');
    expect(disk.text('00_Projekt/protokoll.jsonl')).toBe('a\nb\n');
    await folder.writeFile('x/plan.pdf', BINARY);
    expect(await folder.copyFile('x/plan.pdf', 'y/plan.pdf')).not.toBeNull();
    expect(disk.files.get('y/plan.pdf')?.bytes).toEqual(BINARY);
    expect(await folder.copyFile('x/plan.pdf', 'y/plan.pdf')).toBeNull();
  });

  it('has no writes into the old folders any more: no ausgang/, versendet/, schnittstelle/, no move', () => {
    const folder = new ProjectFolder(memoryHandles()) as unknown as Record<string, unknown>;
    for (const gone of ['writeOutput', 'writeBytes', 'writeLineage', 'move', 'legacyWrites', 'legacyAvailable']) {
      expect(folder[gone]).toBeUndefined();
    }
  });

  it('does nothing without a folder', async () => {
    const folder = new ProjectFolder(memoryHandles());
    expect(await folder.writeFile('a.txt', 'x')).toBeNull();
    expect(await folder.listFiles()).toEqual([]);
    expect(await folder.readFile('a.txt')).toBeNull();
  });
});
