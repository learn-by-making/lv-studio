// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { recordOutput } from '@lv-studio/archive';
import type { Position, SourceRef } from '@lv-studio/lv-model';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LINDENHOF_IDS } from './example-lindenhof.js';
import { loadExample } from './examples.js';
import { tableFrom } from './examples-sources.js';
import { listenAt, type ListeOnWire } from './liste-read.js';
import { lvStale, refreshAll, refreshNode, runMarksNow, runOnOpen, sourceLoaded } from './refresh.js';
import { nodeState } from './node-state.js';
import { projectForRecord, readersOf } from './source-loaded.js';
import { fingerprintFilesNow, type SlotData, slotStampsOf, standLoadOf } from './stands.js';
import { useStack } from './stack-store.js';
import { NOTES_LV_STALE, useStore } from './store.js';
import { projectWithWorkState, workStateFields } from './work-state.js';
import { STANDARD_LV_OPTIONS } from './lv-actions.js';
import { defaultCheckRules } from '@lv-studio/check';

const EXAMPLES = '../../../beispiele/';
const read = (name: string) => readFileSync(fileURLToPath(new NodeURL(`${EXAMPLES}${name}`, import.meta.url)), 'utf-8');
const ROOMS_V1 = read('Raumliste_Sonnenhof.csv');
const ROOMS_V2 = ROOMS_V1.replace('U.01;Flur UG;UG;32,40', 'U.01;Flur UG;UG;35,40');
const DOORS = read('Tuerliste_Sonnenhof_EG.csv');
const FIXTURES = read('Einbauten_Sonnenhof_EG.csv');
const enc = (text: string) => new TextEncoder().encode(text);
const file = (name: string, text: string) => new File([enc(text)], name);
const source = (name: string, text: string) => ({ name, bytes: enc(text) });

const LINDENHOF = fileURLToPath(new NodeURL(`${EXAMPLES}lindenhof/`, import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(LINDENHOF)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(LINDENHOF, name)));
}
const MAIN = `wf-lv-assembly/${LINDENHOF_IDS.main}`;

const s = () => useStore.getState();
/** The rooms the Liste of Räume (block `liste`) put on the wire in the last run. */
const shownRooms = () => listenAt(s().runReport?.outputs.get('liste'), 'raeume')[0]?.read?.rooms ?? [];
const positions = () => s().project?.positions ?? [];
const generations = () => (s().project?.log ?? []).filter((l) => l.kind === 'generation').length;
/** What ran in the last run, not passed on from an earlier one. */
const fresh = () => {
  const r = s().runReport;
  return (r?.ran ?? []).filter((id) => !r?.reused?.includes(id) && !r?.frozen?.includes(id));
};

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  s().newProject();
});

/** Rooms V1 in, the LV made, a manual quantity on one position: the starting point of a load. */
async function withLvAndManualValue(): Promise<Position> {
  await s().importSourceFile(file('Raumliste.csv', ROOMS_V1));
  await s().generateLv();
  const target = positions().find((p) => !p.manual && p.source.quantity != null) as Position;
  s().requestUnlock({ positionKey: target.key, field: 'quantity' });
  s().applyManualValue(99, 'Aufmaß vor Ort');
  return target;
}

describe('generateLv with force', () => {
  it('runs an unchanged source block; the LV and the outputs behind it stay; what is behind reads „veraltet“', async () => {
    await s().startDemo();
    const lv = s().project?.positions;
    const before = s().runReport;
    // Without force nothing about the block changed, so nothing runs again.
    await refreshNode('liste');
    expect(fresh()).toEqual([]);
    await s().generateLv({ target: 'liste', force: true });
    expect(fresh()).toEqual(['liste']);
    expect(s().project?.positions).toBe(lv);
    expect(s().runReport?.outputs.get('lv')).toBe(before?.outputs.get('lv'));
    expect(s().runReport?.outputs.get('flaechengewerke')).toBe(before?.outputs.get('flaechengewerke'));
    const changed = runMarksNow().changed;
    expect(changed.has('liste')).toBe(false);
    expect(changed.has('flaechengewerke')).toBe(true);
    expect(changed.has('lv')).toBe(true);
    expect(lvStale().stale).toBe(true);
    // Its reason is true: nothing about the block changed, a block before it ran again.
    const files = (id: string) => fingerprintFilesNow(s())[id] ?? [];
    const z = nodeState({ workflow: s().workflow, report: s().runReport, path: [], state: { run: s().runFingerprints ?? {}, files } }, 'flaechengewerke');
    expect(z.stage).toBe('veraltet');
    expect(z.warnings[0]?.texts).toEqual(['Ein Baustein davor wurde aktualisiert.']);
  });
});

