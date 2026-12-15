// @vitest-environment jsdom
/**
 * A renamed Vergabeeinheit takes its folder in the project folder along (NF6b): each file copied,
 * read back and compared, the original removed only after the manifest is written, the old folder
 * removed when empty, the version's link following. Without a connected folder nothing is written
 * and the move is made at the next connection. Every failure leaves the original where it is.
 */
import 'fake-indexeddb/auto';
import { sha256 } from '@lv-studio/archive';
import { readManifest, tradeFolderName } from '@lv-studio/ablage';
import type { SourceStand } from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it } from 'vitest';
import { blockFileOf } from './folder-hooks.js';
import {
  checkLinked,
  connectProjectFolderWith,
  disconnectProjectFolder,
  folderIdle,
  linkStateOf,
  manifestOf,
  useProjectFolder,
} from './project-folder.js';
import { useStack } from './stack-store.js';
import { projectFolder } from './storage/folder.js';
import { type MemoryFolder, memoryFolder, memoryHandles } from './storage/memory-folder.js';
import { useStore } from './store.js';

const enc = (t: string) => new TextEncoder().encode(t);
const file = (name: string, bytes: Uint8Array) => new File([bytes.slice().buffer as ArrayBuffer], name);
const s = () => useStore.getState();
const manifest = () => manifestOf(useStack.getState().stack);
const OLD = tradeFolderName('Bodenbelag');
const NEW = tradeFolderName('Bodenbeläge');
const OFFER = enc('<GAEB>Angebot Bodenbelag</GAEB>');
let disk: MemoryFolder;

beforeEach(() => {
  projectFolder.keepHandlesIn(memoryHandles());
  projectFolder.release();
  useProjectFolder.setState({ status: 'kein', name: null, check: null, message: null });
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  s().newProject();
  useStack.getState().newProject('leer', 'Haus am See', ['Bodenbelag', 'Maler']);
  disk = memoryFolder('Haus am See');
});

/** Connect, and file an offer of the open Workflow („Bodenbelag“): its version and path. */
async function offerFiled(): Promise<{ stand: () => SourceStand; path: string }> {
  expect(await connectProjectFolderWith(disk.handle)).toBe(true);
  const id = await s().blockFileLoad('ava-rueckimport', await blockFileOf(file('Angebot.x84', OFFER), /\.x8\d$/i));
  await folderIdle();
  const stand = () => (s().project?.stands ?? []).find((x) => x.source.kind === 'bausteindatei' && x.source.block === id) as SourceStand;
  const path = stand().file?.path as string;
  expect(path.startsWith(`${OLD}/`)).toBe(true);
  return { stand, path };
}

async function rename(name = 'Bodenbeläge'): Promise<void> {
  const trade = useStack.getState().stack?.trades.find((g) => g.name === 'Bodenbelag');
  expect(useStack.getState().tradeRename(trade?.id ?? '', name)).toBeNull();
  await folderIdle();
}

const moved = (path: string) => path.replace(`${OLD}/`, `${NEW}/`);
const hasDir = (dir: string) => disk.dirs().some((d) => d === `${dir}/`);

