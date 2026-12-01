import { emptyProject, OutputRecord, type Position, type Project } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { changesSince, summarise } from './changes.js';
import { byteLengthOf, matchesChecksum, sha256Text } from './checksum.js';
import {
  existingFor,
  findByChecksum,
  fingerprint,
  markSent,
  originOf,
  recordInput,
  recordOutput,
  retained,
  sentRecords,
} from './lineage.js';
import { inputFileName, isDisposable, outputFileName, slug } from './naming.js';

function position(oz: string, quantity: number, shortText: string): Position {
  return {
    key: `k:${oz}`,
    oz,
    title: oz.split('.')[1] as string,
    unit: 'm²',
    source: { shortText, longText: '', quantity },
    unitPrice: 10,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
  };
}

function projectWith(positions: Position[]): Project {
  return {
    ...emptyProject('Bürohaus Lindenhof'),
    sourceFile: 'Raumliste.xlsx',
    sourceRevision: 1,
    positions,
  };
}

const BASE = [
  position('1.01.0010', 688.8, 'Zementestrich'),
  position('1.02.0010', 1530.39, 'Kalkgipsputz Wand'),
  position('1.05.0010', 236.0, 'Teppichboden'),
];

describe('naming', () => {
  it('leads with a sortable timestamp and never says "final"', () => {
    const name = outputFileName({
      label: 'LV_X83',
      extension: 'x83',
      date: new Date(2026, 9, 6, 15, 10),
      qualifier: 'Muster GmbH',
    });
    expect(name).toBe('2026-10-06_1510_LV_X83__Muster-GmbH.x83');
  });

  it('keeps German letters and drops what a file system dislikes', () => {
    expect(slug('Bürohaus Lindenhof / Süd')).toBe('Bürohaus-Lindenhof-Süd');
    expect(slug('a//b::c')).toBe('a-b-c');
  });

  it('works without a qualifier and tolerates a dotted extension', () => {
    const name = outputFileName({
      label: 'Mengenermittlung',
      extension: '.csv',
      date: new Date(2026, 9, 6, 9, 5),
    });
    expect(name).toBe('2026-10-06_0905_Mengenermittlung.csv');
  });

  it('stamps incoming files the same way, keeping their extension', () => {
    expect(inputFileName('Raumliste Lindenhof.xlsx', new Date(2026, 8, 28, 8, 0))).toBe(
      '2026-09-28_0800_Raumliste-Lindenhof.xlsx',
    );
  });

  it('only drafts are disposable (the purpose is a fact, not a folder)', () => {
    expect(isDisposable('arbeitsstand')).toBe(true);
    expect(isDisposable('versendet')).toBe(false);
    expect(isDisposable('schnittstelle')).toBe(false);
  });
});

describe('checksums', () => {
  it('is stable and distinguishes a single changed character', async () => {
    const a = await sha256Text('<GAEB>…</GAEB>');
    expect(a).toBe(await sha256Text('<GAEB>…</GAEB>'));
    expect(a).not.toBe(await sha256Text('<GAEB>.</GAEB>'));
    expect(a).toHaveLength(64);
  });

  it('counts bytes, not characters', () => {
    expect(byteLengthOf('abc')).toBe(3);
    expect(byteLengthOf('Bürohaus')).toBe(9);
  });

  it('refuses to call an empty record a match', () => {
    expect(matchesChecksum('', '')).toBe(false);
    expect(matchesChecksum('abc', 'abc')).toBe(true);
  });
});

