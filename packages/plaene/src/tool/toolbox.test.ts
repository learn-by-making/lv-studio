import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import type { MarkupColumn } from './columns.js';
import { readMarkingFile, writeMarkingFile } from './marking-file.js';
import type { Markup } from './markup.js';
import {
  addSet,
  addTool,
  applyTool,
  colourOnlyApart,
  EMPTY_CHEST,
  freeSetName,
  type MarkupTool,
  moveTool,
  readToolChest,
  readToolFile,
  removeSet,
  removeTool,
  renameSet,
  renameTool,
  setNameProblem,
  takeToolSet,
  type ToolChest,
  type ToolSet,
  toolFileName,
  toolFromMarkup,
  toolLegend,
  writeToolChest,
  writeToolFile,
} from './toolbox.js';

/** 1 page unit = 1 cm: a fictional page at a declared scale. */
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };
const CALS = new Map([[1, CAL]]);

const COLUMNS: MarkupColumn[] = [
  { id: 'c1', name: 'Belag', art: 'auswahl', optionen: ['Linoleum', 'Parkett'] },
  { id: 'c2', name: 'Verschnitt', art: 'zahl' },
  { id: 'c3', name: 'Hinweis', art: 'text' },
  { id: 'c4', name: 'Mit Verschnitt', art: 'formel', formel: 'Wert × (1 + Verschnitt)' },
];

const line = (id: string, cm: number, extra: Partial<Markup> = {}): Markup => ({ id, seite: 1, art: 'strecke', punkte: [{ x: 0, y: 0 }, { x: cm, y: 0 }], fang: [null, null], bezeichnung: 'Länge 1', notiz: '', ...extra });
const area = (id: string, w: number, h: number, extra: Partial<Markup> = {}): Markup => ({
  id,
  seite: 1,
  art: 'flaeche',
  punkte: [
    { x: 0, y: 0 },
    { x: w, y: 0 },
    { x: w, y: h },
    { x: 0, y: h },
  ],
  fang: [null, null, null, null],
  bezeichnung: 'Fläche 1',
  notiz: '',
  ...extra,
});

/** A Fläche set up as the planner would: Betreff, Ebene, OZ, height (the layer's thickness) and Volumen, colour, line, three column values. */
const linoleum = area('m1', 400, 300, {
  bezeichnung: 'Linoleum Flur',
  ebene: 'Boden',
  oz: '01.02.0010',
  hoehe: 0.005,
  menge: 'volumen',
  farbe: 'blau',
  linie: 'gestrichelt',
  raum: '0.21',
  notiz: 'nur hier',
  werte: { c1: 'Linoleum', c2: 0.05, c3: 'Sockel getrennt' },
});

describe('Werkzeug aus einer Markierung', () => {
  it('nimmt Art, Betreff, Ebene, Höhe, Menge, Farbe, Linie und die Spaltenwerte nach Spaltennamen; Raum, Notiz, Punkte und die OZ (PF) nicht', () => {
    const w = toolFromMarkup(linoleum, COLUMNS, 'w1');
    expect(w).toEqual({
      id: 'w1',
      name: 'Linoleum Flur',
      art: 'flaeche',
      bezeichnung: 'Linoleum Flur',
      ebene: 'Boden',
      hoehe: 0.005,
      menge: 'volumen',
      farbe: 'blau',
      linie: 'gestrichelt',
      werte: [
        { spalte: 'Belag', wert: 'Linoleum' },
        { spalte: 'Verschnitt', wert: 0.05 },
        { spalte: 'Hinweis', wert: 'Sockel getrennt' },
      ],
    });
  });

  it('ohne Betreff heißt das Werkzeug nach seiner Art; Zählen nimmt sein Symbol', () => {
    const count: Markup = { id: 'z', seite: 1, art: 'zaehlen', punkte: [{ x: 1, y: 1 }], fang: [null], bezeichnung: '  ', notiz: '', symbol: '×' };
    const w = toolFromMarkup(count, [], 'w2');
    expect(w.name).toBe('Zählen');
    expect(w.symbol).toBe('×');
  });
});

