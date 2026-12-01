import { describe, expect, it } from 'vitest';
import {
  citationOf,
  demoBlocks,
  demoTopics,
  generatedBlocks,
  notesSummary,
  notesText,
  type ProjectFacts,
  renderBlocks,
  renderLine,
  unanswered,
  unknownPlaceholders,
} from './index.js';

const values = {
  Bauvorhaben: 'Bürohaus Lindenhof',
  Bauort: 'Lindenstraße 14, 10969 Musterstadt',
  Auftraggeber: 'Lindenhof Immobilien GmbH',
  Angebotsfrist: '15.12.2026',
  AusfuehrungBeginn: '01.03.2027',
};

describe('placeholders', () => {
  it('fills what the master data has', () => {
    expect(renderLine('Angebote bis zum {Angebotsfrist}.', values)).toBe(
      'Angebote bis zum 15.12.2026.',
    );
  });

  it('drops the whole line when a placeholder has no value', () => {
    // Half a sentence is worse than no sentence, and „Auftraggeber:  " on a
    // tender reads as an omission — which on a tender is read as an answer.
    expect(renderLine('Abzustimmen mit {Vergabestelle}.', values)).toBe(null);
  });

  it('names what it could not fill, so the gap can be closed', () => {
    expect(unknownPlaceholders('Mit {Vergabestelle} und {Auftraggeber}.', values)).toEqual([
      'Vergabestelle',
    ]);
  });

  it('reports the dropped lines on the block rather than hiding them', () => {
    const blocks = renderBlocks(
      [
        {
          id: 'x',
          topic: '',
          title: 'Test',
          text: 'Bleibt stehen.\nFällt weg wegen {Vergabestelle}.',
          origin: 'eigene',
          active: true,
          scope: '',
        },
      ],
      values,
    );
    expect(blocks[0]?.text).toBe('Bleibt stehen.');
    expect(blocks[0]?.dropped).toEqual(['Fällt weg wegen {Vergabestelle}.']);
  });
});

describe('the library', () => {
  const blocks = demoBlocks();

  it('keeps a switched-off block out of the document but in the library', () => {
    expect(blocks.some((block) => block.title === 'Winterbaumaßnahmen')).toBe(true);
    expect(notesText(blocks, values)).not.toContain('Winterbaumaßnahmen');
  });

  it('puts a scoped block only in front of its own title', () => {
    // A note about scaffolding belongs in front of the scaffolding title and
    // nowhere else.
    expect(notesText(blocks, values, '1.02')).toContain('Das Gerüst wird bauseits gestellt');
    expect(notesText(blocks, values, '1.03')).not.toContain('Gerüst');
    expect(notesText(blocks, values)).not.toContain('Gerüst');
  });
});

describe('the checklist', () => {
  const blocks = demoBlocks();
  const topics = demoTopics();

  it('names the points nothing answers yet', () => {
    expect(unanswered(topics, blocks).map((topic) => topic.key)).toEqual(['versorgung']);
  });

  it('counts a switched-off block as no answer', () => {
    const off = blocks.map((block) =>
      block.topic === 'fristen' ? { ...block, active: false } : block,
    );
    expect(unanswered(topics, off).map((topic) => topic.key)).toEqual(['fristen', 'versorgung']);
  });

  it('ships no topic claiming to come from a standard', () => {
    // The topic list of DIN 18299 section 0 is a fact and could travel — but it
    // would have to be read out of the standard by somebody holding it. A list
    // assembled from memory and labelled „nach DIN 18299" would be trusted as
    // complete, which is worse than no list.
    expect(topics.every((topic) => topic.reference === '')).toBe(true);
    expect(topics.every((topic) => citationOf(topic) === '')).toBe(true);
  });

  it('shows a citation once somebody enters one', () => {
    expect(
      citationOf({
        key: 'x',
        label: 'x',
        note: '',
        reference: 'DIN 18299',
        clause: 'Abschnitt 0.1.1',
        edition: '2019-09',
      }),
    ).toBe('DIN 18299, Abschnitt 0.1.1, 2019-09');
  });

  it('says plainly when there is no checklist at all', () => {
    expect(notesSummary([], blocks)).toContain('noch keine Checkliste');
  });
});

describe('what LV-Studio writes about its own work', () => {
  const facts: ProjectFacts = {
    inputs: [
      {
        fileName: 'Raumbuch_Lindenhof.xlsx',
        kind: 'xlsx',
        checksum: 'a3f1b29c4d5e6f708192',
        importedAt: '2026-10-06T09:12:00Z',
      },
    ],
    sourceRevision: 2,
    rules: [
      {
        label: 'Öffnungen in Wandflächen werden abgezogen ab',
        value: 2.5,
        unit: 'm²',
        confirmed: true,
      },
      { label: 'Flächenabzug für Einbauten ab', value: null, unit: 'm²', confirmed: false },
    ],
    formulas: ['Wandfläche = Umfang × Höhe − Öffnungen > 2,50 m²'],
    skipped: ['1.09 Serverraum (Lichte Höhe fehlt)'],
    findings: [],
  };

  it('names the documents by name and date, without their Datei-ID', () => {
    // The text goes to bidders: the Datei-ID stays in the records.
    const text = generatedBlocks(facts)[0]?.text ?? '';
    expect(text).toContain('— Raumbuch_Lindenhof.xlsx (');
    expect(text).not.toContain('a3f1b29c');
    expect(text).not.toContain('Prüfsumme');
    expect(text).not.toContain('Datei-ID');
    expect(text).toContain('eingelesen am 06.10.2026');
    expect(text).toContain('Fassung 2 der Quellliste');
  });

  it('says which rules were applied and which were not', () => {
    const text = generatedBlocks(facts).find((block) => block.topic === 'abzugsregeln')?.text ?? '';
    expect(text).toContain('Öffnungen in Wandflächen werden abgezogen ab: 2.5 m²');
    // The important half: a rule with no value is not applied, and a bidder who
    // does not know that prices a deduction that never happened.
    expect(text).toContain('ein Abzug fand insoweit nicht statt');
    expect(text).toContain('Flächenabzug für Einbauten ab');
  });

  it('marks an unconfirmed value as unconfirmed', () => {
    const unconfirmed = {
      ...facts,
      rules: [{ label: 'Schwelle', value: 1, unit: 'm²', confirmed: false }],
    };
    expect(generatedBlocks(unconfirmed).find((b) => b.topic === 'abzugsregeln')?.text).toContain(
      'noch nicht bestätigt',
    );
  });

  it('writes what was skipped into the document', () => {
    const text = generatedBlocks(facts).find((block) => block.topic === 'offenePunkte')?.text ?? '';
    expect(text).toContain('1.09 Serverraum (Lichte Höhe fehlt)');
    expect(text).toContain('in den Positionen nicht enthalten');
  });

  it('produces no block at all rather than an empty one', () => {
    // A heading „Grundlagen" with nothing under it reads as an omission.
    const nothing: ProjectFacts = {
      inputs: [],
      sourceRevision: 1,
      rules: [],
      formulas: [],
      skipped: [],
      findings: [],
    };
    expect(generatedBlocks(nothing)).toEqual([]);
  });

  it('marks its blocks as generated, so nobody takes them for the office text', () => {
    expect(generatedBlocks(facts).every((block) => block.origin === 'erzeugt')).toBe(true);
  });
});
