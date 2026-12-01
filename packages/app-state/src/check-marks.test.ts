// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { execute } from '@lv-studio/befehle';
import { parseProject, serializeProject } from '@lv-studio/core';
import { readZipStored } from '@lv-studio/datei';
import type { Position } from '@lv-studio/lv-model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commandContext } from './befehle-adapter.js';
import { openMarks } from './check-marks.js';
import { runMarksNow } from './refresh.js';
import { lvStaleOf } from './source-loaded.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/**
 * Prüfmarken in the store (gbn/21): one log line and one undo step per action, undo and
 * redo like every LV edit; `openMarks()` lists the open ones with a way to each; a mark starts no
 * run, leaves „nicht aktuell“ as it was and changes no value; the AVA package carries none.
 */

const s = () => useStore.getState();
const at = (key: string) => s().project?.positions.find((p) => p.key === key) as Position;
const withoutMarks = ({ marks: _m, ...rest }: Position) => rest;
const NOTE = 'PRUEFMARKE-NOTIZ-7Q3 Aufmass nachpruefen';
const T1 = '2026-11-21T08:00:00.000Z';
const T2 = '2026-11-21T09:00:00.000Z';

function clock(iso: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

afterEach(() => {
  vi.useRealTimers();
});

describe('Prüfmarken in the store', () => {
  let k0 = '';
  let k1 = '';

  beforeEach(async () => {
    vi.useRealTimers();
    s().newProject();
    await s().startDemo();
    const live = (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
    k0 = live[0]?.key as string;
    k1 = live[1]?.key as string;
  });

  it('each action is one log line and one undo step; undo and redo take a mark back and forth', () => {
    const log = s().project?.log.length ?? 0;
    const undos = s().project?.history.undo.length ?? 0;
    clock(T1);
    const r = s().markSet(k0, { field: 'quantity', note: NOTE });
    expect(r.ok).toBe(true);
    expect(at(k0).marks).toEqual([{ id: 'm1', field: 'quantity', note: NOTE, at: T1 }]);
    expect(s().project?.log.length).toBe(log + 1);
    expect(s().project?.log[0]).toMatchObject({ kind: 'edit', ts: T1, text: `Prüfmarke gesetzt: ${at(k0).oz} Menge · „${NOTE}“` });
    expect(s().project?.history.undo.length).toBe(undos + 1);
    expect(s().project?.history.undo.at(-1)?.label).toBe(`Prüfmarke setzen ${at(k0).oz}`);

    clock(T2);
    expect(s().markDone(k0, 'm1', true).ok).toBe(true);
    expect(at(k0).marks?.[0]?.done).toEqual({ at: T2 });
    expect(s().markNote(k0, 'm1', 'anders').ok).toBe(true);
    expect(s().markDone(k0, 'm1', false).ok).toBe(true);
    expect(s().markRemove(k0, 'm1').ok).toBe(true);
    expect(at(k0).marks).toBeUndefined();
    expect(s().project?.log.length).toBe(log + 5);

    // Undo goes back step by step: removed → open again → note → done → set → none.
    expect(s().undoLv().ok).toBe(true);
    expect(at(k0).marks?.[0]).toMatchObject({ id: 'm1', note: 'anders' });
    expect(at(k0).marks?.[0]?.done).toBeUndefined();
    s().undoLv();
    expect(at(k0).marks?.[0]?.done).toEqual({ at: T2 });
    s().undoLv();
    s().undoLv();
    expect(at(k0).marks).toEqual([{ id: 'm1', field: 'quantity', note: NOTE, at: T1 }]);
    s().undoLv();
    expect(at(k0).marks).toBeUndefined();
    expect(s().redoLv().ok).toBe(true);
    expect(at(k0).marks).toEqual([{ id: 'm1', field: 'quantity', note: NOTE, at: T1 }]);
    // The log is append-only: every step and every undo is a line of its own.
    expect(s().project?.log.length).toBe(log + 5 + 6);
  });

  it('a refusal writes nothing', () => {
    const project = s().project;
    const r = s().markRemove(k0, 'm9');
    expect(r.ok).toBe(false);
    expect(s().project).toBe(project);
  });

  it('a mark starts no run, leaves „nicht aktuell“ as it was and changes no value, price, text or lock', () => {
    const before = s();
    const positions = before.project?.positions ?? [];
    const marksBefore = runMarksNow();
    const staleBefore = lvStaleOf(s());
    s().markSet(k0, { field: 'unitPrice', note: NOTE });
    s().markSet(k1);
    s().markDone(k1, 'm1', true);
    const after = s();
    // The run and what makes a node „nicht aktuell“: untouched, the very same objects.
    expect(after.runReport).toBe(before.runReport);
    expect(after.runFingerprints).toBe(before.runFingerprints);
    expect(after.pendingSources).toBe(before.pendingSources);
    expect(after.workflow).toBe(before.workflow);
    expect(after.blockFiles).toBe(before.blockFiles);
    expect([...runMarksNow().changed]).toEqual([...marksBefore.changed]);
    expect(lvStaleOf(s())).toEqual(staleBefore);
    expect(after.settings).toBe(before.settings);
    expect(after.project?.titles).toBe(before.project?.titles);
    expect(after.project?.manualHistory).toBe(before.project?.manualHistory);
    // Every position as it was, apart from its marks.
    expect(after.project?.positions.map(withoutMarks)).toEqual(positions.map(withoutMarks));
    for (const p of after.project?.positions ?? []) {
      if (p.key !== k0 && p.key !== k1) expect(p).toBe(positions.find((x) => x.key === p.key));
    }
  });

  it('openMarks: the open ones of the open LV, with a way to each; done ones are not counted', () => {
    expect(openMarks(s())).toEqual({ count: 0, items: [] });
    clock(T1);
    s().markSet(k0, { field: 'quantity', note: NOTE });
    s().markSet(k1);
    s().markSet(k1, { field: 'shortText' });
    s().markDone(k1, 'm1', true);
    const open = openMarks(s());
    expect(open.count).toBe(2);
    expect(open.items).toEqual([
      { positionKey: k0, oz: at(k0).oz, markId: 'm1', field: 'quantity', place: 'Menge', note: NOTE, at: T1, removed: false, target: { kind: 'position', key: k0 } },
      { positionKey: k1, oz: at(k1).oz, markId: 'm2', field: 'shortText', place: 'Kurztext', at: T1, removed: false, target: { kind: 'position', key: k1 } },
    ]);
    // A deleted position keeps its open mark, said as such.
    s().deletePositions([k0], 'Test');
    expect(openMarks(s()).items[0]).toMatchObject({ positionKey: k0, removed: true });
    expect(openMarks({ project: null })).toEqual({ count: 0, items: [] });
  });

  it('a regeneration („LV erzeugen“) keeps the marks', async () => {
    s().markSet(k0, { field: 'quantity', note: NOTE });
    const marks = at(k0).marks;
    await s().generateLv();
    expect(at(k0).marks).toEqual(marks);
  });

  it('the commands set a mark on the cursor position (the selection) or an OZ, and set it done', async () => {
    const ctx = commandContext();
    s().select(null);
    const none = await execute('pruefmarke_setzen', {}, { aufrufer: 'mensch', ctx });
    expect(none.ok).toBe(false);
    s().select(k0);
    const r = await execute('pruefmarke_setzen', { feld: 'ep', notiz: NOTE }, { aufrufer: 'mensch', ctx });
    expect(r.ok).toBe(true);
    expect(at(k0).marks).toEqual([expect.objectContaining({ id: 'm1', field: 'unitPrice', note: NOTE })]);
    const onOz = await execute('pruefmarke_setzen', { oz: at(k1).oz }, { aufrufer: 'mensch', ctx });
    expect(onOz.ok).toBe(true);
    expect(at(k1).marks).toEqual([expect.objectContaining({ id: 'm1' })]);
    expect(at(k1).marks?.[0]).not.toHaveProperty('field');
    const done = await execute('pruefmarke_erledigen', {}, { aufrufer: 'mensch', ctx });
    expect(done.ok).toBe(true);
    expect(at(k0).marks?.[0]?.done).toBeDefined();
    expect(at(k1).marks?.[0]?.done).toBeUndefined();
    const ai = await execute('pruefmarke_erledigen', { oz: at(k1).oz }, { aufrufer: 'claude-mcp', ctx, modell: 'x' });
    expect(ai.ok).toBe(false);
    expect(at(k1).marks?.[0]?.done).toBeUndefined();
  });

  it('saved and opened again, the marks are there', () => {
    s().markSet(k0, { field: 'quantity', note: NOTE });
    const project = s().project;
    if (!project) throw new Error('no project');
    const again = parseProject(serializeProject(project));
    expect(again.positions.find((p) => p.key === k0)?.marks).toEqual(at(k0).marks);
  });
});

describe('Prüfmarken never leave in the AVA package', () => {
  const NORDTOR = fileURLToPath(new NodeURL('../../../beispiele/feuerwache-nordtor/', import.meta.url));
  const X83 = '01_LV_Trockenbau_Nordtor.X83';

  beforeEach(() => {
    useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null });
    useStore.setState({ avaFiles: {} });
    s().newProject();
  });

  it('no file of the package (GAEB, PDF, Excel, Prüfliste, Begleitschreiben) carries a mark or its note', async () => {
    useStack.getState().newProject('ava-rueckimport', 'Feuerwache Nordtor', [{ name: 'Trockenbau' }]);
    expect(useStack.getState().openTrack('trockenbau/lv-erstellung')).toBe(true);
    const imported = await s().importGaebFile({ name: X83, text: readFileSync(join(NORDTOR, X83), 'utf8') }, 'lv');
    expect(imported.ok).toBe(true);
    const [p0, p1] = s().project?.positions ?? [];
    if (!p0 || !p1) throw new Error('no positions');
    expect(s().markSet(p0.key, { field: 'quantity', note: NOTE }).ok).toBe(true);
    expect(s().markSet(p1.key, { note: NOTE }).ok).toBe(true);
    expect(s().markSet(p1.key, { field: 'longText', note: NOTE }).ok).toBe(true);

    const r = await s().avaVersenden({
      profilId: 'orca-ava',
      gaebVersion: '3.3',
      anlass: 'Ausschreibung',
      am: '2026-11-21T10:00:00.000Z',
    });
    if (!r.ok) throw new Error(r.grund);
    const zip = readZipStored(r.paket.bytes);
    const names = Object.keys(zip);
    expect(names.some((n) => n.endsWith('.X83'))).toBe(true);
    expect(names.some((n) => n.endsWith('.pdf'))).toBe(true);
    expect(names.some((n) => n.endsWith('.xlsx'))).toBe(true);
    const texts: [string, string][] = [];
    for (const [name, bytes] of Object.entries(zip)) {
      if (name.endsWith('.xlsx')) {
        for (const [inner, b] of Object.entries(readZipStored(bytes))) texts.push([`${name}/${inner}`, new TextDecoder().decode(b)]);
      } else {
        texts.push([name, new TextDecoder(name.endsWith('.pdf') ? 'latin1' : 'utf-8').decode(bytes)]);
      }
    }
    expect(texts.length).toBeGreaterThan(names.length);
    for (const [name, t] of texts) {
      expect(t, name).not.toContain('PRUEFMARKE-NOTIZ-7Q3');
      expect(t, name).not.toMatch(/Prüfmarke|Pruefmarke/);
    }
    // The project keeps them.
    expect(serializeProject(s().project as never)).toContain(NOTE);
  });
});
