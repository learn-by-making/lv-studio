import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkGaebStructure, exportGaeb, exportGaebPriced, GaebImportError, importGaeb } from '@lv-studio/gaeb';
import { kindOf, longTextOf, type OutlineText, type OzMask, type Position, shortTextOf, type Title } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';

/**
 * Golden files for the outline in GAEB (GL.6, decision 0070): an LV of two levels, one of four, and
 * one with texts in all three places (at the start of the LV, beside Gliederungspunkte, between
 * positions; every text a `Remark`, also the former Vortext, NE1b.2). Every level is a `BoQLevel`, no `Lot`; texts are `Remark` where the XSD 3.3 has a place
 * for them (`tgBoQBody`, `tgItemlist`). With `GAEB_XSD_DIR` (the unpacked GAEB ZIPs, outside the
 * repository) the golden files are also checked against the official XSD 3.3 through
 * `scripts/gaeb-xsd-pruefen.py`. Fictional data only.
 */

const GOLDEN = (name: string) => `./__golden__/${name}`;
const GOLDEN_DIR = fileURLToPath(new URL('./__golden__/', import.meta.url));
const SCRIPT = fileURLToPath(new URL('../../../scripts/gaeb-xsd-pruefen.py', import.meta.url));

function pos(oz: string, short: string, extra: Partial<Position> = {}): Position {
  const title = oz.slice(0, oz.lastIndexOf('.'));
  return {
    key: `k:${oz}`,
    oz,
    title,
    unit: 'm²',
    source: { shortText: short, longText: `${short}, fiktive Beschreibung.`, quantity: 12.5 },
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
    ...extra,
  };
}

function hint(oz: string, short: string, long: string): Position {
  return pos(oz, short, { unit: '', source: { shortText: short, longText: long, quantity: 0 }, kind: 'text' });
}

interface Lv {
  titles: Title[];
  positions: Position[];
  outlineTexts?: OutlineText[];
  mask: OzMask;
}

const TWO: Lv = {
  mask: { headings: [1, 2], position: 4, step: 10 },
  titles: [
    { key: '1', name: 'Haus Ahornweg (fiktiv)' },
    { key: '1.01', name: 'Bodenbelagsarbeiten' },
    { key: '1.02', name: 'Malerarbeiten' },
    { key: '2', name: 'Haus Birkenweg (fiktiv)' },
    { key: '2.01', name: 'Bodenbelagsarbeiten' },
  ],
  positions: [
    pos('1.01.0010', 'Linoleum 2,5 mm'),
    pos('1.01.0020', 'Sockelleiste Holz', { unit: 'm' }),
    pos('1.02.0010', 'Dispersionsanstrich Wand'),
    pos('2.01.0010', 'Kautschukbelag 3 mm'),
  ],
};

const FOUR: Lv = {
  mask: { headings: [1, 2, 2, 2], position: 4, step: 10 },
  titles: [
    { key: '1', name: 'Bauteil Nord (fiktiv)' },
    { key: '1.01', name: 'Erdgeschoss' },
    { key: '1.01.01', name: 'Ausbau' },
    { key: '1.01.01.01', name: 'Bodenbelagsarbeiten' },
    { key: '1.01.01.02', name: 'Malerarbeiten' },
    { key: '1.02', name: 'Obergeschoss' },
    { key: '1.02.01', name: 'Ausbau' },
    { key: '1.02.01.01', name: 'Bodenbelagsarbeiten' },
  ],
  positions: [
    pos('1.01.01.01.0010', 'Linoleum 2,5 mm'),
    pos('1.01.01.02.0010', 'Dispersionsanstrich Decke'),
    pos('1.02.01.01.0010', 'Linoleum 2,5 mm'),
    pos('1.02.01.01.0020', 'Sockelleiste Holz', { unit: 'm' }),
  ],
};

const TEXTS: Lv = {
  ...TWO,
  outlineTexts: [
    { id: 't1', slot: 0, text: 'Vorbemerkungen zum LV (fiktiv)\n\nAlle Maße sind am Bau zu prüfen.\n\nZweiter Absatz der Vorbemerkung.' },
    { id: 't2', parent: '1', slot: 1, text: 'Hinweis vor den Malerarbeiten' },
    { id: 't3', slot: 2, text: 'Schlussbemerkung' },
    { id: 't4', parent: '1', slot: 0, text: '' },
  ],
  positions: [
    pos('1.01.0010', 'Linoleum 2,5 mm'),
    hint('1.01.0015', 'Hinweis zu den Sockelleisten', 'Gehrungen sauber schneiden.\nKeine Silikonfugen.'),
    pos('1.01.0020', 'Sockelleiste Holz', { unit: 'm' }),
    pos('1.02.0010', 'Dispersionsanstrich Wand'),
    hint('1.02.0020', 'Hinweis am Ende', ''),
    pos('2.01.0010', 'Kautschukbelag 3 mm'),
    pos('2.01.0020', 'Text zur Ausführung', { unit: '', kind: 'text', source: { shortText: 'Text zur Ausführung', longText: 'Im Bestand.', quantity: 0 } }),
  ],
};

