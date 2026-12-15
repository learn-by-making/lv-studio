import { readZip, writeZip } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import {
  CONVERSION_FILE_FORMAT,
  type ConversionFile,
  ConverterDesk,
  conversionFileKind,
  conversionFileName,
  conversionFileOf,
  conversionPackageName,
  fileStem,
  readConversionFile,
  readConversionPackage,
  restoredOf,
  writeConversionFile,
  writeConversionPackage,
} from './index.js';

const DATE = new Date(2026, 11, 14, 9, 0);
const bytes = (s: string) => new TextEncoder().encode(s);
/** A fictional LV as a CSV table, one quantity missing. */
const LV_CSV = bytes(
  'OZ;Kurztext;Menge;Einheit;EP\n01.0010;Baustelle einrichten;1;psch;500\n01.0020;Mauerwerk Innenwand;;m²;\n02.0010;Bodenbelag Linoleum;286,4;m²;44,5\n',
);
/** A fictional room list. */
const ROOMS_CSV = bytes('Raum;Fläche\nBüro 1.01;24,5\nFlur;12\n');

const desk = () => new ConverterDesk({ now: () => DATE });

/** Two tabs: an LV to Excel named by hand, a room list to CSV… to Text. */
async function twoTabs(): Promise<ConverterDesk> {
  const d = desk();
  await d.add([{ name: 'LV_Bodenbelag.csv', bytes: LV_CSV }]);
  await d.target('xlsx');
  d.rename(d.currentConversion().id, '  Boden EG  ');
  d.open();
  await d.add([{ name: 'Raumliste.csv', bytes: ROOMS_CSV }]);
  await d.target('txt');
  return d;
}

describe('a tab named by hand', () => {
  it('keeps the name given (trimmed); an empty name gives the automatic one back', async () => {
    const d = desk();
    const id = d.currentConversion().id;
    d.rename(id, '  Boden EG ');
    expect(d.currentConversion().name).toBe('Boden EG');
    d.rename(id, '   ');
    expect(d.currentConversion().name).toBeUndefined();
    expect('name' in d.currentConversion()).toBe(false);
  });
});

describe('what is unsaved', () => {
  it('a new desk, and one back at a single empty tab, has nothing unsaved', () => {
    const d = desk();
    expect(d.get().unsaved).toBe(false);
    const id = d.open();
    expect(d.get().unsaved).toBe(true);
    d.close(id);
    expect(d.get().unsaved).toBe(false);
  });

  it('a name, a source, a target and a phase count; saving clears it; the file list and the tab shown do not count', async () => {
    const d = await twoTabs();
    expect(d.get().unsaved).toBe(true);
    d.saved();
    expect(d.get().unsaved).toBe(false);
    // another file in the list, another tab shown: still saved
    await d.add([{ name: 'Noch_eine.csv', bytes: ROOMS_CSV }]);
    d.choose(d.get().conversions[0]?.id as string);
    expect(d.get().unsaved).toBe(false);
    d.rename(d.currentConversion().id, 'Boden OG');
    expect(d.get().unsaved).toBe(true);
    d.rename(d.currentConversion().id, 'Boden EG');
    expect(d.get().unsaved).toBe(false);
    await d.target('pdf');
    expect(d.get().unsaved).toBe(true);
  });
});

