import { defaultProductPolicy } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  type ComponentEntry,
  catalogueGaps,
  catalogueSummary,
  confirmCatalogue,
  DEMO_DOCUMENT_NAME,
  demoCatalogue,
  demoDocument,
  describeEntry,
  entryFor,
  matchDesignations,
  matchReport,
  matchSummary,
  readDocument,
  readLine,
  requirementText,
  toRequirement,
} from './index.js';
import type { Requirement } from './catalogue.js';

const catalogue = demoCatalogue();
const policy = defaultProductPolicy();
const at = { document: 'Test.txt', at: '2 Wände' };

describe('a requirement in a position text', () => {
  it('keeps the comparator, because it changes what is owed', () => {
    // „R'w ≥ 53 dB" and „R'w = 53 dB" are different requirements: a bidder
    // offering 57 dB meets one and misses the other.
    const wall = entryFor(catalogue, 'STB-Wand 25') as ComponentEntry;
    expect(requirementText(wall.requirements[1] as never)).toBe(
      "Schallschutz R'w: mindestens 53 dB",
    );
    expect(requirementText({ ...(wall.requirements[1] as Requirement), comparator: 'ist' })).toBe(
      "Schallschutz R'w: 53 dB",
    );
  });

  it('keeps a code as a word, not as a number', () => {
    // „EI 30" is not the number 30, and „REI 90" is not 90 of anything.
    const wall = entryFor(catalogue, 'STB-Wand 25') as ComponentEntry;
    expect(requirementText(wall.requirements[0] as never)).toBe('Feuerwiderstand: REI 90');
  });

  it('says nothing for a requirement with no value', () => {
    // A heading with nothing under it reads, on a tender, as an omission.
    const parapet = entryFor(catalogue, 'Attika') as ComponentEntry;
    expect(requirementText(parapet.requirements[0] as never)).toBe(null);
    expect(describeEntry(parapet, policy)).toBe('');
  });
});

describe('a lead product', () => {
  const door = entryFor(catalogue, 'T30-1') as ComponentEntry;

  it('stays out of the text and leaves its criteria behind', () => {
    const text = describeEntry(door, policy);
    expect(text).not.toContain('Hörmann');
    expect(text).toContain('Stahlzarge, Türblatt mit Wabeneinlage');
  });

  it('is recorded all the same, because the office needs to know it', () => {
    expect(door.product?.name).toBe('Hörmann HPL 30');
  });

  it('is tendered with the equivalence phrase once somebody ticks it', () => {
    const tendered: ComponentEntry = {
      ...door,
      product: { ...(door.product as NonNullable<ComponentEntry['product']>), tender: true },
    };
    expect(describeEntry(tendered, policy)).toContain('Hörmann HPL 30, oder gleichwertig');
  });

  it('is reported when it has neither criteria nor the tick', () => {
    // Safe and incomplete at once: the position names no manufacturer and
    // describes the property either.
    const mute: ComponentEntry = {
      ...door,
      product: { ...(door.product as NonNullable<ComponentEntry['product']>), criteria: '' },
    };
    expect(catalogueGaps([mute]).mute).toEqual(['T30-1']);
  });
});

describe('the catalogue', () => {
  it('separates empty from unconfirmed, because they are different problems', () => {
    const gaps = catalogueGaps(catalogue);
    expect(gaps.empty).toEqual([{ designation: 'Attika', label: 'Wärmedurchgangskoeffizient U' }]);
    expect(gaps.unconfirmed).toHaveLength(5);
  });

  it('confirms what has something to say and leaves the rest empty', () => {
    const confirmed = confirmCatalogue(catalogue);
    const gaps = catalogueGaps(confirmed);
    expect(gaps.unconfirmed).toEqual([]);
    // A confirmed blank would claim a decision nobody made.
    expect(gaps.empty).toHaveLength(1);
  });

  it('says in one sentence what it still needs', () => {
    expect(catalogueSummary(catalogue)).toBe(
      '3 Bauteil(e), 6 Vorgabe(n) · 5 zu bestätigen · 1 ohne Wert',
    );
    expect(catalogueSummary([])).toBe('Noch keine Bauteile im Katalog.');
  });
});

