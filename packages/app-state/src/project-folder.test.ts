// @vitest-environment jsdom
/**
 * The linked project folder, app-state: every loaded
 * file is copied into the folder and linked to its version, the check reports „vorhanden“, „fehlt“,
 * „geändert“ and unknown files, „geändert“ never loads by itself, going back reads from the folder,
 * a link can be forgotten, and the project is saved into `00_Projekt` with backups. All against the
 * shared folder in memory.
 */
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { sha256 } from '@lv-studio/archive';
import { readManifest } from '@lv-studio/ablage';
import type { SourceStand } from '@lv-studio/lv-model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { blockFileOf } from './folder-hooks.js';
import {
  checkLinked,
  connectProjectFolderWith,
  FOLDER_ACTION_LIMIT_MS,
  fileHeldBytes,
  folderFilesNow,
  folderIdle,
  loadFileForVersion,
  forgetLink,
  linkStateOf,
  loadChangedAsNewVersion,
  manifestOf,
  restoreProjectFolder,
  saveProjectFile,
  STUCK_MESSAGE,
  useProjectFolder,
} from './project-folder.js';
import { useInputNames } from './file-names.js';
import { useStack } from './stack-store.js';
import { projectFolder } from './storage/folder.js';
import { type MemoryFolder, memoryFolder, memoryHandles } from './storage/memory-folder.js';
import { useStore } from './store.js';

const ROOT = '../../../beispiele/';
const readBytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new NodeURL(`${ROOT}${name}`, import.meta.url))));
const ROOMS = readBytes('Raumliste_Sonnenhof.csv');
const ROOMS_1252 = readBytes('Raumliste_Sonnenhof_windows1252.csv');
const IFC = readBytes('Modell_Sonnenhof_Ausschnitt.ifc');
const enc = (t: string) => new TextEncoder().encode(t);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);
/** The model with a comment in Latin-1: not UTF-8, so its text encoded again is not the file. */
const IFC_LATIN1 = (() => {
  const head = enc('ISO-10303-21;\n/* Gr');
  const tail = IFC.slice(enc('ISO-10303-21;\n').byteLength);
  return new Uint8Array([...head, 0xf6, 0xdf, 0x65, ...enc(' */\n'), ...tail]);
})();
const IFC_V2 = enc(dec(IFC).replace("'2026-10-12T00:00:00'", "'2026-11-02T00:00:00'"));
/** Bytes compared as numbers: under jsdom two Uint8Arrays may come from different realms. */
const same = (a: Uint8Array | undefined) => Array.from(a ?? []);
const file = (name: string, bytes: Uint8Array) => new File([bytes.slice().buffer as ArrayBuffer], name);

const s = () => useStore.getState();
const stands = (): SourceStand[] => s().project?.stands ?? [];
const standOf = (kind: string) => stands().find((x) => x.source.kind === kind && x.active) as SourceStand;
const manifest = () => manifestOf(useStack.getState().stack);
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

afterEach(() => {
  vi.useRealTimers();
});

async function connect(): Promise<void> {
  expect(await connectProjectFolderWith(disk.handle)).toBe(true);
}

async function loadRooms(name: string, bytes: Uint8Array): Promise<void> {
  await s().importSourceFile(file(name, bytes));
  await folderIdle();
}

describe('without a connected folder nothing is filed', () => {
  it('a loaded room list has no link and the folder stays empty', async () => {
    await loadRooms('Raumliste.csv', ROOMS);
    expect(standOf('raumliste').file).toBeUndefined();
    expect(disk.files.size).toBe(0);
    expect(manifest()).toBeNull();
    expect(linkStateOf(standOf('raumliste'))).toBe('nicht-im-ordner');
  });
});

