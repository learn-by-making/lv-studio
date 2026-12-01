import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importGaeb } from '@lv-studio/gaeb';
import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  removeStlb,
  hasOpenGaps,
  importGaebLibrary,
  emptyLibrary,
  findGaps,
  fillGaps,
  checkGaps,
  setStlb,
  stlbFromGaeb,
  enterStlbReference,
  stlbReferenceText,
} from './index.js';

const NORDTOR = '01_LV_Trockenbau_Nordtor.X83';
const nordtor = () =>
  readFileSync(
    join(import.meta.dirname, '..', '..', '..', 'beispiele', 'feuerwache-nordtor', NORDTOR),
    'utf8',
  );

/**
 * The Nordtor file with an STLB-Bau reference injected into its first and
 * third item, in the structure the GAEB DA XML 3.3 XSD defines (see
 * own research, 22.10.2026). Every ID is invented — no STLB-Bau
 * content is in this test.
 */
function withStlb(): string {
  const stlb =
    '<STLBBau><STLBBauCtlg><CtlgName>STLB-Bau</CtlgName><VersDate>2099-04</VersDate><WCtg>999</WCtg><Group>1</Group></STLBBauCtlg>' +
    '<STLBBauID><ArtChrIdent>11</ArtChrIdent><ChVIdent>22</ChVIdent></STLBBauID>' +
    '<STLBBauID><ArtChrIdent>33</ArtChrIdent><ArtChIdx>1</ArtChIdx></STLBBauID></STLBBau>';
  let n = 0;
  return nordtor().replace(/<Description>/g, (m) => {
    n += 1;
    if (n === 1) return `${m}${stlb}`;
    if (n === 3) return `${m}<StLNo Type="StLK">0123456789</StLNo>`;
    return m;
  });
}

describe('STLB-Bau — Verweis aus der Datei', () => {
  it('reads catalogue, edition, Leistungsbereich and IDs, opaque, onto the right position', () => {
    const xml = withStlb();
    const imp = importGaeb(xml, NORDTOR);
    const r = stlbFromGaeb(xml, imp);
    expect(r.anzahl).toBe(2);
    const first = r.verweise[imp.positions[0]!.key]!;
    expect(first).toMatchObject({
      herkunft: 'datei',
      form: 'STLBBau',
      katalog: 'STLB-Bau',
      ausgabe: '2099-04',
      leistungsbereich: '999',
      gruppe: '1',
    });
    expect(first.kennungen).toEqual([
      { merkmal: '11', index: null, auspraegung: '22' },
      { merkmal: '33', index: '1', auspraegung: null },
    ]);
    expect(stlbReferenceText(first)).toBe(
      'STLB-Bau, LB 999, Ausgabe 2099-04, Gruppe 1, 2 Merkmale (aus Datei, ungeprüft)',
    );
    const third = r.verweise[imp.positions[2]!.key]!;
    expect(third).toMatchObject({ form: 'StLNo', nummer: '0123456789', nummerTyp: 'StLK' });
    expect(r.meldungen.at(-1)).toMatch(/nicht gegen eine AVA geprüft.*schreibt die Verweise nicht/);
  });

  it('attaches nothing when the items do not line up with the read positions', () => {
    const xml = withStlb();
    const other = importGaeb(nordtor(), NORDTOR);
    const r = stlbFromGaeb(xml, { ...other, positions: other.positions.slice(1) });
    expect(r.anzahl).toBe(0);
    expect(r.meldungen[0]).toMatch(
      /nicht übernommen: 15 <Item> in der Datei, 14 gelesene Positionen/,
    );
  });

  it('a file without references says nothing and attaches nothing', () => {
    const xml = nordtor();
    expect(stlbFromGaeb(xml, importGaeb(xml, NORDTOR))).toMatchObject({ anzahl: 0, meldungen: [] });
  });

  it('a library import keeps the reference on the position and reports it', () => {
    const r = importGaebLibrary(emptyLibrary(), withStlb(), NORDTOR, {
      gewerk: 'Trockenbau',
      datum: '2026-10-22',
    });
    const e = r.neu[0]!;
    if (e.inhalt.art !== 'lv') throw new Error('lv erwartet');
    expect(e.inhalt.positionen[0]!.stlb?.leistungsbereich).toBe('999');
    expect(e.inhalt.positionen[1]!.stlb).toBeUndefined();
    expect(r.meldungen.some((m) => m.startsWith('2 STLB-Bau-Verweis(e) gelesen'))).toBe(true);
  });
});

