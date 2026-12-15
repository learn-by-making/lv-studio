// @vitest-environment jsdom
/**
 * NE9 · The Stände of an LV in the store (decision 0071), on the demo (fictional): „Stand sichern“ by
 * hand, a Stand at „LV ausgeben“ (the block's „Schreiben“, the Export-Station, a file handed out), a
 * Stand unchanged by later edits and runs, a second run against the Stand that marks exactly what
 * changed and keeps the manual layer. Save, open and the backup: `lv-stands-examples.test.ts`.
 */
import 'fake-indexeddb/auto';
import type { Position, Project } from '@lv-studio/lv-model';
import { connect } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { lvBlockBehind, lvChangesNow, lvStandsOf, standBlockOf } from './lv-stands.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/** Every file the app hands to the browser, instead of a download. */
const loaded: { name: string }[] = [];
vi.mock('./download.js', () => ({
  download: (name: string) => loaded.push({ name }),
  downloadBytes: (name: string) => loaded.push({ name }),
}));

const s = () => useStore.getState();
const project = () => s().project as Project;
const main = () => standBlockOf(s().workflow) as string;
const live = () => project().positions.filter((p) => !p.flags.isRemoved);

/** The demo with „LV ausgeben“ wired to its LV on the top level, run once. */
async function demo(): Promise<void> {
  loaded.length = 0;
  useStack.setState({
    stack: null,
    activeTrack: null,
    activeTrade: null,
    loaded: null,
    message: null,
  });
  await s().startDemo();
  const lv = s().workflow.blocks.find((b) => b.definition === 'lv')?.id as string;
  let w = s().workflow;
  w = {
    ...w,
    blocks: [
      ...w.blocks,
      { id: 'a', definition: 'lv-ausgeben', config: { formats: ['x83', 'bepreist'] } },
    ],
  };
  w = connect(w, lv, 'a');
  useStore.setState({ workflow: w });
  await s().generateLv();
}

beforeEach(async () => {
  await demo();
}, 60_000);

describe('Stand sichern (by hand)', () => {
  it('takes a Stand of the main LV with its name, marks the project unsaved and writes one log line, no undo step', () => {
    useStore.setState({ dirty: false, saved: true });
    const undo = project().history.undo.length;
    const r = s().lvStandSave('Vor der Besprechung');
    expect(r.ok, JSON.stringify(r)).toBe(true);
    const stands = lvStandsOf(project(), main());
    expect(stands).toHaveLength(1);
    expect(stands[0]).toMatchObject({
      id: 's1',
      name: 'Vor der Besprechung',
      origin: 'von-hand',
      block: main(),
    });
    expect(stands[0]?.positions.length).toBe(live().length);
    expect(s().dirty).toBe(true);
    expect(s().saved).toBe(false);
    expect(project().history.undo.length).toBe(undo);
    expect(project().log[0]?.text).toContain('Stand „Vor der Besprechung“ gesichert (von Hand');
  });

  it('is refused without a name', () => {
    expect(s().lvStandSave('  ')).toEqual({ ok: false, reason: 'Ein Stand braucht einen Namen.' });
    expect(project().lvStands ?? []).toEqual([]);
  });
});

describe('a Stand at „LV ausgeben“', () => {
  it('„Schreiben“ of the block takes one for the LV behind it; a second format of the same LV takes none', async () => {
    expect(lvBlockBehind(s().workflow, 'a')).toBe(main());
    const r = await s().outputWrite('a', { format: 'x83' });
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(r.ok && r.text).toContain('Stand „LV ausgegeben:');
    const stands = lvStandsOf(project(), main());
    expect(stands).toHaveLength(1);
    expect(stands[0]?.origin).toBe('lv-ausgeben');
    expect(stands[0]?.file).toMatch(/\.x83$/i);
    expect((await s().outputWrite('a', { format: 'bepreist' })).ok).toBe(true);
    expect(lvStandsOf(project(), main())).toHaveLength(1);
  });

  it('the Export-Station takes one of the main LV', async () => {
    s().openExport();
    s().setExport({ format: 'x83' });
    await s().runExport();
    expect(lvStandsOf(project(), main()).map((x) => x.origin)).toEqual(['lv-ausgeben']);
  });

  it('a file of „LV ausgeben“ handed out takes one; a file of another block none', () => {
    expect(s().lvStandsAtHandOut([{ file: { block: main(), name: 'LV.x81' } }])).toEqual([]);
    const r = s().lvStandsAtHandOut([
      { file: { block: 'a', name: 'LV.x83' } },
      { file: { block: 'a', name: 'LV.pdf' } },
    ]);
    expect(r).toHaveLength(1);
    expect(lvStandsOf(project(), main())[0]).toMatchObject({
      origin: 'lv-ausgeben',
      file: 'LV.x83, LV.pdf',
    });
  });
});

describe('against the last Stand', () => {
  it('a Stand stays as it was after edits and runs; a second run marks exactly what changed and keeps the manual layer', async () => {
    expect(s().lvStandSave('Versand 1').ok).toBe(true);
    const kept = structuredClone(lvStandsOf(project(), main()));
    expect(lvChangesNow(s(), main())?.byKey.size).toBe(0);

    const generated = live().filter((p) => p.contributions.length > 0);
    const a = generated[0] as Position;
    const gone = generated[1] as Position;
    s().requestUnlock({ positionKey: a.key, field: 'quantity' });
    s().applyManualValue(123.45, 'Aufmaß vor Ort (fiktiv)');
    expect(s().deletePositions([gone.key], 'entfällt (fiktiv)').ok).toBe(true);
    const inserted = s().insertPosition(
      { title: a.title },
      { shortText: 'Zusatzleistung von Hand', unit: 'St', quantity: 2 },
    );
    expect(inserted.ok).toBe(true);
    const fresh = inserted.ok ? (inserted.keys[0] as string) : '';

    // The second run: the manual layer stays (carryManual), the Stand does not move.
    await s().generateLv({ force: true });
    expect(project().positions.find((p) => p.key === a.key)?.overrides.quantity?.value).toBe(
      123.45,
    );
    expect(project().positions.find((p) => p.key === fresh)).toBeTruthy();
    expect(lvStandsOf(project(), main())).toEqual(kept);

    const c = lvChangesNow(s(), main());
    if (!c) throw new Error('kein Stand');
    expect([...c.byKey.keys()].sort()).toEqual([a.key, fresh].sort());
    expect(c.byKey.get(a.key)).toMatchObject({ status: 'geaendert', differences: ['menge'] });
    expect(c.byKey.get(fresh)?.status).toBe('neu');
    expect(c.gone.map((p) => p.key)).toEqual([gone.key]);
    expect(c.stand.name).toBe('Versand 1');

    // Undo takes back the LV edits, never the Stand.
    s().undoLv();
    s().undoLv();
    s().undoLv();
    expect(lvStandsOf(project(), main())).toEqual(kept);
  });
});