describe('fileInput: a loaded file is copied into the folder and linked to its version', () => {
  it('room list: into 01_Grundlagen/Raumlisten as {datum}_{name}, byte for byte, noted in the manifest and the log', async () => {
    await connect();
    await loadRooms('Raumliste Sonnenhof.csv', ROOMS_1252);
    const stand = standOf('raumliste');
    // The name carries the local day of loading (near midnight it differs from the UTC day of the ISO time).
    const at = new Date(stand.loadedAt ?? '');
    const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
    expect(stand.file).toEqual({ path: `01_Grundlagen/Raumlisten/${day}_Raumliste_Sonnenhof.csv`, sha256: await sha256(ROOMS_1252), size: ROOMS_1252.byteLength });
    expect(same(disk.files.get(stand.file?.path ?? '')?.bytes)).toEqual(same(ROOMS_1252));
    const record = manifest()?.dateien.find((d) => d.pfad === stand.file?.path);
    expect(record).toMatchObject({ art: 'grundlage', unterart: 'Raumlisten', sha256: stand.file?.sha256 });
    // The folder's own manifest says the same.
    const onDisk = readManifest(disk.text('00_Projekt/manifest.json') ?? '');
    expect(onDisk.ok && onDisk.manifest.dateien.map((d) => d.pfad)).toEqual([stand.file?.path]);
    expect(s().project?.log.some((l) => l.text === `Version 1 (Raumliste) im Projektordner abgelegt: ${stand.file?.path}`)).toBe(true);
  });

  it('IFC: the original bytes are filed, and `file.sha256` is their hash, not the Datei-ID of the text', async () => {
    await connect();
    await s().readIfc(dec(IFC_LATIN1), 'Modell.ifc', { bytes: IFC_LATIN1 });
    await folderIdle();
    const stand = standOf('ifc');
    expect(stand.file?.path).toMatch(/^01_Grundlagen\/Modelle\/\d{4}-\d{2}-\d{2}_Modell\.ifc$/);
    expect(same(disk.files.get(stand.file?.path ?? '')?.bytes)).toEqual(same(IFC_LATIN1));
    expect(stand.file?.sha256).toBe(await sha256(IFC_LATIN1));
    expect(stand.checksum).not.toBe(stand.file?.sha256);
  });

  it('a Baustein file held as text: its original bytes are filed (Angebot → <Gewerk>/2_Vergabe/Angebote)', async () => {
    await connect();
    const bytes = new Uint8Array([...enc('<GAEB>Gr'), 0xf6, 0xdf, 0x65, ...enc('</GAEB>')]);
    const held = await blockFileOf(file('Angebot Maler.x84', bytes), /\.x8\d$/i);
    expect(typeof held.inhalt).toBe('string');
    const id = await s().blockFileLoad('ava-rueckimport', held);
    await folderIdle();
    const stand = stands().find((x) => x.source.kind === 'bausteindatei' && x.source.block === id) as SourceStand;
    // The Gewerk's folder, `<Los>_<Gewerk>` (no Los given: „Los-offen“).
    expect(stand.file?.path).toMatch(/^Los-offen_Bodenbelag\/2_Vergabe\/Angebote\/\d{4}-\d{2}-\d{2}_Angebot_Maler\.x84$/);
    expect(same(disk.files.get(stand.file?.path ?? '')?.bytes)).toEqual(same(bytes));
  });

  it('door list and free list are filed too (the entries take the bytes with the step)', async () => {
    await connect();
    const doors = readBytes('Tuerliste_Sonnenhof_EG.csv');
    const { tableOfBytes, standLoadOf } = await import('./stands.js');
    const table = tableOfBytes('Tuerliste.csv', doors);
    if (!table) throw new Error('keine Tabelle');
    await s().adoptDoorList(table, 'Tuerliste.csv', undefined, await standLoadOf(doors));
    await s().loadList(file('Elementliste.csv', readBytes('Elementliste_door.csv')));
    await folderIdle();
    expect(standOf('tuerliste').file?.path).toMatch(/^01_Grundlagen\/Raumlisten\/.*_Tuerliste\.csv$/);
    expect(standOf('liste').file?.path).toMatch(/^01_Grundlagen\/Raumlisten\/.*_Elementliste\.csv$/);
  });

  it('never writes over a file that is there: an unknown file at the same name pushes the copy to _F2', async () => {
    await connect();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-19T10:00:00'));
    disk.put('01_Grundlagen/Raumlisten/2026-11-19_Raumliste.csv', 'von Hand abgelegt');
    await loadRooms('Raumliste.csv', ROOMS);
    expect(standOf('raumliste').file?.path).toBe('01_Grundlagen/Raumlisten/2026-11-19_Raumliste_F2.csv');
    expect(disk.text('01_Grundlagen/Raumlisten/2026-11-19_Raumliste.csv')).toBe('von Hand abgelegt');
  });

  it('the same content on another day and in another Gewerk lies in 01_Grundlagen once; both versions link it', async () => {
    await connect();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-19T10:00:00'));
    await loadRooms('Raumliste.csv', ROOMS);
    const first = standOf('raumliste').file?.path;
    // The other Gewerk's LV track, a day later.
    const other = useStack.getState().stack?.tracks.find((t) => t.id !== useStack.getState().activeTrack && t.phase === useStack.getState().stack?.tracks.find((x) => x.id === useStack.getState().activeTrack)?.phase);
    expect(other).toBeDefined();
    useStack.getState().openTrack(other?.id ?? '');
    vi.setSystemTime(new Date('2026-11-20T10:00:00'));
    await loadRooms('Raumliste.csv', ROOMS);
    expect(standOf('raumliste').file?.path).toBe(first);
    expect([...disk.files.keys()].filter((p) => p.startsWith('01_Grundlagen/Raumlisten/'))).toEqual([first]);
    expect(manifest()?.dateien.find((d) => d.pfad === first)?.verwendetVon.map((u) => u.spur).sort()).toHaveLength(2);
  });

  it('the project naming rule names the copy ({art}_{name})', async () => {
    await connect();
    expect(useInputNames.getState().setProject('{art}_{name}')).toBeNull();
    expect(useInputNames.getState().setProject('{unbekannt}')).toContain('unbekannt');
    await loadRooms('Raumliste.csv', ROOMS);
    expect(standOf('raumliste').file?.path).toBe('01_Grundlagen/Raumlisten/Raumliste_Raumliste.csv');
    // The field travels with the project file, without a format step.
    const text = useStack.getState().saveStack();
    expect(JSON.parse(text).inputNamePattern).toBe('{art}_{name}');
  });
});