describe('the conversion file', () => {
  it('keeps per tab only the references: name, source name, target, phase; never input or output', async () => {
    const d = await twoTabs();
    const file = conversionFileOf(d.get());
    expect(file).toEqual({
      scope: 'alle',
      current: 1,
      conversions: [
        { name: 'Boden EG', source: 'LV_Bodenbelag.csv', target: 'xlsx', phase: null },
        { name: null, source: 'Raumliste.csv', target: 'txt', phase: null },
      ],
    });
    const text = writeConversionFile(file);
    expect(JSON.parse(text)).toMatchObject({ format: CONVERSION_FILE_FORMAT, version: 1, scope: 'alle' });
    expect(text).not.toContain('Baustelle einrichten');
    expect(text).not.toContain('Bodenbelag Linoleum');
    // one tab: scope „tab“
    expect(conversionFileOf(d.get(), d.get().conversions[0]?.id)).toEqual({
      scope: 'tab',
      current: 0,
      conversions: [{ name: 'Boden EG', source: 'LV_Bodenbelag.csv', target: 'xlsx', phase: null }],
    });
  });

  it('reads back what it writes, the GAEB phase too', () => {
    const file: ConversionFile = {
      scope: 'alle',
      current: 1,
      conversions: [
        { name: 'Angebot', source: 'LV.x83', target: 'gaeb', phase: '81' },
        { name: null, source: null, target: null, phase: null },
      ],
    };
    expect(readConversionFile(writeConversionFile(file))).toEqual({ ok: true, file });
  });

  it('refuses another file, another version or a broken one with one German sentence, and never throws', () => {
    const ok = (o: unknown) => JSON.stringify({ format: CONVERSION_FILE_FORMAT, version: 1, scope: 'alle', current: 0, ...(o as object) });
    const cases: [string, RegExp][] = [
      ['{ nicht json', /kein lesbares JSON/],
      ['[1, 2]', /keine Umwandlungsdatei des Wandlers\.$/],
      [JSON.stringify({ format: 'lvstudio-markierungen', version: 4 }), /keine Umwandlungsdatei des Wandlers\.$/],
      [JSON.stringify({ format: CONVERSION_FILE_FORMAT, version: 2, scope: 'alle', conversions: [{}] }), /Fassung 2; dieses Programm liest die Fassung 1\./],
      [ok({ scope: 'irgendwas', conversions: [{}] }), /„scope“/],
      [ok({ conversions: [] }), /enthält keine Umwandlung/],
      [ok({ scope: 'tab', conversions: [{}, {}] }), /genau eine Umwandlung; diese enthält 2/],
      [ok({ conversions: [{ target: 'dwg' }] }), /Umwandlung 1: das Zielformat „dwg“ kennt der Wandler nicht\./],
      [ok({ conversions: [{ target: 'gaeb', phase: '84' }] }), /GAEB-Phase „84“/],
      [ok({ conversions: [{ name: 3 }] }), /„name“ ist kein Text/],
      [ok({ conversions: [{ input: '../geheim.txt' }] }), /kein Pfad innerhalb des ZIP/],
      [ok({ current: 5, conversions: [{}] }), /„current“/],
      [ok({ conversions: ['x'] }), /kein Eintrag mit Feldern/],
    ];
    for (const [text, reason] of cases) {
      const r = readConversionFile(text);
      expect(r.ok, text).toBe(false);
      if (!r.ok) {
        expect(r.reason, text).toMatch(reason);
        expect(r.reason.trim().split(/(?<=[.:;])\s+(?=[A-ZÄÖÜ])/).length, r.reason).toBeLessThanOrEqual(2);
      }
    }
  });

  it('tells a conversion file and a package from a source; another JSON (a project) stays a source', () => {
    expect(conversionFileKind('Umwandlungen.umwandlung.json', bytes('{}'))).toBe('datei');
    expect(conversionFileKind('alt.json', bytes(writeConversionFile({ scope: 'tab', current: 0, conversions: [{ name: null, source: null, target: null, phase: null }] })))).toBe('datei');
    expect(conversionFileKind('Projekt.json', bytes('{"format":"lvstudio/8"}'))).toBeNull();
    expect(conversionFileKind('Paket.umwandlung.zip', new Uint8Array())).toBe('paket');
    expect(conversionFileKind('LV.x83', bytes('<GAEB/>'))).toBeNull();
  });

  it('names its files after the pattern of the PDF tool, without signs Windows refuses', () => {
    expect(conversionFileName('Umwandlungen')).toBe('Umwandlungen.umwandlung.json');
    expect(conversionPackageName('LV.csv → XLSX')).toBe('LV.csv → XLSX.umwandlung.zip');
    expect(fileStem('Boden: EG/OG?')).toBe('Boden_ EG_OG_');
    expect(fileStem('  ')).toBe('Umwandlung');
  });
});

