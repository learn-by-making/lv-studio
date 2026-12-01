import { describe, expect, it } from 'vitest';
import { BLOCKS, type BlockDefinition } from './catalogue.js';
import { FAMILIES, classificationOf } from './families.js';
import { familyFormat } from './ports.js';
import { kitOverview, firstSentence, familyColour, sortOverview, countOverview } from './overview.js';

const ids = (f: ReturnType<typeof kitOverview>) => f.flatMap((x) => x.blocks.map((b) => b.id));

describe('Baukasten-Übersicht', () => {
  it('nothing is missing: every block of the kit once, only entries kept for saved workflows and retired ones left out', () => {
    const all = ids(kitOverview({}));
    const expected = BLOCKS.filter((b) => !b.replacedBy && !b.retired).map((b) => b.id);
    expect([...all].sort()).toEqual([...expected].sort());
    expect(new Set(all).size).toBe(all.length);
  });

  it('a retired block is offered nowhere in the Übersicht, not even when the workflow has it', () => {
    const retired = ['baustelleneinrichtung', 'geruest', 'stundenlohn'];
    const all = ids(kitOverview({ inWorkflow: retired }));
    for (const id of retired) expect(all, id).not.toContain(id);
    expect(ids(kitOverview({ search: 'Gerüst' }))).not.toContain('geruest');
  });

  it('families in FAMILIEN order, blocks in catalogue order, each in its own family', () => {
    const f = kitOverview({});
    expect(f.map((x) => x.info.code)).toEqual(FAMILIES.map((x) => x.code));
    for (const fam of f) {
      for (const b of fam.blocks) expect(classificationOf(b.id)?.family).toBe(fam.info.code);
      const reihenfolge = fam.blocks.map((b) => BLOCKS.findIndex((x) => x.id === b.id));
      expect(reihenfolge).toEqual([...reihenfolge].sort((a, b) => a - b));
    }
    // unevenly filled rows, as on the slide: ELM has many, MOD two (Modell lesen, IFC-Ansicht)
    const n = (k: string) => f.find((x) => x.info.code === k)?.blocks.length ?? 0;
    expect(n('ELM')).toBeGreaterThan(5);
    expect(n('MOD')).toBe(2);
  });

  it('planned blocks are in, with status geplant — never hidden', () => {
    const f = kitOverview({});
    const all = f.flatMap((x) => x.blocks);
    const geplant = BLOCKS.filter((b) => !b.available && !b.replacedBy && !all.find((x) => x.id === b.id)?.preview);
    expect(geplant.length).toBeGreaterThan(0);
    for (const b of geplant) expect(all.find((x) => x.id === b.id)?.status).toBe('geplant');
    // and nothing that runs today is called geplant
    for (const b of all.filter((x) => x.status === 'geplant')) expect(BLOCKS.find((x) => x.id === b.id)?.available).toBe(false);
  });

  it('a previewable AI block can be placed; a planned one says geplant', () => {
    const all = kitOverview({}).flatMap((x) => x.blocks);
    expect(all.find((b) => b.id === 'ki-lokal')).toMatchObject({ status: 'verfuegbar', preview: true, family: 'LV', role: 'ki' });
    expect(all.find((b) => b.id === 'ki-winzig')?.status).toBe('geplant');
  });

  it('one build (0065): a former Plus block is verfügbar', () => {
    const all = kitOverview({}).flatMap((x) => x.blocks);
    expect(all.find((b) => b.id === 'preisspiegel')).toMatchObject({ status: 'verfuegbar' });
    expect(BLOCKS.some((b) => b.id === 'preisspiegel')).toBe(true);
  });

  it('a block already in the workflow says so', () => {
    const f = kitOverview({ inWorkflow: ['raumliste'] }).flatMap((x) => x.blocks);
    expect(f.find((b) => b.id === 'raumliste')?.status).toBe('imWorkflow');
    expect(f.find((b) => b.id === 'tuerliste')?.status).toBe('verfuegbar');
  });

  it('a family has the colour of the data it outputs, BEF one of its own; ports come with each block', () => {
    const f = kitOverview({});
    for (const fam of f) expect(fam.colour).toBe(fam.info.code === 'BEF' ? 'befund' : familyFormat(fam.info.code));
    expect(familyColour('BEF')).toBe('befund');
    // BEF no longer shares the green of the list families
    expect(f.filter((x) => x.colour === familyColour('BEF')).map((x) => x.info.code)).toEqual(['BEF']);
    expect(f.find((x) => x.info.code === 'LV')?.colour).toBe('gaeb');
    expect(f.find((x) => x.info.code === 'PLN')?.colour).toBe('pdf');
    const surfaces = f.flatMap((x) => x.blocks).find((b) => b.id === 'flaechengewerke');
    expect(surfaces?.inputs).toContain('rooms');
    expect(surfaces?.outputs).toContain('positions');
  });

  it('search over name, description and family code; empty families stay as rows unless asked', () => {
    const f = kitOverview({ search: 'raumliste' });
    expect(ids(f)).toContain('raumliste');
    expect(f.length).toBe(FAMILIES.length);
    const only = kitOverview({ search: 'TRM', onlyFilled: true });
    expect(only.map((x) => x.info.code)).toContain('TRM');
    expect(kitOverview({ search: 'gibt es nicht xyz', onlyFilled: true })).toEqual([]);
  });

  it('own blocks land in the family of what they output', () => {
    const own: BlockDefinition = {
      id: 'buero.tueren-zaehlen',
      name: 'Türen zählen',
      description: 'zählt Türen',
      maturity: 'experimental',
      available: true,
      icon: 'liste',
      inputs: ['list'],
      outputs: ['findings'],
    };
    const b = kitOverview({ ownBlocks: [own] }).flatMap((x) => x.blocks).find((x) => x.id === own.id);
    expect(b).toMatchObject({ family: 'BEF', role: 'umwandler', own: true, status: 'verfuegbar' });
  });

  it('counts per status', () => {
    const n = countOverview(kitOverview({ inWorkflow: ['raumliste'] }));
    expect(n.alle).toBe(n.verfuegbar + n.geplant + n.imWorkflow);
    expect(n.imWorkflow).toBe(1);
  });

  it('the grid order: reading in first, writing out next, then the rest, each by name', () => {
    const elm = kitOverview({}).find((x) => x.info.code === 'ELM')?.blocks ?? [];
    const o = sortOverview(elm);
    const rank = (a: string) => (a === 'erzeuger' ? 0 : a === 'ausgabe' ? 1 : 2);
    expect(o.map((b) => rank(b.role))).toEqual([...o.map((b) => rank(b.role))].sort());
    const producer = o.filter((b) => b.role === 'erzeuger').map((b) => b.name);
    expect(producer).toEqual([...producer].sort((a, b) => a.localeCompare(b, 'de')));
    expect(sortOverview([{ name: 'B', role: 'filter' }, { name: 'Z', role: 'ausgabe' }, { name: 'A', role: 'filter' }, { name: 'Y', role: 'erzeuger' }]).map((b) => b.name)).toEqual(['Y', 'Z', 'A', 'B']);
  });

  it('the line below: the first sentence, abbreviations do not end it, a long one ends at its dash', () => {
    expect(firstSentence('Liest Räume. Dann mehr.')).toBe('Liest Räume.');
    expect(firstSentence('Liest z. B. Räume aus Nr. 3 und mehr. Zweiter Satz.')).toBe('Liest z. B. Räume aus Nr. 3 und mehr.');
    expect(firstSentence('Räume aus Tabelle oder Raumbuch')).toBe('Räume aus Tabelle oder Raumbuch');
    const lang = `${'Ein sehr langer Satz '.repeat(4)}— und danach noch eine ganze Menge Text, der nicht mehr in eine Zeile passt`;
    expect(firstSentence(lang)).toBe('Ein sehr langer Satz '.repeat(4).trimEnd());
    for (const b of BLOCKS) expect(firstSentence(b.description).length).toBeLessThanOrEqual(b.description.length);
  });
});