describe('renaming a VE with the project folder connected', () => {
  it('moves its files into the folder of the new name, the link follows, the old folder goes', async () => {
    const { stand, path } = await offerFiled();
    await rename();
    const target = moved(path);
    expect(Array.from(disk.files.get(target)?.bytes ?? [])).toEqual(Array.from(OFFER));
    expect(disk.files.has(path)).toBe(false);
    expect(hasDir(OLD)).toBe(false);
    expect(stand().file?.path).toBe(target);
    expect(manifest()?.gewerkOrdner).toEqual({ Bodenbeläge: NEW });
    expect(manifest()?.dateien.find((d) => d.pfad === path)?.entfernt?.grund).toBe(`Verschoben nach ${target}. Vergabeeinheit „Bodenbelag“ heißt jetzt „Bodenbeläge“.`);
    const onDisk = readManifest(disk.text('00_Projekt/manifest.json') ?? '');
    expect(onDisk.ok && onDisk.manifest.gewerkOrdner).toEqual({ Bodenbeläge: NEW });
    expect(linkStateOf(stand())).toBe('vorhanden');
    expect(useProjectFolder.getState().check?.report?.fehlend).toEqual([]);
    expect(s().dirty).toBe(true);
  });

  it('a name taken at the target is never replaced: the file goes to _F2 and the other stays', async () => {
    const { stand, path } = await offerFiled();
    disk.put(moved(path), 'von Hand abgelegt');
    await rename();
    expect(disk.text(moved(path))).toBe('von Hand abgelegt');
    const f2 = moved(path).replace(/\.x84$/, '_F2.x84');
    expect(Array.from(disk.files.get(f2)?.bytes ?? [])).toEqual(Array.from(OFFER));
    expect(stand().file?.path).toBe(f2);
  });

  it('a file nobody filed keeps the old folder; it is never touched', async () => {
    const { path } = await offerFiled();
    disk.put(`${OLD}/2_Vergabe/Notiz.txt`, 'eigene Notiz');
    await rename();
    expect(disk.files.has(path)).toBe(false);
    expect(disk.text(`${OLD}/2_Vergabe/Notiz.txt`)).toBe('eigene Notiz');
    expect(hasDir(OLD)).toBe(true);
  });
});

describe('a move that cannot be made never loses the file', () => {
  it('the original cannot be removed: it stays, the copy is the file, the check names it', async () => {
    const { stand, path } = await offerFiled();
    disk.refuseRemove.add(path);
    await rename();
    expect(disk.files.has(path)).toBe(true);
    expect(disk.files.has(moved(path))).toBe(true);
    expect(stand().file?.path).toBe(moved(path));
    expect(useProjectFolder.getState().message).toContain(`${path}: verschoben nach ${moved(path)}, das Original blieb liegen`);
    expect(useProjectFolder.getState().check?.report?.nochVorhanden.map((d) => d.pfad)).toEqual([path]);
  });

  it('the copy reads back different: the original stays, the record and the link too', async () => {
    const { stand, path } = await offerFiled();
    disk.alterWrites.add(moved(path));
    await rename();
    expect(Array.from(disk.files.get(path)?.bytes ?? [])).toEqual(Array.from(OFFER));
    expect(stand().file?.path).toBe(path);
    const line = manifest()?.dateien.find((d) => d.pfad === path);
    expect(line?.entfernt).toBeUndefined();
    expect(manifest()?.dateien.some((d) => d.pfad === moved(path) && !d.entfernt)).toBe(false);
    expect(useProjectFolder.getState().message).toContain(`${path}: nicht verschoben (die Kopie in ${moved(path)} weicht ab)`);
    expect(linkStateOf(stand())).toBe('vorhanden');
  });

  it('the original was changed outside: it is not moved', async () => {
    const { stand, path } = await offerFiled();
    disk.put(path, 'von Hand geändert');
    await rename();
    expect(disk.text(path)).toBe('von Hand geändert');
    expect(disk.files.has(moved(path))).toBe(false);
    expect(stand().file?.path).toBe(path);
    expect(useProjectFolder.getState().message).toContain('außerhalb von LV-Studio geändert');
  });
});

describe('renaming without a connected folder', () => {
  it('writes nothing; the next connection moves the files', async () => {
    const { stand, path } = await offerFiled();
    await disconnectProjectFolder();
    const before = new Map([...disk.files].map(([k, v]) => [k, v.bytes]));
    await rename();
    expect(new Map([...disk.files].map(([k, v]) => [k, v.bytes]))).toEqual(before);
    expect(manifest()?.gewerkOrdner).toEqual({ Bodenbelag: OLD });
    expect(await connectProjectFolderWith(disk.handle)).toBe(true);
    await folderIdle();
    expect(disk.files.has(path)).toBe(false);
    expect(disk.files.get(moved(path))?.bytes.byteLength).toBe(OFFER.byteLength);
    expect(stand().file).toEqual({ path: moved(path), sha256: await sha256(OFFER), size: OFFER.byteLength });
    await checkLinked();
    expect(linkStateOf(stand())).toBe('vorhanden');
  });
});