describe('data stamp per slot', () => {
  const base = (): SlotData => ({
    rooms: [],
    openings: [],
    fixtures: [],
    bim: s().bim,
    listTable: { header: ['Nr', 'Typ'], rows: [['1', 'A']] },
    listKind: null,
    listMapping: [{ column: 'Typ', field: 'bezeichnung', confidence: 'manual' }],
    listSettings: {},
    fansTable: null,
    fansMapping: null,
    fansDerived: [],
  });

  it('the same data gives the same stamp; mapping, kind, settings and the IFC selection change it', () => {
    const a = base();
    expect(slotStampsOf(a)).toEqual(slotStampsOf({ ...a, listTable: { header: ['Nr', 'Typ'], rows: [['1', 'A']] } }));
    expect(slotStampsOf({ ...a, rooms: [] }).raumliste).toBeUndefined();
    const liste = slotStampsOf(a).liste;
    expect(slotStampsOf({ ...a, listMapping: [{ column: 'Typ', field: '', confidence: 'none' }] }).liste).not.toBe(liste);
    expect(slotStampsOf({ ...a, listKind: { id: 'frei' } as SlotData['listKind'] }).liste).not.toBe(liste);
    expect(slotStampsOf({ ...a, listSettings: { groupBy: ['Typ'] } }).liste).not.toBe(liste);
    const model = {} as NonNullable<SlotData['bim']['model']>;
    const withModel = { ...a, bim: { ...a.bim, model, pickedType: 'IfcDoor', pickedFields: ['Name'] } };
    const ifc = slotStampsOf(withModel).ifc;
    expect(ifc).toBeDefined();
    expect(slotStampsOf(withModel).ifc).toBe(ifc);
    expect(slotStampsOf({ ...withModel, bim: { ...withModel.bim, filters: [{ field: 'Name', op: 'gesetzt' }] as never } }).ifc).not.toBe(ifc);
    expect(slotStampsOf({ ...withModel, bim: { ...withModel.bim, includeUnclear: true } }).ifc).not.toBe(ifc);
  });

  it('a source without a checksum whose data changed makes the blocks behind it „veraltet“', async () => {
    await s().startDemo();
    // The demo's room list Stand has no checksum: only the data stamp can see this.
    expect(s().project?.stands.find((x) => x.source.kind === 'raumliste')?.checksum).toBeUndefined();
    expect(runMarksNow().changed.size).toBe(0);
    const rooms = s().rooms.map((r, i) => (i === 0 ? { ...r, floorArea: (r.floorArea ?? 0) + 1 } : r));
    useStore.setState({ rooms });
    expect([...runMarksNow().changed].sort()).toEqual(expect.arrayContaining(['flaechengewerke', 'liste', 'lv']));
    expect(lvStale().stale).toBe(true);
  });

  it('Lindenhof opens with its data stamps and nothing „veraltet“, nothing pending', async () => {
    await loadExample('lindenhof', FILES);
    const stamps = Object.values(fingerprintFilesNow(s())).flat().filter((f) => f.name.startsWith('stand:'));
    expect(stamps.some((f) => /^data:|\+/.test(f.stamp ?? ''))).toBe(true);
    expect(runMarksNow().changed.size).toBe(0);
    expect(lvStale()).toEqual({ stale: false, pending: [] });
    expect(s().pendingSources).toEqual([]);
  });
});

