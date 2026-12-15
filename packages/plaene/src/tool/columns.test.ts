import { readZipStored } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import { addColumn, cellText, changeColumn, columnCells, columnNameProblem, formulaProblems, type MarkupColumn, moveColumn, removeColumn, renameColumn, withValue } from './columns.js';
import { evaluateFormula, formulaNumber, formulaWords, parseFormula, renameInFormula } from './formula.js';
import { EMPTY_MARKINGS, type MarkingState, record, redo, startHistory, undo } from './history.js';
import { type MarkingFile, readMarkingFile, writeMarkingFile } from './marking-file.js';
import { type Markup, markupRow, markupsCsv, markupsXlsx } from './markup.js';

/** 1 page unit = 1 cm: a fictional page at a declared scale. */
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };

/** A fictional room of 6,00 m × 4,10 m = 24,60 m². */
const room: Markup = {
  id: 'f1',
  seite: 1,
  art: 'flaeche',
  punkte: [
    { x: 0, y: 0 },
    { x: 600, y: 0 },
    { x: 600, y: 410 },
    { x: 0, y: 410 },
  ],
  fang: [null, null, null, null],
  bezeichnung: 'Linoleum Gruppenraum',
  notiz: '',
};
/** A fictional wall of 12,40 m. */
const wall: Markup = { id: 'l1', seite: 1, art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: 1240, y: 0 }], fang: [null, null], bezeichnung: 'Sockelleiste Flur', notiz: '' };

const zahl = (id: string, name: string, einheit?: string): MarkupColumn => ({ id, name, art: 'zahl', ...(einheit ? { einheit } : {}) });
const formel = (id: string, name: string, f: string, einheit?: string): MarkupColumn => ({ id, name, art: 'formel', formel: f, ...(einheit ? { einheit } : {}) });

const parsed = (text: string) => {
  const p = parseFormula(text);
  if (!p.ok) throw new Error(p.reason);
  return p;
};
const reason = (text: string) => {
  const p = parseFormula(text);
  return p.ok ? '' : p.reason;
};
const calc = (text: string, values: Record<string, number> = {}) => {
  const r = evaluateFormula(parsed(text).node, (n) => values[n.toLowerCase()] as number);
  return r.ok ? r.value : r.reason;
};