const options = { projectName: 'Gliederung fiktiv', phase: '83' as const, version: '3.3' as const, date: '2026-12-09' };
const x83 = (lv: Lv) =>
  exportGaeb(lv.positions, lv.titles, { ...options, mask: lv.mask, ...(lv.outlineTexts ? { outlineTexts: lv.outlineTexts } : {}) });

const CASES: [string, Lv][] = [
  ['gliederung-zwei-ebenen.X83', TWO],
  ['gliederung-vier-ebenen.X83', FOUR],
  ['gliederung-texte.X83', TEXTS],
];

describe('GAEB outline golden files (GL.6)', () => {
  for (const [file, lv] of CASES) {
    it(`${file}: one BoQLevel per level, no Lot, passes the structural check`, async () => {
      const r = x83(lv);
      const levels = Math.max(...lv.titles.map((t) => t.key.split('.').length));
      expect([...r.xml.matchAll(/<BoQBkdn><Type>(\w+)<\/Type>/g)].map((m) => m[1])).toEqual([...Array(levels).fill('BoQLevel'), 'Item']);
      expect(r.xml).not.toContain('<Type>Lot</Type>');
      // Level 1 carries its own name.
      expect(r.xml).toContain(`<LblTx><p><span>${lv.titles[0]?.name}</span></p></LblTx>`);
      expect(checkGaebStructure(r.xml).errors).toEqual([]);
      await expect(r.xml).toMatchFileSnapshot(GOLDEN(file));
    });
  }

  it('writes the texts at their places in reading order', () => {
    const xml = x83(TEXTS).xml;
    const at = (s: string) => xml.indexOf(s);
    // At the start of the LV, in the LV's own BoQBody, before Gliederungspunkt 1.
    expect(at('Vorbemerkungen zum LV')).toBeGreaterThan(at('</BoQInfo><BoQBody>'));
    expect(at('Vorbemerkungen zum LV')).toBeLessThan(at('<BoQCtgy RNoPart="1"'));
    // Paragraphs kept: an empty line is an empty <p/>.
    expect(xml).toContain('<p><span>Alle Maße sind am Bau zu prüfen.</span></p><p/><p><span>Zweiter Absatz der Vorbemerkung.</span></p>');
    // Beside Gliederungspunkte: in 1, after 1.01, before 1.02.
    expect(at('Hinweis vor den Malerarbeiten')).toBeGreaterThan(at('<BoQCtgy RNoPart="01"'));
    expect(at('Hinweis vor den Malerarbeiten')).toBeLessThan(at('<BoQCtgy RNoPart="02"'));
    // After the last Gliederungspunkt of the top level.
    expect(at('Schlussbemerkung')).toBeGreaterThan(at('<BoQCtgy RNoPart="2"'));
    // Between positions: a Remark without RNoPart between items 0010 and 0020.
    expect(at('Hinweis zu den Sockelleisten')).toBeGreaterThan(at('<Item RNoPart="0010"'));
    expect(at('Hinweis zu den Sockelleisten')).toBeLessThan(at('<Item RNoPart="0020"'));
    expect(xml).not.toContain('RNoPart="0015"');
    expect(xml.match(/<Remark ID="R\d+">/g)).toHaveLength(6);
    // An empty text is not written; every text between positions is a Remark (NE1b: one kind of text).
    expect(xml.match(/<Item /g)).toHaveLength(4);
  });

  it('the golden files pass the official XSD 3.3 when GAEB_XSD_DIR is set', () => {
    const xsd = process.env.GAEB_XSD_DIR;
    if (!xsd) return;
    const run = spawnSync(process.env.GAEB_PYTHON ?? 'python', [SCRIPT, xsd, `${GOLDEN_DIR}*.X83`], { encoding: 'utf8' });
    expect(run.stdout + run.stderr).not.toMatch(/UNGUELTIG|KEIN XML|SKIP/);
    expect(run.stdout.match(/GUELTIG /g)).toHaveLength(CASES.length);
    expect(run.status, run.stdout + run.stderr).toBe(0);
  });
});