describe('sourceLoaded', () => {
  it('room list: the source block shows the new rooms, the rest is „veraltet“, the LV and the log stay; an update brings it all', async () => {
    const target = await withLvAndManualValue();
    const lv = structuredClone(positions());
    const logged = generations();
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V2));
    // The import alone runs nothing.
    expect(positions()).toEqual(lv);
    const r = await sourceLoaded({ kind: 'raumliste' });
    expect(r.readers).toEqual(['liste']);
    expect(r.refreshed).toEqual(['liste']);
    expect(r.stale).toEqual(expect.arrayContaining(['flaechengewerke', 'lv']));
    expect(r.pending).toBe(true);
    expect(shownRooms().find((x) => x.number === 'U.01')?.floorArea).toBe(35.4);
    expect(positions()).toEqual(lv);
    expect(generations()).toBe(logged);
    expect(s().pendingSources).toEqual([{ kind: 'raumliste' }]);
    expect(lvStale()).toEqual({ stale: true, pending: [{ source: { kind: 'raumliste' }, label: 'Raumliste', fileName: 'Raumliste.csv' }] });
    // Kept in the work state.
    const saved = projectWithWorkState(s());
    if (!saved) throw new Error('kein Projekt');
    expect(workStateFields(saved, { checkRules: defaultCheckRules(), lvOptions: STANDARD_LV_OPTIONS }).pendingSources).toEqual([{ kind: 'raumliste' }]);

    // A targeted ↻ that leaves the LV stale keeps the pending list.
    await refreshNode('flaechengewerke');
    expect(s().pendingSources).toEqual([{ kind: 'raumliste' }]);

    await refreshAll();
    expect(positions()).not.toEqual(lv);
    expect(generations()).toBe(logged + 1);
    expect(runMarksNow().changed.size).toBe(0);
    expect(s().pendingSources).toEqual([]);
    expect(lvStale().stale).toBe(false);
    const kept = positions().find((p) => p.key === target.key);
    expect(kept?.overrides.quantity?.value).toBe(99);
    expect(kept?.overrides.quantity?.reason).toBe('Aufmaß vor Ort');
  });

  it('door list, fixture list (store actions): the block runs, the LV stays until the update', async () => {
    await withLvAndManualValue();
    const lv = structuredClone(positions());
    const logged = generations();
    const doors = source('Tuerliste.csv', DOORS);
    await s().adoptDoorList(tableFrom(doors), doors.name, undefined, await standLoadOf(doors.bytes));
    const door = readersOf(s(), { kind: 'tuerliste' });
    expect(door).toHaveLength(1);
    expect(fresh()).toEqual(door);
    expect((s().runReport?.outputs.get(door[0] as string)?.list?.[0] as ListeOnWire | undefined)?.listType).toBe('tueren');
    const fixtures = source('Einbauten.csv', FIXTURES);
    await s().adoptFixtureList(tableFrom(fixtures), fixtures.name, undefined, await standLoadOf(fixtures.bytes));
    const fixture = readersOf(s(), { kind: 'einbauten' });
    expect(fixture).toHaveLength(1);
    expect(fresh()).toEqual(fixture);
    expect(positions()).toEqual(lv);
    expect(generations()).toBe(logged);
    expect(s().pendingSources).toEqual([{ kind: 'tuerliste' }, { kind: 'einbauten' }]);
    expect(lvStale().stale).toBe(true);
    await refreshAll();
    expect(s().pendingSources).toEqual([]);
    expect(generations()).toBe(logged + 1);
  });

  it('free list, Mengenfächer, IFC model and a block file: each reader runs, the LV stays', async () => {
    await s().startDemo();
    s().addBlockToWorkflow('list2lv');
    s().loadDemoWallList();
    await s().generateFansNow();
    const id = await s().blockFileLoad('herstellertexte-neutralisieren', { name: 'Text.txt', inhalt: 'Fassung A' });
    await s().generateLv();
    const lv = structuredClone(positions());
    const logged = generations();

    const cases: SourceRef[] = [{ kind: 'liste' }, { kind: 'mengenfaecher' }, { kind: 'bausteindatei', block: id, file: 'Text.txt' }];
    await s().loadList(file('Liste.csv', DOORS));
    s().adoptComponentList(tableFrom(source('Waende.csv', 'Bauteil;Fläche m²\nSTB-Wand 25;12,5\n')), 'Waende.csv');
    await s().blockFileLoad('herstellertexte-neutralisieren', { name: 'Text.txt', inhalt: 'Fassung B' }, { instanceId: id });
    for (const ref of cases) {
      const r = await sourceLoaded(ref);
      expect(r.readers).toHaveLength(1);
      expect(r.refreshed).toEqual(r.readers);
    }
    await s().loadDemoIfc();
    await s().adoptBimRooms();
    const bim = readersOf(s(), { kind: 'ifc' });
    expect(bim).toHaveLength(1);
    const bimRooms = listenAt(s().runReport?.outputs.get(bim[0] as string), 'raeume')[0]?.read?.rooms;
    expect(bimRooms?.length).toBeGreaterThan(0);
    expect(positions()).toEqual(lv);
    expect(generations()).toBe(logged);
    expect(s().pendingSources.map((x) => x.kind)).toEqual(expect.arrayContaining(['liste', 'mengenfaecher', 'ifc']));
  });

  it('inside Workflow nodes and across their wires (Lindenhof): the room list block runs, the main LV is „veraltet“', async () => {
    await loadExample('lindenhof', FILES);
    const lv = structuredClone(positions());
    const logged = generations();
    const rooms = s().rooms.map((r, i) => (i === 0 ? { ...r, floorArea: (r.floorArea ?? 0) + 1 } : r));
    useStore.setState({ rooms });
    const r = await sourceLoaded({ kind: 'raumliste' });
    expect(r.readers.length).toBeGreaterThan(0);
    expect(r.readers.every((rid) => rid.includes('/'))).toBe(true);
    expect(r.refreshed).toEqual(r.readers);
    // Behind it, in other Workflow nodes: the quantities and the main LV.
    expect(r.stale).toContain(MAIN);
    expect(r.stale.some((rid) => rid.startsWith('wf-quantities/'))).toBe(true);
    expect(positions()).toEqual(lv);
    expect(generations()).toBe(logged);
    expect(lvStale().stale).toBe(true);
    await refreshAll();
    expect(runMarksNow().changed.size).toBe(0);
    expect(s().pendingSources).toEqual([]);
  }, 60_000);

  it('a source no block reads: nothing runs, and the result says so', async () => {
    await s().startDemo();
    const report = s().runReport;
    const r = await sourceLoaded({ kind: 'einbauten' });
    expect(r).toEqual({ source: { kind: 'einbauten' }, readers: [], refreshed: [], stale: [], pending: false });
    expect(s().runReport).toBe(report);
    expect(s().pendingSources).toEqual([]);
  });

  it('setListColumn and the demo door and fixture lists change no LV', async () => {
    await s().startDemo();
    const lv = structuredClone(positions());
    await s().loadDemoDoors();
    await s().loadDemoFixtures();
    s().loadDemoList('tueren');
    s().setListColumn(s().listTable?.header[0] as string, 'bezeichnung');
    expect(positions()).toEqual(lv);
    expect(lvStale().stale).toBe(true);
  });
});