describe('checkLinked: vorhanden, fehlt, geändert, unbekannt — reports, never changes', () => {
  it('reports each linked version and the unknown files, and hashes only what size or time make suspect', async () => {
    await connect();
    await loadRooms('Raumliste.csv', ROOMS);
    await s().readIfc(dec(IFC), 'Modell.ifc', { bytes: IFC });
    await folderIdle();
    const rooms = standOf('raumliste');
    const ifc = standOf('ifc');
    const read = vi.spyOn(projectFolder, 'readFile');
    let check = await checkLinked();
    expect(read).not.toHaveBeenCalled();
    expect(check?.stands[rooms.id]).toBe('vorhanden');
    expect(check?.stands[ifc.id]).toBe('vorhanden');

    disk.files.delete(rooms.file?.path ?? '');
    disk.put(ifc.file?.path ?? '', enc('von außen geändert'));
    disk.put('01_Grundlagen/Sonstiges/notiz.txt', 'fremd');
    const before = structuredClone(s().project);
    check = await checkLinked();
    expect(check?.stands[rooms.id]).toBe('fehlt');
    expect(check?.stands[ifc.id]).toBe('geaendert');
    expect(check?.unknown.map((e) => e.path)).toEqual(['01_Grundlagen/Sonstiges/notiz.txt']);
    expect(check?.report?.fehlend).toHaveLength(1);
    expect(check?.report?.veraendert).toHaveLength(1);
    // Nothing loaded, nothing repaired.
    expect(s().project).toEqual(before);
    expect(disk.text(ifc.file?.path ?? '')).toBe('von außen geändert');
    expect(disk.files.has(rooms.file?.path ?? '')).toBe(false);
    expect(linkStateOf(rooms)).toBe('fehlt');
    read.mockRestore();
  });

  it('a version without a link says „nicht im Ordner“', async () => {
    await loadRooms('Raumliste.csv', ROOMS);
    await connect();
    expect(useProjectFolder.getState().check?.stands[standOf('raumliste').id]).toBe('nicht-im-ordner');
  });
});

describe('a missing file comes back when it is loaded again', () => {
  it('load, delete in the folder, load the same file again: it lies there again, no new version, one log line, a notice', async () => {
    await connect();
    await loadRooms('03_Raumliste.csv', ROOMS);
    const stand = standOf('raumliste');
    const path = stand.file?.path ?? '';
    disk.files.delete(path);
    expect((await checkLinked())?.stands[stand.id]).toBe('fehlt');
    const toasts = s().toasts.length;
    await loadRooms('03_Raumliste.csv', ROOMS);
    expect(s().lastStand?.outcome).toBe('same');
    expect(stands().filter((x) => x.source.kind === 'raumliste')).toHaveLength(1);
    expect(same(disk.files.get(path)?.bytes)).toEqual(same(ROOMS));
    expect(standOf('raumliste').file).toEqual(stand.file);
    expect(linkStateOf(standOf('raumliste'))).toBe('vorhanden');
    expect(s().project?.log.filter((l) => l.text === `Version 1 (Raumliste) wieder im Projektordner abgelegt: ${path}`)).toHaveLength(1);
    expect(s().toasts.slice(toasts).some((t) => t.sub?.includes(`wieder im Projektordner abgelegt: ${path}`))).toBe(true);
    // The manifest's record notes the write: a later check reads it as the tool's own, not „geändert“.
    expect((await checkLinked())?.stands[stand.id]).toBe('vorhanden');
  });

  it('never over a file that lies there, and other bytes are a new version, not a put-back', async () => {
    await connect();
    await loadRooms('Raumliste.csv', ROOMS);
    const stand = standOf('raumliste');
    const path = stand.file?.path ?? '';
    disk.put(path, 'von außen');
    await loadRooms('Raumliste.csv', ROOMS);
    expect(disk.text(path)).toBe('von außen');
    disk.files.delete(path);
    await loadRooms('Raumliste.csv', ROOMS_1252);
    expect(stands().filter((x) => x.source.kind === 'raumliste')).toHaveLength(2);
    expect(disk.files.has(path)).toBe(false);
  });
});