describe('every text is a Remark (NE1b.2, 10.12.2026: one kind of text)', () => {
  // Checked in the XSD 3.3 (81, 82, 83, 86): `tgItemlist` takes `Remark` („Hinweistext“) beside `Item`;
  // `tgRemark` has `Description` and `ID`, no `RNoPart` and no quantity.
  const xml = x83(TEXTS).xml;
  const texts = TEXTS.positions.filter((p) => kindOf(p) === 'text');

  it('writes no text between positions as an Item: not the one without a Langtext, not the one that was a Vortext', () => {
    expect(xml.match(/<Item /g)).toHaveLength(TEXTS.positions.length - texts.length);
    // The former Vortext: a Remark with its Kurztext and its Langtext, no OZ, no quantity.
    expect(xml).toMatch(/<Remark ID="R\d+"><Description><CompleteText><DetailTxt><Text><p><span>Im Bestand\.<\/span><\/p><\/Text><\/DetailTxt><OutlineText><OutlTxt><TextOutlTxt><p><span>Text zur Ausführung<\/span>/);
  });

  it('X81 and X82 write the same Remarks; the import reads every one back as a text with its words', () => {
    for (const phase of ['81', '82'] as const) {
      const r = exportGaeb(TEXTS.positions, TEXTS.titles, { ...options, phase, mask: TEXTS.mask, ...(TEXTS.outlineTexts ? { outlineTexts: TEXTS.outlineTexts } : {}) });
      expect(r.xml.match(/<Remark ID=/g)).toHaveLength(6);
      expect(checkGaebStructure(r.xml).errors).toEqual([]);
    }
    const back = importGaeb(xml, 'texte.X83');
    const backTexts = back.positions.filter((p) => kindOf(p) === 'text');
    expect(backTexts.map((p) => [p.oz, shortTextOf(p), longTextOf(p)])).toEqual(texts.map((p) => [p.oz, shortTextOf(p), longTextOf(p)]));
  });

  it('X81 and X82 with every text as a Remark pass the official XSD 3.3 when GAEB_XSD_DIR is set', () => {
    const xsd = process.env.GAEB_XSD_DIR;
    if (!xsd) return;
    const dir = mkdtempSync(join(tmpdir(), 'lv-studio-ne1b-'));
    for (const phase of ['81', '82'] as const) {
      const r = exportGaeb(TEXTS.positions, TEXTS.titles, { ...options, phase, mask: TEXTS.mask, ...(TEXTS.outlineTexts ? { outlineTexts: TEXTS.outlineTexts } : {}) });
      writeFileSync(join(dir, `texte.X${phase}`), r.xml, 'utf8');
    }
    const run = spawnSync(process.env.GAEB_PYTHON ?? 'python', [SCRIPT, xsd, join(dir, '*')], { encoding: 'utf8' });
    expect(run.stdout.match(/GUELTIG /g), run.stdout).toHaveLength(2);
    expect(run.status, run.stdout + run.stderr).toBe(0);
  });
});

describe('X84 and X86 in the same outline (GL.6)', () => {
  const party = { address: { name: 'Bieter (fiktiv)', street: 'Weg 1', postCode: '12345', city: 'Musterstadt' }, countryType: 'EEA' as const };
  const priced = TEXTS.positions.map((p) => (kindOf(p) === 'normal' ? { ...p, unitPrice: 10 } : p));
  const x84 = exportGaebPriced(priced, TEXTS.titles, { ...options, phase: '84', bidder: party });
  const x86 = exportGaebPriced(priced, TEXTS.titles, {
    ...options,
    phase: '86',
    owner: party,
    contractor: party,
    site: { address: party.address },
    ...(TEXTS.outlineTexts ? { outlineTexts: TEXTS.outlineTexts } : {}),
  });

  it('nests the categories with their totals; X84 carries no texts, X86 the texts as Remark', () => {
    for (const r of [x84, x86]) {
      expect([...r.xml.matchAll(/<BoQBkdn><Type>(\w+)<\/Type>/g)].map((m) => m[1])).toEqual(['BoQLevel', 'BoQLevel', 'Item']);
      expect(checkGaebStructure(r.xml).errors).toEqual([]);
    }
    expect(x84.xml).not.toContain('<Remark');
    expect(x86.xml.match(/<Remark ID=/g)).toHaveLength(6);
    // Level 1 sums what stands below it: 1.01 (2 × 125) and 1.02 (125).
    expect(x86.xml).toMatch(/<\/BoQBody><Totals><Total>375\.00<\/Total><\/Totals><\/BoQCtgy>\n {2}<BoQCtgy RNoPart="2"/);
  });

  it('passes the official XSD 3.3 when GAEB_XSD_DIR is set', () => {
    const xsd = process.env.GAEB_XSD_DIR;
    if (!xsd) return;
    const dir = mkdtempSync(join(tmpdir(), 'lv-studio-gl6-'));
    writeFileSync(join(dir, 'texte.X84'), x84.xml, 'utf8');
    writeFileSync(join(dir, 'texte.X86'), x86.xml, 'utf8');
    const run = spawnSync(process.env.GAEB_PYTHON ?? 'python', [SCRIPT, xsd, join(dir, '*')], { encoding: 'utf8' });
    expect(run.stdout.match(/GUELTIG /g), run.stdout).toHaveLength(2);
    expect(run.status, run.stdout + run.stderr).toBe(0);
  });
});