describe('matching a list', () => {
  const matches = matchDesignations(
    ['STB-Wand 25', 'STB-Wand 25', 'T30-1', 'Attika', 'STB-Wand 30', 'STB-Wand 30'],
    catalogue,
  );

  it('groups by designation, most frequent first', () => {
    expect(matches.map((match) => `${match.designation}×${match.count}`)).toEqual([
      'STB-Wand 25×2',
      'STB-Wand 30×2',
      'Attika×1',
      'T30-1×1',
    ]);
  });

  it('names a designation the catalogue does not know', () => {
    // Never matched approximately: „STB-Wand 24" against an entry for
    // „STB-Wand 25" is the kind of helpfulness that puts a fire rating on the
    // wrong wall.
    const report = matchReport(matches);
    expect(report.unknown).toEqual([{ designation: 'STB-Wand 30', count: 2 }]);
    expect(matchSummary(report)).toContain('1 unbekannt (2 Zeilen bleiben ohne Vorgaben)');
  });
});

describe('reading a document', () => {
  it('reads the shapes requirements are written in', () => {
    expect(readLine("Schallschutz R'w ≥ 42 dB", at)).toMatchObject({
      label: "Schallschutz R'w",
      comparator: 'mindestens',
      value: 42,
      unit: 'dB',
    });
    expect(readLine('U-Wert ≤ 0,9 W/(m²K)', at)).toMatchObject({
      comparator: 'hoechstens',
      value: 0.9,
      unit: 'W/(m²K)',
    });
    expect(readLine('Oberfläche: SB2', at)).toMatchObject({ text: 'SB2', value: null });
  });

  it('carries the sentence it read, so the reading can be judged', () => {
    // The number alone is worth little. The planner has to see what it came
    // from before standing behind it.
    expect(readLine('Feuerwiderstand: REI 90', at)?.origin).toEqual({
      ...at,
      read: 'Feuerwiderstand: REI 90',
    });
  });

  it('makes nothing of prose, which is most of a document', () => {
    expect(readLine('Die Türen sind in Brandschutzqualität auszuführen und zu warten.', at)).toBe(
      null,
    );
    expect(readLine('Bei Widersprüchen gilt die Ausführungsplanung.', at)).toBe(null);
  });

  it('does not make a requirement out of a cover line', () => {
    // „Bürohaus Lindenhof, Los 3" became „Los: 3" before the weakest branch
    // was narrowed. An invented requirement has to be found by hand in the
    // catalogue; a missed one shows up in the skipped count.
    expect(readLine('Bürohaus Lindenhof, Los 3', at)).toBe(null);
    expect(readLine('Stand 12.03.2027', at)).toBe(null);
  });

  it('uses the numbered heading as the place, so a hit can be looked up', () => {
    const result = readDocument(demoDocument, DEMO_DOCUMENT_NAME);
    const sound = result.found.find(
      (entry) => entry.label.startsWith('Schallschutz') && entry.value === 53,
    );
    expect(sound?.origin.at).toBe('2 Stahlbetonwände');
    expect(sound?.origin.document).toBe(DEMO_DOCUMENT_NAME);
  });

  it('says how much of the document it made nothing of', () => {
    // That number is what decides whether the planner still reads it
    // themselves — „7 Vorgaben" alone would invite them not to.
    const result = readDocument(demoDocument, DEMO_DOCUMENT_NAME);
    expect(result.found).toHaveLength(7);
    expect(result.skipped).toBeGreaterThan(0);
    // and which lines those were, so the planner can read them
    expect(result.skippedLines).toHaveLength(result.skipped);
    expect(result.skippedLines.every((l) => l.length > 0)).toBe(true);
  });

  it('turns a reading into an unconfirmed catalogue entry', () => {
    const read = readLine("Schallschutz R'w ≥ 42 dB", at);
    const requirement = toRequirement(read as never, 'schall');
    expect(requirement.value).toMatchObject({ value: 42, unit: 'dB', confirmed: false });
    expect(requirement.value.source).toBe('vorbelegt');
    expect(requirement.origin?.read).toBe("Schallschutz R'w ≥ 42 dB");
  });
});
