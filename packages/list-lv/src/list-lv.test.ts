import { describe, expect, it } from 'vitest';
import { demoDoorList, demoEquipmentList } from './demo.js';
import { detectionSentence, detectList, headingScore, mapColumns, rankKinds } from './detect.js';
import {
  columnKey,
  DEFAULT_SETTINGS,
  generateFromList,
  type ListSettings,
  listColumns,
  readRows,
  renderLine,
  renderText,
  unknownPlaceholders,
} from './generate.js';
import { GENERIC_KIND, kindById } from './kinds.js';

/**
 * Any list into a bill of quantities.
 *
 * Rows that are the same become one position, and what „the same" means is
 * the planner's choice. Every column a preset has no field for is a free
 * column: it groups and appears in the text like any other. The quantity is
 * the number of rows or the sum of one column, and a missing value is never
 * counted as zero.
 */

const DOORS = kindById('tueren') as ReturnType<typeof kindById> & object;

describe('recognising the kind of list', () => {
  it('recognises a door list from its headings', () => {
    const found = detectList(demoDoorList);
    expect(found.kind.id).toBe('tueren');
    expect(found.confidence).toBeGreaterThan(0.6);
  });

  it('falls back to the free kind when nothing fits', () => {
    // An office's own equipment schedule. Not an error — it is simply a list
    // nobody has written synonyms for.
    const found = detectList(demoEquipmentList);
    expect(found.kind.id).toBe('frei');
    expect(detectionSentence(found)).toContain('Keine bekannte Listenart');
  });

  it('prefers the kind that explains more of the header', () => {
    const ranked = rankKinds(demoDoorList.header);
    expect(ranked[0]?.kind.id).toBe('tueren');
    expect(ranked[0]?.score).toBeGreaterThan(ranked[1]?.score as number);
  });

  it('does not let a short synonym claim a column it has no business in', () => {
    // „B" is a synonym for Breite. It must not win „Bemerkung".
    expect(headingScore('Bemerkung', ['B', 'Breite'])).toBeLessThan(
      headingScore('Breite [mm]', ['B', 'Breite']),
    );
  });

  it('gives a column to the better of two candidates, not to the first', () => {
    const mapping = mapColumns(['Nr.', 'Tür-Nr.'], DOORS as never);
    const id = mapping.find((entry) => entry.field === 'nummer');
    expect(id?.column).toBe('Tür-Nr.');
  });

  it('never maps two columns to the same field', () => {
    const mapping = mapColumns(demoDoorList.header, DOORS as never);
    const fields = mapping.map((entry) => entry.field).filter((field) => field !== '');
    expect(new Set(fields).size).toBe(fields.length);
  });

  it('keeps what it could not place rather than dropping it', () => {
    const found = detectList(demoDoorList);
    expect(found.unmapped).toContain('Planstand');
  });
});

describe('reading the rows', () => {
  const found = detectList(demoDoorList);
  const { rows, warnings } = readRows(demoDoorList, found.mapping, found.kind);

  it('reads every row that has content', () => {
    expect(rows).toHaveLength(17);
    expect(warnings).toEqual([]);
  });

  it('keeps the unmapped columns as notes on the row', () => {
    expect(rows[4]?.notes.Planstand).toBe('A');
  });

  it('counts one per row when the list does not count', () => {
    expect(rows.every((row) => row.count === 1)).toBe(true);
  });

  it('reads a count where the list has one', () => {
    const equipment = detectList(demoEquipmentList);
    const mapping = equipment.mapping.map((entry) =>
      entry.column === 'Stück'
        ? { ...entry, field: 'anzahl', confidence: 'manual' as const }
        : entry,
    );
    const read = readRows(demoEquipmentList, mapping, GENERIC_KIND);
    expect(read.rows[0]?.count).toBe(4);
  });

  it('reports a duplicate number instead of losing a row', () => {
    const doubled = {
      header: demoDoorList.header,
      rows: [...demoDoorList.rows, demoDoorList.rows[0] as string[]],
    };
    const read = readRows(doubled, found.mapping, found.kind);
    expect(read.rows).toHaveLength(18);
    expect(read.warnings.some((warning) => warning.kind === 'duplicateId')).toBe(true);
  });
});