describe('GAEB outline read back (GL.6)', () => {
  for (const [file, lv] of CASES) {
    it(`${file}: the same outline, the same texts in the same order, the same OZ`, () => {
      const back = importGaeb(x83(lv).xml, file);
      expect(back.titles).toEqual(lv.titles);
      const written = (lv.outlineTexts ?? []).filter((t) => t.text !== '');
      expect(back.outlineTexts.map(({ id: _id, ...t }) => t)).toEqual(
        written.map(({ id: _id, ...t }) => ({ ...t, slot: lv.titles.filter((x) => (x.key.includes('.') ? x.key.slice(0, x.key.lastIndexOf('.')) : undefined) === t.parent).slice(0, t.slot).length })),
      );
      expect(back.positions.map((p) => p.oz)).toEqual(lv.positions.map((p) => p.oz));
      expect(back.positions.map((p) => p.title)).toEqual(lv.positions.map((p) => p.title));
      expect(back.positions.map((p) => shortTextOf(p))).toEqual(lv.positions.map((p) => shortTextOf(p)));
      expect(back.positions.map((p) => longTextOf(p))).toEqual(lv.positions.map((p) => longTextOf(p)));
      // Every text comes back as a text (one kind of text, NE1b); the other kinds are not in the file.
      expect(back.positions.map((p) => kindOf(p))).toEqual(lv.positions.map((p) => (kindOf(p) === 'text' ? 'text' : 'normal')));
    });
  }

  it('reads a Lot level of a foreign file as level 1', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3">
 <Award><DP>83</DP><BoQ ID="B"><BoQInfo><Name>Fremd</Name><LblBoQ>Fremd</LblBoQ><OutlCompl>AllTxt</OutlCompl>
  <BoQBkdn><Type>Lot</Type><Length>2</Length><Num>Yes</Num></BoQBkdn>
  <BoQBkdn><Type>BoQLevel</Type><Length>2</Length><Num>Yes</Num></BoQBkdn>
  <BoQBkdn><Type>Item</Type><Length>4</Length><Num>Yes</Num></BoQBkdn></BoQInfo><BoQBody>
  <Remark ID="R1"><Description><OutlineText><OutlTxt><TextOutlTxt><p><span>Vorbemerkung</span></p></TextOutlTxt></OutlTxt></OutlineText></Description></Remark>
  <BoQCtgy ID="C1" RNoPart="6"><LblTx><p><span>Los Lüftung</span></p></LblTx><BoQBody>
   <BoQCtgy ID="C2" RNoPart="1"><LblTx><p><span>Kanäle</span></p></LblTx><BoQBody><Itemlist>
    <Remark ID="R2"><Description><OutlineText><OutlTxt><TextOutlTxt><p><span>Vor der ersten Position</span></p></TextOutlTxt></OutlTxt></OutlineText></Description></Remark>
    <Item ID="I1" RNoPart="10"><Qty>5.000</Qty><QU>m</QU><Description><OutlineText><OutlTxt><TextOutlTxt><p><span>Kanal</span></p></TextOutlTxt></OutlTxt></OutlineText></Description></Item>
   </Itemlist></BoQBody></BoQCtgy>
  </BoQBody></BoQCtgy>
 </BoQBody></BoQ></Award>
</GAEB>`;
    const back = importGaeb(xml, 'fremd.X83');
    expect(back.titles).toEqual([
      { key: '06', name: 'Los Lüftung' },
      { key: '06.01', name: 'Kanäle' },
    ]);
    expect(back.outlineTexts).toEqual([{ id: 't1', slot: 0, text: 'Vorbemerkung' }]);
    expect(back.positions.map((p) => [p.oz, kindOf(p)])).toEqual([
      ['06.01.0005', 'text'],
      ['06.01.0010', 'normal'],
    ]);
  });

  it('refuses a file of five levels: LV-Studio reads four', () => {
    const ctgy = (n: number, inner: string): string =>
      `<BoQCtgy ID="C${n}" RNoPart="1"><LblTx><p><span>Ebene ${n}</span></p></LblTx><BoQBody>${inner}</BoQBody></BoQCtgy>`;
    const items = '<Itemlist><Item ID="I1" RNoPart="1"><Qty>1</Qty><QU>St</QU><Description><OutlineText><OutlTxt><TextOutlTxt><p><span>X</span></p></TextOutlTxt></OutlTxt></OutlineText></Description></Item></Itemlist>';
    const xml = `<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3"><Award><DP>83</DP><BoQ ID="B"><BoQBody>${ctgy(1, ctgy(2, ctgy(3, ctgy(4, ctgy(5, items)))))}</BoQBody></BoQ></Award></GAEB>`;
    expect(() => importGaeb(xml, 'fuenf.X83')).toThrow(GaebImportError);
    expect(() => importGaeb(xml, 'fuenf.X83')).toThrow(/höchstens 4 Gliederungsebenen/);
  });
});

