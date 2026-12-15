import { describe, expect, it } from 'vitest';
import {
  fieldMissingWords,
  hasTextFormatting,
  isFormattedText,
  listLeads,
  missingTextFields,
  outlineDepthOf,
  parseText,
  plainText,
  resolveText,
  serializeText,
  type TextBlock,
  textAsMarkdown,
  textFieldKeys,
  textFieldToken,
  type TextFields,
  withoutFormatting,
  withResolvedFields,
} from './rich-text.js';
import type { Position } from './schema.js';
import { textRefToken } from './text-ref.js';

function pos(key: string, oz: string): Position {
  return {
    key,
    oz,
    title: oz.slice(0, oz.lastIndexOf('.')),
    unit: 'm²',
    source: { shortText: `Kurztext ${key}`, longText: '', quantity: 10 },
    unitPrice: null,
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

const fields: TextFields = {
  bauvorhaben: { label: 'Bauvorhaben', value: 'Kita Lerchenbühl (fiktiv)' },
  auftraggeber: { label: 'Auftraggeber', value: '' },
};

describe('the formatted text (NE12.2)', () => {
  it('a plain text stays the plain string: one paragraph per line, nothing to resolve', () => {
    const text = 'Erste Zeile\n\nDritte Zeile';
    expect(isFormattedText(text)).toBe(false);
    expect(parseText(text)).toEqual([
      { list: null, level: 1, runs: [{ text: 'Erste Zeile' }] },
      { list: null, level: 1, runs: [] },
      { list: null, level: 1, runs: [{ text: 'Dritte Zeile' }] },
    ]);
    expect(serializeText(parseText(text))).toBe(text);
    expect(plainText(text)).toBe(text);
  });

  it('bold, lists and fields go out and come back the same', () => {
    const blocks: TextBlock[] = [
      { list: null, level: 1, runs: [{ text: 'Für ' }, { field: 'bauvorhaben' }, { text: ' gilt ' }, { text: 'vorab', bold: true }, { text: ':' }] },
      { list: 'ul', level: 1, runs: [{ text: 'Zufahrt über den Hof' }] },
      { list: 'ul', level: 2, runs: [{ text: 'nur werktags', bold: true }] },
      { list: 'ol', level: 1, runs: [{ text: 'Strom ' }, { field: 'auftraggeber', bold: true }] },
    ];
    const stored = serializeText(blocks);
    expect(isFormattedText(stored)).toBe(true);
    expect(parseText(stored)).toEqual(blocks);
    expect(serializeText(parseText(stored))).toBe(stored);
  });

  it('plain words: lists with a bullet or their number, bold left out, a field with its value or said missing', () => {
    const stored = serializeText([
      { list: null, level: 1, runs: [{ text: 'Bauvorhaben ' }, { field: 'bauvorhaben', bold: true }] },
      { list: 'ol', level: 1, runs: [{ text: 'eins' }] },
      { list: 'ol', level: 2, runs: [{ text: 'eins a' }] },
      { list: 'ol', level: 1, runs: [{ text: 'zwei' }] },
      { list: 'ul', level: 1, runs: [{ text: 'Punkt' }] },
      { list: null, level: 1, runs: [{ text: 'AG: ' }, { field: 'auftraggeber' }] },
    ]);
    expect(plainText(stored, { fields })).toBe(
      ['Bauvorhaben Kita Lerchenbühl (fiktiv)', '1. eins', '  1. eins a', '2. zwei', '• Punkt', 'AG: [Auftraggeber fehlt]'].join('\n'),
    );
    expect(missingTextFields(stored, fields)).toEqual(['Auftraggeber']);
    expect(textFieldKeys(stored)).toEqual(['bauvorhaben', 'auftraggeber']);
    // Without the project at hand a field is named, never empty.
    expect(plainText(stored)).toContain('[auftraggeber]');
    expect(fieldMissingWords('Auftraggeber')).toBe('[Auftraggeber fehlt]');
  });

  it('a field stays current: the same stored text reads the value the project has now', () => {
    const stored = `Ort: ${textFieldToken('bauvorhaben')}`;
    expect(plainText(stored, { fields })).toBe('Ort: Kita Lerchenbühl (fiktiv)');
    expect(plainText(stored, { fields: { bauvorhaben: { label: 'Bauvorhaben', value: 'Kita Am Weiher (fiktiv)' } } })).toBe('Ort: Kita Am Weiher (fiktiv)');
  });

  it('a reference resolves to the OZ now; a gone target is said', () => {
    const stored = `{{b}}Wie Pos. ${textRefToken('t')}{{/b}}, jedoch Eiche.`;
    const resolved = resolveText(stored, { positions: [pos('t', '1.01.0010')] });
    expect(resolved[0]?.runs).toEqual([{ text: 'Wie Pos. 1.01.0010', bold: true }, { text: ', jedoch Eiche.', bold: false }]);
    expect(plainText(stored, { positions: [] })).toBe('Wie Pos. [Bezugsposition nicht mehr im LV], jedoch Eiche.');
  });

  it('a writer that formats gets the fields as words and keeps bold and lists', () => {
    const stored = `{{ul}}{{b}}${textFieldToken('auftraggeber')}{{/b}}`;
    const out = withResolvedFields(stored, fields);
    expect(out).toBe('{{ul}}{{b}}[Auftraggeber fehlt]{{/b}}');
    expect(hasTextFormatting(out)).toBe(true);
    expect(withoutFormatting(stored)).toBe(textFieldToken('auftraggeber'));
  });

  it('numbers start anew after a paragraph and per level', () => {
    const stored = ['{{ol}}a', '{{ol}}b', 'Absatz', '{{ol}}c'].join('\n');
    expect(resolveText(stored).map((b) => b.number)).toEqual([1, 2, null, 1]);
  });

  it('the outline numbers by its depth: 1 counts each level alone, 2 and 3 show the path (NF5c)', () => {
    const blocks: Pick<TextBlock, 'list' | 'level'>[] = [
      { list: 'ol', level: 1 },
      { list: 'ol', level: 2 },
      { list: 'ol', level: 3 },
      { list: 'ol', level: 3 },
      { list: 'ol', level: 2 },
      { list: 'ol', level: 1 },
      { list: 'ul', level: 2 },
      { list: 'ol', level: 2 },
      { list: null, level: 1 },
      { list: 'ol', level: 1 },
    ];
    expect(listLeads(blocks)).toEqual(['1.', '1.', '1.', '2.', '2.', '2.', '•', '1.', null, '1.']);
    expect(listLeads(blocks, 2)).toEqual(['1.', '1.1.', '1.1.', '1.2.', '1.2.', '2.', '•', '2.1.', null, '1.']);
    expect(listLeads(blocks, 3)).toEqual(['1.', '1.1.', '1.1.1.', '1.1.2.', '1.2.', '2.', '•', '2.1.', null, '1.']);
    // Under a bulleted item the path stops: no number is made up for it.
    expect(listLeads([{ list: 'ul', level: 1 }, { list: 'ol', level: 2 }], 3)).toEqual(['•', '1.']);
  });

  it('the outline renumbers itself: an item inserted or moved changes every number after it (NF5c)', () => {
    const before = parseText(['{{ol}}Allgemeines', '{{ol:2}}Baustelle', '{{ol}}Ausführung'].join('\n'));
    expect(listLeads(before, 2)).toEqual(['1.', '1.1.', '2.']);
    const inserted = [before[0], before[1], { list: 'ol' as const, level: 2, runs: [] }, before[2]] as TextBlock[];
    expect(listLeads(inserted, 2)).toEqual(['1.', '1.1.', '1.2.', '2.']);
    const moved = [inserted[0], { ...(inserted[1] as TextBlock), level: 1 }, inserted[2], inserted[3]] as TextBlock[];
    expect(listLeads(moved, 2)).toEqual(['1.', '2.', '2.1.', '3.']);
  });

  it('the depth goes into the plain words and the Markdown; an older text without it reads with depth 1 (NF5c)', () => {
    const stored = ['Vorbemerkungen', `{{ol}}Bauvorhaben ${textFieldToken('bauvorhaben')}`, '{{ol:2}}{{b}}Zufahrt{{/b}} über den Hof', '{{ul:2}}nur werktags', '{{ol}}AG'].join('\n');
    expect(plainText(stored, { fields })).toBe(['Vorbemerkungen', '1. Bauvorhaben Kita Lerchenbühl (fiktiv)', '  1. Zufahrt über den Hof', '  • nur werktags', '2. AG'].join('\n'));
    expect(plainText(stored, { fields, outlineDepth: 2 })).toBe(
      ['Vorbemerkungen', '1. Bauvorhaben Kita Lerchenbühl (fiktiv)', '  1.1. Zufahrt über den Hof', '  • nur werktags', '2. AG'].join('\n'),
    );
    expect(textAsMarkdown(stored, { fields, outlineDepth: 2 })).toBe(
      ['Vorbemerkungen', '', '1. Bauvorhaben Kita Lerchenbühl (fiktiv)', '   - 1.1. **Zufahrt** über den Hof', '   - nur werktags', '2. AG', ''].join('\n'),
    );
    expect([undefined, null, 0, 4, 'x', 2.5, '2', 3].map(outlineDepthOf)).toEqual([1, 1, 1, 1, 1, 1, 2, 3]);
    expect(resolveText(stored, { outlineDepth: 2 }).map((b) => b.number)).toEqual([null, 1, 1, null, 2]);
  });

  it('text that only looks like a token stays text', () => {
    const text = 'Maß {{x}} und {{ul} bleiben';
    expect(isFormattedText(text)).toBe(false);
    expect(plainText(text)).toBe(text);
    expect(serializeText(parseText(text))).toBe(text);
  });
});