describe('the check is seen to run', () => {
  it('an action that never answers holds the queue only for the limit: „erneut prüfen“ then still runs, and the message says so', async () => {
    await connect();
    await loadRooms('Raumliste.csv', ROOMS);
    const path = standOf('raumliste').file?.path ?? '';
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const list = vi.spyOn(projectFolder, 'listFiles').mockImplementationOnce(() => new Promise(() => {}));
    void checkLinked(); // never settles
    disk.files.delete(path);
    const second = checkLinked();
    await vi.advanceTimersByTimeAsync(FOLDER_ACTION_LIMIT_MS + 10);
    expect((await second)?.stands[standOf('raumliste').id]).toBe('fehlt');
    expect(useProjectFolder.getState().message).toBe(STUCK_MESSAGE);
    list.mockRestore();
  });

  it('runs again after saving and when the window gets the focus back (not more often than every few seconds)', async () => {
    await connect();
    await loadRooms('Raumliste.csv', ROOMS);
    const stand = standOf('raumliste');
    disk.files.delete(stand.file?.path ?? '');
    await saveProjectFile();
    expect(linkStateOf(stand)).toBe('fehlt');
    disk.put(stand.file?.path ?? '', ROOMS);
    const list = vi.spyOn(projectFolder, 'listFiles');
    window.dispatchEvent(new Event('focus'));
    await folderIdle();
    expect(linkStateOf(stand)).toBe('vorhanden');
    const calls = list.mock.calls.length;
    window.dispatchEvent(new Event('focus'));
    await folderIdle();
    expect(list.mock.calls.length).toBe(calls);
    list.mockRestore();
  });

  it('the page „Ablage“ lists „fehlt“ and „geändert“ first, then „unbekannt“, then the rest by path', async () => {
    await connect();
    await loadRooms('Raumliste.csv', ROOMS);
    await s().readIfc(dec(IFC), 'Modell.ifc', { bytes: IFC });
    await folderIdle();
    await saveProjectFile();
    disk.put('01_Grundlagen/Sonstiges/notiz.txt', 'fremd');
    disk.put(standOf('ifc').file?.path ?? '', 'von außen');
    disk.files.delete(standOf('raumliste').file?.path ?? '');
    await checkLinked();
    const states = folderFilesNow().map((f) => f.state);
    expect(states.slice(0, 3)).toEqual(['fehlt', 'geaendert', 'unbekannt']);
    expect(states.slice(3).every((x) => x === 'vorhanden')).toBe(true);
  });

  it('„Datei erneut laden“ from the page puts the missing copy back; „neue Version laden“ with other bytes makes a new version', async () => {
    await connect();
    await loadRooms('Raumliste.csv', ROOMS);
    const stand = standOf('raumliste');
    disk.files.delete(stand.file?.path ?? '');
    await checkLinked();
    expect((await loadFileForVersion(stand.id, 'Raumliste.csv', ROOMS)).ok).toBe(true);
    expect(linkStateOf(standOf('raumliste'))).toBe('vorhanden');
    expect(disk.files.has(stand.file?.path ?? '')).toBe(true);
    expect((await loadFileForVersion(stand.id, 'Raumliste neu.csv', ROOMS_1252)).ok).toBe(true);
    expect(stands().filter((x) => x.source.kind === 'raumliste')).toHaveLength(2);
    expect((await loadFileForVersion('gibt-es-nicht', 'x.csv', ROOMS)).ok).toBe(false);
  });
});