describe('Formelleser: was eine Formel sein darf', () => {
  it('rechnet + − × ÷ mit Klammern und Punkt vor Strich, deutsche Zahlen mit Komma', () => {
    expect(calc('1 + 2 × 3')).toBe(7);
    expect(calc('(1 + 2) × 3')).toBe(9);
    expect(calc('10 − 4 − 3')).toBe(3);
    expect(calc('12 ÷ 4 ÷ 3')).toBe(1);
    expect(calc('2,5 × 2')).toBe(5);
    expect(calc('−3 + 5')).toBe(2);
    expect(calc('-(2 + 3) × 2')).toBe(-10);
  });

  it('nimmt * / - (und – · :) als getippte Formen von × ÷ −; die Worte schreiben die richtigen Zeichen', () => {
    expect(calc('6 * 2 / 3 - 1')).toBe(3);
    expect(calc('6 · 2 : 3 – 1')).toBe(3);
    expect(formulaWords(parsed('6*2/3-1').node)).toBe('6 × 2 ÷ 3 − 1');
  });

  it('liest Namen bar als ein Wort und in eckigen Klammern mit Leerzeichen; groß und klein sind gleich', () => {
    const p = parsed('Wert × (1 + [Verschnitt in Prozent] ÷ 100) + höhe');
    expect(p.names.map((n) => n.name)).toEqual(['Wert', 'Verschnitt in Prozent', 'höhe']);
    expect(p.names[1]?.at).toBe(13);
    expect(calc('WERT × [verschnitt in prozent]', { wert: 2, 'verschnitt in prozent': 3 })).toBe(6);
    expect(formulaWords(p.node)).toBe('Wert × (1 + [Verschnitt in Prozent] ÷ 100) + höhe');
  });

  it('sagt bei einer falschen Formel, was falsch ist und an welcher Stelle', () => {
    expect(reason('')).toBe('Die Formel ist leer.');
    expect(reason('Wert ×')).toBe('Die Formel endet nach „×“; es fehlt eine Zahl oder ein Name.');
    expect(reason('Wert × × 2')).toBe('An Stelle 8 steht „×“, wo eine Zahl oder ein Name stehen muss.');
    expect(reason('(Wert + 2')).toBe('Die Klammer „(“ an Stelle 1 wird nicht geschlossen.');
    expect(reason('Wert + 2)')).toBe('Die Klammer „)“ an Stelle 9 hat keine öffnende Klammer.');
    expect(reason('Wert 2')).toBe('Vor „2“ an Stelle 6 fehlt ein Rechenzeichen (+ − × ÷).');
    expect(reason('Wert % 2')).toContain('Das Zeichen „%“ an Stelle 6 ist in einer Formel nicht erlaubt');
    expect(reason('Wert × 1.05')).toBe('„1.05“ an Stelle 8: Dezimalstellen mit Komma schreiben (z. B. 1,05); ein Punkt ist in einer Formel nicht erlaubt.');
    expect(reason('Wert × 1,')).toBe('Nach dem Komma an Stelle 9 fehlen die Dezimalstellen.');
    expect(reason('[Verschnitt × 2')).toBe('Die eckige Klammer „[“ an Stelle 1 wird nicht geschlossen.');
    expect(reason('Wert × []')).toBe('An Stelle 8 steht „[]“ ohne Namen darin.');
    expect(reason('Wert × ()')).toBe('Die Klammern an Stelle 8 sind leer.');
    expect(reason('Wert ]')).toBe('Die eckige Klammer „]“ an Stelle 6 hat keine öffnende Klammer.');
  });

  it('Division durch 0 gibt keinen Wert, mit der Stelle', () => {
    expect(calc('Wert ÷ (2 − 2)', { wert: 4 })).toBe('Division durch 0 an Stelle 6 („(2 − 2)“ ist 0).');
  });

  it('schreibt Zahlen in Worten mit höchstens drei Stellen, ohne Nullen am Ende', () => {
    expect(formulaNumber(24.6)).toBe('24,6');
    expect(formulaNumber(3)).toBe('3');
    expect(formulaNumber(0.05)).toBe('0,05');
    expect(formulaNumber(1234.5678)).toBe('1.234,568');
  });

  it('benennt einen Namen um und lässt den übrigen Text, wie er getippt ist', () => {
    expect(renameInFormula('Wert*(1+verschnitt)', (n) => (n.toLowerCase() === 'verschnitt' ? 'Verschnitt Belag' : null))).toBe('Wert*(1+[Verschnitt Belag])');
    expect(renameInFormula('[Alt Name] + 2', (n) => (n === 'Alt Name' ? 'Neu' : null))).toBe('Neu + 2');
  });
});

