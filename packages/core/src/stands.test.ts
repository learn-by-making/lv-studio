import type { SourceStand } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  activateStandIn,
  appendStand,
  compareStands,
  contentDateFromName,
  defaultKeyColumns,
  nextStandId,
  removeStand,
  setContentDate,
  standsOfSource,
  withFirstStand,
} from './stands.js';

const ROOMS = { kind: 'raumliste' } as const;
const DOORS = { kind: 'tuerliste' } as const;
const tableA = { header: ['Nr', 'Fläche'], rows: [['1.01', '20']] };
const tableB = { header: ['Nr', 'Fläche'], rows: [['1.01', '21'], ['1.02', '9']] };

describe('appendStand', () => {
  it('the first file of a source is Stand 1, active', () => {
    const r = appendStand([], ROOMS, { fileName: 'R.xlsx', checksum: 'a', size: 10, table: tableA });
    expect(r.outcome).toBe('new');
    expect(r.stands).toEqual([{ id: 'stand-1', source: ROOMS, active: true, fileName: 'R.xlsx', checksum: 'a', size: 10, table: tableA }]);
  });

  it('carries the link to the copy in the project folder (gbn/20); an old Stand coming back gets one, never a second', () => {
    const link = (n: string) => ({ path: `01_Grundlagen/Raumlisten/${n}.xlsx`, sha256: n.repeat(64), size: 1 });
    const one = appendStand([], ROOMS, { fileName: 'R.xlsx', checksum: 'a', file: link('a') });
    expect(one.stand.file).toEqual(link('a'));
    const unlinked = appendStand(one.stands, ROOMS, { fileName: 'R2.xlsx', checksum: 'b' }).stands;
    const back = appendStand(unlinked, ROOMS, { fileName: 'R.xlsx', checksum: 'a', file: link('c') });
    expect(back.outcome).toBe('reactivated');
    expect(back.stand.file).toEqual(link('a'));
    const two = appendStand(back.stands, ROOMS, { fileName: 'R2.xlsx', checksum: 'b', file: link('b') });
    expect(two.outcome).toBe('reactivated');
    expect(two.stand.file).toEqual(link('b'));
  });

  it('a second, different file becomes active and the first stays, inactive, with its table', () => {
    const one = appendStand([], ROOMS, { fileName: 'R.xlsx', checksum: 'a', table: tableA }).stands;
    const r = appendStand(one, ROOMS, { fileName: 'R2.xlsx', checksum: 'b', table: tableB });
    expect(r.outcome).toBe('new');
    expect(r.stand.id).toBe('stand-2');
    expect(r.stands.map((s) => [s.id, s.active])).toEqual([['stand-1', false], ['stand-2', true]]);
    expect(r.stands[0]?.table).toEqual(tableA);
  });

  it('the same checksum as the active Stand: no new Stand, `same`', () => {
    const one = appendStand([], ROOMS, { fileName: 'R.xlsx', checksum: 'a' }).stands;
    const r = appendStand(one, ROOMS, { fileName: 'R-umbenannt.xlsx', checksum: 'a' });
    expect(r.outcome).toBe('same');
    expect(r.stands).toEqual(one);
    expect(r.stand.id).toBe('stand-1');
  });

  it('the checksum of an older Stand reactivates it, no duplicate; its load time and content date stay', () => {
    let stands = appendStand([], ROOMS, { fileName: 'R.xlsx', checksum: 'a', loadedAt: 'T1', table: tableA }).stands;
    stands = setContent(stands, 'stand-1', '2026-10-01');
    stands = appendStand(stands, ROOMS, { fileName: 'R2.xlsx', checksum: 'b', loadedAt: 'T2' }).stands;
    const r = appendStand(stands, ROOMS, { fileName: 'R.xlsx', checksum: 'a', loadedAt: 'T3', table: tableA });
    expect(r.outcome).toBe('reactivated');
    expect(r.stands).toHaveLength(2);
    expect(r.stands.map((s) => [s.id, s.active])).toEqual([['stand-1', true], ['stand-2', false]]);
    expect(r.stand).toMatchObject({ id: 'stand-1', loadedAt: 'T1', contentDate: '2026-10-01' });
  });

  it('a Stand without a checksum equals nothing', () => {
    const one = appendStand([], ROOMS, { fileName: 'R.xlsx' }).stands;
    expect(appendStand(one, ROOMS, { fileName: 'R.xlsx' }).outcome).toBe('new');
    const withSum = appendStand([], ROOMS, { fileName: 'R.xlsx', checksum: 'a' }).stands;
    expect(appendStand(withSum, ROOMS, { fileName: 'R.xlsx' }).outcome).toBe('new');
  });

  it('sources are apart: the same checksum in another source is a new Stand there; ids run over the project', () => {
    const one = appendStand([], ROOMS, { checksum: 'a' }).stands;
    const r = appendStand(one, DOORS, { checksum: 'a' });
    expect(r.outcome).toBe('new');
    expect(r.stand.id).toBe('stand-2');
    expect(r.stands.every((s) => s.active)).toBe(true);
  });

  it('a block with one file is one source: a renamed file is a new Stand of it', () => {
    const block = { kind: 'bausteindatei', block: 'k-1' } as const;
    const one = appendStand([], block, { fileName: 'Kosten V1.xlsx', checksum: 'a' }).stands;
    const r = appendStand(one, block, { fileName: 'Kosten V2.xlsx', checksum: 'b' });
    expect(r.stands.map((s) => [s.fileName, s.active])).toEqual([['Kosten V1.xlsx', false], ['Kosten V2.xlsx', true]]);
    // A named file of the same block is another source.
    expect(appendStand(r.stands, { ...block, file: 'Kosten V2.xlsx' }, { checksum: 'b' }).outcome).toBe('new');
  });
});