describe('„als neue Version laden“: a changed file goes through the normal entry', () => {
  it('appends a new version with its own copy; the changed file and the old link stay; nothing recalculates', async () => {
    await connect();
    await loadRooms('Raumliste.csv', ROOMS);
    const old = standOf('raumliste');
    const changed = enc(dec(ROOMS).replace('U.01;Flur UG;UG;32,40', 'U.01;Flur UG;UG;35,40'));
    disk.put(old.file?.path ?? '', changed);
    await checkLinked();
    expect(standOf('raumliste').id).toBe(old.id);
    const lv = structuredClone(s().project?.positions);

    const r = await loadChangedAsNewVersion(old.id);
    expect(r.ok).toBe(true);
    const now = standOf('raumliste');
    expect(now.id).not.toBe(old.id);
    expect(now.file?.path).not.toBe(old.file?.path);
    expect(same(disk.files.get(now.file?.path ?? '')?.bytes)).toEqual(same(changed));
    expect(same(disk.files.get(old.file?.path ?? '')?.bytes)).toEqual(same(changed));
    expect(stands().find((x) => x.id === old.id)?.file).toEqual(old.file);
    expect(useProjectFolder.getState().check?.stands[old.id]).toBe('geaendert');
    expect(useProjectFolder.getState().check?.stands[now.id]).toBe('vorhanden');
    expect(s().project?.positions).toEqual(lv);
  });

  it('refuses an unchanged file', async () => {
    await connect();
    await loadRooms('Raumliste.csv', ROOMS);
    const r = await loadChangedAsNewVersion(standOf('raumliste').id);
    expect(r).toMatchObject({ ok: false, grund: expect.stringContaining('unverändert') });
  });
});