describe('Eigene Spalten: anlegen, umbenennen, ordnen, entfernen', () => {
  const state = (columns: MarkupColumn[], markups: Markup[] = [room]): MarkingState => ({ ...EMPTY_MARKINGS, markups, columns });

  it('ein Name ist eindeutig, nie eine Größe der Formeln und ohne eckige Klammer', () => {
    const cols = [zahl('c1', 'Verschnitt')];
    expect(columnNameProblem(cols, 'verschnitt')).toBe('Eine Spalte „verschnitt“ gibt es schon.');
    expect(columnNameProblem(cols, 'Verschnitt', 'c1')).toBeNull();
    expect(columnNameProblem(cols, ' ')).toBe('Eine Spalte braucht einen Namen.');
    expect(columnNameProblem(cols, 'Höhe')).toContain('schon eine Größe jeder Formel');
    expect(columnNameProblem(cols, 'a [b]')).toContain('keine eckige Klammer');
    expect(addColumn(state(cols), zahl('c2', 'Wert'))).toEqual(state(cols));
  });

  it('Umbenennen schreibt die Formeln mit, die die Spalte nennen; ein falscher Name ändert nichts', () => {
    const s = state([zahl('c1', 'Verschnitt'), formel('c2', 'Mit Verschnitt', 'Wert × (1 + verschnitt)')]);
    const r = renameColumn(s, 'c1', 'Verschnitt Belag');
    expect(r.columns?.[0]?.name).toBe('Verschnitt Belag');
    expect(r.columns?.[1]?.formel).toBe('Wert × (1 + [Verschnitt Belag])');
    expect(renameColumn(s, 'c1', 'Mit Verschnitt')).toBe(s);
  });

  it('ordnet um, ändert Optionen, Formel und Einheit nur, wo die Art sie hat', () => {
    const s = state([zahl('c1', 'A'), { id: 'c2', name: 'Belag', art: 'auswahl', optionen: ['Linoleum'] }, formel('c3', 'F', 'Wert')]);
    expect(moveColumn(s, 'c3', -1).columns?.map((c) => c.id)).toEqual(['c1', 'c3', 'c2']);
    expect(moveColumn(s, 'c1', -1)).toBe(s);
    expect(changeColumn(s, 'c2', { optionen: ['Linoleum', 'Parkett'] }).columns?.[1]?.optionen).toEqual(['Linoleum', 'Parkett']);
    expect(changeColumn(s, 'c1', { formel: 'Wert' })).toBe(s);
    expect(changeColumn(s, 'c3', { einheit: 'm²' }).columns?.[2]?.einheit).toBe('m²');
    expect(changeColumn(changeColumn(s, 'c3', { einheit: 'm²' }), 'c3', { einheit: '' }).columns?.[2]).not.toHaveProperty('einheit');
  });

  it('Entfernen nimmt die Werte mit; eine Formel, die die Spalte nannte, hat dann keinen Wert, mit Grund', () => {
    const s = state([zahl('c1', 'Verschnitt'), formel('c2', 'Mit Verschnitt', 'Wert × (1 + Verschnitt)')], [withValue(room, 'c1', 0.05)]);
    const r = removeColumn(s, 'c1');
    expect(r.columns?.map((c) => c.id)).toEqual(['c2']);
    expect(r.markups[0]).not.toHaveProperty('werte');
    const [cell] = columnCells(markupRow(r.markups[0] as Markup, CAL), r.columns ?? []);
    expect(cell?.wert).toBeNull();
    expect(cell?.grund).toBe('Unbekannter Name „Verschnitt“ an Stelle 13: keine Spalte und keine der Größen Wert, Anzahl, Höhe.');
    // the last column gone: no field left
    expect(removeColumn(r, 'c2')).not.toHaveProperty('columns');
  });

  it('ein leerer Wert ist kein Wert (nie 0), ein Wert wird ersetzt und wieder genommen', () => {
    const m = withValue(withValue(room, 'c1', 0.05), 'c2', 'Linoleum');
    expect(m.werte).toEqual({ c1: 0.05, c2: 'Linoleum' });
    expect(withValue(m, 'c2', '').werte).toEqual({ c1: 0.05 });
    expect(withValue(withValue(m, 'c2', null), 'c1', null)).not.toHaveProperty('werte');
    expect(withValue(m, 'c1', 0.05)).toBe(m);
  });

  it('Rückgängig und Wiederholen decken Spalten und Werte', () => {
    let h = startHistory(state([]));
    h = record(h, addColumn(h.present, zahl('c1', 'Verschnitt')));
    h = record(h, { ...h.present, markups: h.present.markups.map((m) => withValue(m, 'c1', 0.05)) });
    h = record(h, renameColumn(h.present, 'c1', 'Zuschlag'));
    h = undo(h);
    expect(h.present.columns?.[0]?.name).toBe('Verschnitt');
    h = undo(h);
    expect(h.present.markups[0]).not.toHaveProperty('werte');
    h = undo(h);
    expect(h.present.columns ?? []).toEqual([]);
    h = redo(redo(redo(h)));
    expect(h.present.columns?.[0]?.name).toBe('Zuschlag');
    expect(h.present.markups[0]?.werte).toEqual({ c1: 0.05 });
  });
});

