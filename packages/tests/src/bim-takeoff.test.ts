import {
  DEMO_IFC,
  DEMO_IFC_FILE,
  defaultFields,
  elementFields,
  elementTable,
  parseSpf,
} from '@lv-studio/bim';
import { detectList, generateFromList } from '@lv-studio/list-lv';
import { describe, expect, it } from 'vitest';

/**
 * A model becomes an element list, and the element list becomes an LV.
 *
 * The point of this test is that there is **no BIM-specific path**. The model
 * produces a `SourceTable`; from there the chain is the one a spreadsheet
 * takes — detection, column mapping, the planner's decision about what becomes
 * a ZULAGE. If someone ever adds an „LV aus IFC" generator, this is the test
 * that should look redundant, and that is the warning sign.
 */

const model = parseSpf(DEMO_IFC);
const fields = elementFields(model, 'IFCDOOR');
const built = elementTable(model, 'IFCDOOR', defaultFields(fields), {
  fileName: DEMO_IFC_FILE,
});

describe('IFC → Elementliste → LV', () => {
  it('produces a table the list detection can read like any other', () => {
    const found = detectList(built.table);
    // The columns a door list is recognised by are in it: the mark, the
    // dimensions. What it is called is up to the planner.
    expect(found.mapping.filter((entry) => entry.field !== '').length).toBeGreaterThan(0);
    expect(found.unmapped.every((column) => built.table.header.includes(column))).toBe(true);
  });

  it('turns the model elements into positions without a second generator', () => {
    const found = detectList(built.table);
    const result = generateFromList(built.table, found.mapping, found.kind, {}, 'bim');

    expect(result.proposals.length).toBeGreaterThan(0);
    const total = result.proposals.reduce((sum, proposal) => sum + (proposal.quantity ?? 0), 0);
    // Two doors in the model, two doors in the LV — whether they end up in one
    // position or two depends on whether their columns differ.
    expect(total).toBe(2);
  });

  it('never prices what the model did not say', () => {
    const found = detectList(built.table);
    const result = generateFromList(built.table, found.mapping, found.kind, {}, 'bim');
    // A model carries no unit prices. `null` is the honest value; 0 would make
    // the LV add up to a number nobody meant.
    expect(result.proposals.every((proposal) => proposal.unitPrice == null)).toBe(true);
  });

  it('keeps the gap when a parameter is missing on one element', () => {
    // OperationType is on T-02 only. Taking it as a column must not invent a
    // value for T-01 — the cell stays empty all the way into the position.
    const withGap = elementTable(model, 'IFCDOOR', [
      'attr:Name',
      'pset:Pset_DoorCommon.OperationType',
    ]);
    expect(withGap.table.rows.map((row) => row[1])).toEqual(['', 'Drehflügel']);

    const found = detectList(withGap.table);
    const result = generateFromList(withGap.table, found.mapping, found.kind, {}, 'bim');
    const texts = result.proposals.map((proposal) => proposal.longText).join('\n');
    expect(texts).not.toContain('Drehflügel: —');
    expect(texts).not.toContain('OperationType: 0');
  });
});