describe('Vorgaben übernehmen', () => {
  const tool = toolFromMarkup(linoleum, COLUMNS, 'w1');
  const drawn = area('neu', 100, 100, { bezeichnung: 'Fläche 7', ebene: 'Vorher' });

  it('die neue Markierung trägt alle Vorgaben und das Werkzeug; ihre Punkte bleiben', () => {
    // the open file has the columns under other ids, one name in other case
    const open: MarkupColumn[] = [
      { id: 'x9', name: 'verschnitt', art: 'zahl' },
      { id: 'x8', name: 'Belag', art: 'auswahl', optionen: ['Parkett', 'Linoleum'] },
      { id: 'x7', name: 'Hinweis', art: 'text' },
    ];
    const r = applyTool(drawn, tool, open);
    expect(r.missed).toEqual([]);
    expect(r.markup).toMatchObject({
      id: 'neu',
      bezeichnung: 'Linoleum Flur',
      ebene: 'Boden',
      hoehe: 0.005,
      menge: 'volumen',
      farbe: 'blau',
      linie: 'gestrichelt',
      werkzeug: { id: 'w1', name: 'Linoleum Flur' },
      werte: { x9: 0.05, x8: 'Linoleum', x7: 'Sockel getrennt' },
    });
    expect(r.markup.punkte).toBe(drawn.punkte);
    expect(r.markup.raum).toBeUndefined();
    // an OZ of an older tool file is kept by the tool, never applied (PF)
    expect(applyTool(drawn, { ...tool, oz: '01.02.0010' }, open).markup).not.toHaveProperty('oz');
  });

  it('eine fehlende Spalte, eine Formelspalte, eine falsche Art und eine fremde Option werden nicht übernommen und gesagt; keine Spalte wird angelegt', () => {
    const open: MarkupColumn[] = [
      { id: 'x1', name: 'Belag', art: 'auswahl', optionen: ['Parkett'] },
      { id: 'x2', name: 'Verschnitt', art: 'formel', formel: 'Wert' },
      { id: 'x3', name: 'Hinweis', art: 'zahl' },
    ];
    const r = applyTool(drawn, { ...tool, werte: [...(tool.werte ?? []), { spalte: 'Farbton', wert: 'grau' }] }, open);
    expect(r.markup.werte).toBeUndefined();
    expect(r.missed).toEqual([
      '„Linoleum“ steht nicht in der Auswahl der Spalte „Belag“; der Wert bleibt weg.',
      '„Verschnitt“ ist hier eine Formelspalte, die selbst rechnet; der Wert „0,05“ des Werkzeugs bleibt weg.',
      '„Hinweis“ ist hier eine Zahlenspalte; „Sockel getrennt“ ist keine Zahl und bleibt weg.',
      'Eine Spalte „Farbton“ hat diese Datei nicht; der Wert „grau“ des Werkzeugs bleibt weg.',
    ]);
    // the presets that do apply still apply
    expect(r.markup.bezeichnung).toBe('Linoleum Flur');
    expect(r.markup.werkzeug?.id).toBe('w1');
  });

  it('eine Zahl in einer Textspalte wird nicht übernommen und gesagt', () => {
    const r = applyTool(drawn, { ...tool, werte: [{ spalte: 'Hinweis', wert: 3 }] }, COLUMNS);
    expect(r.missed).toEqual(['„Hinweis“ ist hier eine Textspalte; der Wert „3“ des Werkzeugs bleibt weg.']);
  });

  it('ohne Betreff im Werkzeug bleibt der übliche Name; eine Höhe gilt nur, wo die Art eine nimmt', () => {
    const wall: MarkupTool = { id: 'w3', name: 'Wand', art: 'strecke', bezeichnung: '', hoehe: 2.75, menge: 'wandflaeche' };
    const r = applyTool(line('l', 500), wall, []);
    expect(r.markup.bezeichnung).toBe('Länge 1');
    expect(r.markup.hoehe).toBe(2.75);
    expect(r.markup.menge).toBe('wandflaeche');
  });

  it('ein Werkzeug einer anderen Art übernimmt nichts und sagt es', () => {
    const r = applyTool(line('l', 500), tool, COLUMNS);
    expect(r.markup).toEqual(line('l', 500));
    expect(r.missed[0]).toContain('zeichnet „Fläche“, nicht „Länge“');
  });
});