describe('positions on different levels (NE1b.3, 10.12.2026): warned, the file still written', () => {
  // A third level under 1.01 only: its positions stand on level 3, those of 1.02 and 2.01 on level 2.
  const UNEVEN: Lv = {
    mask: { headings: [1, 2, 2], position: 4, step: 10 },
    titles: [
      { key: '1', name: 'Haus Ahornweg (fiktiv)' },
      { key: '1.01', name: 'Bodenbelagsarbeiten' },
      { key: '1.01.01', name: 'Erdgeschoss' },
      { key: '1.02', name: 'Malerarbeiten' },
      { key: '2', name: 'Haus Birkenweg (fiktiv)' },
      { key: '2.01', name: 'Bodenbelagsarbeiten' },
    ],
    positions: [
      pos('1.01.01.0010', 'Linoleum 2,5 mm'),
      pos('1.02.0010', 'Dispersionsanstrich Wand'),
      pos('2.01.0010', 'Kautschukbelag 3 mm'),
    ],
  };
  const sentence =
    'Die Gliederung ist nicht überall gleich tief: Positionen stehen in Gliederungspunkten der Ebene 3, in 1.02 Malerarbeiten (Ebene 2), 2.01 Bodenbelagsarbeiten (Ebene 2) aber höher. Die Gliederungstiefe sollte überall gleich sein.';

  it('the export warns in one sentence naming the Gliederungspunkte that differ, and writes every position', () => {
    const r = x83(UNEVEN);
    expect(r.warnings).toContain(sentence);
    expect(r.warnings.filter((w) => w.includes('Ebene'))).toHaveLength(1);
    expect(r.positionCount).toBe(3);
    expect(r.xml.match(/<Item /g)).toHaveLength(3);
    expect(checkGaebStructure(r.xml).errors).toEqual([]);
  });

  it('reading such a file reports the same sentence and still reads everything, nothing moved', () => {
    const back = importGaeb(x83(UNEVEN).xml, 'ungleich.X83');
    expect(back.warnings).toContain(sentence);
    expect(back.titles).toEqual(UNEVEN.titles);
    expect(back.positions.map((p) => [p.oz, p.title])).toEqual(UNEVEN.positions.map((p) => [p.oz, p.title]));
  });

  it('an even LV says nothing about the depth', () => {
    for (const lv of [TWO, FOUR, TEXTS]) {
      expect(x83(lv).warnings.some((w) => w.includes('nicht überall gleich tief'))).toBe(false);
      expect(importGaeb(x83(lv).xml, 'gerade.X83').warnings.some((w) => w.includes('nicht überall gleich tief'))).toBe(false);
    }
  });

  it('the uneven file passes the official XSD 3.3 when GAEB_XSD_DIR is set', () => {
    const xsd = process.env.GAEB_XSD_DIR;
    if (!xsd) return;
    const dir = mkdtempSync(join(tmpdir(), 'lv-studio-ne1b3-'));
    writeFileSync(join(dir, 'ungleich.X83'), x83(UNEVEN).xml, 'utf8');
    const run = spawnSync(process.env.GAEB_PYTHON ?? 'python', [SCRIPT, xsd, join(dir, '*')], { encoding: 'utf8' });
    expect(run.stdout.match(/GUELTIG /g), run.stdout).toHaveLength(1);
    expect(run.status, run.stdout + run.stderr).toBe(0);
  });
});