describe('opening a conversion file', () => {
  it('without its files: each tab names its source and waits for it, nothing is written', async () => {
    const d = desk();
    const read = readConversionFile(writeConversionFile(conversionFileOf((await twoTabs()).get())));
    if (!read.ok) throw new Error(read.reason);
    await d.restore(restoredOf(read.file), { replace: true, current: read.file.current });
    const [a, b] = d.get().conversions;
    expect(d.get().conversions).toHaveLength(2);
    expect(a).toMatchObject({ name: 'Boden EG', source: null, expected: 'LV_Bodenbelag.csv', target: 'xlsx', written: { state: 'none' } });
    expect(b).toMatchObject({ source: null, expected: 'Raumliste.csv', target: 'txt' });
    expect(d.get().current).toBe(b?.id);
    expect(d.get().sources).toEqual([]);
    // what was opened counts as saved once the host says so
    d.saved();
    expect(d.get().unsaved).toBe(false);
  });

  it('a file of the name a tab waits for becomes its source and the conversion is written; another file is taken when chosen for it', async () => {
    const d = desk();
    await d.restore(
      [
        { name: null, source: 'LV_Bodenbelag.csv', target: 'xlsx', phase: null },
        { name: 'Räume', source: 'Raumliste.csv', target: 'txt', phase: null },
      ],
      { replace: true },
    );
    const [a, b] = d.get().conversions.map((c) => c.id) as [string, string];
    // a file dropped with another name does not go into the shown tab that waits for its own file
    await d.add([{ name: 'Fremd.csv', bytes: ROOMS_CSV }]);
    expect(d.get().conversions[0]).toMatchObject({ source: null, expected: 'LV_Bodenbelag.csv' });
    // the file of the awaited name
    await d.add([{ name: 'LV_Bodenbelag.csv', bytes: LV_CSV }]);
    const first = d.get().conversions.find((c) => c.id === a);
    expect(first?.expected).toBeUndefined();
    expect(d.sourceOf(first)?.name).toBe('LV_Bodenbelag.csv');
    await expect.poll(() => d.get().conversions.find((c) => c.id === a)?.written.state).toBe('written');
    // another file chosen for the second tab is taken
    await d.add([{ name: 'Raumliste_neu.csv', bytes: ROOMS_CSV }], { into: b });
    const second = d.get().conversions.find((c) => c.id === b);
    expect(second?.expected).toBeUndefined();
    expect(d.sourceOf(second)?.name).toBe('Raumliste_neu.csv');
    await expect.poll(() => d.get().conversions.find((c) => c.id === b)?.written.state).toBe('written');
  });

  it('one tab comes after the open tabs and never replaces them; an untouched empty tab goes', async () => {
    const d = await twoTabs();
    await d.restore([{ name: 'Extra', source: 'X.csv', target: 'csv', phase: null }], { replace: false });
    expect(d.get().conversions.map((c) => c.name ?? null)).toEqual(['Boden EG', null, 'Extra']);
    expect(d.currentConversion().name).toBe('Extra');
    const fresh = desk();
    await fresh.restore([{ name: 'Extra', source: 'X.csv', target: 'csv', phase: null }], { replace: false });
    expect(fresh.get().conversions.map((c) => c.name)).toEqual(['Extra']);
  });
});

