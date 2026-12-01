import type { Position } from '@lv-studio/lv-model';
import { excelToTable, type ConvertedTable } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  asIncorporated,
  asOpenItems,
  readAnswers,
  readDate,
  incorporateTargets,
  type HintRow,
  hintTable,
  hintTableAsTable,
  hintTableXlsx,
  commentsFromCsv,
  commentsFromTable,
  type ReadComment,
  ozFromComment,
  ozFits,
  positionTo,
  readStatus,
  setTarget,
} from './index.js';

function pos(oz: string): Position {
  return {
    key: `k:${oz}`,
    oz,
    title: oz.split('.')[1] ?? '01',
    unit: 'm²',
    source: { shortText: 'x', longText: '', quantity: 1 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
    manual: true,
  };
}

function k(id: string, text: string, oz: string | null, page: number | null = 1): ReadComment {
  return {
    id,
    quelle: 'tabelle',
    art: null,
    seite: page,
    text,
    verfasser: 'A',
    datum: '2026-10-15',
    datumRoh: null,
    rect: null,
    oz,
    ozHerkunft: oz ? 'tabelle' : null,
    ozHinweis: '',
  };
}

function tab(columns: string[], lines: (string | number | null)[][]): ConvertedTable {
  return {
    name: 'T',
    spalten: columns.map((label, i) => ({ key: `s${i}`, label })),
    zeilen: lines.map((z) => Object.fromEntries(z.map((v, i) => [`s${i}`, v]))),
    hinweise: [],
  };
}

const csv = (text: string) => new TextEncoder().encode(text);

describe('OZ helpers', () => {
  it('OZ at the start of a comment, with prefixes', () => {
    expect(ozFromComment('1.01.0030: Menge?')).toBe('1.01.0030');
    expect(ozFromComment('OZ 01.0030 – Menge?')).toBe('01.0030');
    expect(ozFromComment('Pos. 2.10 bitte')).toBe('2.10');
    expect(ozFromComment('Menge 12,5 prüfen')).toBeNull();
  });

  it('ozPasst: same OZ or the shorter as the tail of the longer', () => {
    expect(ozFits('01.0010', '1.01.0010')).toBe(true);
    expect(ozFits('1.01.0010', '1.01.0020')).toBe(false);
    expect(ozFits('2.01.0010', '1.01.0010')).toBe(false);
  });

  it('positionZu: full, then title.position if unique, else reported', () => {
    const lv = [pos('1.01.0010'), pos('2.01.0020'), pos('3.01.0020')];
    expect(positionTo('1.01.0010', lv).wie).toBe('voll');
    expect(positionTo('01.0010', lv).wie).toBe('titelPosition');
    const two = positionTo('01.0020', lv);
    expect(two.position).toBeNull();
    expect(two.grund).toMatch(/passt zu 2\.01\.0020, 3\.01\.0020/);
    expect(positionTo('09.0010', lv).grund).toMatch(/nicht im LV/);
  });
});

describe('kommentareAusTabelle', () => {
  it('needs a comment column', () => {
    const r = commentsFromTable(tab(['OZ', 'Seite'], [['01.0010', 1]]));
    expect(r.ok).toBe(false);
  });

  it('recognises English Acrobat-style headings', () => {
    const r = commentsFromTable(
      tab(
        ['Page', 'Comment', 'Author', 'Date'],
        [[2, '01.0010: zu dünn', 'B', 'D:20261001120000']],
      ),
    );
    expect(r.ok && r.ergebnis.kommentare[0]).toMatchObject({
      seite: 2,
      oz: '01.0010',
      ozHerkunft: 'kommentartext',
      verfasser: 'B',
      datum: '2026-10-01T12:00:00',
    });
  });

  it('reports a row without text and an unreadable page and date', () => {
    const r = commentsFromTable(
      tab(
        ['OZ', 'Seite', 'Kommentar', 'Datum'],
        [
          ['01.0010', null, null, null],
          ['01.0020', 'II', 'x', 'irgendwann'],
        ],
      ),
    );
    if (!r.ok) throw new Error(r.fehler);
    expect(r.ergebnis.kommentare).toHaveLength(1);
    expect(r.ergebnis.kommentare[0]!.datumRoh).toBe('irgendwann');
    const texts = r.ergebnis.bericht.map((m) => m.text).join('\n');
    expect(texts).toMatch(/ohne Kommentartext/);
    expect(texts).toMatch(/Seite „II“ nicht lesbar/);
  });

  it('OZ column wins over the text, and the disagreement is reported', () => {
    const r = commentsFromTable(tab(['OZ', 'Kommentar'], [['01.0010', '01.0020: anders']]));
    if (!r.ok) throw new Error(r.fehler);
    expect(r.ergebnis.kommentare[0]!.oz).toBe('01.0010');
    expect(r.ergebnis.bericht.some((m) => m.text.includes('bitte prüfen'))).toBe(true);
  });

  it('CSV keeps OZ as text', () => {
    const r = commentsFromCsv(csv('OZ;Kommentar\n01.0010;a\n'), 'k');
    expect(r.ok && r.ergebnis.kommentare[0]!.oz).toBe('01.0010');
  });

  it('datumLesen', () => {
    expect(readDate('5.3.2026')).toBe('2026-03-05');
    expect(readDate('15.10.2026 14:30')).toBe('2026-10-15T14:30:00');
    expect(readDate('2026-10-15')).toBe('2026-10-15');
    expect(readDate('31.13.2026')).toBeNull();
  });
});

describe('hinweistabelle', () => {
  const lv = [pos('1.01.0010'), pos('1.02.0010')];

  it('numbers by OZ, without OZ last, and maps to the LV', () => {
    const { zeilen: lines } = hintTable(
      [k('a', 'ohne', null, 1), k('b', 'zwei', '02.0010'), k('c', 'eins', '01.0010')],
      {
        positionen: lv,
      },
    );
    expect(lines.map((z) => [z.nr, z.oz, z.positionKey])).toEqual([
      [1, '1.01.0010', 'k:1.01.0010'],
      [2, '1.02.0010', 'k:1.02.0010'],
      [3, null, null],
    ]);
  });

  it('keeps existing numbers, answers and status; new ones follow', () => {
    const firstOnly = hintTable([k('a', 'eins', '01.0010')], { positionen: lv }).zeilen;
    firstOnly[0]!.antwort = 'ok';
    firstOnly[0]!.status = 'erledigt';
    const two = hintTable([k('a', 'eins', '01.0010'), k('b', 'neu', '01.0010')], {
      positionen: lv,
      bestehend: firstOnly,
    });
    expect(two.zeilen.map((z) => [z.nr, z.quelle, z.status])).toEqual([
      [1, 'a', 'erledigt'],
      [2, 'b', 'offen'],
    ]);
  });

  it('the same comment from a second source is not taken twice', () => {
    const firstOnly = hintTable([k('pdf:2:8', 'Text „A“', '01.0010')], { positionen: lv }).zeilen;
    const r = hintTable([k('tabelle:2', 'Text "A"', '01.0010')], {
      positionen: lv,
      bestehend: firstOnly,
    });
    expect(r.zeilen).toHaveLength(1);
    expect(r.bericht[0]!.text).toMatch(/nicht doppelt/);
  });

  it('an OZ not in the LV is kept and reported', () => {
    const r = hintTable([k('a', 'x', '07.0010')], { positionen: lv });
    expect(r.zeilen[0]).toMatchObject({ oz: '07.0010', positionKey: null });
    expect(r.bericht.some((m) => m.text.includes('nicht im LV'))).toBe(true);
  });
});

describe('export and answers', () => {
  const lines = hintTable(
    [k('a', 'eins', '01.0010'), k('b', 'zwei', '01.0010'), k('c', 'drei', '02.0010')],
    {
      positionen: [pos('1.01.0010'), pos('1.02.0010')],
    },
  ).zeilen;

  it('exports with marker and reads back without guessing', async () => {
    const x = hintTableXlsx(lines, 'Hinweise Nordtor');
    if (!x.ok) throw new Error(x.fehler);
    const t = await excelToTable(x.ergebnis.bytes);
    if (!t.ok) throw new Error(t.fehler);
    expect(t.ergebnis.vorlage?.art).toBe('hinweise');
    expect(t.ergebnis.zeilen).toHaveLength(3);
    const r = readAnswers(lines, t.ergebnis);
    expect(r.uebernommen).toEqual([]);
    expect(r.bericht.filter((m) => m.art === 'verworfen')).toHaveLength(0);
  });

  it('the Tabelle carries the spec columns', () => {
    expect(hintTableAsTable(lines).spalten.map((s) => s.label)).toEqual([
      'Nr',
      'OZ',
      'Seite',
      'Hinweis',
      'Verfasser',
      'Datum',
      'Antwort',
      'Status',
      'Workflow',
    ]);
    expect(hintTableAsTable(lines).zeilen[0]!.datum).toBe('15.10.2026');
  });

  it('matches by Nr first', () => {
    const r = readAnswers(
      lines,
      tab(['Nr', 'Antwort', 'Status'], [[2, 'geklärt', 'erledigt']]),
    );
    expect(r.zeilen[1]).toMatchObject({ antwort: 'geklärt', status: 'erledigt' });
  });

  it('by OZ only when exactly one row has it', () => {
    const r = readAnswers(
      lines,
      tab(
        ['OZ', 'Antwort'],
        [
          ['01.0010', 'x'],
          ['02.0010', 'y'],
        ],
      ),
    );
    expect(r.uebernommen).toEqual([3]);
    expect(r.bericht.some((m) => m.text.includes('mehrdeutig'))).toBe(true);
  });

  it('unknown Nr, contradicting OZ and differing text are reported, not applied', () => {
    const r = readAnswers(
      lines,
      tab(
        ['Nr', 'OZ', 'Kommentar', 'Antwort'],
        [
          [9, null, null, 'a'],
          [1, '02.0010', null, 'b'],
          [3, null, 'etwas anderes', 'c'],
        ],
      ),
    );
    expect(r.uebernommen).toEqual([]);
    const v = r.bericht.filter((m) => m.art === 'verworfen').map((m) => m.text);
    expect(v).toHaveLength(3);
    expect(v.join()).toMatch(/Nr\. 9 nicht/);
    expect(v.join()).toMatch(/widerspricht sich/);
    expect(v.join()).toMatch(/Text zu Nr\. 3 weicht ab/);
  });

  it('a second, different answer is not merged over the first', () => {
    const before = lines.map((z) => (z.nr === 1 ? { ...z, antwort: 'erste' } : z));
    const r = readAnswers(before, tab(['Nr', 'Antwort'], [[1, 'zweite']]));
    expect(r.zeilen[0]!.antwort).toBe('erste');
    expect(r.bericht.some((m) => m.text.includes('abweichende Antwort'))).toBe(true);
  });

  it('a status word it does not know keeps the status', () => {
    const r = readAnswers(lines, tab(['Nr', 'Status'], [[1, 'vielleicht']]));
    expect(r.zeilen[0]!.status).toBe('offen');
    expect(r.bericht.some((m) => m.text.includes('nicht verstanden'))).toBe(true);
  });

  it('a table without answer or status column takes nothing', () => {
    const r = readAnswers(lines, tab(['Nr', 'Kommentar'], [[1, 'eins']]));
    expect(r.bericht[0]!.art).toBe('verworfen');
  });

  it('statusLesen', () => {
    expect(readStatus('Abgelehnt')).toEqual({ status: 'abgelehnt' });
    expect(readStatus('beantwortet')).toEqual({ status: 'erledigt', gelesenAls: 'beantwortet' });
    expect(readStatus('')).toEqual({ status: null });
    expect(readStatus('hm')).toBeUndefined();
  });
});

describe('Offene Punkte and Einarbeiten', () => {
  const base: HintRow[] = hintTable(
    [k('a', 'eins', '01.0010'), k('b', 'ohne', null), k('c', 'fremd', '05.0010')],
    {
      positionen: [pos('1.01.0010')],
      spur: 'tb/lese-lv',
    },
  ).zeilen;

  it('maps to OffenerPunkt with art kommentar; a rejection is said in the answer', () => {
    const z = base.map((x) =>
      x.nr === 1 ? { ...x, status: 'abgelehnt' as const, antwort: 'bleibt' } : x,
    );
    const p = asOpenItems(z);
    expect(p[0]).toEqual({
      id: 'leselv:a',
      art: 'kommentar',
      thema: 'eins',
      spur: 'tb/lese-lv',
      oz: '1.01.0010',
      von: 'A',
      am: '2026-10-15',
      antwort: 'Abgelehnt: bleibt',
      erledigt: true,
      nr: 1,
      quelle: 'leselv:a',
    });
    expect(p[1]).toMatchObject({ oz: '05.0010', erledigt: false });
    expect(p[2]!.oz).toBeUndefined();
  });

  it('Einarbeiten: target per open row, reasons where there is none', () => {
    const targets = incorporateTargets(base);
    expect(targets.map((z) => [z.nr, z.positionKey, z.grund])).toEqual([
      [1, 'k:1.01.0010', ''],
      [2, null, 'OZ nicht im LV — Ziel von Hand wählen'],
      [3, null, 'ohne OZ — kein Positionsbezug'],
    ]);
  });

  it('a target can be set by hand', () => {
    const z = setTarget(base, 2, { key: 'k:x', oz: '1.05.0010' });
    expect(z.find((x) => x.nr === 2)).toMatchObject({
      positionKey: 'k:x',
      oz: '1.05.0010',
      ozHinweis: 'von Hand zugeordnet',
    });
  });

  it('marking done returns the log line for the app', () => {
    const r = asIncorporated(base, 1, { antwort: 'Text ergänzt' });
    if (!r.ok) throw new Error(r.fehler);
    expect(r.zeilen[0]!.status).toBe('erledigt');
    expect(r.logText).toBe(
      'Lese-LV-Hinweis Nr. 1 (1.01.0010) eingearbeitet: „eins“ — Text ergänzt',
    );
    expect(asIncorporated(base, 99).ok).toBe(false);
  });
});