describe('the two writers that assume a fresh LV', () => {
  it('regenerateNotes leaves the generated blocks while the LV is „veraltet“ and says why', async () => {
    await withLvAndManualValue();
    s().loadDemoNotes();
    const notes = s().notes;
    await s().importSourceFile(file('Raumliste neu.csv', ROOMS_V2));
    await sourceLoaded({ kind: 'raumliste' });
    expect(s().regenerateNotes()).toEqual({ ok: false, reason: NOTES_LV_STALE });
    expect(s().notes).toBe(notes);
    await refreshAll();
    expect(s().regenerateNotes()).toEqual({ ok: true });
    expect(JSON.stringify(s().notes)).toContain('Raumliste neu.csv');
  });

  it('the export record of a stale LV names the inputs it was calculated from', async () => {
    await withLvAndManualValue();
    const before = s().project?.sourceFile;
    expect(before).toBe('Raumliste.csv');
    await s().importSourceFile(file('Raumliste V2.csv', ROOMS_V2));
    await sourceLoaded({ kind: 'raumliste' });
    expect(s().project?.sourceFile).toBe('Raumliste V2.csv');
    const args = { id: 'o-1', fileName: 'LV.x83', kind: 'x83', purpose: 'arbeitsstand' as const, content: 'x', createdAt: '2026-11-18T00:00:00.000Z', folder: null };
    const stale = await recordOutput(projectForRecord(s()) ?? (s().project as never), 0, args);
    expect(stale.origin.sourceFile).toBe('Raumliste.csv');
    await refreshAll();
    const current = await recordOutput(projectForRecord(s()) ?? (s().project as never), 0, args);
    expect(current.origin.sourceFile).toBe('Raumliste V2.csv');
  });
});