describe('STLB-Bau — Verweis vom Planer', () => {
  it('requires the edition', () => {
    expect(enterStlbReference({ leistungsbereich: '034', schluessel: 'X' })).toEqual({
      ok: false,
      grund: 'Ausgabe fehlt — ein STLB-Bau-Schlüssel gilt nur mit seiner Ausgabe.',
    });
    expect(enterStlbReference({ ausgabe: '2099-04' })).toMatchObject({ ok: false });
  });

  it('keeps what was typed, shows it, and lives beside the LV by position key', () => {
    const r = enterStlbReference({
      leistungsbereich: ' 999 ',
      ausgabe: '2099-04',
      schluessel: 'A-1/2',
    });
    if (!r.ok) throw new Error(r.grund);
    expect(stlbReferenceText(r.referenz)).toBe(
      'STLB-Bau, LB 999, Ausgabe 2099-04, Schlüssel A-1/2 (vom Planer eingetragen)',
    );
    const v = setStlb({}, 'import:1.01.0010', r.referenz);
    expect(Object.keys(v)).toEqual(['import:1.01.0010']);
    expect(removeStlb(v, 'import:1.01.0010')).toEqual({});
  });
});

describe('Stoppstellen', () => {
  const text = 'Farbton [[Farbton]], Glanzgrad [[]], Sockel [[Farbton]]. Rest [[offen';

  it('finds gaps with labels, unlabelled gaps and unclosed brackets', () => {
    const l = findGaps(text);
    expect(l.luecken.map((x) => [x.nr, x.label])).toEqual([
      [1, 'Farbton'],
      [2, ''],
      [3, 'Farbton'],
    ]);
    expect(l.unvollstaendig).toHaveLength(1);
    expect(hasOpenGaps('ohne Lücke')).toBe(false);
  });

  it('fills by label (every occurrence) and by number; an empty value leaves the gap open', () => {
    const r = fillGaps(
      'Farbton [[Farbton]], Glanzgrad [[]], Sockel [[Farbton]], Höhe [[Höhe]].',
      {
        Farbton: 'RAL 9010',
        '#2': 'matt',
        Höhe: '  ',
        Dicke: '3 mm',
      },
    );
    expect(r.text).toBe('Farbton RAL 9010, Glanzgrad matt, Sockel RAL 9010, Höhe [[Höhe]].');
    expect(r.offen.map((l) => l.label)).toEqual(['Höhe']);
    expect(r.ungenutzt).toEqual(['Dicke']);
    expect(hasOpenGaps(r.text)).toBe(true);
  });

  it('refuses a value that would open a new gap', () => {
    const r = fillGaps('A [[x]]', { x: 'B [[y]]' });
    expect(r.text).toBe('A [[x]]');
    expect(r.abgelehnt).toHaveLength(1);
  });

  it('the check reports every open gap by OZ and field and changes nothing', () => {
    const pos = (key: string, short: string, long: string, removed = false): Position =>
      ({
        key,
        oz: key,
        title: '01',
        unit: 'm²',
        source: { shortText: short, longText: long, quantity: 0 },
        unitPrice: null,
        contributions: [],
        skipped: [],
        formula: '',
        overrides: {},
        unlocked: {},
        conflicts: {},
        changes: {},
        flags: removed ? { isRemoved: true } : {},
      }) as Position;
    const positionList = [
      pos('1.01.0010', 'Anstrich', 'Farbton [[Farbton]], Glanz [[]]'),
      pos('1.01.0020', 'Belag [[Dicke]]', 'fertig'),
      pos('1.01.0030', 'entfernt', '[[x]]', true),
    ];
    const before = JSON.stringify(positionList);
    expect(checkGaps(positionList)).toEqual([
      {
        key: '1.01.0010',
        oz: '1.01.0010',
        feld: 'langtext',
        offen: ['Farbton', 'Lücke 2 ohne Bezeichnung'],
      },
      { key: '1.01.0020', oz: '1.01.0020', feld: 'kurztext', offen: ['Dicke'] },
    ]);
    expect(JSON.stringify(positionList)).toBe(before);
  });
});
