// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { parseProject, serializeProject } from '@lv-studio/core';
import type { Position, SourceStand } from '@lv-studio/lv-model';
import { blockFingerprints, type RunReport } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { listEnsure, tableFrom } from './examples-sources.js';
import { nodeState } from './node-state.js';
import { refreshAll, runMarksNow } from './refresh.js';
import { fingerprintFilesNow, SAME_CONTENT_TEXT, sourcesOfBlock, standLoadOf, standsOf } from './stands.js';
import { useStore } from './store.js';
import { projectWithWorkState } from './work-state.js';

const ROOT = '../../../beispiele/';
const read = (name: string) => readFileSync(fileURLToPath(new NodeURL(`${ROOT}${name}`, import.meta.url)), 'utf-8');
const ROOMS_V1 = read('Raumliste_Sonnenhof.csv');
const ROOMS_V2 = ROOMS_V1.replace('U.01;Flur UG;UG;32,40', 'U.01;Flur UG;UG;35,40');
const DOORS_V1 = read('Tuerliste_Sonnenhof_EG.csv');
const DOORS_V2 = DOORS_V1.replace('T0.01;EG;0.01;;Außentür;Aluminium;2,20', 'T0.01;EG;0.01;;Außentür;Aluminium;2,40');
const enc = (text: string) => new TextEncoder().encode(text);
const file = (name: string, text: string) => new File([enc(text)], name);

const s = () => useStore.getState();
const project = () => {
  const p = s().project;
  if (!p) throw new Error('kein Projekt');
  return p;
};
const ROOMS = { kind: 'raumliste' } as const;
const ids = (stands: readonly SourceStand[]) => stands.map((x) => [x.id, x.active]);

beforeEach(() => {
  s().newProject();
});

describe('the room list writes Stände', () => {
  it('a second, different file: two Stände, the newest active, the first keeps its table', async () => {
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V1));
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V2));
    const stands = project().stands;
    expect(ids(stands)).toEqual([['stand-1', false], ['stand-2', true]]);
    expect(stands[0]?.table?.rows.length).toBeGreaterThan(5);
    expect(stands[0]?.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(stands[0]?.checksum).not.toBe(stands[1]?.checksum);
    expect(stands[1]?.size).toBe(enc(ROOMS_V2).byteLength);
    expect(Array.isArray(stands[1]?.mapping) && stands[1]?.mapping.length).toBeGreaterThan(0);
    expect(standsOf(project(), ROOMS).map((x) => x.id)).toEqual(['stand-2', 'stand-1']);
    expect(project().log[2]?.text).toBe('Neue Version 2 (Raumliste): Raumliste.csv');
    // The import's own log lines and input records are as before.
    expect(project().log[0]?.kind).toBe('mapping');
    expect(project().inputs).toHaveLength(2);
  });

  it('the same bytes again: `same`, no new Stand, nothing changes; the first file’s bytes reactivate Stand 1', async () => {
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V1));
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V2));
    const before = project();
    await s().importSourceFile(file('Raumliste neu benannt.csv', ROOMS_V2));
    expect(s().project).toBe(before);
    expect(s().lastStand).toMatchObject({ outcome: 'same', standId: 'stand-2', text: SAME_CONTENT_TEXT });
    expect(s().toasts.at(-1)?.sub).toBe(SAME_CONTENT_TEXT);

    await s().importSourceFile(file('Raumliste.csv', ROOMS_V1));
    expect(ids(project().stands)).toEqual([['stand-1', true], ['stand-2', false]]);
    expect(s().lastStand?.outcome).toBe('reactivated');
    expect(project().rooms.find((r) => r.number === 'U.01')?.floorArea).toBe(32.4);
    expect(project().log.some((l) => l.text.startsWith('Version 1 (Raumliste) wieder aktiv'))).toBe(true);
  });

  it('a project with rooms but no Stand gets Stand 1 (as the migration makes it) before the append', async () => {
    await s().startDemo();
    useStore.setState({ project: { ...project(), stands: [] } });
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V1));
    const [first, second] = project().stands;
    expect(first).toMatchObject({ id: 'stand-1', source: ROOMS, active: false, fileName: 'Raumliste_Lindenhof_2026-09-28.xlsx' });
    expect(first).not.toHaveProperty('table');
    expect(first).not.toHaveProperty('checksum');
    expect(second).toMatchObject({ id: 'stand-2', active: true, fileName: 'Raumliste.csv' });
  });

  it('a content date is proposed from a name with exactly one date', async () => {
    await s().importSourceFile(file('Raumliste Stand 18.11.2026.csv', ROOMS_V1));
    expect(project().stands[0]?.contentDate).toBe('2026-11-18');
  });

  it('a changed mapping is the active Stand’s mapping', async () => {
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V1));
    const mapping = project().mapping.map((m) => (m.column === 'Bemerkung' ? { ...m, field: '', confidence: 'manual' as const } : m));
    s().setMapping(mapping);
    expect(project().stands).toHaveLength(1);
    expect(project().stands[0]?.mapping).toEqual(mapping);
  });
});

