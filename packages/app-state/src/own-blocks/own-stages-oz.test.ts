// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { carryManual, generateInto, setOverride } from '@lv-studio/core';
import { readZipStored } from '@lv-studio/datei';
import {
  fromSourceTable,
  readBlock,
  type OwnBlock,
  execute,
  setSharing,
} from '@lv-studio/eigene-bausteine';
import { beforeEach, describe, expect, it } from 'vitest';
import { positionKindNotExportiert, useStore } from '../store.js';
import { ownLibraryForget } from './own-blocks.js';
import { ozPreview } from './own-oz-preview.js';

const text = (path: string) =>
  readFileSync(
    fileURLToPath(new NodeURL(`../../../../beispiele/${path}`, import.meta.url)),
  ).toString('utf-8');
const read = (t: string): OwnBlock => {
  const r = readBlock(t);
  if (!r.ok) throw new Error(r.error);
  return r.block;
};
const DOORS = read(text('eigene-bausteine/buero-muster.tueren-zu-lv-1.0.0.lvbaustein.json'));
const LIST = fromSourceTable(
  {
    header: ['Tür-Nr.', 'Typ', 'Material', 'Breite [m]', 'Höhe [m]', 'Feuerschutz'],
    rows: [
      ['T1', 'Innentür', 'Holz', '0,885', '2,135', ''],
      ['T2', 'Innentür', 'Holz', '0,885', '2,135', ''],
      ['T3', 'Innentür', 'Stahl', '1,01', '2,135', ''],
      ['T4', 'Außentür', 'Alu', '1,26', '2,26', ''],
    ],
  },
  'tueren.csv',
);
const s = () => useStore.getState();

beforeEach(() => {
  ownLibraryForget();
  useStore.setState({ ownBlockLibrary: [], ownBlocksProject: [] });
  s().newProject();
});

describe('Vorschau mit der OZ des fertigen LV', () => {
  const run = execute(DOORS, [LIST]);
  const result = run.positions;
  if (!result) throw new Error('keine Positionen');

  it('ohne LV: Titel · Nummer und der Satz „OZ wird beim Übernehmen vergeben“', () => {
    const v = ozPreview(result, null, 'eigen:buero-muster.tueren-zu-lv:');
    expect(v.withLv).toBe(false);
    expect(v.hint).toContain('OZ wird beim Übernehmen vergeben');
    expect(v.rows.map((z) => z.oz)).toEqual(['01 · 0010', '01 · 0020', '02 · 0010']);
    expect(s().ownBlockOzPreview(DOORS, run)?.withLv).toBe(false);
  });

  it('mit LV: echte OZ um fremde Positionen herum; neu / aktualisiert / Konflikt', () => {
    // An LV with another generator's position in title 01 at 01.0010 …
    const foreign = generateInto(
      {
        titles: [{ key: '01', name: 'Innentüren' }],
        proposals: [
          {
            key: 'flaechen:boden',
            titleKey: '01',
            titleName: 'Innentüren',
            positionNumber: '0010',
            unit: 'm²',
            shortText: 'Fremde Position',
            longText: '',
            quantity: 3,
            unitPrice: null,
            contributions: [],
            skipped: [],
            formula: '',
          },
        ],
        warnings: [],
      },
      { moduleKey: 'flaechen' },
    );
    // … and this block's earlier run, one position with a manual short text.
    const earlier = generateInto(result, { moduleKey: 'eigen' });
    const first = earlier.positions[0];
    if (!first) throw new Error('leer');
    const manual = setOverride(
      first,
      'shortText',
      'Mein Kurztext',
      'Büro-Wortlaut',
      '2026-10-22T10:00:00Z',
      1,
    ).position;
    const lv = carryManual(
      {
        titles: foreign.titles,
        positions: [...foreign.positions, manual, ...earlier.positions.slice(1)],
      },
      [],
    );

    // The block now says something else about the first and the last position.
    const different = {
      ...result,
      proposals: result.proposals.map((p, i) =>
        i === 0 ? { ...p, shortText: 'Innentür Holz, neu' } : i === 2 ? { ...p, quantity: 5 } : p,
      ),
    };
    const v = ozPreview(different, lv, 'eigen:buero-muster.tueren-zu-lv:');
    expect(v.withLv).toBe(true);
    const status = Object.fromEntries(v.rows.map((z) => [z.shortText, [z.status, z.oz]]));
    // 01.0010 belongs to the other generator: the block's position moves on.
    expect(v.rows.every((z) => z.oz !== '1.01.0010' && z.oz !== '01.0010')).toBe(true);
    expect(status['Innentür Holz, neu']?.[0]).toBe('konflikt');
    expect(Object.values(status).map((x) => x[0])).toEqual(
      expect.arrayContaining(['konflikt', 'unveraendert', 'aktualisiert']),
    );
    expect(v.rows.find((z) => z.status === 'aktualisiert')?.reason).toContain('Menge');
    expect(v.rows[0]?.titleName).toBeTruthy();
    // Nothing changed in the LV handed in.
    expect(lv.positions.find((p) => p.key === first.key)?.overrides.shortText?.value).toBe(
      'Mein Kurztext',
    );
  });
});