describe('the package', () => {
  it('holds the conversion file and the sources in „Eingang/“, with the outputs in „Ausgang/“; names made unique; one file for two tabs once', async () => {
    const d = await twoTabs();
    // a third tab with the same source as the first, another source of the same name as the second
    d.open();
    d.pick(d.get().sources[0]?.id as string);
    d.open();
    await d.add([{ name: 'Raumliste.csv', bytes: bytes('Raum;Fläche\nLager;8\n') }]);
    const only = await writeConversionPackage(d.get(), { name: 'Umwandlungen.umwandlung.json', outputs: false });
    const inside = await readZip(only.bytes);
    expect(Object.keys(inside).sort()).toEqual(['Eingang/LV_Bodenbelag.csv', 'Eingang/Raumliste (2).csv', 'Eingang/Raumliste.csv', 'Umwandlungen.umwandlung.json']);
    expect(only.inputs).toBe(3);
    expect(only.outputs).toBe(0);
    await expect.poll(() => d.get().conversions[0]?.written.state).toBe('written');
    await expect.poll(() => d.get().conversions[1]?.written.state).toBe('written');
    const both = await writeConversionPackage(d.get(), { name: 'Umwandlungen.umwandlung.json', outputs: true });
    const names = Object.keys(await readZip(both.bytes)).sort();
    // the tabs without a target have no output
    const outputs = names.filter((n) => n.startsWith('Ausgang/'));
    expect(outputs).toHaveLength(2);
    expect(outputs).toContain('Ausgang/LV_Bodenbelag.xlsx');
    expect(both.outputs).toBe(2);
    expect(both.notWritten).toBe(0);
    expect(both.file.conversions[2]).toMatchObject({ input: 'Eingang/LV_Bodenbelag.csv' });
    expect(both.file.conversions[3]).toMatchObject({ source: 'Raumliste.csv', input: 'Eingang/Raumliste (2).csv' });
    expect(both.file.conversions[0]).toMatchObject({ input: 'Eingang/LV_Bodenbelag.csv', output: 'Ausgang/LV_Bodenbelag.xlsx' });
  });

  it('opens with its sources loaded: the tabs come back written, with names and settings', async () => {
    const d = await twoTabs();
    const pack = await writeConversionPackage(d.get(), { name: 'Umwandlungen.umwandlung.json', outputs: true });
    const read = await readConversionPackage(pack.bytes);
    if (!read.ok) throw new Error(read.reason);
    expect(read.missing).toEqual([]);
    const back = desk();
    await back.restore(restoredOf(read.file, read.files), { replace: true, current: read.file.current });
    expect(back.get().sources.map((s) => s.name)).toEqual(['LV_Bodenbelag.csv', 'Raumliste.csv']);
    expect(back.get().conversions.map((c) => [c.name ?? null, back.sourceOf(c)?.name, c.target, c.expected])).toEqual([
      ['Boden EG', 'LV_Bodenbelag.csv', 'xlsx', undefined],
      [null, 'Raumliste.csv', 'txt', undefined],
    ]);
    await expect.poll(() => back.get().conversions.every((c) => c.written.state === 'written')).toBe(true);
  });

  it('a tab whose source was not loaded is only named in the package, and waits again when opened', async () => {
    const d = desk();
    await d.restore([{ name: null, source: 'Fehlt.x83', target: 'xlsx', phase: null }], { replace: true });
    const pack = await writeConversionPackage(d.get(), { name: 'A.umwandlung.json', outputs: true });
    expect(pack.missing).toEqual(['Fehlt.x83']);
    expect(pack.notWritten).toBe(1);
    const read = await readConversionPackage(pack.bytes);
    expect(read.ok && read.missing).toEqual(['Fehlt.x83']);
  });

  it('refuses a broken ZIP, a ZIP without a conversion file or with two, in one sentence, never throwing', async () => {
    const broken = await readConversionPackage(bytes('kein zip'));
    expect(broken).toMatchObject({ ok: false });
    expect(!broken.ok && broken.reason).toMatch(/^Das ZIP ließ sich nicht lesen\./);
    const none = await readConversionPackage(writeZip([{ name: 'Eingang/LV.csv', daten: 'x' }]));
    expect(!none.ok && none.reason).toMatch(/keine Umwandlungsdatei/);
    const two = await readConversionPackage(
      writeZip([
        { name: 'a.umwandlung.json', daten: '{}' },
        { name: 'b.umwandlung.json', daten: '{}' },
      ]),
    );
    expect(!two.ok && two.reason).toMatch(/mehrere Umwandlungsdateien/);
    const bad = await readConversionPackage(writeZip([{ name: 'a.umwandlung.json', daten: '{"format":"lvstudio-umwandlung","version":9}' }]));
    expect(!bad.ok && bad.reason).toMatch(/Fassung 9/);
  });
});
