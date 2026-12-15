import { describe, expect, it } from 'vitest';
import {
  coverSheet,
  demoProjectInfo,
  displayValue,
  fmtDate,
  missingFor,
  PROJECT_FIELDS,
  placeholdersOf,
  projectBlocks,
  projectSummary,
  projectText,
  projectTitle,
} from './index.js';

const demo = demoProjectInfo();

describe('the fields', () => {
  it('says where a value turns up, not what a rule requires', () => {
    // Every `usedIn` entry is a claim about this app's own output, which is
    // checkable. „Required by VOB/A" would be a claim about procurement law,
    // which this code is in no position to make.
    for (const field of PROJECT_FIELDS) {
      for (const use of field.usedIn) {
        expect(['deckblatt', 'kopf', 'gaeb']).toContain(use);
      }
    }
    expect(PROJECT_FIELDS.find((field) => field.key === 'bauvorhaben')?.usedIn).toEqual([
      'deckblatt',
      'kopf',
      'gaeb',
    ]);
  });

  it('gives every field a placeholder, so a text block can read it', () => {
    expect(PROJECT_FIELDS.every((field) => field.placeholder !== '')).toBe(true);
    const names = PROJECT_FIELDS.map((field) => field.placeholder);
    expect(new Set(names).size).toBe(names.length);
  });
});

describe('dates', () => {
  it('shows an ISO date the German way', () => {
    expect(fmtDate('2026-12-15')).toBe('15.12.2026');
    expect(displayValue(demo, 'angebotsfrist')).toBe('15.12.2026');
  });

  it('passes anything else through rather than mangling it', () => {
    expect(fmtDate('demnächst')).toBe('demnächst');
    expect(fmtDate('')).toBe('');
  });

  it('leaves an empty date empty — never today', () => {
    // A cover sheet with a plausible wrong deadline is worse than one with a
    // gap: the gap gets filled, the plausible value gets sent.
    expect(displayValue({}, 'angebotsfrist')).toBe('');
  });
});

describe('what is missing', () => {
  it('names the fields one output wants and has not got', () => {
    const open = missingFor(demo, 'deckblatt').map((field) => field.key);
    // The demo deliberately leaves these two empty, so the path is visible in
    // the demo and not only in a test.
    expect(open).toEqual(['vergabeart', 'ausfuehrungEnde']);
  });

  it('counts an all-whitespace value as missing', () => {
    expect(missingFor({ ...demo, vergabenummer: '   ' }, 'deckblatt').map((f) => f.key)).toContain(
      'vergabenummer',
    );
  });

  it('says in one sentence how complete it is', () => {
    expect(projectSummary(demo)).toBe('14 von 16 Angaben ausgefüllt · 2 fehlen auf dem Deckblatt');
    expect(projectSummary({})).toBe('0 von 16 Angaben ausgefüllt · 15 fehlen auf dem Deckblatt');
  });
});

describe('the text that travels on the wire', () => {
  it('omits an empty field rather than printing it empty', () => {
    const text = projectText(demo);
    // „Art der Vergabe:" with nothing after it reads as an oversight, and on a
    // tender an oversight is read as an answer.
    expect(text).not.toContain('Art der Vergabe');
    expect(text).toContain('Angebotsfrist: 15.12.2026');
  });

  it('drops a whole block that has nothing to say', () => {
    const blocks = projectBlocks({ bauvorhaben: 'Haus' });
    expect(blocks.map((block) => block.title)).toEqual(['Bauvorhaben']);
  });

  it('keeps a multi-line field as its own body, not as a label line', () => {
    const block = projectBlocks(demo).find((entry) => entry.title === 'Bauvorhaben');
    expect(block?.body).toContain('dreigeschossigen Bürogebäudes');
    expect(block?.lines.map((line) => line.label)).not.toContain('Kurzbeschreibung');
  });

  it('is empty for an empty project, rather than a skeleton of colons', () => {
    expect(projectText({})).toBe('');
  });
});

describe('the cover sheet', () => {
  const cover = coverSheet(demo);

  it('puts a name and its address together', () => {
    expect(cover.auftraggeber).toEqual([
      'Lindenhof Immobilien GmbH',
      'Am Alten Hafen 3',
      '10969 Musterstadt',
    ]);
  });

  it('writes a period from two dates, and says what it has from one', () => {
    expect(cover.ausfuehrung).toBe('ab 01.03.2027');
    expect(coverSheet({ ...demo, ausfuehrungEnde: '2027-09-30' }).ausfuehrung).toBe(
      '01.03.2027 bis 30.09.2027',
    );
    expect(coverSheet({ ausfuehrungEnde: '2027-09-30' }).ausfuehrung).toBe('bis 30.09.2027');
    expect(coverSheet({}).ausfuehrung).toBe('');
  });
});

describe('the project name', () => {
  it('lets the master data win over the file name', () => {
    // „Raumliste_final_v3.xlsx" under „Bauvorhaben" is what happens when
    // nobody has anywhere better to put the real name.
    expect(projectTitle(demo, 'Raumliste_final_v3.xlsx')).toBe('Bürohaus Lindenhof');
  });

  it('falls back while the field is still empty', () => {
    expect(projectTitle({}, 'Raumliste_final_v3.xlsx')).toBe('Raumliste_final_v3.xlsx');
  });
});

describe('placeholders for text blocks', () => {
  it('offers only what is filled in', () => {
    const placeholders = placeholdersOf(demo);
    expect(placeholders.Bauvorhaben).toBe('Bürohaus Lindenhof');
    expect(placeholders.Angebotsfrist).toBe('15.12.2026');
    // Empty fields are absent rather than empty strings: a text block knows
    // whether its sentence survives without one, and „Auftraggeber:  " on a
    // page does not.
    expect('Vergabeart' in placeholders).toBe(false);
  });
});

describe('the fields of a text (NE12)', () => {
  it('offers the project name and every one-line value, dates as German dates, a missing value empty', async () => {
    const { textFieldChoices, textFieldsOf, PROJECT_NAME_FIELD } = await import('./fields.js');
    const keys = textFieldChoices().map((c) => c.key);
    expect(keys[0]).toBe(PROJECT_NAME_FIELD);
    expect(keys).toContain('auftraggeber');
    expect(keys).toContain('angebotsfrist');
    expect(keys).not.toContain('auftraggeberAnschrift');
    const fields = textFieldsOf({ angebotsfrist: '2027-02-01' }, 'Kita (fiktiv)');
    expect(fields[PROJECT_NAME_FIELD]).toEqual({ label: 'Projektname', value: 'Kita (fiktiv)' });
    expect(fields.angebotsfrist?.value).toBe('01.02.2027');
    expect(fields.auftraggeber).toEqual({ label: 'Auftraggeber', value: '' });
    expect(textFieldsOf({ bauvorhaben: 'Neubau (fiktiv)' }, 'Datei')[PROJECT_NAME_FIELD]?.value).toBe('Neubau (fiktiv)');
  });
});
