import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importGaeb } from '@lv-studio/gaeb';
import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  similarity,
  asLvModelMask,
  structureFrom,
  type ComparedLv,
  emptySelection,
  mark,
  clearMark,
  formatOz,
  readOzMask,
  ozKey,
  pairKind,
  standardThresholds,
  compareLv,
  wordDiff,
} from './index.js';

const B = join(import.meta.dirname, '..', '..', '..', 'beispiele', 'atelierhaus-glashuette');

function lv(file: string, name: string): ComparedLv {
  const imp = importGaeb(readFileSync(join(B, file), 'utf8'), file);
  return {
    name,
    titles: imp.titles,
    positions: imp.positions,
    missingQuantity: imp.missingQuantity,
  };
}
const office = () => lv('02_Eigenes-Standard-LV_Maler.X81', 'Büro-LV Maler');
const foreign = () => lv('03_Fremd-LV_Bodenbelag_Glashuette.X81', 'Fremd-LV Bodenbelag');

describe('OZ-Maske', () => {
  it('reads levels and step from an example OZ', () => {
    const r = readOzMask('1.01.0010');
    if (!('maske' in r)) throw new Error(r.fehler);
    expect(r.maske).toEqual({ levels: [1, 2, 4], step: 10, pattern: '1.01.0010' });
    expect(asLvModelMask(r.maske)).toEqual({ headings: [1, 2], position: 4, step: 10 });
    expect(formatOz([1, 3, 20], r.maske)).toBe('1.03.0020');
    expect(formatOz([1, 100, 20], r.maske)).toBeNull();
  });

  it('a width mask has no step in it; nonsense is refused with a reason', () => {
    const r = readOzMask('99.9999');
    expect('maske' in r && r.maske).toMatchObject({ levels: [2, 4], step: 10 });
    expect(readOzMask('0010')).toHaveProperty('fehler');
    expect(readOzMask('1.a-b.0010')).toHaveProperty('fehler');
  });

  it('compares OZ by number, not by padding', () => {
    expect(ozKey('1.01.0010')).toBe(ozKey('1.1.10'));
  });
});

describe('Text', () => {
  it('similarity on content words', () => {
    expect(similarity('Dispersionsanstrich Wand', 'Dispersionsanstrich Decke')).toBe(0.5);
    expect(similarity('Anstrich der Wand', 'Wand Anstrich')).toBe(1);
  });

  it('word diff', () => {
    expect(
      wordDiff('Spachtelmasse bis 3 mm, vollflächig.', 'Spachtelmasse bis 5 mm, vollflächig.'),
    ).toEqual([
      { kind: 'gleich', text: 'Spachtelmasse bis' },
      { kind: 'weg', text: '3' },
      { kind: 'neu', text: '5' },
      { kind: 'gleich', text: 'mm, vollflächig.' },
    ]);
  });
});

