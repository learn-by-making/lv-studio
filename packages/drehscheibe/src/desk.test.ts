import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  CONVERSIONS,
  chainOf,
  ConverterDesk,
  conversionTags,
  excelFacts,
  FILE_FORMATS,
  fileSize,
  fileTag,
  readSourceFile,
  reportCounts,
  reportOf,
  type SourceFile,
  targetsFor,
} from './index.js';

const example = (path: string) => new URL(`../../../beispiele/${path}`, import.meta.url);
const bytes = (path: string) => new Uint8Array(readFileSync(example(path)));
const DATE = new Date(2026, 11, 8, 10, 30);
const csv = (s: string) => new TextEncoder().encode(s);

/** A fictional LV as a CSV table: two titles, four positions, one without quantity. */
const LV_CSV = csv(
  'OZ;Titel;Kurztext;Menge;Einheit;EP\n' +
    '1.01.0010;Vorbereitende Arbeiten;Untergrund grundieren;1125,5;m²;2,9\n' +
    '1.01.0020;Vorbereitende Arbeiten;Belegreife prüfen;;St;38\n' +
    '1.02.0010;Bodenbeläge;Linoleum 2,5 mm;468;m²;44,5\n' +
    '1.02.0020;Bodenbeläge;Teppichboden;657,5;m²;\n',
);

function desk() {
  return new ConverterDesk({ now: () => DATE });
}

function current(d: ConverterDesk) {
  const c = d.currentConversion();
  return { c, source: d.sourceOf(c) as SourceFile };
}

describe('reading a source for the Wandler', () => {
  it('reads an LV table as titles and positions; a missing quantity stays null, never 0', async () => {
    const r = await readSourceFile('LV_Bodenbelag.csv', LV_CSV, 'csv');
    expect(r.state).toBe('read');
    if (r.state !== 'read' || r.view.kind !== 'lv') throw new Error('not an LV');
    // The lot of the OZ is the level-1 Gliederungspunkt (gbn/23), named as the table.
    expect(r.counts).toEqual({ kind: 'lv', titles: 3, positions: 4 });
    const rows = r.view.lv.rows;
    expect(rows.map((x) => x.oz)).toEqual([
      '1',
      '1.01',
      '1.01.0010',
      '1.01.0020',
      '1.02',
      '1.02.0010',
      '1.02.0020',
    ]);
    const missing = rows.find((x) => x.kind === 'position' && x.oz === '1.01.0020');
    expect(missing).toMatchObject({ kind: 'position', quantity: null, unit: 'St' });
    expect(rows[2]).toMatchObject({ quantity: 1125.5, unit: 'm²' });
  });

  it('reads a list that is no LV as a sheet: headings in row 1, German numbers', async () => {
    const r = await readSourceFile(
      'Raumliste_Lindenhof.csv',
      bytes('Raumliste_Lindenhof.csv'),
      'csv',
    );
    if (r.state !== 'read' || r.view.kind !== 'sheets') throw new Error('not a sheet');
    expect(r.counts.kind).toBe('tables');
    const sheet = r.view.sheets[0];
    expect(sheet?.headRow).toBe(1);
    expect(sheet?.rows[0]?.length).toBeGreaterThan(2);
    expect(sheet?.rows.flat().join(' ')).not.toMatch(/\d\.\d+\s*$/m);
  });

  it('reads an IFC model as every one of its tables', async () => {
    const r = await readSourceFile('Modell.ifc', bytes('Modell_Sonnenhof_Ausschnitt.ifc'), 'ifc');
    if (r.state !== 'read' || r.view.kind !== 'sheets') throw new Error('not read');
    expect(r.view.sheets.length).toBeGreaterThanOrEqual(1);
    expect(r.view.sheets[0]?.rows.length).toBeGreaterThan(1);
    expect(r.counts).toMatchObject({ kind: 'tables', tables: r.view.sheets.length });
  });

  it('a GAEB file is an LV; a text is shown but not read; an unknown file says why', async () => {
    const g = await readSourceFile(
      'LV.X83',
      bytes('feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83'),
      'gaeb',
    );
    expect(g.state === 'read' && g.view.kind).toBe('lv');
    const t = await readSourceFile('Notiz.txt', csv('Zeile eins\nZeile zwei\n'), 'txt');
    expect(t.state).toBe('failed');
    expect(t.state === 'failed' && t.view).toEqual({
      kind: 'text',
      lines: ['Zeile eins', 'Zeile zwei'],
      more: 0,
    });
    const u = await readSourceFile('Archiv.zip', csv('PK'), null);
    expect(u.state === 'failed' && u.error).toMatch(/„\.zip“ liest der Wandler nicht/);
  });
});

