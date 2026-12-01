import { serializeProject } from '@lv-studio/core';
import { emptyProject, type Position, type Project } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { lvJson, readSource } from './index.js';

/** The read export (`lvstudio-lv/1`) keeps the Prüfmarken set by hand (gbn/21); absent when none. */

const position = (key: string, oz: string, marks?: Position['marks']): Position => ({
  key,
  oz,
  title: '01',
  unit: 'm2',
  source: { shortText: `Position ${oz}`, longText: '', quantity: 10 },
  unitPrice: 12,
  contributions: [],
  skipped: [],
  formula: '',
  overrides: {},
  unlocked: {},
  conflicts: {},
  changes: {},
  flags: {},
  manual: true,
  ...(marks ? { marks } : {}),
});

describe('lvstudio-lv/1 keeps the Prüfmarken', () => {
  it('open and done, with field, note and times; a position without marks has no field', () => {
    const project: Project = {
      ...emptyProject('Prüfmarken'),
      titles: [{ key: '01', name: 'Boden' }],
      positions: [
        position('a', '01.0010', [
          { id: 'm1', field: 'quantity', note: 'Aufmaß prüfen', at: '2026-11-21T08:00:00.000Z' },
          { id: 'm2', at: '2026-11-21T08:30:00.000Z', done: { at: '2026-11-21T09:00:00.000Z' } },
        ]),
        position('b', '01.0020'),
      ],
    };
    const q = readSource(serializeProject(project), 'Pruefmarken.gbn');
    if (!q.ok) throw new Error(q.grund);
    const r = lvJson(q.quelle);
    if (!r.ok) throw new Error(r.grund);
    const [a, b] = r.lv.lvs[0]?.positionen ?? [];
    expect(a?.pruefmarken).toEqual([
      { id: 'm1', feld: 'quantity', notiz: 'Aufmaß prüfen', am: '2026-11-21T08:00:00.000Z' },
      { id: 'm2', am: '2026-11-21T08:30:00.000Z', erledigt: '2026-11-21T09:00:00.000Z' },
    ]);
    expect(b).not.toHaveProperty('pruefmarken');
  });

  it('the mark „Duplikat“ (gbn/22) carries its kind as `art`', () => {
    const project: Project = {
      ...emptyProject('Duplikat'),
      titles: [{ key: '01', name: 'Boden' }],
      positions: [position('a', '01.0010', [{ id: 'm1', at: '2026-11-22T08:00:00.000Z', kind: 'duplikat' }])],
    };
    const q = readSource(serializeProject(project), 'Duplikat.gbn');
    if (!q.ok) throw new Error(q.grund);
    const r = lvJson(q.quelle);
    if (!r.ok) throw new Error(r.grund);
    expect(r.lv.lvs[0]?.positionen[0]?.pruefmarken).toEqual([{ id: 'm1', am: '2026-11-22T08:00:00.000Z', art: 'duplikat' }]);
  });
});