describe('the templates', () => {
  const values = {
    typ: 'Innentür',
    material: 'Holz',
    breite: '885',
    hoehe: '2010',
    brandschutz: '',
  };

  it('fills what is there', () => {
    expect(renderLine('{typ} aus {material}.', values)).toBe('Innentür aus Holz.');
  });

  it('drops a line whose placeholder is empty, rather than printing a colon', () => {
    // „Brandschutz: ." in a tender document is worse than silence.
    expect(renderLine('Brandschutz: {brandschutz}.', values)).toBe('');
  });

  it('drops a comma-separated part that has nothing to say', () => {
    expect(
      renderLine('{typ} {material}, {breite} × {hoehe} mm{brandschutz? , }{brandschutz}', values),
    ).toBe('Innentür Holz, 885 × 2010 mm');
  });

  it('includes the conditional text only when the field has a value', () => {
    expect(renderLine('{a? mit }{a}', { a: 'T30' })).toBe('mit T30');
  });

  it('fills a field whose name has an umlaut, and drops its line when empty', () => {
    expect(renderLine('Drückergarnitur: {drücker}.', { drücker: 'Edelstahl' })).toBe(
      'Drückergarnitur: Edelstahl.',
    );
    expect(renderLine('Drückergarnitur: {drücker}.', {})).toBe('');
    expect(renderLine('{größe? Größe }{größe}', { größe: 'XL' })).toBe('Größe XL');
    expect(renderLine('{a? mit }{a}', { a: '' })).toBe('');
  });

  it('keeps the lines that have something and drops the rest', () => {
    const text = renderText('{typ}.\nBrandschutz: {brandschutz}.\nMaterial: {material}.', values);
    expect(text).toBe('Innentür.\nMaterial: Holz.');
  });

  it('names a placeholder that no field of the kind has', () => {
    // A typo in a template that silently produced nothing would be found by
    // whoever read the finished LV, which is far too late.
    expect(unknownPlaceholders('{typ} {tuerblatt}', DOORS as never)).toEqual(['tuerblatt']);
    expect(unknownPlaceholders('{typ} {material}', DOORS as never)).toEqual([]);
  });
});

function lv(settings: ListSettings = DEFAULT_SETTINGS) {
  const found = detectList(demoDoorList);
  return generateFromList(demoDoorList, found.mapping, found.kind, settings);
}

describe('rows with the same properties become one position', () => {
  it('folds the identical office doors together, across storeys', () => {
    const result = lv();
    const office = result.proposals.find((proposal) => proposal.shortText.includes('885 × 2010'));
    // Eight doors identical in every property — including two on the second
    // floor. The storey is a label, not a property, so it does not keep them
    // apart, and counting them by hand is exactly what this saves.
    expect(office?.quantity).toBe(8);
    expect(office?.contributions.map((row) => row.roomId)).toEqual([
      '1.01',
      '1.02',
      '1.03',
      '1.04',
      '1.06',
      '1.10',
      '2.01',
      '2.02',
    ]);
  });

  it('keeps a door that differs in one property apart', () => {
    const result = lv();
    // 2.03 differs only in its lock, so it is its own position while the lock
    // stays inside.
    const special = result.proposals.filter((proposal) =>
      proposal.longText.includes('Mehrfachverriegelung'),
    );
    expect(special).toHaveLength(1);
    expect(special[0]?.quantity).toBe(1);
  });

  it('never groups by the number, the room or a note', () => {
    const result = lv();
    const total = result.proposals.reduce((sum, proposal) => sum + proposal.quantity, 0);
    expect(total).toBe(17);
    expect(result.proposals.length).toBeLessThan(17);
  });

  it('writes a short text and a long text for every position', () => {
    for (const proposal of lv().proposals) {
      expect(proposal.shortText).not.toBe('');
      expect(proposal.longText).not.toBe('');
      expect(proposal.contributions.length).toBeGreaterThan(0);
    }
  });
});

describe('which rows are the same position — the planner decides', () => {
  it('by default keeps rows apart that differ in any free column', () => {
    // Feuerschutz, Schloss, Oberfläche … are not fields of the door preset.
    // They arrive as free columns and still keep different doors apart.
    const result = lv();
    const special = result.proposals.find((proposal) =>
      proposal.longText.includes('Mehrfachverriegelung'),
    );
    expect(special?.quantity).toBe(1);
  });

  it('writes the free columns into the long text under the file’s own heading', () => {
    const special = lv().proposals.find((proposal) =>
      proposal.longText.includes('Mehrfachverriegelung'),
    );
    expect(special?.longText).toContain('Schloss: Mehrfachverriegelung.');
  });

  it('merges more when fewer columns have to match, and loses nothing', () => {
    const before = lv().proposals.length;
    const after = lv({ groupBy: ['typ', 'material', 'breite', 'hoehe'] });
    expect(after.proposals.length).toBeLessThan(before);
    expect(after.proposals.reduce((sum, proposal) => sum + proposal.quantity, 0)).toBe(17);
  });

  it('never states a value in the text that differs inside the position', () => {
    // Merging by size only puts doors with different locks into one position.
    // Writing the first door's lock for all of them would be false.
    const after = lv({
      groupBy: ['typ', 'material', 'breite', 'hoehe'],
      longText: '{typ} aus {material}.\nSchloss: {schloss}.',
    });
    const mixed = after.proposals.filter((proposal) => proposal.contributions.length > 1);
    expect(mixed.some((proposal) => !proposal.longText.includes('Schloss:'))).toBe(true);
    expect(after.warnings.some((warning) => warning.kind === 'textUneinheitlich')).toBe(true);
  });

  it('makes one position of everything when nothing has to match', () => {
    const one = lv({ groupBy: [] });
    expect(one.proposals).toHaveLength(1);
    expect(one.proposals[0]?.quantity).toBe(17);
  });
});