describe('Formelspalten je Zeile', () => {
  const cols: MarkupColumn[] = [
    zahl('c1', 'Verschnitt'),
    { id: 'c2', name: 'Belag', art: 'auswahl', optionen: ['Linoleum', 'Parkett'] },
    formel('c3', 'Mit Verschnitt', 'Wert × (1 + Verschnitt)', 'm²'),
    formel('c4', 'Wandfläche', 'Wert × Höhe', 'm²'),
    formel('c5', 'Doppelt', '[Mit Verschnitt] × 2', 'm²'),
  ];
  const row = (m: Markup, cal: Calibration | null = CAL) => markupRow(m, cal);

  it('rechnet mit Wert und eigener Zahlenspalte; die Formel steht in Worten mit den Zahlen', () => {
    const cells = columnCells(row(withValue(withValue(room, 'c1', 0.05), 'c2', 'Linoleum')), cols);
    expect(cells.map((c) => c.id)).toEqual(['c1', 'c2', 'c3', 'c4', 'c5']);
    expect(cells[0]).toMatchObject({ wert: 0.05, grund: null });
    expect(cells[1]).toMatchObject({ wert: 'Linoleum' });
    expect(cells[2]?.wert).toBeCloseTo(25.83, 9);
    expect(cells[2]?.formel).toBe('Wert × (1 + Verschnitt) = 24,6 × (1 + 0,05) = 25,83 m²');
    expect(cellText(cells[2] as never)).toBe('25,83 m²');
    // a formula of a formula
    expect(cells[4]?.wert).toBeCloseTo(51.66, 9);
  });

  it('ein fehlender Eingang ergibt keinen Wert, und der Grund nennt ihn; nie 0', () => {
    const cells = columnCells(row(room), cols);
    expect(cells[0]?.wert).toBeNull();
    expect(cells[2]).toMatchObject({ wert: null, grund: 'Es fehlt: „Verschnitt“. Ohne diese Eingänge kein Wert.' });
    expect(cells[3]).toMatchObject({ wert: null, grund: 'Es fehlt: Höhe. Ohne diese Eingänge kein Wert.' });
    expect(cells[4]?.grund).toBe('Es fehlt: „Mit Verschnitt“ (Es fehlt: „Verschnitt“. Ohne diese Eingänge kein Wert). Ohne diese Eingänge kein Wert.');
    // no scale: the Wert is missing, with its own reason
    const uncal = columnCells(row(withValue(room, 'c1', 0.05), null), cols);
    expect(uncal[2]?.grund).toBe('Es fehlt: Wert (Seite 1 ist nicht kalibriert; ohne Maßstab keine Menge). Ohne diese Eingänge kein Wert.');
  });

  it('Anzahl und Höhe stehen der Formel zur Verfügung, die Höhe einer Länge wie die einer Fläche', () => {
    const c = [formel('c1', 'W', 'Wert × Höhe × Anzahl', 'm²')];
    const [cell] = columnCells(row({ ...wall, hoehe: 2.5 }), c);
    expect(cell?.wert).toBeCloseTo(31, 9);
    expect(cell?.formel).toBe('Wert × Höhe × Anzahl = 12,4 × 2,5 × 1 = 31 m²');
    const [area] = columnCells(row({ ...room, hoehe: 0.05 }), [formel('c1', 'V', 'Wert × Höhe', 'm³')]);
    expect(area?.wert).toBeCloseTo(1.23, 9);
    expect(area?.formel).toBe('Wert × Höhe = 24,6 × 0,05 = 1,23 m³');
  });

  it('„Tiefe“ ist keine Größe der Formeln mehr: ein unbekannter Name, und frei als Spaltenname', () => {
    expect(formulaProblems([formel('f1', 'V', 'Wert × Tiefe')]).get('f1')).toBe('Unbekannter Name „Tiefe“ an Stelle 8: keine Spalte und keine der Größen Wert, Anzahl, Höhe.');
    expect(columnNameProblem([], 'Tiefe')).toBeNull();
  });

  it('eine falsche Formel hat in keiner Zeile einen Wert, mit dem Grund', () => {
    const wrong: MarkupColumn[] = [
      zahl('c1', 'Verschnitt'),
      { id: 'c2', name: 'Belag', art: 'auswahl', optionen: ['Linoleum'] },
      { id: 'c3', name: 'Notiz', art: 'text' },
      formel('f1', 'Syntax', 'Wert ×'),
      formel('f2', 'Unbekannt', 'Wert × Verschnit'),
      formel('f3', 'Text', 'Wert × Belag'),
      formel('f4', 'Selbst', 'Selbst + 1'),
      formel('f5', 'A', 'B + 1'),
      formel('f6', 'B', 'A + 1'),
      formel('f7', 'Leer', ''),
      formel('f8', 'Text2', '[Notiz] + 1'),
      formel('f9', 'Null', 'Wert ÷ (Verschnitt − 0,05)'),
    ];
    const problems = formulaProblems(wrong);
    expect(problems.get('f1')).toBe('Die Formel endet nach „×“; es fehlt eine Zahl oder ein Name.');
    expect(problems.get('f2')).toBe('Unbekannter Name „Verschnit“ an Stelle 8: keine Spalte und keine der Größen Wert, Anzahl, Höhe.');
    expect(problems.get('f3')).toBe('„Belag“ an Stelle 8 ist eine Auswahlspalte; eine Formel rechnet nur mit Zahlen und Formeln.');
    expect(problems.get('f4')).toBe('Die Formel nennt an Stelle 1 ihre eigene Spalte „Selbst“.');
    expect(problems.get('f5')).toBe('Die Formelspalten nennen sich im Kreis: „A“ → „B“ → „A“.');
    expect(problems.get('f6')).toBe('Die Formelspalten nennen sich im Kreis: „A“ → „B“ → „A“.');
    expect(problems.get('f7')).toBe('Die Formel ist leer.');
    expect(problems.get('f8')).toBe('„Notiz“ an Stelle 1 ist eine Textspalte; eine Formel rechnet nur mit Zahlen und Formeln.');
    expect(problems.has('f9')).toBe(false);
    const cells = columnCells(row(withValue(room, 'c1', 0.05)), wrong);
    for (const id of ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7', 'f8']) {
      const cell = cells.find((c) => c.id === id);
      expect(cell?.wert).toBeNull();
      expect(cell?.grund).toBe(problems.get(id));
    }
    // a division by 0 depends on the row's values
    expect(cells.find((c) => c.id === 'f9')?.grund).toContain('Division durch 0 an Stelle 6');
  });

  it('eine Auswahl, die nicht mehr in der Liste steht, bleibt und wird als fremd gekennzeichnet', () => {
    const [, cell] = columnCells(row(withValue(room, 'c2', 'Kork')), cols);
    expect(cell).toMatchObject({ wert: 'Kork', fremd: true });
  });
});