describe('Speichern in drei Stufen über den Store', () => {
  it('nur die Stufe ändern ersetzt die gespeicherte Fassung; interne Datei heißt nach der Ablage', () => {
    expect(s().ownBlockWithStageSave(DOORS, 'privat').ok).toBe(true);
    const r = s().ownBlockWithStageSave(DOORS, 'team');
    expect(r.ok).toBe(true);
    expect(s().ownBlockLibrary).toHaveLength(1);
    expect(s().ownBlockLibrary[0]?.teilen?.sichtbarkeit).toBe('team');
    const d = s().ownBlockTeamFile(r.block);
    expect(d.path).toBe('12_Bausteine/buero-muster.tueren-zu-lv-1.0.0.lvbaustein.json');
    // Review page of the received file names level and licence.
    const p = s().ownBlockCheck(d.content);
    expect(p.ok && p.sichtbarkeitText).toContain('team — für das eigene Team, über einen gemeinsamen Ordner');
  });

  it('öffentliches Paket nur nach bestandener Prüfung', async () => {
    const without = await s().ownBlockCommunityPackage(DOORS, LIST);
    expect(without.ok).toBe(false);
    const ready = setSharing(DOORS, 'oeffentlich', {
      lizenz: 'Apache-2.0',
      beispiel: { datei: 'beispiel.csv', fiktiv: true },
    });
    expect(s().ownBlockStageCheck(ready, 'oeffentlich', LIST).ok).toBe(true);
    const merged = await s().ownBlockCommunityPackage(ready, LIST);
    expect(merged.ok).toBe(true);
    if (merged.ok) expect(Object.keys(readZipStored(merged.bytes))).toContain('LIESMICH.md');
  });
});

describe('GAEB sagt weiterhin, dass die Positionsart nicht geschrieben wird', () => {
  it('eine Bedarfsposition aus einem eigenen Baustein zählt mit', () => {
    const b: OwnBlock = {
      ...DOORS,
      teile: DOORS.teile.map((t) =>
        t.art === 'regeln'
          ? {
              ...t,
              regeln: t.regeln.map((r) => ({
                ...r,
                dann: { ...r.dann, positionsart: 'bedarf' as const },
              })),
            }
          : t,
      ),
    };
    const run = execute(b, [LIST]);
    const lv = generateInto(run.positions as NonNullable<typeof run.positions>, {
      moduleKey: 'eigen',
    });
    expect(lv.positions.every((p) => p.kind === 'bedarf')).toBe(true);
    expect(positionKindNotExportiert(lv.positions)).toContain('nicht in GAEB geschrieben');
  });
});