describe('Sätze und Werkzeuge im Kasten', () => {
  const w = (id: string, name = id): MarkupTool => ({ id, name, art: 'strecke', bezeichnung: name });

  it('anlegen, umbenennen, löschen; ein Name ist je Satz einmalig (Groß und Klein gleich)', () => {
    let c: ToolChest = addSet(EMPTY_CHEST, 's1', 'Bodenbelag');
    c = addSet(c, 's2', 'bodenbelag');
    expect(c.saetze.map((s) => s.name)).toEqual(['Bodenbelag', 'bodenbelag (2)']);
    expect(setNameProblem(c, 'BODENBELAG', 's2')).toBe('Einen Satz „BODENBELAG“ gibt es schon.');
    expect(setNameProblem(c, ' ', 's2')).toBe('Ein Satz braucht einen Namen.');
    expect(renameSet(c, 's2', 'Bodenbelag')).toBe(c);
    c = renameSet(c, 's2', 'Trockenbau');
    expect(c.saetze[1]?.name).toBe('Trockenbau');
    c = removeSet(c, 's1');
    expect(c.saetze.map((s) => s.id)).toEqual(['s2']);
  });

  it('Werkzeuge hinzufügen, umbenennen, ordnen, löschen; eine Kennung steht nur einmal im Kasten', () => {
    let c: ToolChest = addSet(addSet(EMPTY_CHEST, 's1', 'A'), 's2', 'B');
    c = addTool(addTool(addTool(c, 's1', w('a')), 's1', w('b')), 's1', w('c'));
    expect(addTool(c, 's2', w('a'))).toBe(c);
    c = moveTool(c, 's1', 'c', -1);
    expect(c.saetze[0]?.werkzeuge.map((x) => x.id)).toEqual(['a', 'c', 'b']);
    expect(moveTool(c, 's1', 'a', -1)).toBe(c);
    c = renameTool(c, 's1', 'b', 'Sockel');
    expect(c.saetze[0]?.werkzeuge[2]?.name).toBe('Sockel');
    expect(renameTool(c, 's1', 'b', '  ')).toBe(c);
    c = removeTool(c, 's1', 'a');
    expect(c.saetze[0]?.werkzeuge.map((x) => x.id)).toEqual(['c', 'b']);
  });

  it('ein geladener Satz mit einem Namen, den es gibt, kommt daneben unter dem nächsten freien Namen; eine vergebene Kennung wird neu', () => {
    const c: ToolChest = addTool(addSet(EMPTY_CHEST, 's1', 'Bodenbelag'), 's1', w('a'));
    const file: ToolSet = { id: 'x', name: 'Bodenbelag', werkzeuge: [w('a', 'Sockel'), w('b')] };
    let n = 0;
    const r = takeToolSet(c, file, 's9', () => `neu${++n}`);
    expect(r.renamed).toBe(true);
    expect(r.set.name).toBe('Bodenbelag (2)');
    expect(r.set.werkzeuge.map((x) => x.id)).toEqual(['neu1', 'b']);
    expect(r.chest.saetze.map((s) => s.name)).toEqual(['Bodenbelag', 'Bodenbelag (2)']);
    expect(freeSetName(r.chest, 'Bodenbelag')).toBe('Bodenbelag (3)');
    expect(takeToolSet(EMPTY_CHEST, file, 's1', () => 'z').renamed).toBe(false);
  });

  it('zwei Werkzeuge, die sich nur durch die Farbe unterscheiden, werden genannt', () => {
    const set: ToolSet = {
      id: 's',
      name: 'S',
      werkzeuge: [
        { ...w('a', 'Bestand'), farbe: 'blau' },
        { ...w('b', 'Neu'), farbe: 'rot' },
        { ...w('c', 'Abbruch'), farbe: 'rot', linie: 'gepunktet' },
      ],
    };
    expect(colourOnlyApart(set)).toEqual(['„Bestand“ und „Neu“ unterscheiden sich am Plan nur durch die Farbe; eine andere Linie macht sie auch ohne Farbe kenntlich.']);
  });
});

