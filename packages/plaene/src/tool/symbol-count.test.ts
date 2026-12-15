import { describe, expect, it } from 'vitest';
import type { SymbolFind } from '../quantities/symbol-search.js';
import type { Point } from '../view/types.js';
import { EMPTY_MARKINGS, type MarkingState } from './history.js';
import { readMarkingFile, writeMarkingFile } from './marking-file.js';
import { foundMarks, type Markup, markupRow, markupsCsv } from './markup.js';
import { confirmFound, countedProposals, numberProposals } from './symbol-count.js';

const P = (x: number, y: number): Point => ({ x, y });
/** A find of 20 × 20 around `at`. */
const fund = (seite: number, at: Point, extra: Partial<SymbolFind> = {}): SymbolFind => ({
  seite,
  mitte: at,
  umriss: [P(at.x - 10, at.y - 10), P(at.x + 10, at.y - 10), P(at.x + 10, at.y + 10), P(at.x - 10, at.y + 10)],
  drehung: 0,
  massstab: 1,
  gespiegelt: false,
  deckung: 1,
  fremd: 0,
  guete: 1,
  vorlage: false,
  ...extra,
});
const count = (id: string, seite: number, punkte: Point[], extra: Partial<Markup> = {}): Markup => ({ id, seite, art: 'zaehlen', punkte, fang: punkte.map(() => null), bezeichnung: 'Innentür', notiz: '', symbol: '■', ...extra });
const ids = () => {
  let n = 0;
  return () => `z${++n}`;
};
const NEW: Markup = { id: '', seite: 1, art: 'zaehlen', punkte: [], fang: [], bezeichnung: 'Zählen 3', notiz: '', symbol: '○' };

describe('Vorschläge der Symbolsuche', () => {
  const pages = [
    { seite: 2, funde: [fund(2, P(50, 50))], ohneGeometrie: false, zuViele: false },
    { seite: 1, funde: [fund(1, P(100, 100), { vorlage: true }), fund(1, P(200, 100)), fund(1, P(300, 100), { gespiegelt: true })], ohneGeometrie: false, zuViele: false },
  ];
  const proposals = numberProposals(pages);

  it('sind nach Seiten nummeriert', () => {
    expect(proposals.map((p) => [p.nr, p.id])).toEqual([
      [1, '1.1'],
      [2, '1.2'],
      [3, '1.3'],
      [4, '2.1'],
    ]);
  });

  it('„schon gezählt“: eine Zählmarke der Zählung im Umriss oder knapp daneben, je Marke nur ein Vorschlag; auch eine Zählung gleichen Betreffs auf einer anderen Seite', () => {
    // one mark in the outline of 1.1, one just outside 1.2 (in its margin), one far from everything
    const target = count('m8', 1, [P(102, 98), P(212, 100), P(500, 500)]);
    const other = count('m9', 2, [P(50, 52)]);
    const foreign = count('m10', 2, [P(50, 50)], { bezeichnung: 'Fenster' });
    expect([...countedProposals(proposals, [target, other, foreign], target)].sort()).toEqual(['1.1', '1.2', '2.1']);
    // without a target nothing counts as counted
    expect(countedProposals(proposals, [target], null).size).toBe(0);
  });

  it('bestätigt wird nur, was gewählt ist: in die Zählung auf ihrer Seite, je Marke „aus Symbolsuche“; eine andere Seite bekommt eine Zählung gleichen Betreffs', () => {
    const target = count('m8', 1, [P(102, 98)], { oz: '01.06.0010', ebene: 'Türen', farbe: 'rot', status: 'geprüft' });
    const state: MarkingState = { ...EMPTY_MARKINGS, markups: [target] };
    expect(confirmFound(state, { target, neu: NEW, chosen: [], id: ids() }).state).toBe(state);
    const r = confirmFound(state, { target, neu: NEW, chosen: [proposals[1]?.fund as SymbolFind, proposals[3]?.fund as SymbolFind], id: ids() });
    expect(r.added).toBe(2);
    expect(r.counts).toEqual(['m8', 'z1']);
    const [m8, z1] = r.state.markups as [Markup, Markup];
    expect(m8.punkte).toEqual([P(102, 98), P(200, 100)]);
    expect(m8.fang).toEqual([null, null]);
    expect(m8.ausSymbolsuche).toEqual([false, true]);
    expect(z1).toMatchObject({ id: 'z1', seite: 2, art: 'zaehlen', bezeichnung: 'Innentür', oz: '01.06.0010', ebene: 'Türen', farbe: 'rot', symbol: '■', punkte: [P(50, 50)], ausSymbolsuche: [true] });
    expect(z1.status).toBeUndefined();
    expect(markupRow(m8, undefined).formel).toBe('2 Zählmarken auf Seite 1, davon 1 aus Symbolsuche (bestätigt)');
    expect(foundMarks(m8)).toBe(1);
    // a second confirmation on page 2 goes into the count made there
    const again = confirmFound(r.state, { target, neu: NEW, chosen: [fund(2, P(80, 50))], id: ids() });
    expect(again.counts).toEqual(['z1']);
    expect(again.state.markups.find((m) => m.id === 'z1')?.ausSymbolsuche).toEqual([true, true]);
  });

  it('ohne Ziel entstehen neue Zählungen aus der Vorlage, je Seite eine', () => {
    const r = confirmFound(EMPTY_MARKINGS, { target: null, neu: NEW, chosen: proposals.map((p) => p.fund), id: ids() });
    expect(r.state.markups.map((m) => [m.id, m.seite, m.bezeichnung, m.symbol, m.punkte.length, foundMarks(m)])).toEqual([
      ['z1', 1, 'Zählen 3', '○', 3, 3],
      ['z2', 2, 'Zählen 3', '○', 1, 1],
    ]);
  });

  it('die Ausgabe nennt die Herkunft im Rechenweg', () => {
    const m = count('m8', 1, [P(1, 1), P(2, 2), P(3, 3)], { ausSymbolsuche: [true, false, true] });
    expect(markupsCsv([markupRow(m, undefined)])).toContain('3 Zählmarken auf Seite 1, davon 2 aus Symbolsuche (bestätigt)');
    expect(markupRow(count('m9', 1, [P(1, 1)]), undefined).formel).toBe('1 Zählmarken auf Seite 1');
  });
});