describe('activateStand, removeStand, setStandContentDate', () => {
  it('going back restores the rooms of that Stand through the room reading; the LV changes with the update and keeps a manual value; logged', async () => {
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V1));
    await s().generateLv();
    const roomsV1 = s().rooms;
    const target = project().positions.find((p) => !p.manual && p.source.quantity != null) as Position;
    s().requestUnlock({ positionKey: target.key, field: 'quantity' });
    s().applyManualValue(99, 'Aufmaß vor Ort');
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V2));
    await s().generateLv();
    expect(s().rooms.find((r) => r.number === 'U.01')?.floorArea).toBe(35.4);
    const undoBefore = project().history.undo.length;
    const lvV2 = structuredClone(project().positions);

    const r = await s().activateStand(ROOMS, 'stand-1');
    expect(r.ok).toBe(true);
    expect(s().rooms).toEqual(roomsV1);
    expect(project().rooms).toEqual(roomsV1);
    expect(ids(project().stands)).toEqual([['stand-1', true], ['stand-2', false]]);
    // Going back does not recalculate: the room list block shows V1, the LV is V2's and „veraltet“.
    expect(project().positions).toEqual(lvV2);
    expect(runMarksNow().changed.has('lv')).toBe(true);
    expect(s().pendingSources).toEqual([ROOMS]);
    await refreshAll();
    expect(project().positions).not.toEqual(lvV2);
    expect(s().pendingSources).toEqual([]);
    const kept = project().positions.find((p) => p.key === target.key);
    expect(kept?.overrides.quantity?.value).toBe(99);
    expect(kept?.overrides.quantity?.reason).toBe('Aufmaß vor Ort');
    expect(project().log.some((l) => l.text === 'Version 1 (Raumliste) wieder aktiv: Raumliste.csv, statt Version 2')).toBe(true);
    // No undo step of its own (like the Prüfpunkt actions).
    expect(project().history.undo.length).toBe(undoBefore);
  });

  it('a version without the source row of a position: „entfallen“ with its manual value; going back brings it back', async () => {
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V1));
    await s().generateLv();
    // The position with the fewest rooms: their lines go in the new version, so its source rows are gone.
    const roomsOf = (p: Position) => [...new Set(p.contributions.map((c) => c.roomId))];
    const target = project()
      .positions.filter((p) => !p.manual && p.contributions.length > 0)
      .sort((a, b) => roomsOf(a).length - roomsOf(b).length)[0] as Position;
    expect(target).toBeDefined();
    const gonerooms = roomsOf(target);
    s().requestUnlock({ positionKey: target.key, field: 'quantity' });
    s().applyManualValue(99, 'Aufmaß vor Ort');
    const nl = String.fromCharCode(10);
    const withoutRoom = ROOMS_V1.split(nl).filter((line) => !gonerooms.some((r) => line.startsWith(`${r};`))).join(nl);
    await s().importSourceFile(file('Raumliste.csv', withoutRoom));
    await refreshAll();
    const gone = project().positions.find((p) => p.key === target.key);
    expect(gone?.flags.isRemoved).toBe(true);
    expect(gone?.deleted).toBeUndefined();
    expect(gone?.overrides.quantity?.value).toBe(99);
    expect(gone?.overrides.quantity?.reason).toBe('Aufmaß vor Ort');
    expect(project().log.some((l) => l.text.startsWith('Quellzeile entfallen, Position bleibt als „entfallen“') && l.text.includes(target.oz))).toBe(true);

    await s().activateStand(ROOMS, 'stand-1');
    await refreshAll();
    const back = project().positions.find((p) => p.key === target.key);
    expect(back?.flags.isRemoved).toBeUndefined();
    expect(back?.overrides.quantity?.value).toBe(99);
    expect(roomsOf(back as Position)).toEqual(gonerooms);
  });

  it('a Stand without stored content is refused with the reason', async () => {
    const id = await s().blockFileLoad('herstellertexte-neutralisieren', { name: 'Text.txt', inhalt: 'Fassung A' });
    await s().blockFileLoad('herstellertexte-neutralisieren', { name: 'Text.txt', inhalt: 'Fassung B' }, { instanceId: id });
    const source = { kind: 'bausteindatei', block: id, file: 'Text.txt' } as const;
    const r = await s().activateStand(source, 'stand-1');
    expect(r).toMatchObject({ ok: false, reason: 'no-content' });
    expect(!r.ok && r.grund).toContain('erneut laden');
    // A migrated room list Stand 1 has no table either.
    useStore.setState({ project: { ...project(), stands: [...project().stands, { id: 'stand-9', source: ROOMS, active: false, fileName: 'alt.csv' }] } });
    expect(await s().activateStand(ROOMS, 'stand-9')).toMatchObject({ ok: false, reason: 'no-content' });
  });

  it('the active Stand cannot be removed; an older one can, with a log line', async () => {
    await s().importSourceFile(file('Raumliste Stand 2026-10-01.csv', ROOMS_V1));
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V2));
    expect(s().removeStand('stand-2')).toMatchObject({ ok: false, reason: 'active' });
    const r = s().removeStand('stand-1');
    expect(r.ok).toBe(true);
    expect(ids(project().stands)).toEqual([['stand-2', true]]);
    expect(project().log[0]?.text).toBe('Version 1 (Raumliste) entfernt: Raumliste Stand 2026-10-01.csv vom 2026-10-01');
  });

  it('the content date is set and cleared, logged; a wrong date is refused', async () => {
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V1));
    expect(s().setStandContentDate('stand-1', '2026-11-02').ok).toBe(true);
    expect(project().stands[0]?.contentDate).toBe('2026-11-02');
    expect(project().log[0]?.text).toContain('Inhaltsdatum von Version 1');
    expect(s().setStandContentDate('stand-1', '2026-13-02')).toMatchObject({ ok: false, reason: 'invalid-date' });
    expect(s().setStandContentDate('stand-1', undefined).ok).toBe(true);
    expect(project().stands[0]).not.toHaveProperty('contentDate');
  });
});