describe('Ausgabe der Liste und Markierungsdatei mit eigenen Spalten', () => {
  const cols: MarkupColumn[] = [zahl('c1', 'Verschnitt'), { id: 'c2', name: 'Belag', art: 'auswahl', optionen: ['Linoleum', 'Parkett'] }, formel('c3', 'Mit Verschnitt', 'Wert × (1 + Verschnitt)', 'm²')];
  const marked = withValue(withValue(room, 'c1', 0.05), 'c2', 'Linoleum');

  it('CSV und Excel tragen die eigenen Spalten am Ende, die Formel mit Rechenweg oder Grund', () => {
    const rows = [markupRow(marked, CAL), markupRow(wall, CAL)];
    const csv = markupsCsv(rows, cols).split('\r\n');
    expect(csv[0]?.endsWith(';Notiz;Verschnitt;Belag;Mit Verschnitt (m²);Mit Verschnitt: Rechenweg')).toBe(true);
    expect(csv[1]?.endsWith(';0,05;Linoleum;25,830;Wert × (1 + Verschnitt) = 24,6 × (1 + 0,05) = 25,83 m²')).toBe(true);
    expect(csv[2]?.endsWith(';;;;ohne Wert: Es fehlt: „Verschnitt“. Ohne diese Eingänge kein Wert.')).toBe(true);
    // without columns the list is as before
    expect(markupsCsv(rows).split('\r\n')[0]?.endsWith(';Notiz')).toBe(true);
    const all = Object.values(readZipStored(markupsXlsx(rows, 'Grundriss.pdf', cols)))
      .map((b) => new TextDecoder().decode(b))
      .join('\n');
    for (const head of ['Verschnitt', 'Mit Verschnitt (m²)', 'Mit Verschnitt: Rechenweg', 'Linoleum']) expect(all).toContain(head);
    expect(all).toContain('<v>25.83</v>');
    expect(all).toContain('<v>0.05</v>');
  });

  const file: MarkingFile = { pdf: { name: 'Grundriss EG.pdf', pages: 1 }, state: { markups: [marked, wall], calibrations: new Map([[1, CAL]]), comments: [], columns: cols } };

  it('schreibt die Spalten einmal je Datei und die Werte je Markierung, in Fassung 3, und liest sie ohne Verlust', () => {
    const text = writeMarkingFile(file);
    const json = JSON.parse(text) as { version: number; columns: unknown[]; markings: Record<string, unknown>[] };
    expect(json.version).toBe(4);
    expect(json.columns).toEqual([
      { id: 'c1', name: 'Verschnitt', kind: 'zahl' },
      { id: 'c2', name: 'Belag', kind: 'auswahl', options: ['Linoleum', 'Parkett'] },
      { id: 'c3', name: 'Mit Verschnitt', kind: 'formel', formula: 'Wert × (1 + Verschnitt)', unit: 'm²' },
    ]);
    expect(json.markings[0]?.values).toEqual({ c1: 0.05, c2: 'Linoleum' });
    expect(json.markings[1]).not.toHaveProperty('values');
    const r = readMarkingFile(text);
    if (!r.ok) throw new Error(r.reason);
    expect(r.file.state.columns).toEqual(cols);
    expect(r.file.state.markups[0]?.werte).toEqual({ c1: 0.05, c2: 'Linoleum' });
    expect(writeMarkingFile(r.file)).toBe(text);
    // without columns: no field
    expect(JSON.parse(writeMarkingFile({ ...file, state: { ...file.state, columns: [] } }))).not.toHaveProperty('columns');
  });

  it('Spalten und Werte in Fassung 1 oder 2 weist er ab', () => {
    const base = JSON.parse(writeMarkingFile(file)) as Record<string, unknown>;
    const markings = base.markings as Record<string, unknown>[];
    for (const version of [1, 2]) {
      const r = readMarkingFile(JSON.stringify({ ...base, version, markings: [markings[1]] }));
      expect(r.ok ? '' : r.reason).toBe(`Die Datei: „columns“ gibt es erst ab Fassung 3, die Datei hat Fassung ${version}.`);
      const v = readMarkingFile(JSON.stringify({ ...base, version, columns: undefined, markings: [markings[0]] }));
      expect(v.ok ? '' : v.reason).toBe(`Markierung 1: „values“ gibt es erst ab Fassung 3, die Datei hat Fassung ${version}.`);
    }
  });

  it('weist falsche Spalten und Werte mit einem Satz ab', () => {
    const base = JSON.parse(writeMarkingFile(file)) as Record<string, unknown>;
    const [m0] = base.markings as Record<string, unknown>[];
    const cs = base.columns as Record<string, unknown>[];
    const why = (patch: Record<string, unknown>) => {
      const r = readMarkingFile(JSON.stringify({ ...base, ...patch }));
      return r.ok ? '' : r.reason;
    };
    expect(why({ columns: [cs[0], { ...cs[1], name: 'verschnitt' }] })).toBe('Spalte 2: Eine Spalte „verschnitt“ gibt es schon.');
    expect(why({ columns: [cs[0], { ...cs[1], id: 'c1' }] })).toBe('Die Kennung „c1“ steht für zwei Spalten.');
    expect(why({ columns: [{ ...cs[0], kind: 'datum' }] })).toContain('„datum“ ist als kind unbekannt');
    expect(why({ columns: [{ ...cs[0], options: ['a'] }] })).toBe('Spalte 1: nur eine Auswahlspalte hat „options“.');
    expect(why({ columns: [{ id: 'c2', name: 'Belag', kind: 'auswahl' }] })).toBe('Spalte 1: eine Auswahlspalte ohne „options“.');
    expect(why({ columns: [{ ...cs[1], unit: 'm' }] })).toBe('Spalte 1: nur eine Zahl- oder Formelspalte hat „unit“.');
    expect(why({ columns: [{ ...cs[0], name: 'Wert' }] })).toContain('Spalte 1: „Wert“ ist schon eine Größe jeder Formel');
    expect(why({ markings: [{ ...m0, values: { c9: 1 } }] })).toBe('Markierung 1: „values“ nennt die Spalte „c9“, die die Datei nicht hat.');
    expect(why({ markings: [{ ...m0, values: { c1: '0,05' } }] })).toBe('Markierung 1: der Wert der Spalte „Verschnitt“ ist keine Zahl.');
    expect(why({ markings: [{ ...m0, values: { c2: 3 } }] })).toBe('Markierung 1: der Wert der Spalte „Belag“ ist kein Text.');
    expect(why({ markings: [{ ...m0, values: { c3: 3 } }] })).toBe('Markierung 1: die Formelspalte „Mit Verschnitt“ hat keinen eingetragenen Wert; sie wird berechnet.');
    // an option removed since keeps its value
    expect(why({ markings: [{ ...m0, values: { c2: 'Kork' } }] })).toBe('');
  });
});