describe('Werkzeugdatei', () => {
  const set: ToolSet = {
    id: 's1',
    name: 'Bodenbelag',
    werkzeuge: [toolFromMarkup(linoleum, COLUMNS, 'w1'), { id: 'w2', name: 'Bodentank', art: 'zaehlen', bezeichnung: 'Bodentank', symbol: '×', farbe: 'rot' }],
  };

  it('schreiben und wieder lesen ergibt denselben Satz; eigenes Format, Fassung 1', () => {
    const text = writeToolFile(set);
    const o = JSON.parse(text);
    expect(o.format).toBe('lvstudio-werkzeuge');
    expect(o.version).toBe(1);
    // the Fläche's height is written as „height“, there is no „depth“
    expect(o.set.tools[0]).toMatchObject({ kind: 'flaeche', height: 0.005, quantity: 'volumen' });
    expect(o.set.tools[0]).not.toHaveProperty('depth');
    expect(o.set.tools[0].values).toEqual([
      { column: 'Belag', value: 'Linoleum' },
      { column: 'Verschnitt', value: 0.05 },
      { column: 'Hinweis', value: 'Sockel getrennt' },
    ]);
    const r = readToolFile(text, 's1');
    expect(r).toEqual({ ok: true, set });
    expect(toolFileName('Boden/belag: EG')).toBe('Boden_belag_ EG.werkzeuge.json');
  });

  it('der Kasten im Browser: alle Sätze in einem Text, wieder gelesen', () => {
    const chest: ToolChest = { saetze: [set, { id: 's2', name: 'Leer', werkzeuge: [] }] };
    const r = readToolChest(writeToolChest(chest));
    expect(r).toEqual({ ok: true, chest });
    expect(readToolChest('{"format":"lvstudio-werkzeugkasten","version":2,"sets":[]}')).toEqual({ ok: false, reason: 'Der gemerkte Werkzeugkasten hat ein Format, das dieses Programm nicht liest.' });
    expect(readToolChest('kaputt').ok).toBe(false);
  });

  const refused = (data: unknown) => {
    const r = readToolFile(typeof data === 'string' ? data : JSON.stringify(data));
    return r.ok ? null : r.reason;
  };
  const withTool = (tool: Record<string, unknown>) => ({ format: 'lvstudio-werkzeuge', version: 1, set: { name: 'S', tools: [{ id: 'w', name: 'W', kind: 'strecke', subject: '', ...tool }] } });

  it('der strenge Leser lehnt ab, mit einem Satz, und wirft nie', () => {
    expect(refused('{')).toBe('Die Datei ist kein lesbares JSON.');
    expect(refused({ format: 'lvstudio-markierungen', version: 3 })).toBe('Die Datei ist keine Werkzeugdatei des PDF-Werkzeugs.');
    expect(refused({ format: 'lvstudio-werkzeuge', version: 2, set: {} })).toBe('Die Werkzeugdatei hat die Fassung 2; dieses Programm liest die Fassung 1.');
    expect(refused({ format: 'lvstudio-werkzeuge', version: 1, set: { name: ' ', tools: [] } })).toBe('Der Satz hat keinen Namen.');
    expect(refused({ format: 'lvstudio-werkzeuge', version: 1, set: { name: 'S' } })).toBe('Der Satz: „tools“ ist keine Liste.');
    expect(refused(withTool({ kind: 'kreis' }))).toBe('Werkzeug 1: „kreis“ ist als kind unbekannt.');
    expect(refused(withTool({ name: '' }))).toBe('Werkzeug 1 hat keinen Namen.');
    // there is no „depth“: an area's height is „height“ as well, and a file that carries „depth“ is refused
    const depthSaid = 'Werkzeug 1: das Feld „depth“ gibt es nicht; die Höhe einer Fläche steht wie die einer Länge in „height“.';
    expect(refused(withTool({ depth: 0.2 }))).toBe(depthSaid);
    expect(refused(withTool({ kind: 'flaeche', depth: 0.2 }))).toBe(depthSaid);
    expect(refused(withTool({ kind: 'flaeche', height: 0.2, depth: 0.2 }))).toBe(depthSaid);
    expect(refused(withTool({ kind: 'flaeche', height: 0.2 }))).toBeNull();
    expect(refused(withTool({ kind: 'zaehlen', height: 0.2 }))).toBe('Werkzeug 1: nur eine Länge, eine Polylinie, ein Umfang oder eine Fläche hat eine Höhe.');
    expect(refused(withTool({ height: '2,5' }))).toBe('Werkzeug 1: „height“ ist keine Zahl.');
    expect(refused(withTool({ quantity: 'volumen' }))).toBe('Werkzeug 1: „volumen“ ist als quantity unbekannt.');
    expect(refused(withTool({ symbol: '×' }))).toBe('Werkzeug 1: nur Zählen hat ein Symbol.');
    expect(refused(withTool({ colour: '#ff0000' }))).toBe('Werkzeug 1: „#ff0000“ ist als colour unbekannt.');
    expect(refused(withTool({ line: 'wellig' }))).toBe('Werkzeug 1: „wellig“ ist als line unbekannt.');
    expect(refused(withTool({ values: [{ column: 'A', value: true }] }))).toBe('Werkzeug 1, Wert 1: „value“ ist weder Text noch Zahl.');
    expect(refused(withTool({ values: [{ column: 'A', value: 1 }, { column: 'a', value: 2 }] }))).toBe('Werkzeug 1: die Spalte „a“ hat zwei Werte.');
    const twice = { format: 'lvstudio-werkzeuge', version: 1, set: { name: 'S', tools: [{ id: 'w', name: 'A', kind: 'text' }, { id: 'w', name: 'B', kind: 'text' }] } };
    expect(refused(twice)).toBe('Die Kennung „w“ steht für zwei Werkzeuge.');
    expect(refused('null')).toBe('Die Datei ist kein Eintrag mit Feldern.');
  });
});

