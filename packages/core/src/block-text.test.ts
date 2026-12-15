import { emptyProject } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { parseProject, serializeProject } from './project.js';
import { blockTextKeep, blockTextOf, blockTextTakeSource, carryBlockText, writeBlockText } from './block-text.js';

/** NE12.5: the text of a Hauptbaustein of texts, kept against its source (fictional). */
describe('the text of a Hauptbaustein of texts (NE12.5)', () => {
  const block = 'wf-texte/vorbemerkungen';
  const source = 'Baustelle\nZufahrt über den Hof (fiktiv).';

  it('follows its source until the planner writes; a run never overwrites what she wrote', () => {
    const p = emptyProject('Kita (fiktiv)');
    expect(carryBlockText(blockTextOf(p, block), source)).toEqual({ kind: 'quelle', text: source });
    const written = writeBlockText(p, block, '{{b}}Baustelle{{/b}}\nZufahrt nur werktags (fiktiv).', source);
    expect(blockTextOf(written, block)).toEqual({ block, text: '{{b}}Baustelle{{/b}}\nZufahrt nur werktags (fiktiv).', source });
    expect(carryBlockText(blockTextOf(written, block), source)).toEqual({ kind: 'von-hand', text: '{{b}}Baustelle{{/b}}\nZufahrt nur werktags (fiktiv).' });
    // another block keeps its own: by report id, never by kind
    expect(blockTextOf(written, 'wf-texte/vorbemerkungen-2')).toBeNull();
  });

  it('a source that moved under her text is said, never taken over; she takes it or keeps hers', () => {
    const written = writeBlockText(emptyProject('Kita (fiktiv)'), block, 'Mein Text (fiktiv).', source);
    const moved = `${source}\nNeu: Strom vom Bauherrn (fiktiv).`;
    expect(carryBlockText(blockTextOf(written, block), moved)).toEqual({ kind: 'quelle-geaendert', text: 'Mein Text (fiktiv).', source: moved, before: source });
    // writing again keeps the conflict until she chooses
    const again = writeBlockText(written, block, 'Mein Text, ergänzt (fiktiv).', moved);
    expect(carryBlockText(blockTextOf(again, block), moved).kind).toBe('quelle-geaendert');
    expect(carryBlockText(blockTextOf(blockTextKeep(again, block, moved), block), moved)).toEqual({ kind: 'von-hand', text: 'Mein Text, ergänzt (fiktiv).' });
    const taken = blockTextTakeSource(again, block);
    expect(taken.blockTexts).toBeUndefined();
    expect(carryBlockText(blockTextOf(taken, block), moved)).toEqual({ kind: 'quelle', text: moved });
  });

  it('a text the same as the untouched source is no text of hers; the format keeps what she wrote', () => {
    const p = emptyProject('Kita (fiktiv)');
    expect(writeBlockText(p, block, source, source)).toBe(p);
    const written = writeBlockText(p, block, 'Von Hand {{Feld:bauvorhaben}}', source);
    expect(parseProject(serializeProject(written)).blockTexts).toEqual([{ block, text: 'Von Hand {{Feld:bauvorhaben}}', source }]);
  });
});