describe('Vergleich', () => {
  it('Büro-LV Maler against Fremd-LV Bodenbelag: different work, and since gbn/23 different outlines — not paired', () => {
    // The Büro-LV has a level-1 Gliederungspunkt (what was its Los), the Fremd-LV none: its OZ
    // are read as they are written (01.0010), never completed with a lot (KA4.2).
    const v = compareLv(office(), foreign());
    expect(v.counts).toMatchObject({ gleich: 0, geaendert: 0, nurLinks: 12, nurRechts: 8 });
    const p = v.pairs.find((x) => x.left?.oz === '1.01.0010');
    expect(p?.status).toBe('nurLinks');
    expect(v.titles).toContainEqual({
      kind: 'umbenannt',
      left: { key: '1', name: 'Malerarbeiten' },
      right: { key: '01', name: 'Bodenbelagsarbeiten Ateliers' },
    });
    expect(v.titles.filter((t) => t.kind === 'nurLinks').map((t) => t.left?.name)).toEqual([
      'Vorarbeiten',
      'Wandflächen',
      'Deckenflächen',
      'Stundenlohnarbeiten',
    ]);
    // The template has no quantities: missing, never 0.
    expect(v.pairs.filter((x) => x.left).every((x) => x.left?.quantity === null)).toBe(true);
  });

  it('Fremd-LV against an edited copy of itself', () => {
    const left = foreign();
    const right: ComparedLv = {
      ...structuredClone(left),
      titles: left.titles.map((t) =>
        t.key === '03' ? { ...t, name: 'Bodenbelag Werkstatt' } : t,
      ),
    };
    const pos = right.positions as Position[];
    const find = (key: string) => pos.find((p) => p.key === key) as Position;
    find('import:01.0020').source.longText = 'Spachtelmasse bis 5 mm, vollflächig, geschliffen.';
    find('import:01.0010').source.quantity = 420;
    find('import:01.0060').unit = 'St';
    find('import:03.0010').oz = '03.0030';
    pos.splice(pos.indexOf(find('import:03.0020')), 1);
    pos.splice(6, 0, {
      ...structuredClone(find('import:01.0010')),
      key: 'neu',
      oz: '01.0080',
      source: {
        shortText: 'Fugenabdichtung',
        longText: 'Randfugen dauerelastisch schließen.',
        quantity: 120,
      },
      unit: 'm',
    });

    const v = compareLv(left, right);
    const kind = Object.fromEntries(
      v.pairs.map((p) => [`${p.left?.oz ?? '-'}>${p.right?.oz ?? '-'}`, pairKind(p)]),
    );
    expect(kind).toEqual({
      '01.0010>01.0010': 'Menge/Einheit anders',
      '01.0020>01.0020': 'Text geändert',
      '01.0030>01.0030': 'gleich',
      '01.0060>01.0060': 'Menge/Einheit anders',
      '01.0070>01.0070': 'gleich',
      '->01.0080': 'nur rechts',
      '03.0010>03.0030': 'OZ anders',
      '03.0020>-': 'nur links',
    });
    // The duplicate OZ 01.0070 pairs each with its own text.
    const duplicate = v.pairs.filter((p) => p.left?.oz === '01.0070');
    expect(duplicate.map((p) => [p.left?.shortText, p.right?.shortText])).toEqual([
      ['Treppenstufe Kautschuk', 'Treppenstufe Kautschuk'],
      ['Sauberlaufzone', 'Sauberlaufzone'],
    ]);
    const filler = v.pairs.find((p) => p.left?.oz === '01.0020');
    expect(filler?.longTextDiff).toContainEqual({ kind: 'neu', text: '5' });
    expect(v.pairs.find((p) => p.right?.oz === '03.0030')?.assignment).toBe('text');
    expect(v.titles).toEqual([
      {
        kind: 'umbenannt',
        left: { key: '03', name: 'Bodenbelagsarbeiten Werkstatt' },
        right: { key: '03', name: 'Bodenbelag Werkstatt' },
      },
    ]);
    // Order: the right-only position sits after its right-hand predecessor.
    expect(v.pairs.findIndex((p) => p.right?.oz === '01.0080')).toBe(
      v.pairs.findIndex((p) => p.left?.shortText === 'Sauberlaufzone') + 1,
    );
  });

  it('an empty threshold switches its pass off and says so', () => {
    const s = standardThresholds();
    s.textSimilarity.value = null;
    const left = foreign();
    const right = structuredClone(left);
    (right.positions[0] as Position).oz = '01.0005';
    const v = compareLv(left, right, s);
    expect(v.counts.nurLinks).toBe(1);
    expect(v.notApplied).toHaveLength(1);
    expect(standardThresholds().textSimilarity).toMatchObject({
      source: 'vorbelegt',
      confirmed: false,
    });
  });

  it('compares, never changes', () => {
    const a = office();
    const b = foreign();
    const before = JSON.stringify([a, b]);
    compareLv(a, b);
    expect(JSON.stringify([a, b])).toBe(before);
  });
});