describe('recording a produced file', () => {
  const project = projectWith(BASE);

  it('captures the project state the file came from', async () => {
    const record = await recordOutput(project, 9, {
      id: 'o1',
      fileName: '2026-10-06_1432_LV_X83.x83',
      kind: 'x83',
      purpose: 'arbeitsstand',
      content: '<GAEB/>',
      createdAt: '2026-10-06T14:32:00.000Z',
      folder: '03_Bodenbelag/1_Ausschreibung/LV/2026-10-06_Export',
    });

    expect(record.folder).toBe('03_Bodenbelag/1_Ausschreibung/LV/2026-10-06_Export');
    expect(record.origin).toMatchObject({
      sourceFile: 'Raumliste.xlsx',
      sourceRevision: 1,
      unconfirmedRules: 9,
      manualValues: 0,
      openConflicts: 0,
    });
    expect(record.origin.positions).toHaveLength(3);
    expect(record.checksum).toHaveLength(64);
    expect(record.sentAt).toBeUndefined();
  });

  it('records no folder when the file only went to downloads', async () => {
    const record = await recordOutput(project, 0, {
      id: 'o2',
      fileName: 'x.x83',
      kind: 'x83',
      purpose: 'arbeitsstand',
      content: 'x',
      createdAt: '2026-10-06T14:32:00.000Z',
      folder: null,
    });
    expect(record.folder).toBeNull();
  });

  it('stamps the moment when the purpose is "sent" from the start', async () => {
    const record = await recordOutput(project, 0, {
      id: 'o3',
      fileName: 'x.x83',
      kind: 'x83',
      purpose: 'versendet',
      content: 'x',
      createdAt: '2026-10-06T15:10:00.000Z',
      folder: '03_Bodenbelag/1_Ausschreibung/LV/2026-10-06_Export',
      recipient: 'Muster GmbH',
    });
    expect(record).toMatchObject({
      folder: '03_Bodenbelag/1_Ausschreibung/LV/2026-10-06_Export',
      recipient: 'Muster GmbH',
      sentAt: '2026-10-06T15:10:00.000Z',
    });
  });

  it('counts manual values and open conflicts into the origin', () => {
    const edited: Position = {
      ...BASE[0]!,
      overrides: {
        quantity: { value: 700, original: 688.8, date: 'x', reason: 'Aufmaß' },
      },
      conflicts: { quantity: { source: 690, manual: 700 } },
    };
    const origin = originOf(projectWith([edited, BASE[1]!]), 3);
    expect(origin).toMatchObject({ manualValues: 1, openConflicts: 1, unconfirmedRules: 3 });
  });
});

describe('marking a file as sent afterwards', () => {
  it('records who got it; the file stays where it lies (no folder for sent files)', async () => {
    const draft = await recordOutput(projectWith(BASE), 0, {
      id: 'o1',
      fileName: 'x.x83',
      kind: 'x83',
      purpose: 'arbeitsstand',
      content: '<GAEB/>',
      createdAt: '2026-10-06T14:32:00.000Z',
      folder: '03_Bodenbelag/1_Ausschreibung/LV/2026-10-06_Export',
    });

    const sent = markSent(draft, 'Muster GmbH', '2026-10-06T15:10:00.000Z');
    expect(sent).toMatchObject({
      purpose: 'versendet',
      folder: '03_Bodenbelag/1_Ausschreibung/LV/2026-10-06_Export',
      recipient: 'Muster GmbH',
      sentAt: '2026-10-06T15:10:00.000Z',
    });
    // The evidence is the same bytes — the checksum must not move.
    expect(sent.checksum).toBe(draft.checksum);
    expect(sent.origin).toEqual(draft.origin);
  });

  it('leaves a downloaded file without a folder', async () => {
    const draft = await recordOutput(projectWith(BASE), 0, {
      id: 'o1',
      fileName: 'x.x83',
      kind: 'x83',
      purpose: 'arbeitsstand',
      content: 'x',
      createdAt: '2026-10-06T14:32:00.000Z',
      folder: null,
    });
    expect(markSent(draft, 'Wer', 'jetzt').folder).toBeNull();
  });

  it('reads an old record that names one of the old folders, and leaves its folder as written', async () => {
    const draft = await recordOutput(projectWith(BASE), 0, {
      id: 'o1',
      fileName: 'x.x83',
      kind: 'x83',
      purpose: 'arbeitsstand',
      content: 'x',
      createdAt: '2026-10-06T14:32:00.000Z',
      folder: null,
    });
    for (const old of ['ausgang', 'versendet', 'schnittstelle']) {
      const record = OutputRecord.parse({ ...draft, folder: old });
      expect(record.folder).toBe(old);
      expect(markSent(record, 'Wer', 'jetzt').folder).toBe(old);
    }
  });
});

describe('what must be kept', () => {
  it('separates records from disposable drafts, newest first', async () => {
    const project = projectWith(BASE);
    const make = (
      id: string,
      purpose: 'arbeitsstand' | 'versendet' | 'schnittstelle',
      at: string,
    ) =>
      recordOutput(project, 0, {
        id,
        fileName: `${id}.x83`,
        kind: 'x83',
        purpose,
        content: id,
        createdAt: at,
        folder: '03_Bodenbelag/1_Ausschreibung/LV/2026-10-06_Export',
      });

    const outputs = await Promise.all([
      make('a', 'arbeitsstand', '2026-10-01T10:00:00.000Z'),
      make('b', 'versendet', '2026-10-02T10:00:00.000Z'),
      make('c', 'schnittstelle', '2026-10-03T10:00:00.000Z'),
    ]);

    expect(retained(outputs).map((o) => o.id)).toEqual(['c', 'b']);
    expect(sentRecords(outputs).map((o) => o.id)).toEqual(['b']);
  });
});