describe('Markierungsdatei: Farbe, Linie, Werkzeug, Legende aus Werkzeugen (Fassung 3)', () => {
  it('werden geschrieben und gelesen; in einer älteren Fassung abgelehnt', () => {
    const m = line('l1', 100, { farbe: 'rot', linie: 'gepunktet', werkzeug: { id: 'w1', name: 'Sockel' } });
    const legend: Markup = { id: 'g', seite: 1, art: 'legende', punkte: [{ x: 0, y: 0 }, { x: 10, y: 10 }], fang: [null, null], bezeichnung: 'Legende', notiz: '', ausWerkzeugen: true };
    const text = writeMarkingFile({ pdf: { name: 'plan.pdf', pages: 1 }, state: { markups: [m, legend], calibrations: new Map(), comments: [] } });
    const r = readMarkingFile(text);
    expect(r.ok && r.file.state.markups).toEqual([m, legend]);
    const old = JSON.parse(text);
    old.version = 2;
    old.markings = [old.markings[0]];
    expect(readMarkingFile(JSON.stringify(old))).toEqual({ ok: false, reason: 'Markierung 1: „colour“ gibt es erst ab Fassung 3, die Datei hat Fassung 2.' });
    const wrong = JSON.parse(text);
    wrong.markings[0].fromTools = true;
    expect(readMarkingFile(JSON.stringify(wrong))).toEqual({ ok: false, reason: 'Markierung 1: nur eine Legende füllt sich aus Werkzeugen.' });
    wrong.markings[0] = { ...JSON.parse(text).markings[0], colour: 'lila' };
    expect(readMarkingFile(JSON.stringify(wrong))).toEqual({ ok: false, reason: 'Markierung 1: „lila“ ist als colour unbekannt.' });
  });
});