describe('Übernehmen und Gliederung', () => {
  function selection() {
    const b = office();
    const f = foreign();
    let s = emptySelection();
    s = mark(s, b, 'import:1.02.0030', 'uebernehmen', 'Silikat für die Ateliers');
    s = mark(s, b, 'import:1.01.0010', 'uebernehmen');
    s = mark(s, b, 'import:1.04.0010', 'verwerfen');
    s = mark(s, f, 'import:01.0010', 'uebernehmen');
    s = mark(s, f, 'import:01.0030', 'uebernehmen');
    s = mark(s, f, 'import:01.0020', 'pruefen', 'Spachteldicke klären');
    return { s, b, f };
  }

  it('builds titles and empty positions with provenance; quantities stay null', () => {
    const g = structureFrom(selection().s, '1.01.0010');
    expect(g.titles.map((t) => `${t.oz} ${t.name}`)).toEqual([
      '1.01 Vorarbeiten',
      '1.02 Wandflächen',
      '1.03 Bodenbelagsarbeiten Ateliers',
    ]);
    expect(g.proposals.map((p) => `${p.oz} ${p.shortText} | ${p.provenance}`)).toEqual([
      '1.01.0010 Untergrund prüfen | aus Büro-LV Maler 1.01.0010',
      '1.02.0010 Silikatanstrich Wand | aus Büro-LV Maler 1.02.0030',
      '1.03.0010 Untergrund vorbereiten | aus Fremd-LV Bodenbelag 01.0010',
    ]);
    for (const p of g.proposals) {
      expect(p.quantity).toBeNull();
      expect(p.unitPrice).toBeNull();
      expect(p.skipped[0]).toContain('keine 0');
    }
    expect(g.proposals[1]?.note).toBe('Silikat für die Ateliers');
    expect(g.discarded).toBe(1);
  });

  it('„prüfen" and a text with a product name stay open, with the reason', () => {
    const g = structureFrom(selection().s, '1.01.0010');
    expect(g.open.map((o) => `${o.oz} ${o.reason}`)).toEqual([
      '01.0020 zur Prüfung markiert — nicht übernommen',
      '01.0030 Produktname im Text — erst neutralisieren (Workflow Bauteilvorgaben), dann übernehmen',
    ]);
  });

  it('with a neutraliser the product position is proposed without the name', () => {
    const neutral = (text: string) => {
      const names = ['Belagsmanufaktur Weber & Sohn', 'Weberflex Atelier 3.0'].filter((n) =>
        text.includes(n),
      );
      let out = text
        .replace(/ ?Fabrikat Belagsmanufaktur Weber & Sohn,/, '')
        .replace(/ Weberflex Atelier 3\.0,/, '');
      out = out.replace(/\s+,/g, ',');
      return { text: out, names };
    };
    const g = structureFrom(selection().s, '01.0010', { neutralise: neutral });
    const p = g.proposals.find((x) => x.provenance.endsWith(' 01.0030'));
    expect(p?.oz).toBe('03.0020');
    expect(p?.longText).not.toContain('Weber');
    expect(p?.removedNames).toEqual(['Belagsmanufaktur Weber & Sohn', 'Weberflex Atelier 3.0']);
  });

  it('marking again replaces the decision; unmarking removes it', () => {
    const { s, b } = selection();
    const fresh = mark(s, b, 'import:1.01.0010', 'verwerfen', 'doch nicht');
    expect(fresh.eintraege).toHaveLength(s.eintraege.length);
    expect(structureFrom(fresh, '1.01.0010').proposals).toHaveLength(2);
    expect(clearMark(fresh, 'Büro-LV Maler', 'import:1.01.0010').eintraege).toHaveLength(
      s.eintraege.length - 1,
    );
    expect(() => mark(s, b, 'gibt-es-nicht', 'uebernehmen')).toThrow(/gibt es/);
  });

  it('a mask that is not one proposes nothing and says why', () => {
    const g = structureFrom(selection().s, 'Titel');
    expect(g.proposals).toEqual([]);
    expect(g.messages[0]).toContain('keine OZ-Maske');
    expect(g.open.length).toBe(5);
  });

  it('same title name from two templates becomes one title; similar positions are reported', () => {
    const f = foreign();
    const copy: ComparedLv = { ...structuredClone(f), name: 'Fremd-LV alt' };
    let s = emptySelection();
    s = mark(s, f, 'import:01.0010', 'uebernehmen');
    s = mark(s, copy, 'import:01.0010', 'uebernehmen');
    const g = structureFrom(s, '1.01.0010');
    expect(g.titles).toHaveLength(1);
    expect(g.titles[0]?.provenance).toEqual(['aus Fremd-LV Bodenbelag 01', 'aus Fremd-LV alt 01']);
    expect(g.messages.some((m) => m.startsWith('Möglicherweise doppelt'))).toBe(true);
  });
});