describe('going back to a version of an IFC or a Baustein file reads it from the folder', () => {
  it('IFC: vorhanden → reactivated through the same entry; fehlt → refused with the path; no folder → refused', async () => {
    await connect();
    await s().readIfc(dec(IFC), 'Modell.ifc', { bytes: IFC });
    await s().readIfc(dec(IFC_V2), 'Modell.ifc', { bytes: IFC_V2 });
    await folderIdle();
    // (A Stand 1 without content comes first: the state before the first model, as the migration makes it.)
    const [first, second] = stands().filter((x) => x.source.kind === 'ifc' && x.file);
    expect(second?.active).toBe(true);

    const back = await s().activateStand({ kind: 'ifc' }, first?.id ?? '');
    expect(back.ok).toBe(true);
    expect(s().lastStand?.outcome).toBe('reactivated');
    expect(standOf('ifc').id).toBe(first?.id);

    disk.files.delete(second?.file?.path ?? '');
    const missing = await s().activateStand({ kind: 'ifc' }, second?.id ?? '');
    expect(missing).toMatchObject({ ok: false, reason: 'file-missing', grund: expect.stringContaining(second?.file?.path ?? '?') });

    projectFolder.release();
    const noFolder = await s().activateStand({ kind: 'ifc' }, second?.id ?? '');
    expect(noFolder).toMatchObject({ ok: false, reason: 'no-folder' });
  });

  it('a Baustein file: vorhanden → reactivated; changed outside → refused, never loaded', async () => {
    await connect();
    const id = await s().blockFileLoad('ava-rueckimport', await blockFileOf(file('Auftrag.x86', enc('<GAEB>A</GAEB>')), /\.x8\d$/i));
    await s().blockFileLoad('ava-rueckimport', await blockFileOf(file('Auftrag.x86', enc('<GAEB>B</GAEB>')), /\.x8\d$/i), { instanceId: id });
    await folderIdle();
    const source = { kind: 'bausteindatei', block: id } as const;
    const [first, second] = stands().filter((x) => x.source.kind === 'bausteindatei');
    expect(first?.file?.path).toMatch(/2_Vergabe\/Auftrag\//);
    const back = await s().activateStand(source, first?.id ?? '');
    expect(back.ok).toBe(true);
    expect(s().blockFiles[id]?.[0]?.inhalt).toBe('<GAEB>A</GAEB>');

    disk.put(second?.file?.path ?? '', 'von außen');
    const changed = await s().activateStand(source, second?.id ?? '');
    expect(changed).toMatchObject({ ok: false, reason: 'file-changed' });
    expect(s().blockFiles[id]?.[0]?.inhalt).toBe('<GAEB>A</GAEB>');
  });
});

describe('„Verknüpfung vergessen“', () => {
  it('removes the link, notes the removal in the manifest with date and reason, logs one line; the version stays', async () => {
    await connect();
    await loadRooms('Raumliste.csv', ROOMS);
    const stand = standOf('raumliste');
    const path = stand.file?.path ?? '';
    disk.files.delete(path);
    await checkLinked();
    const count = stands().length;
    const logBefore = s().project?.log.length ?? 0;
    const r = await forgetLink(stand.id);
    expect(r.ok).toBe(true);
    expect(stands()).toHaveLength(count);
    expect(standOf('raumliste').file).toBeUndefined();
    expect(s().project?.log).toHaveLength(logBefore + 1);
    // The log is newest first.
    expect(s().project?.log[0]?.text).toContain(`Verknüpfung mit ${path} vergessen`);
    const record = manifest()?.dateien.find((d) => d.pfad === path);
    expect(record?.entfernt?.grund).toContain('gelöscht');
    expect(useProjectFolder.getState().check?.stands[stand.id]).toBe('nicht-im-ordner');
  });
});

describe('saving the project into 00_Projekt', () => {
  it('writes projekt.lvstudio with a backup per save, keeps the replaced state, appends the log', async () => {
    await connect();
    await loadRooms('Raumliste.csv', ROOMS);
    const r1 = await saveProjectFile();
    expect(r1).toMatchObject({ where: 'ordner', path: '00_Projekt/projekt.lvstudio' });
    const first = disk.text('00_Projekt/projekt.lvstudio') ?? '';
    expect(JSON.parse(first).name).toBe('Haus am See');
    expect(r1 && 'backup' in r1 && r1.backup).toMatch(/^90_Sicherungen\//);
    expect(s().dirty).toBe(false);
    expect(disk.text('00_Projekt/protokoll.jsonl')?.length).toBeGreaterThan(0);

    useStack.getState().aendere((st) => ({ ...st, name: 'Haus am See 2' }));
    const r2 = await saveProjectFile();
    expect(r2?.where).toBe('ordner');
    expect(JSON.parse(disk.text('00_Projekt/projekt.lvstudio') ?? '').name).toBe('Haus am See 2');
    const backups = [...disk.files.keys()].filter((p) => p.startsWith('90_Sicherungen/'));
    expect(backups.length).toBeGreaterThanOrEqual(2);
    expect(backups.some((p) => disk.text(p) === first)).toBe(true);
  });

  it('without a folder it is a download, as before', async () => {
    const created = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    const r = await saveProjectFile();
    expect(r).toEqual({ where: 'download', name: 'Haus am See.lvstudio' });
    expect(created).toHaveBeenCalledTimes(1);
    expect(disk.files.size).toBe(0);
  });
});

describe('what goes out lies in the folder of the Gewerk', () => {
  const LV_DIR = /^Los-offen_(Bodenbelag|Maler)\/1_Ausschreibung\/LV\/\d{4}-\d{2}-\d{2}_Export$/;
  const MENGEN_DIR = /^Los-offen_(Bodenbelag|Maler)\/1_Ausschreibung\/Mengenermittlung$/;
  const noDownload = () => {
    const created = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: created, revokeObjectURL: vi.fn() });
    return created;
  };
  const lineage = (path: string) => JSON.parse(disk.text(path) ?? '{}') as { outputs: { fileName: string; folder: string | null }[] };

  it('an LV export goes to <Gewerk>/1_Ausschreibung/LV/<Datum_Fassung>/ with herkunft.json beside it, noted in the manifest; no download, no old folder', async () => {
    await connect();
    const created = noDownload();
    const where = await s().exportWrite({ fileName: 'LV.x83', content: '<GAEB/>', mime: 'application/xml', kind: 'x83', what: 'X83' });
    expect(created).not.toHaveBeenCalled();
    const record = s().project?.outputs[0];
    expect(record?.folder).toMatch(LV_DIR);
    expect(record?.fileName).toBe('LV.x83');
    expect(where).toBe(`${record?.folder}/LV.x83`);
    expect(disk.text(`${record?.folder}/LV.x83`)).toBe('<GAEB/>');
    expect(lineage(`${record?.folder}/herkunft.json`).outputs[0]).toMatchObject({ fileName: 'LV.x83', folder: record?.folder });
    const paths = manifest()?.dateien.map((d) => d.pfad) ?? [];
    expect(paths).toContain(`${record?.folder}/LV.x83`);
    expect(paths).toContain(`${record?.folder}/herkunft.json`);
    expect([...disk.files.keys()].some((p) => /^(eingang|ausgang|versendet|schnittstelle)\//.test(p) || p === 'herkunft.json')).toBe(false);
    expect(s().project?.log.at(-1)?.text).toContain(`${record?.folder}/LV.x83`);
  });

  it('a binary file (PDF) is written byte for byte', async () => {
    await connect();
    noDownload();
    const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0xe4, 0xff, 0x00, 0x80]);
    await s().exportWrite({ fileName: 'LV.pdf', content: pdf, mime: 'application/pdf', kind: 'pdf', what: 'PDF' });
    const record = s().project?.outputs[0];
    expect(same(disk.files.get(`${record?.folder}/LV.pdf`)?.bytes)).toEqual(same(pdf));
    expect(record?.checksum).toBe(await sha256(pdf));
  });

  it('a second file of the same name gets _F2 (nothing is replaced); herkunft.json, the tool’s own, is written again', async () => {
    await connect();
    noDownload();
    await s().exportWrite({ fileName: 'LV.x83', content: '<GAEB>1</GAEB>', mime: 'application/xml', kind: 'x83', what: 'X83' });
    await s().exportWrite({ fileName: 'LV.x83', content: '<GAEB>2</GAEB>', mime: 'application/xml', kind: 'x83', what: 'X83' });
    const [second, first] = s().project?.outputs ?? [];
    expect(first?.folder).toBe(second?.folder);
    expect(disk.text(`${first?.folder}/LV.x83`)).toBe('<GAEB>1</GAEB>');
    expect(second?.fileName).toBe('LV_F2.x83');
    expect(disk.text(`${second?.folder}/LV_F2.x83`)).toBe('<GAEB>2</GAEB>');
    expect(lineage(`${first?.folder}/herkunft.json`).outputs).toHaveLength(2);
    expect(disk.files.has(`${first?.folder}/herkunft_F2.json`)).toBe(false);
    // The tool's own writes read „vorhanden“, never „geändert“.
    const check = await checkLinked();
    expect(check?.report?.veraendert ?? []).toEqual([]);
  });

  it('a file lying at the place that the tool did not write is never overwritten: neither an LV file nor herkunft.json', async () => {
    await connect();
    noDownload();
    await s().exportWrite({ fileName: 'LV.x83', content: '<GAEB>1</GAEB>', mime: 'application/xml', kind: 'x83', what: 'X83' });
    const dir = s().project?.outputs[0]?.folder as string;
    disk.put(`${dir}/herkunft.json`, 'von Hand geändert');
    disk.put(`${dir}/LV-2.x83`, 'fremd');
    await s().exportWrite({ fileName: 'LV-2.x83', content: '<GAEB>2</GAEB>', mime: 'application/xml', kind: 'x83', what: 'X83' });
    expect(disk.text(`${dir}/herkunft.json`)).toBe('von Hand geändert');
    expect(disk.text(`${dir}/LV-2.x83`)).toBe('fremd');
    expect(disk.text(`${dir}/LV-2_F2.x83`)).toBe('<GAEB>2</GAEB>');
    expect(lineage(`${dir}/herkunft_F2.json`).outputs).toHaveLength(2);
  });

  it('a rule set export and the Messliste go to <Gewerk>/1_Ausschreibung/Mengenermittlung, herkunft.json beside them', async () => {
    await connect();
    const created = noDownload();
    await s().exportRuleSet('Büro');
    const rules = s().project?.outputs[0];
    expect(rules?.folder).toMatch(MENGEN_DIR);
    expect(rules?.fileName).toMatch(/_Regelsatz_Buero\.json$/);
    expect(JSON.parse(disk.text(`${rules?.folder}/${rules?.fileName}`) ?? '{}')).toBeTruthy();
    await s().exportTemplatePart('tabelle');
    const template = s().project?.outputs[0];
    expect(template).toMatchObject({ folder: rules?.folder, tool: 'Messliste' });
    expect(disk.files.has(`${template?.folder}/${template?.fileName}`)).toBe(true);
    expect(lineage(`${rules?.folder}/herkunft.json`).outputs).toHaveLength(2);
    expect(created).not.toHaveBeenCalled();
  });

  it('without a connected folder everything downloads as before, and the record names no folder', async () => {
    const created = noDownload();
    const where = await s().exportWrite({ fileName: 'LV.x83', content: '<GAEB/>', mime: 'application/xml', kind: 'x83', what: 'X83' });
    await s().exportRuleSet('Büro');
    await s().exportTemplatePart('json');
    expect(where).toBe('Download LV.x83');
    expect(created).toHaveBeenCalledTimes(3);
    expect(s().project?.outputs.map((o) => o.folder)).toEqual([null, null, null]);
    expect(disk.files.size).toBe(0);
  });

  it('„als versendet vermerken“ moves nothing: the file stays, the record says it was sent, herkunft.json is written again', async () => {
    await connect();
    noDownload();
    await s().exportWrite({ fileName: 'LV.x83', content: '<GAEB/>', mime: 'application/xml', kind: 'x83', what: 'X83' });
    const record = s().project?.outputs[0];
    const before = [...disk.files.keys()].sort();
    await s().markOutputSent(record?.id ?? '', 'Muster GmbH');
    expect([...disk.files.keys()].sort()).toEqual(before);
    expect(s().project?.outputs[0]).toMatchObject({ purpose: 'versendet', recipient: 'Muster GmbH', folder: record?.folder });
    const lin = JSON.parse(disk.text(`${record?.folder}/herkunft.json`) ?? '{}') as { outputs: { purpose: string }[] };
    expect(lin.outputs[0]?.purpose).toBe('versendet');
  });

  it('an old record that names an old folder (ausgang) is still read and can be marked as sent; nothing is written for it', async () => {
    await connect();
    const project = s().project;
    if (!project) throw new Error('kein Projekt');
    const old = { id: 'o-alt', fileName: 'LV.x83', folder: 'ausgang', purpose: 'arbeitsstand' as const, kind: 'x83', createdAt: '2026-10-01T10:00:00.000Z', checksum: 'x', byteLength: 1, origin: { sourceFile: '', sourceRevision: 0, unconfirmedRules: 0, manualValues: 0, openConflicts: 0, positions: [] } };
    useStore.setState({ project: { ...project, outputs: [old] } });
    const text = useStack.getState().saveStack();
    expect(text).toContain('"folder": "ausgang"');
    const before = [...disk.files.keys()].sort();
    await s().markOutputSent('o-alt', 'Muster GmbH');
    expect(s().project?.outputs[0]).toMatchObject({ purpose: 'versendet', folder: 'ausgang', recipient: 'Muster GmbH' });
    expect([...disk.files.keys()].sort()).toEqual(before);
  });
});