function setContent(stands: SourceStand[], id: string, date: string): SourceStand[] {
  const r = setContentDate(stands, id, date);
  if (!r.ok) throw new Error(r.reason);
  return r.stands;
}

describe('nextStandId, removeStand, activateStandIn, setContentDate, standsOfSource', () => {
  const stands: SourceStand[] = [
    { id: 'stand-1', source: ROOMS, active: false },
    { id: 'stand-4', source: DOORS, active: true },
    { id: 'stand-2', source: ROOMS, active: true },
  ];

  it('the next id is one above the highest', () => {
    expect(nextStandId([])).toBe('stand-1');
    expect(nextStandId(stands)).toBe('stand-5');
  });

  it('only a Stand that is not active can be removed', () => {
    expect(removeStand(stands, 'stand-2')).toEqual({ ok: false, reason: 'active' });
    expect(removeStand(stands, 'stand-9')).toEqual({ ok: false, reason: 'unknown' });
    const r = removeStand(stands, 'stand-1');
    expect(r.ok && r.stands.map((s) => s.id)).toEqual(['stand-4', 'stand-2']);
  });

  it('activating a Stand makes the former active one of its source inactive, other sources stay', () => {
    const r = activateStandIn(stands, 'stand-1');
    if (!r.ok) throw new Error('refused');
    expect(r.before?.id).toBe('stand-2');
    expect(r.stands.map((s) => [s.id, s.active])).toEqual([['stand-1', true], ['stand-4', true], ['stand-2', false]]);
  });

  it('a content date is set, cleared, and refused when it does not exist', () => {
    const set = setContent(stands, 'stand-1', '2026-11-18');
    expect(set[0]?.contentDate).toBe('2026-11-18');
    const cleared = setContentDate(set, 'stand-1', undefined);
    expect(cleared.ok && cleared.stands[0]).not.toHaveProperty('contentDate');
    expect(setContentDate(stands, 'stand-1', '2026-02-30')).toEqual({ ok: false, reason: 'invalid-date' });
    expect(setContentDate(stands, 'stand-1', '18.11.2026')).toEqual({ ok: false, reason: 'invalid-date' });
    expect(setContentDate(stands, 'stand-7', '2026-11-18')).toEqual({ ok: false, reason: 'unknown' });
  });

  it('the Stände of one source come newest first', () => {
    expect(standsOfSource(stands, ROOMS).map((s) => s.id)).toEqual(['stand-2', 'stand-1']);
  });
});

describe('contentDateFromName', () => {
  it.each([
    ['Raumliste 2026-11-18.xlsx', '2026-11-18'],
    ['Raumliste_20261118.csv', '2026-11-18'],
    ['Raumliste Stand 18.11.2026.xlsx', '2026-11-18'],
    ['Raumliste-18-11-2026.xlsx', '2026-11-18'],
    ['Raumliste 1.2.2026.xlsx', '2026-02-01'],
    ['2026-11-18 Raumliste 18.11.2026.xlsx', '2026-11-18'],
  ])('%s → %s', (name, date) => {
    expect(contentDateFromName(name)).toBe(date);
  });

  it.each([
    ['Raumliste.xlsx'],
    ['Raumliste 2026-11-18 und 2026-11-20.xlsx'],
    ['Raumliste 2026-02-30.xlsx'],
    ['Raumliste 31.04.2026.xlsx'],
    ['Raumliste 20261318.xlsx'],
    ['Projekt 123456789.xlsx'],
  ])('%s → none', (name) => {
    expect(contentDateFromName(name)).toBeUndefined();
  });
});