describe('the targets of a source', () => {
  it('come from CONVERSIONS: every pair the matrix refuses is blocked with its reason; IFC is always in preparation', async () => {
    const d = desk();
    await d.add([{ name: 'LV_Bodenbelag.csv', bytes: LV_CSV }]);
    const { source } = current(d);
    const targets = targetsFor(source);
    expect(targets.map((t) => t.format)).toEqual([...FILE_FORMATS]);
    for (const t of targets) {
      const k = CONVERSIONS.csv[t.format];
      if (t.format === 'ifc') expect(t.blocked).toBe('in-vorbereitung');
      else if (k.verfuegbar) expect(t.blocked).toBeNull();
      else expect(t).toMatchObject({ blocked: 'nicht-moeglich', reason: k.grund });
    }
    expect(targetsFor(null).filter((t) => t.blocked === 'keine-quelle')).toHaveLength(
      FILE_FORMATS.length - 1,
    );
  });
});

describe('the desk', () => {
  it('reads a file when it is added, writes a target when it is chosen, and keeps the report of both steps', async () => {
    const d = desk();
    await d.add([{ name: 'LV_Bodenbelag.csv', bytes: LV_CSV }]);
    expect(current(d).source.reading.state).toBe('read');
    await d.target('xlsx');
    const { c, source } = current(d);
    expect(c.written.state).toBe('written');
    if (c.written.state !== 'written' || c.written.view?.kind !== 'sheets')
      throw new Error('not written');
    expect(chainOf(source, c)).toEqual(['CSV → Tabelle', 'Tabelle → Excel']);
    expect(conversionTags(source, c)).toEqual({ from: 'CSV', to: 'XLSX' });
    const sheet = c.written.view.sheets[0];
    expect(sheet?.rows[sheet.headRow - 1]).toContain('OZ');
    // the empty quantity stays empty in the sheet
    const row = sheet?.rows.find((r) => r.includes('1.01.0020'));
    expect(row?.[sheet?.rows[sheet.headRow - 1]?.indexOf('Menge [m²]') ?? -1] ?? '').toBe('');
    const report = reportOf(source, c);
    expect(report[0]).toEqual({ kind: 'gelesen', counts: { kind: 'lv', titles: 3, positions: 4 } });
    expect(reportCounts(report).gelesen).toBe(1);
    expect(excelFacts(c.written.result).sheets).toEqual(['LV_Bodenbelag']);
  });

  it('a target the source cannot go to is not taken', async () => {
    const d = desk();
    await d.add([{ name: 'Notiz.txt', bytes: csv('a\tb\n') }]);
    await d.target('csv');
    expect(current(d).c.target).toBeNull();
  });

  it('GAEB is written with the chosen phase; „Umwandeln“ keeps the file and the check list under „Zuletzt“', async () => {
    const d = desk();
    await d.add([{ name: 'LV_Bodenbelag.csv', bytes: LV_CSV }]);
    await d.target('gaeb');
    await d.phase('81');
    const { c, source } = current(d);
    if (c.written.state !== 'written') throw new Error(c.written.state);
    expect(c.written.result.datei?.name).toMatch(/\.X81$/);
    expect(c.written.view?.kind).toBe('text');
    expect(conversionTags(source, c)?.to).toBe('X81');
    const done = await d.convert();
    expect(done?.tags).toBe('CSV → X81');
    expect(done?.check?.name).toMatch(/Pruefbericht\.csv$/);
    expect(d.get().finished).toHaveLength(1);
    expect(d.get().finished[0]?.at).toBe(DATE);
  });

  it('every available target of an LV writes a file whose preview can be shown, and reads back where the Wandler reads it', async () => {
    const d = desk();
    await d.add([{ name: 'LV_Bodenbelag.csv', bytes: LV_CSV }]);
    for (const t of targetsFor(current(d).source).filter((x) => x.blocked === null)) {
      await d.target(t.format);
      const { c } = current(d);
      if (c.written.state !== 'written')
        throw new Error(
          `${t.format}: ${c.written.state === 'failed' ? c.written.error : c.written.state}`,
        );
      expect(c.written.view, t.format).not.toBeNull();
      const file = c.written.result.datei;
      if (!file) throw new Error(t.format);
      const b =
        typeof file.inhalt === 'string' ? new TextEncoder().encode(file.inhalt) : file.inhalt;
      const back = await readSourceFile(file.name, b, t.format);
      // The Word and text LVs go out to be read, not read back (they say so); a Word LV still shows its paragraphs.
      if (t.format === 'docx')
        expect(back.state === 'reading' ? '' : back.view.kind).toMatch(/word|sheets|lv/);
      else if (t.format !== 'txt') expect(back.state, `${t.format} read back`).toBe('read');
    }
  });

  it('several files at once: all listed, the first chosen; a second tab has its own source; closing the last leaves an empty one', async () => {
    const d = desk();
    await d.add([
      { name: 'LV_Bodenbelag.csv', bytes: LV_CSV },
      { name: 'Raumliste_Lindenhof.csv', bytes: bytes('Raumliste_Lindenhof.csv') },
    ]);
    expect(d.get().sources).toHaveLength(2);
    expect(current(d).source.name).toBe('LV_Bodenbelag.csv');
    const second = d.open();
    expect(d.get().current).toBe(second);
    expect(d.sourceOf(d.currentConversion())).toBeNull();
    d.pick(d.get().sources[1]?.id as string);
    expect(current(d).source.name).toBe('Raumliste_Lindenhof.csv');
    d.close(second);
    d.close(d.get().current);
    expect(d.get().conversions).toHaveLength(1);
    expect(d.currentConversion().source).toBeNull();
  });

  it('a file added to a conversion that has a source joins the list; asked to, it becomes the source', async () => {
    const d = desk();
    await d.add([{ name: 'LV_Bodenbelag.csv', bytes: LV_CSV }]);
    await d.add([{ name: 'Raumliste_Lindenhof.csv', bytes: bytes('Raumliste_Lindenhof.csv') }]);
    expect(current(d).source.name).toBe('LV_Bodenbelag.csv');
    await d.add([{ name: 'Tuerliste.csv', bytes: bytes('Tuerliste_Sonnenhof_EG.csv'), origin: 'aus dem Projekt' }], { choose: true });
    expect(current(d).source).toMatchObject({ name: 'Tuerliste.csv', origin: 'aus dem Projekt' });
  });

  it('removing a file leaves its conversion without a source', async () => {
    const d = desk();
    await d.add([{ name: 'LV_Bodenbelag.csv', bytes: LV_CSV }]);
    await d.target('csv');
    d.remove(d.get().sources[0]?.id as string);
    expect(d.currentConversion()).toMatchObject({ source: null, written: { state: 'none' } });
  });
});

describe('words of the list', () => {
  it('tags are file types; sizes are German', () => {
    expect(fileTag('LV_Bodenbelag.x83', 'gaeb')).toBe('X83');
    expect(fileTag('Raumliste.xlsx', 'xlsx')).toBe('XLSX');
    expect(fileTag('Archiv.zip', null)).toBe('ZIP');
    expect(fileSize(512)).toBe('512 B');
    expect(fileSize(184 * 1024)).toBe('184 KB');
    expect(fileSize(1.2 * 1024 * 1024)).toBe('1,2 MB');
    expect(fileSize(38 * 1024 * 1024)).toBe('38 MB');
  });
});