describe('connecting a folder later', () => {
  it('files the bytes the project still holds and links them', async () => {
    const id = await s().blockFileLoad('ava-rueckimport', { name: 'Auftrag.x86', inhalt: '<GAEB>A</GAEB>' });
    expect(stands().find((x) => x.source.kind === 'bausteindatei')?.file).toBeUndefined();
    await connect();
    const stand = stands().find((x) => x.source.kind === 'bausteindatei' && x.source.block === id);
    expect(stand?.file?.path).toMatch(/2_Vergabe\/Auftrag\/.*_Auftrag\.x86$/);
    expect(disk.text(stand?.file?.path ?? '')).toBe('<GAEB>A</GAEB>');
    expect(await fileHeldBytes()).toBe(0);
  });

  it('a version loaded before shows „nicht im Ordner“ until its file comes again: the same content gets the link, no new version', async () => {
    await loadRooms('Raumliste.csv', ROOMS);
    const before = standOf('raumliste');
    await connect();
    expect(linkStateOf(before)).toBe('nicht-im-ordner');
    await loadRooms('Raumliste wieder.csv', ROOMS);
    expect(s().lastStand?.outcome).toBe('same');
    expect(stands().filter((x) => x.source.kind === 'raumliste')).toHaveLength(1);
    expect(standOf('raumliste')).toMatchObject({ id: before.id, file: { sha256: before.checksum } });
  });

  it('also the held bytes of the other Spuren, in their stored content', async () => {
    await s().blockFileLoad('ava-rueckimport', { name: 'Auftrag.x86', inhalt: '<GAEB>A</GAEB>' });
    const first = useStack.getState().activeTrack;
    const other = useStack.getState().stack?.tracks.find((t) => t.id !== first && t.phase === 'lv-erstellung');
    useStack.getState().openTrack(other?.id ?? '');
    await connect();
    const stored = useStack.getState().stack?.tracks.find((t) => t.id === first)?.content as { stands: SourceStand[] };
    expect(stored.stands.find((x) => x.source.kind === 'bausteindatei')?.file?.path).toMatch(/^Los-offen_Bodenbelag\/2_Vergabe\/Auftrag\//);
  });

  it('the folder belongs to its project: another project gets nothing, the kept one comes back on opening', async () => {
    await connect();
    const id = useStack.getState().stack?.id;
    const text = useStack.getState().saveStack();
    useStack.getState().newProject('leer', 'Anderes Projekt', ['Maler']);
    expect(projectFolder.connectedFor(useStack.getState().stack?.id)).toBe(false);
    expect(useProjectFolder.getState().status).toBe('kein');
    await loadRooms('Raumliste.csv', ROOMS);
    expect(standOf('raumliste').file).toBeUndefined();
    expect([...disk.files.keys()].some((p) => p.includes('Raumlisten'))).toBe(false);

    useStack.getState().loadStack(text);
    expect(useStack.getState().stack?.id).toBe(id);
    expect(await restoreProjectFolder()).toBe('verbunden');
    expect(useProjectFolder.getState()).toMatchObject({ status: 'verbunden', name: 'Haus am See' });
    disk.permission = 'prompt';
    projectFolder.release();
    expect(await restoreProjectFolder()).toBe('erneut-verbinden');
  });
});