describe('defaultKeyColumns', () => {
  const mapped = (field: string) => [
    { column: 'Bez.', field: 'name', confidence: 'high' as const },
    { column: 'Nr.', field, confidence: 'high' as const },
  ];
  it('the column mapped to the number field of the kind', () => {
    expect(defaultKeyColumns({ source: ROOMS, mapping: mapped('number') })).toEqual(['Nr.']);
    expect(defaultKeyColumns({ source: DOORS, mapping: mapped('id') })).toEqual(['Nr.']);
    expect(defaultKeyColumns({ source: { kind: 'einbauten' }, mapping: mapped('id') })).toEqual(['Nr.']);
    expect(defaultKeyColumns({ source: { kind: 'liste' }, mapping: mapped('nummer') })).toEqual(['Nr.']);
    expect(defaultKeyColumns({ source: { kind: 'mengenfaecher' }, mapping: { id: 'Bauteil-Nr', quantities: [] } })).toEqual(['Bauteil-Nr']);
  });

  it('none where the mapping does not say it: never a positional fallback', () => {
    expect(defaultKeyColumns({ source: ROOMS, mapping: mapped('height') })).toEqual([]);
    expect(defaultKeyColumns({ source: ROOMS })).toEqual([]);
    expect(defaultKeyColumns({ source: { kind: 'mengenfaecher' }, mapping: { id: '' } })).toEqual([]);
    expect(defaultKeyColumns({ source: { kind: 'ifc' }, mapping: mapped('number') })).toEqual([]);
  });
});

describe('compareStands', () => {
  it('compares the stored tables by key', () => {
    const r = compareStands({ table: tableA }, { table: tableB }, ['Nr']);
    if (!r.ok) throw new Error('no comparison');
    expect(r.diff.changed.map((c) => c.key)).toEqual([['1.01']]);
    expect(r.diff.added.map((x) => x.cells.Nr)).toEqual(['1.02']);
  });

  it('a Stand without a stored table is named, never compared as empty', () => {
    expect(compareStands({}, { table: tableB }, [])).toEqual({ ok: false, reason: 'no-content', without: ['a'] });
    expect(compareStands({}, {}, [])).toEqual({ ok: false, reason: 'no-content', without: ['a', 'b'] });
  });
});

describe('withFirstStand: a source with data but no Stand gets Stand 1 as the migration makes it', () => {
  const data = {
    rooms: [{ id: '1.01' }],
    sourceFile: 'Raumliste.csv',
    mapping: [{ column: 'Nr', field: 'number', confidence: 'high' }],
    inputs: [{ id: 'i', fileName: 'Raumliste.csv', kind: 'csv', importedAt: 'T0', checksum: 'c0', byteLength: 5 }],
    workState: { blockFiles: { 'k-1': [{ name: 'alt.xlsx', text: 'x' }, { name: 'neu.xlsx', text: 'y' }] }, workflow: { blocks: [{ id: 'k-1', definition: 'liste', config: { listType: 'kosten' } }] } },
  };

  it('adds Stand 1 with the record’s facts, then the import appends Stand 2', () => {
    const first = withFirstStand([], data, ROOMS);
    expect(first).toEqual([
      {
        id: 'stand-1',
        source: ROOMS,
        active: true,
        fileName: 'Raumliste.csv',
        loadedAt: 'T0',
        checksum: 'c0',
        size: 5,
        mapping: data.mapping,
      },
    ]);
    const r = appendStand(first, ROOMS, { fileName: 'Raumliste 2.csv', checksum: 'c1' });
    expect(r.stands.map((s) => [s.id, s.active])).toEqual([['stand-1', false], ['stand-2', true]]);
  });

  it('leaves Stände that exist, and adds nothing for a source without data', () => {
    const existing: SourceStand[] = [{ id: 'stand-3', source: ROOMS, active: true }];
    expect(withFirstStand(existing, data, ROOMS)).toEqual(existing);
    expect(withFirstStand([], data, DOORS)).toEqual([]);
  });

  it('a block with one file: one source, the file it holds (the last)', () => {
    expect(withFirstStand([], data, { kind: 'bausteindatei', block: 'k-1' })).toEqual([
      { id: 'stand-1', source: { kind: 'bausteindatei', block: 'k-1' }, active: true, fileName: 'neu.xlsx' },
    ]);
  });
});