describe('export of an LV that is not current', () => {
  it('runExport refuses with the question until it is allowed for this one export', async () => {
    Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:test'), revokeObjectURL: vi.fn() });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await withLvAndManualValue();
    await s().importSourceFile(file('Raumliste V2.csv', ROOMS_V2));
    await sourceLoaded({ kind: 'raumliste' });
    s().openExport();
    s().setExport({ format: 'csv' });
    const refused = await s().runExport();
    expect(refused).toEqual({ ok: false, stale: true, reason: 'Das LV ist nicht aktuell. Seit der letzten Aktualisierung geändert: Raumliste (Raumliste V2.csv). Trotzdem ausgeben?' });
    expect(s().project?.outputs).toHaveLength(0);
    s().setExport({ allowStale: true });
    expect(await s().runExport()).toEqual({ ok: true });
    expect(s().project?.outputs).toHaveLength(1);
    // Never kept: the next export asks again.
    s().openExport();
    s().setExport({ format: 'csv' });
    expect((await s().runExport()).ok).toBe(false);
    await refreshAll();
    expect(await s().runExport()).toEqual({ ok: true });
    click.mockRestore();
  });
});

describe('opening a project keeps a stale LV', () => {
  /** Save as a Spur keeps it, and open it again in a fresh store. */
  const reopen = () => {
    const saved = projectWithWorkState(s());
    if (!saved) throw new Error('kein Projekt');
    const text = JSON.stringify(saved);
    s().newProject();
    s().loadProject(JSON.parse(text), 'Projekt.gbn');
  };

  it('with pending inputs: only the reader runs, everything behind it reads „veraltet“, the LV and the export record stay', async () => {
    const target = await withLvAndManualValue();
    await s().importSourceFile(file('Raumliste V2.csv', ROOMS_V2));
    await sourceLoaded({ kind: 'raumliste' });
    const lv = structuredClone(positions());
    const logged = generations();
    reopen();
    expect(s().pendingSources).toEqual([{ kind: 'raumliste' }]);
    expect(await runOnOpen()).toBe('sources');
    expect(fresh()).toEqual(['liste']);
    expect(positions()).toEqual(lv);
    expect(generations()).toBe(logged);
    expect(shownRooms().find((x) => x.number === 'U.01')?.floorArea).toBe(35.4);
    const changed = runMarksNow().changed;
    expect(changed.has('liste')).toBe(false);
    expect(changed.has('flaechengewerke')).toBe(true);
    expect(lvStale()).toEqual({ stale: true, pending: [{ source: { kind: 'raumliste' }, label: 'Raumliste', fileName: 'Raumliste V2.csv' }] });
    // The export record names the file the LV was calculated from, not the newer one.
    const args = { id: 'o-1', fileName: 'LV.x83', kind: 'x83', purpose: 'arbeitsstand' as const, content: 'x', createdAt: '2026-11-18T00:00:00.000Z', folder: null };
    expect((await recordOutput(projectForRecord(s()) ?? (s().project as never), 0, args)).origin.sourceFile).toBe('Raumliste.csv');
    // Save → open → save: the positions stay identical.
    reopen();
    await runOnOpen();
    expect(positions()).toEqual(lv);
    expect(projectWithWorkState(s())?.positions).toEqual(lv);
    // The update brings it all, the manual value kept.
    await refreshAll();
    expect(positions()).not.toEqual(lv);
    expect(s().pendingSources).toEqual([]);
    expect(lvStale().stale).toBe(false);
    expect(positions().find((p) => p.key === target.key)?.overrides.quantity?.value).toBe(99);
    expect(projectWithWorkState(s())?.workState).not.toHaveProperty('lvBasis');
  });

  it('without pending inputs: calculated as before, nothing „veraltet“, the LV the same', async () => {
    await withLvAndManualValue();
    const lv = structuredClone(positions());
    reopen();
    expect(s().pendingSources).toEqual([]);
    expect(await runOnOpen()).toBe('full');
    expect(positions()).toEqual(lv);
    expect(runMarksNow().changed.size).toBe(0);
    expect(lvStale().stale).toBe(false);
  });
});