describe('door list, free list, block files', () => {
  const v1 = { name: 'Tuerliste.csv', bytes: enc(DOORS_V1) };
  const v2 = { name: 'Tuerliste.csv', bytes: enc(DOORS_V2) };
  const adopt = async (source: { name: string; bytes: Uint8Array }) =>
    s().adoptDoorList(tableFrom(source), source.name, undefined, await standLoadOf(source.bytes));

  it('door list: two versions, the same again (`same`), the first again (reactivated)', async () => {
    await adopt(v1);
    await adopt(v2);
    const source = { kind: 'tuerliste' } as const;
    expect(ids(standsOf(project(), source))).toEqual([['stand-2', true], ['stand-1', false]]);
    expect(standsOf(project(), source)[1]?.table?.header).toContain('Tür-Nr.');
    const same = await adopt(v2);
    expect(same).toMatchObject({ ok: true, text: SAME_CONTENT_TEXT });
    expect(project().stands).toHaveLength(2);
    await adopt(v1);
    expect(ids(project().stands)).toEqual([['stand-1', true], ['stand-2', false]]);
    expect(s().openings.find((o) => o.id === 'T0.01')?.width).toBe(2.2);
  });

  it('door list: another mapping of the same file changes the active Stand’s mapping, no new Stand', async () => {
    await adopt(v1);
    const stored = project().stands[0]?.mapping;
    if (!Array.isArray(stored)) throw new Error('keine Zuordnung');
    const mapping = stored.map((m) =>
      m.column === 'Typ' ? { ...m, field: '', confidence: 'manual' as const } : m,
    );
    await s().adoptDoorList(tableFrom(v1), v1.name, mapping, { kind: 'remap' });
    expect(project().stands).toHaveLength(1);
    expect(project().stands[0]?.mapping).toEqual(mapping);
  });

  it('free list: two versions, the same again, the first again; going back restores its table', async () => {
    await s().loadList(file('Liste.csv', DOORS_V1));
    await s().loadList(file('Liste.csv', DOORS_V2));
    const source = { kind: 'liste' } as const;
    expect(ids(standsOf(project(), source))).toEqual([['stand-2', true], ['stand-1', false]]);
    expect(standsOf(project(), source)[0]?.listKind).toBeTruthy();
    await s().loadList(file('Liste.csv', DOORS_V2));
    expect(s().lastStand?.outcome).toBe('same');
    expect(project().stands).toHaveLength(2);
    const table2 = s().listTable;
    await s().loadList(file('Liste.csv', DOORS_V1));
    expect(s().lastStand?.outcome).toBe('reactivated');
    expect(ids(project().stands)).toEqual([['stand-1', true], ['stand-2', false]]);
    const r = await s().activateStand(source, 'stand-2');
    expect(r.ok).toBe(true);
    expect(s().listTable).toEqual(table2);
  });

  it('a block file’s second version: the first keeps its facts, the project holds only the active bytes', async () => {
    const id = await s().blockFileLoad('herstellertexte-neutralisieren', { name: 'Text.txt', inhalt: 'Fassung A' });
    await s().blockFileLoad('herstellertexte-neutralisieren', { name: 'Text.txt', inhalt: 'Fassung B' }, { instanceId: id });
    const source = { kind: 'bausteindatei', block: id, file: 'Text.txt' } as const;
    const [now, before] = standsOf(project(), source);
    expect(now).toMatchObject({ active: true, fileName: 'Text.txt', size: 9 });
    expect(before).toMatchObject({ active: false, fileName: 'Text.txt', size: 9 });
    expect(before?.checksum).toMatch(/^[0-9a-f]{64}$/);
    expect(before).not.toHaveProperty('table');
    expect(s().blockFiles[id]).toEqual([{ name: 'Text.txt', inhalt: 'Fassung B' }]);
    expect(JSON.stringify(projectWithWorkState(s()))).not.toContain('Fassung A');
    // Another name in this block is a source of its own.
    await s().blockFileLoad('herstellertexte-neutralisieren', { name: 'Zweiter.txt', inhalt: 'X' }, { instanceId: id });
    expect(sourcesOfBlock(s().workflow, id, s().blockFiles)).toEqual([source, { ...source, file: 'Zweiter.txt' }]);
  });

  it('a block that holds one file stays one source when the new file has another name', async () => {
    // A „Liste“ of Produkte: it reads no slot of the project, only the one file it holds.
    const id = await s().blockFileLoad('liste', { name: 'Leitfabrikate V1.csv', inhalt: 'a' }, { instanceId: listEnsure('produkte') });
    await s().blockFileLoad('liste', { name: 'Leitfabrikate V2.csv', inhalt: 'b' }, { instanceId: id });
    const source = { kind: 'bausteindatei', block: id } as const;
    expect(standsOf(project(), source).map((x) => [x.fileName, x.active])).toEqual([
      ['Leitfabrikate V2.csv', true],
      ['Leitfabrikate V1.csv', false],
    ]);
    expect(project().stands.every((x) => x.source.kind === 'bausteindatei' && x.source.file === undefined)).toBe(true);
    expect(sourcesOfBlock(s().workflow, id, s().blockFiles)).toEqual([source]);
  });
});