describe('avoiding duplicate work', () => {
  it('finds an existing file from exactly the same state', async () => {
    const project = projectWith(BASE);
    const record = await recordOutput(project, 0, {
      id: 'o1',
      fileName: 'x.x83',
      kind: 'x83',
      purpose: 'arbeitsstand',
      content: 'x',
      createdAt: '2026-10-06T14:32:00.000Z',
      folder: '03_Bodenbelag/1_Ausschreibung/LV/2026-10-06_Export',
    });

    expect(existingFor([record], 'x83', originOf(project, 0))?.id).toBe('o1');
    // A different kind from the same state is not the same file.
    expect(existingFor([record], 'csv', originOf(project, 0))).toBeUndefined();
    // And a changed LV is a different state.
    const moved = projectWith([position('1.01.0010', 700, 'Zementestrich'), BASE[1]!, BASE[2]!]);
    expect(existingFor([record], 'x83', originOf(moved, 0))).toBeUndefined();
  });

  it('recognises a file that was already taken in, by its bytes', () => {
    const input = recordInput({
      id: 'i1',
      fileName: 'Raumliste.xlsx',
      kind: 'xlsx',
      importedAt: '2026-09-28T08:00:00.000Z',
      checksum: 'abc123',
      byteLength: 100,
    });
    expect(findByChecksum([input], 'abc123')?.id).toBe('i1');
    expect(findByChecksum([input], 'other')).toBeUndefined();
  });

  it('can pair a returned file with the template it answers', () => {
    const back = recordInput({
      id: 'i2',
      fileName: 'Aufmass_ausgefuellt.xlsx',
      kind: 'xlsx',
      importedAt: '2026-10-09T09:15:00.000Z',
      checksum: 'def',
      byteLength: 100,
      answerTo: 'o-vorlage',
    });
    expect(back.answerTo).toBe('o-vorlage');
  });
});

describe('what changed since the file went out', () => {
  async function sentRecord(positions: Position[]) {
    return recordOutput(projectWith(positions), 0, {
      id: 'o1',
      fileName: 'x.x83',
      kind: 'x83',
      purpose: 'versendet',
      content: 'x',
      createdAt: '2026-10-06T15:10:00.000Z',
      folder: '03_Bodenbelag/1_Ausschreibung/LV/2026-10-06_Export',
      recipient: 'Muster GmbH',
    });
  }

  it('says nothing moved when nothing moved', async () => {
    const record = await sentRecord(BASE);
    const changes = changesSince(record, BASE);
    expect(changes.total).toBe(0);
    expect(changes.unchanged).toBe(3);
    expect(summarise(changes)).toBe('unverändert');
  });

  it('finds a changed quantity and names the field', async () => {
    const record = await sentRecord(BASE);
    const now = [position('1.01.0010', 700, 'Zementestrich'), BASE[1]!, BASE[2]!];
    const changes = changesSince(record, now);

    expect(changes.changed).toHaveLength(1);
    expect(changes.changed[0]).toMatchObject({
      oz: '1.01.0010',
      before: '688,80 m²',
      after: '700,00 m²',
      fields: ['Menge'],
    });
    expect(summarise(changes)).toBe('1 geändert');
  });

  it('finds added and removed positions', async () => {
    const record = await sentRecord(BASE);
    const now = [BASE[0]!, BASE[2]!, position('1.05.0030', 12, 'Kautschuk')];
    const changes = changesSince(record, now);

    expect(changes.added.map((c) => c.oz)).toEqual(['1.05.0030']);
    expect(changes.removed.map((c) => c.oz)).toEqual(['1.02.0010']);
    expect(summarise(changes)).toBe('1 neu, 1 entfallen');
  });

  it('reads a renumbered position as removed plus added — as the recipient would', async () => {
    const record = await sentRecord(BASE);
    const now = [position('1.01.0020', 688.8, 'Zementestrich'), BASE[1]!, BASE[2]!];
    const changes = changesSince(record, now);
    expect(changes.removed.map((c) => c.oz)).toEqual(['1.01.0010']);
    expect(changes.added.map((c) => c.oz)).toEqual(['1.01.0020']);
  });

  it('notices a reworded short text, not just a number', async () => {
    const record = await sentRecord(BASE);
    const now = [position('1.01.0010', 688.8, 'Zementestrich CT-C25-F4'), BASE[1]!, BASE[2]!];
    expect(changesSince(record, now).changed[0]?.fields).toEqual(['Kurztext']);
  });

  it('ignores positions that fell away, since those are not in the LV any more', () => {
    const removedPosition: Position = { ...BASE[2]!, flags: { isRemoved: true } };
    expect(fingerprint([BASE[0]!, removedPosition])).toHaveLength(1);
  });

  it('reports several moved fields at once', async () => {
    const record = await sentRecord(BASE);
    const now = [position('1.01.0010', 700, 'Anderer Text'), BASE[1]!, BASE[2]!];
    expect(changesSince(record, now).changed[0]?.fields).toEqual(['Menge', 'Kurztext']);
  });
});
