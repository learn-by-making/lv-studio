import {
  defaultPrices,
  defaultRules,
  defaultTemplates,
  generate,
  parseRooms,
  takeoffBrief,
} from '@lv-studio/flaechen';
import { detect, readCsv, toTable } from '@lv-studio/import';
import {
  buildTemplate,
  mappingFromTemplate,
  recogniseTemplate,
  templateCsv,
  templateInstructions,
} from '@lv-studio/template';
import { describe, expect, it } from 'vitest';

/**
 * The round trip the whole feature exists for.
 *
 * growbyneed writes a template → a human fills it in → growbyneed reads it
 * back. Each half is easy to get right alone; it is the seam that quietly
 * breaks, which is why this test goes through the *real* CSV reader rather
 * than splitting the text by hand.
 */

const CREATED_AT = '2026-10-06T15:10:00.000Z';
const TRADES = ['plaster', 'tile', 'paint', 'floorCovering'] as const;

function flaechenTemplate() {
  return buildTemplate(takeoffBrief(TRADES, defaultRules()), {
    module: 'flaechen',
    title: 'Flächengewerke',
    project: 'Demo Haus Nord',
    createdAt: CREATED_AT,
  });
}

function encode(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

type Row = Record<string, string>;

const OFFICE: Row = {
  number: '1.01',
  name: 'Büro',
  storey: '1. OG',
  floorArea: '19,85',
  perimeter: '18,20',
  height: '2,75',
  finishFloor: 'Teppich',
  finishWall: 'Anstrich',
  finishCeiling: 'Putz',
  finishSkirting: 'Holz',
  openings: 'T 2,15',
};

const WC: Row = {
  number: '1.02',
  name: 'WC',
  storey: '1. OG',
  floorArea: '4,20',
  perimeter: '8,40',
  height: '2,75',
  finishFloor: 'Fliesen',
  finishWall: 'Wandfliesen',
  finishCeiling: 'Putz',
  finishSkirting: 'Fliesensockel',
  openings: 'T 1,80',
};

/** A filled-in template: the generated file with the example rows replaced. */
function filledIn(rows: readonly Row[] = [OFFICE, WC]): string {
  const template = flaechenTemplate();
  const lines = templateCsv(template).split('\r\n');
  const headerIndex = lines.findIndex((line) => line.startsWith('Raumnummer'));
  const header = (lines[headerIndex] as string).split(';');

  const columnOf = (field: string) => {
    const requirement = template.fields.find((entry) => entry.field === field);
    if (!requirement) return -1;
    const name = requirement.unit
      ? `${requirement.label} [${requirement.unit}]`
      : requirement.label;
    return header.indexOf(name);
  };

  const body = rows.map((room) => {
    const cells = header.map(() => '');
    for (const [field, value] of Object.entries(room)) {
      const index = columnOf(field);
      if (index >= 0) cells[index] = value;
    }
    return cells.map((cell) => (/[";]/.test(cell) ? `"${cell}"` : cell)).join(';');
  });

  // Keep everything up to and including the header, drop the example rows.
  return [...lines.slice(0, headerIndex + 1), ...body, ''].join('\r\n');
}

/** Read a filled-in template the way the app would. */
function readBack(text: string) {
  const template = flaechenTemplate();
  const read = readCsv(encode(text));
  const headerRow = read.rows.findIndex((row) => (row[0] ?? '').trim() === 'Raumnummer');
  const table = toTable(read.rows, headerRow);
  const mapping = mappingFromTemplate(template, table.header);
  return { read, table, mapping, ...parseRooms(table, mapping) };
}

function proposalsOf(text: string) {
  const { rooms } = readBack(text);
  return generate({
    rooms,
    rules: defaultRules(),
    prices: defaultPrices(),
    templates: defaultTemplates(),
  });
}

describe('takeoff template, there and back', () => {
  it('asks for every field the chosen trades actually consume', () => {
    const fields = flaechenTemplate().fields.map((field) => field.field);
    for (const needed of ['number', 'floorArea', 'perimeter', 'height', 'openings']) {
      expect(fields).toContain(needed);
    }
  });

  it('survives the real CSV reader: separator and encoding are detected', () => {
    const read = readCsv(encode(filledIn()));
    expect(read.delimiter).toBe(';');
    expect(read.encoding).toBe('utf-8');
    expect(read.hadBom).toBe(true);
  });

  it('is recognised as our own file, so nothing has to be guessed', () => {
    const found = recogniseTemplate(readCsv(encode(filledIn())).rows);
    expect(found?.module).toBe('flaechen');
    expect(found?.rulesConfirmed).toBe(false);
  });

  it('maps every template column back to its field', () => {
    const { mapping } = readBack(filledIn());
    expect(mapping.filter((entry) => entry.field === '')).toEqual([]);
    expect(mapping.every((entry) => entry.confidence === 'profile')).toBe(true);
  });

  it('parses the rooms without a warning', () => {
    const { rooms, warnings } = readBack(filledIn());
    expect(rooms).toHaveLength(2);
    expect(warnings).toEqual([]);
  });

  it('produces traceable positions from the returned list', () => {
    const result = proposalsOf(filledIn());
    expect(result.proposals.length).toBeGreaterThan(0);
    for (const proposal of result.proposals) {
      expect(proposal.contributions.length).toBeGreaterThan(0);
      expect(proposal.formula).not.toBe('');
    }
  });
});

describe('the vocabulary the template hands out', () => {
  /**
   * The point of shipping the accepted words: wall tiles are `Wandfliesen`,
   * floor tiles are `Fliesen`, and the tile skirting is `Fliesensockel`. All
   * three read like "tiles" to a human writing a room book, and getting them
   * wrong produces no position at all — with no error anywhere.
   */
  it('names a different word for the wall than for the floor', () => {
    const vocabulary = flaechenTemplate().vocabulary;
    const wall = vocabulary.find((entry) => entry.field === 'finishWall')?.values ?? [];
    const floor = vocabulary.find((entry) => entry.field === 'finishFloor')?.values ?? [];
    expect(wall).toContain('Wandfliesen');
    expect(floor).toContain('Fliesen');
    expect(wall).not.toContain('Fliesen');
  });

  it('every word it lists really changes the result', () => {
    const template = flaechenTemplate();

    /** The whole LV in a comparable form: which position, how much. */
    const shapeOf = (room: Row) =>
      proposalsOf(filledIn([room]))
        .proposals.map((proposal) => `${proposal.key}=${proposal.quantity}`)
        .sort()
        .join('|');

    for (const entry of template.vocabulary) {
      for (const value of entry.values) {
        const withWord = shapeOf({ ...OFFICE, [entry.field]: value });
        // A word nobody would write: whatever it changes, the listed word must
        // change something else, or listing it was pointless.
        const withNonsense = shapeOf({ ...OFFICE, [entry.field]: 'Zzz-unbekannt' });
        expect(withWord, `"${value}" in ${entry.label} changes nothing`).not.toBe(withNonsense);
      }
    }
  });

  it('includes a word the calculation reads without making a position of it', () => {
    const template = flaechenTemplate();
    const ceiling = template.vocabulary.find((entry) => entry.field === 'finishCeiling');
    // `Abhangdecke` produces no ceiling position; it raises the wall height to
    // the slab. Leaving it off the sheet would lose that allowance silently.
    expect(ceiling?.values).toContain('Abhangdecke');

    const quantityOf = (room: Row, key: string) =>
      proposalsOf(filledIn([room])).proposals.find((proposal) => proposal.key === key)?.quantity;

    const plain = quantityOf({ ...OFFICE, finishCeiling: 'Putz' }, 'flaechen:plasterWall');
    const suspended = quantityOf(
      { ...OFFICE, finishCeiling: 'Abhangdecke' },
      'flaechen:plasterWall',
    );
    expect(plain).toBeGreaterThan(0);
    expect(suspended).toBeGreaterThan(plain as number);

    // The paint on the same wall does not grow: you plaster behind a suspended
    // ceiling, you do not paint behind it. So the allowance is deliberately
    // only on the plaster — and the template's "used for" column says so.
    expect(quantityOf({ ...OFFICE, finishCeiling: 'Abhangdecke' }, 'flaechen:paintWall')).toBe(
      quantityOf({ ...OFFICE, finishCeiling: 'Putz' }, 'flaechen:paintWall'),
    );
  });

  it('a plausible wrong spelling produces nothing — which is why the list is shipped', () => {
    const wrong = proposalsOf(filledIn([{ ...WC, finishWall: 'Fliesen' }]));
    expect(wrong.proposals.map((proposal) => proposal.key)).not.toContain('flaechen:wallTiles');

    const right = proposalsOf(filledIn([WC]));
    expect(right.proposals.map((proposal) => proposal.key)).toContain('flaechen:wallTiles');
  });

  it('appears in the instruction sheet, not only in the data model', () => {
    const text = templateInstructions(flaechenTemplate());
    expect(text).toContain('Wandfliesen');
    expect(text).toContain('Fliesensockel');
  });
});

describe('the template read as a foreign file', () => {
  /**
   * Belt and braces: even if the marker were missed — someone pastes the rows
   * into a fresh sheet — plain detection should still cope, because the column
   * names are the ones the synonym list knows.
   */
  it('detects the columns without the marker too', () => {
    const template = flaechenTemplate();
    const rows = readCsv(encode(filledIn())).rows.filter((row) => !(row[0] ?? '').startsWith('#'));
    const result = detect(
      rows,
      template.fields.map((field) => field.field),
    );
    expect(result.missing).toEqual([]);
  });
});