describe('staleness by checksum', () => {
  const stand = (id: string, checksum: string, active: boolean): SourceStand => ({ id, source: ROOMS, active, fileName: 'R.csv', size: 10, checksum });
  const report: RunReport = { ran: ['liste'], skipped: [], outputs: new Map([['liste', { list: [{}] }]]), cyclic: false };

  it('same name and size, other content: the source block and what is behind it are „veraltet“ without a run', () => {
    useStore.setState({ project: { ...project(), stands: [stand('stand-1', 'a'.repeat(64), true)] } });
    const files = (id: string) => fingerprintFilesNow(s())[id] ?? [];
    useStore.setState({ runFingerprints: blockFingerprints(s().workflow, files), runReport: report });
    expect(runMarksNow().changed.size).toBe(0);
    const state = () => nodeState({ workflow: s().workflow, report, path: [], state: { run: s().runFingerprints ?? {}, files } }, 'liste').stage;
    expect(state()).toBe('gut');

    useStore.setState({ project: { ...project(), stands: [stand('stand-1', 'a'.repeat(64), false), stand('stand-2', 'b'.repeat(64), true)] } });
    expect([...runMarksNow().changed].sort()).toEqual(['flaechengewerke', 'liste', 'lv']);
    expect(state()).toBe('veraltet');
    // Removing an older Stand or a content date changes nothing about the content.
    useStore.setState({ project: { ...project(), stands: [stand('stand-2', 'b'.repeat(64), true)] } });
    expect(runMarksNow().changed.has('liste')).toBe(true);
  });

  it('a block file of the same name and size with another checksum is „veraltet“ too', () => {
    const fileStand = (id: string, checksum: string, active: boolean): SourceStand => ({
      id,
      // The Liste holds one file: its source has no file name (`blockFileSource`).
      source: { kind: 'bausteindatei', block: 'liste' },
      active,
      checksum,
    });
    useStore.setState({ blockFiles: { liste: [{ name: 'r.txt', inhalt: 'xxxx' }] }, project: { ...project(), stands: [fileStand('stand-1', 'a', true)] } });
    const files = (id: string) => fingerprintFilesNow(s())[id] ?? [];
    useStore.setState({ runFingerprints: blockFingerprints(s().workflow, files) });
    expect(runMarksNow().changed.size).toBe(0);
    useStore.setState({ project: { ...project(), stands: [fileStand('stand-1', 'a', false), fileStand('stand-2', 'b', true)] } });
    expect(runMarksNow().changed.has('liste')).toBe(true);
  });

  it('a Stand without a checksum adds nothing: the fingerprint is the one from before Stände', () => {
    const plain = blockFingerprints(s().workflow, (id) => s().blockFiles[id] ?? []);
    useStore.setState({ project: { ...project(), stands: [{ id: 'stand-1', source: ROOMS, active: true, fileName: 'R.csv' }] } });
    expect(blockFingerprints(s().workflow, (id) => fingerprintFilesNow(s())[id] ?? [])).toEqual(plain);
  });
});

describe('save and load', () => {
  it('keeps the Stände', async () => {
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V1));
    await s().importSourceFile(file('Raumliste.csv', ROOMS_V2));
    const saved = projectWithWorkState(s());
    if (!saved) throw new Error('kein Projekt');
    const back = parseProject(serializeProject(saved));
    expect(back.stands).toEqual(project().stands);
    expect(back.stands[0]?.table).toEqual(project().stands[0]?.table);
  });
});