describe('the quantity from a column', () => {
  const table = {
    header: ['Nr.', 'Bezeichnung', 'Länge [m]', 'Stück'],
    rows: [
      ['1', 'Handlauf', '2,50', '2'],
      ['2', 'Handlauf', '4,00', ''],
      ['3', 'Handlauf', '', ''],
    ],
  };
  const found = detectList(table);
  const free = listColumns(table.header, found.mapping, found.kind);
  const length = free.find((column) => column.column === 'Länge [m]')?.key as string;

  it('sums the column, times the count, with the unit from the heading', () => {
    const result = generateFromList(table, found.mapping, found.kind, {
      groupBy: ['bezeichnung'],
      quantityBy: length,
    });
    expect(result.proposals).toHaveLength(1);
    expect(result.proposals[0]?.quantity).toBe(9);
    expect(result.proposals[0]?.unit).toBe('m');
    expect(result.proposals[0]?.formula).toContain('Summe „Länge [m]" × Anzahl');
  });

  it('leaves a row without a value out and names it, never as zero', () => {
    const result = generateFromList(table, found.mapping, found.kind, {
      groupBy: ['bezeichnung'],
      quantityBy: length,
    });
    expect(result.proposals[0]?.contributions.map((row) => row.roomId)).toEqual(['1', '2']);
    const warning = result.warnings.find((item) => item.kind === 'mengeFehlt');
    expect(warning?.text).toContain('3');
  });

  it('says so when the heading names no unit', () => {
    const plain = { ...table, header: ['Nr.', 'Bezeichnung', 'Länge', 'Stück'] };
    const detected = detectList(plain);
    const key = listColumns(plain.header, detected.mapping, detected.kind).find(
      (column) => column.column === 'Länge',
    )?.key as string;
    const result = generateFromList(plain, detected.mapping, detected.kind, { quantityBy: key });
    expect(result.proposals[0]?.unit).toBe('');
    expect(result.warnings.some((warning) => warning.kind === 'einheitFehlt')).toBe(true);
  });
});

describe('free columns', () => {
  it('turns a heading into a placeholder name', () => {
    expect(columnKey('Rw [dB]')).toBe('rw');
    expect(columnKey('Öffnungsart')).toBe('öffnungsart');
    expect(columnKey('Breite (mm)')).toBe('breite');
  });

  it('keeps a product column out, so a maker cannot reach the text or the grouping', () => {
    const header = ['Nr.', 'Bezeichnung', 'Fabrikat', 'Farbe'];
    const found = detectList({ header, rows: [] });
    const free = listColumns(header, found.mapping, found.kind).map((column) => column.column);
    expect(free).not.toContain('Fabrikat');
    expect(free).toContain('Farbe');
  });

  it('accepts a free column in a template', () => {
    const found = detectList(demoDoorList);
    const free = listColumns(demoDoorList.header, found.mapping, found.kind);
    expect(unknownPlaceholders('{typ} {feuerschutz}', DOORS as never, free)).toEqual([]);
  });
});

describe('a list nobody recognises', () => {
  const found = detectList(demoEquipmentList);
  // The columns a planner would map by hand, once.
  const mapping = found.mapping.map((entry) => {
    const byHand: Record<string, string> = {
      Ident: 'nummer',
      Ausstattungsgegenstand: 'bezeichnung',
      Ausführung: 'typ',
      Werkstoff: 'material',
      Einbauort: 'raum',
      Stück: 'anzahl',
      Hinweis: 'bemerkung',
    };
    const field = byHand[entry.column];
    return field ? { ...entry, field, confidence: 'manual' as const } : entry;
  });
  const result = generateFromList(demoEquipmentList, mapping, GENERIC_KIND);

  it('produces a normal LV all the same', () => {
    expect(result.proposals.length).toBeGreaterThan(0);
    for (const proposal of result.proposals) {
      expect(proposal.shortText).not.toBe('');
      expect(proposal.quantity).toBeGreaterThan(0);
    }
  });

  it('adds up the counts the list gave rather than counting rows', () => {
    // Two rows of four garderobe rails are one position of eight.
    const rails = result.proposals.find((proposal) =>
      proposal.shortText.includes('Garderobenleiste'),
    );
    expect(rails?.quantity).toBe(8);
  });

  it('keeps every column it could not place usable as a free column', () => {
    const free = listColumns(demoEquipmentList.header, mapping, GENERIC_KIND);
    const placed = new Set(
      mapping.filter((entry) => entry.field !== '').map((entry) => entry.column),
    );
    for (const column of demoEquipmentList.header) {
      if (!placed.has(column)) expect(free.map((item) => item.column)).toContain(column);
    }
  });
});

describe('the name of the one flat title', () => {
  const found = detectList(demoEquipmentList);
  const run = (settings: ListSettings) => generateFromList(demoEquipmentList, found.mapping, GENERIC_KIND, settings);

  it('is the subject of the kind unless the planner names it', () => {
    expect(run({}).titles.map((t) => t.name)).toEqual(['Positionen']);
    expect(run({ titleName: 'Übergangsprofile' }).titles.map((t) => t.name)).toEqual(['Übergangsprofile']);
  });
});