describe('Legende aus Werkzeugen', () => {
  const sockel = { id: 'w1', name: 'Sockelleiste' };
  const tank = { id: 'w2', name: 'Bodentank' };
  const tank2: Markup = { id: 'z1', seite: 1, art: 'zaehlen', punkte: [{ x: 1, y: 1 }, { x: 2, y: 2 }], fang: [null, null], bezeichnung: 'Bodentank', notiz: '', symbol: '×', farbe: 'rot', werkzeug: tank };

  it('je Werkzeug der Seite: Zeichen, Name und die Summe gleicher Einheiten; ohne Werkzeug und andere Seiten bleiben draußen', () => {
    const ms: Markup[] = [
      line('a', 400, { werkzeug: sockel, linie: 'gestrichelt', farbe: 'blau' }),
      tank2,
      line('b', 250, { werkzeug: sockel }),
      line('c', 999),
      line('d', 100, { werkzeug: sockel, seite: 2 }),
    ];
    const legend = toolLegend(ms, CALS, 1);
    expect(legend.map((e) => e.text)).toEqual(['Sockelleiste · 6,50 m', 'Bodentank · 2 St']);
    expect(legend[0]).toMatchObject({ werkzeug: 'w1', art: 'strecke', linie: 'gestrichelt', farbe: 'blau', markierungen: 2, einheit: 'm' });
    expect(legend[0]?.menge).toBeCloseTo(6.5, 9);
    expect(legend[1]).toMatchObject({ symbol: '×', farbe: 'rot', menge: 2 });
  });

  it('gemischte Einheiten geben keine Summe; eine Messung ohne Wert wird gesagt, nie als 0 gezählt', () => {
    const mixed = [line('a', 400, { werkzeug: sockel }), line('b', 400, { werkzeug: sockel, hoehe: 2.5, menge: 'wandflaeche' })];
    expect(toolLegend(mixed, CALS, 1)[0]?.text).toBe('Sockelleiste · keine Summe: Einheiten gemischt (m, m²)');
    expect(toolLegend(mixed, CALS, 1)[0]?.menge).toBeNull();
    const partly = [line('a', 400, { werkzeug: sockel }), line('b', 400, { werkzeug: sockel, menge: 'wandflaeche', hoehe: 2.5 }), line('c', 100, { werkzeug: sockel })];
    expect(toolLegend(partly.filter((m) => m.id !== 'b'), new Map(), 1)[0]?.text).toBe('Sockelleiste · ohne Wert (2 Messungen)');
    const wall = { id: 'w3', name: 'Wand' };
    const some = [line('a', 400, { werkzeug: wall, hoehe: 2.5, menge: 'wandflaeche' }), line('b', 400, { werkzeug: wall, menge: 'wandflaeche' })];
    expect(toolLegend(some, CALS, 1)[0]?.text).toBe('Wand · 10,00 m² · 1 ohne Wert');
  });

  it('eine Art ohne Menge nennt die Zahl ihrer Markierungen', () => {
    const cloud: Markup = { id: 'k', seite: 1, art: 'wolke', punkte: [{ x: 0, y: 0 }, { x: 5, y: 0 }, { x: 5, y: 5 }], fang: [null, null, null], bezeichnung: 'Änderung', notiz: '', werkzeug: { id: 'w4', name: 'Änderung' } };
    expect(toolLegend([cloud], CALS, 1)[0]?.text).toBe('Änderung · 1 Markierung');
  });
});
