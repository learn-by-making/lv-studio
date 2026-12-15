import { readFileSync } from 'node:fs';
import type { Schedule } from '@lv-studio/termine';
import { listeFromRows } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import type { AwardSchedulePayload } from './areas/overarching.js';
import { vergabeterminplanBehaviour } from './blocks/vergabeterminplan.js';
import { onWire } from './liste-read.js';
import { sheetRowsOf } from './runner-helpers.js';
import type { RunnerContext } from './runners.js';

/** The fictional Bauzeitenplan of the Grundschule Am Weidengrund. */
const NAME = '03_Bauzeitenplan_Weidengrund_Stand-2026-10-01.xlsx';
const FILE = {
  name: NAME,
  inhalt: new Uint8Array(
    readFileSync(new URL(`../../../beispiele/grundschule-weidengrund/${NAME}`, import.meta.url)),
  ),
};

async function run(context: Partial<RunnerContext>, inputs: Record<string, unknown[]>) {
  const r = vergabeterminplanBehaviour.runner?.(context as RunnerContext);
  if (!r) throw new Error('no runner');
  const out = await r({
    instance: { id: 'vtp', definition: 'vergabeterminplan', config: { heute: '2026-10-21' } },
    inputs,
  });
  return ((out.list ?? []) as AwardSchedulePayload[])[0];
}

describe('Vergabeterminplan from IN and from the project (NE8.6)', () => {
  it('reads the one Liste IN read from the Bauzeitenplan, though its Listenart is „andere“ (only a preset)', async () => {
    const { rows } = sheetRowsOf(FILE, undefined);
    const read = listeFromRows(rows, {
      name: NAME,
      listType: 'andere',
      headerRows: 1,
      columns: {},
    });
    const p = await run({}, { list: [{ ...onWire(read.liste), file: FILE }] });
    expect(p?.datei).toBe(NAME);
    expect(p?.plan.vorgaenge).toHaveLength(15);
    expect(p?.berechnung.lose.length).toBeGreaterThan(0);
  });

  it('a Liste that reads as no Bauzeitenplan is refused by its name', async () => {
    const read = listeFromRows(
      [
        ['Raum', 'Fläche [m²]'],
        ['0.01', '12'],
      ],
      { name: 'Raumliste', listType: 'raeume', headerRows: 1, columns: {} },
    );
    await expect(
      run(
        {},
        {
          list: [
            {
              ...onWire(read.liste),
              file: { name: 'Raumliste.csv', inhalt: 'Raum;Fläche [m²]\n0.01;12' },
            },
          ],
        },
      ),
    ).rejects.toThrow(/keine Liste der Art Termine/);
  });

  it('without a file it takes the project’s own Terminplan, its Vorgänge per Gewerk', async () => {
    const { rows } = sheetRowsOf(FILE, undefined);
    const read = listeFromRows(rows, {
      name: NAME,
      listType: 'termine',
      headerRows: 1,
      columns: {},
    });
    const first = await run({}, { list: [{ ...onWire(read.liste), file: FILE }] });
    const plan = first?.plan as Schedule;
    const stack = { name: 'Grundschule', trades: [], tools: { dates: plan } };
    const p = await run({ stack: () => stack } as unknown as Partial<RunnerContext>, {});
    expect(p?.datei).toBe('Terminplan des Projekts');
    expect(p?.berechnung.lose.map((l) => l.losId)).toEqual(
      first?.berechnung.lose.map((l) => l.losId),
    );
  });

  it('with neither a file nor a Terminplan of the project it says what is missing', async () => {
    await expect(run({}, {})).rejects.toThrow(/Kein Bauzeitenplan/);
  });
});