describe('Markierungsdatei Fassung 4: „fromSymbolSearch“', () => {
  const file = (markups: Markup[]) => writeMarkingFile({ pdf: { name: 'Plan.pdf', pages: 2 }, state: { ...EMPTY_MARKINGS, markups } });

  it('hin und zurück; nur geschrieben, wenn eine Marke aus der Suche stammt', () => {
    const m = count('m8', 1, [P(1, 1), P(2, 2)], { ausSymbolsuche: [false, true] });
    const text = file([m, count('m9', 1, [P(3, 3)]), count('m10', 1, [P(4, 4)], { ausSymbolsuche: [false] })]);
    expect(text).toContain('"fromSymbolSearch": [\n        false,\n        true\n      ]');
    expect(text.match(/fromSymbolSearch/g)).toHaveLength(1);
    const r = readMarkingFile(text);
    if (!r.ok) throw new Error(r.reason);
    expect(r.file.state.markups[0]?.ausSymbolsuche).toEqual([false, true]);
    expect(r.file.state.markups[1]?.ausSymbolsuche).toBeUndefined();
    expect(r.file.state.markups[2]?.ausSymbolsuche).toBeUndefined();
    expect(writeMarkingFile(r.file)).toBe(file([m, count('m9', 1, [P(3, 3)]), count('m10', 1, [P(4, 4)])]));
  });

  it('eine ältere Fassung damit, eine andere Art, eine falsche Länge: abgelehnt mit Grund', () => {
    const text = file([count('m8', 1, [P(1, 1), P(2, 2)], { ausSymbolsuche: [true, true] })]);
    expect(readMarkingFile(text.replace('"version": 4', '"version": 3'))).toEqual({ ok: false, reason: 'Markierung 1: „fromSymbolSearch“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.' });
    expect(readMarkingFile(text.replace('"kind": "zaehlen"', '"kind": "polylinie"'))).toEqual({ ok: false, reason: 'Markierung 1: nur Zählmarken können aus der Symbolsuche stammen.' });
    const short = JSON.parse(text);
    short.markings[0].fromSymbolSearch = [true];
    expect(readMarkingFile(JSON.stringify(short))).toEqual({ ok: false, reason: 'Markierung 1: „fromSymbolSearch“ ist nicht je Zählmarke ja oder nein.' });
  });
});
