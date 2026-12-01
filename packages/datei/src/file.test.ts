import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { crc32 } from './crc32.js';
import { csvBytes, writeCsv, numberAsText } from './csv.js';
import {
  sheetName,
  ooxmlText,
  columnLetter,
  XlsxWriteError,
  xlsxFiles,
  writeXlsx,
  writeXlsxCompressed,
} from './xlsx.js';
import {
  deflateRaw,
  inflateRaw,
  canInflate,
  canDeflate,
  textFrom,
  ZipError,
  readZip,
  readZipStored,
  writeZip,
  writeZipCompressed,
  zipDirectory,
} from './zip.js';

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('crc32', () => {
  it('matches the reference values', () => {
    expect(crc32(new Uint8Array())).toBe(0);
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new TextEncoder().encode('The quick brown fox jumps over the lazy dog'))).toBe(
      0x414fa339,
    );
  });

  it('can be fed in pieces', () => {
    const a = new TextEncoder().encode('Bürohaus ');
    const b = new TextEncoder().encode('Lindenhof');
    const all = new TextEncoder().encode('Bürohaus Lindenhof');
    expect(crc32(b, crc32(a))).toBe(crc32(all));
  });
});

describe('zip', () => {
  const entries = [
    { name: 'a.txt', daten: 'Raum 1.01 Büro' },
    { name: 'ordner/b.bin', daten: new Uint8Array([0, 1, 2, 255]) },
    { name: 'leer.txt', daten: '' },
  ];

  it('writes a stored archive and reads it back synchronously', () => {
    const bytes = writeZip(entries);
    const files = readZipStored(bytes);
    expect(Object.keys(files)).toEqual(['a.txt', 'ordner/b.bin', 'leer.txt']);
    expect(textFrom(files, 'a.txt')).toBe('Raum 1.01 Büro');
    expect([...(files['ordner/b.bin'] ?? [])]).toEqual([0, 1, 2, 255]);
    expect(textFrom(files, 'fehlt.txt')).toBeNull();
    expect(zipDirectory(bytes).every((entry) => entry.methode === 0)).toBe(true);
  });

  it('is deterministic without a date', () => {
    expect(writeZip(entries)).toEqual(writeZip(entries));
  });

  it('marks names as UTF-8', () => {
    const bytes = writeZip([{ name: 'Fläche.txt', daten: 'x' }]);
    expect(Object.keys(readZipStored(bytes))).toEqual(['Fläche.txt']);
    expect(new DataView(bytes.buffer).getUint16(6, true) & 0x0800).toBe(0x0800);
  });

  it('refuses duplicate and invalid names', () => {
    expect(() => writeZip([entries[0]!, entries[0]!])).toThrow(ZipError);
    expect(() => writeZip([{ name: '/abs', daten: '' }])).toThrow(ZipError);
  });

  it('deflates when the platform can, and reads deflated entries', async () => {
    expect(canDeflate()).toBe(true);
    expect(canInflate()).toBe(true);
    const long = 'Wandfläche = Umfang × Höhe − Öffnungen\n'.repeat(200);
    const bytes = await writeZipCompressed([
      { name: 'lang.txt', daten: long },
      { name: 'kurz.txt', daten: 'x' },
    ]);
    const info = zipDirectory(bytes);
    expect(info.find((e) => e.name === 'lang.txt')?.methode).toBe(8);
    // Deflating one byte makes it larger, so it is stored.
    expect(info.find((e) => e.name === 'kurz.txt')?.methode).toBe(0);
    const files = await readZip(bytes);
    expect(textFrom(files, 'lang.txt')).toBe(long);
    expect(() => readZipStored(bytes)).toThrow(/komprimiert/);
  });

  it('round-trips raw deflate', async () => {
    const data = new TextEncoder().encode('abc'.repeat(1000));
    expect(await inflateRaw(await deflateRaw(data))).toEqual(data);
  });

  it('detects a damaged entry by its checksum', () => {
    const bytes = writeZip([{ name: 'a.txt', daten: 'Lindenhof' }]);
    const at = 30 + 'a.txt'.length;
    bytes[at] = (bytes[at] ?? 0) ^ 0xff;
    expect(() => readZipStored(bytes)).toThrow(/Prüfsumme/);
  });

  it('refuses something that is not a ZIP', async () => {
    await expect(readZip(new TextEncoder().encode('kein zip'))).rejects.toThrow(ZipError);
  });

  it('reads an xlsx written by another program (deflated)', async () => {
    const bytes = new Uint8Array(readFileSync(join(SAMPLES, 'Raumliste_Lindenhof.xlsx')));
    const files = await readZip(bytes);
    expect(textFrom(files, 'xl/workbook.xml')).toContain('<sheet');
  });
});

describe('xlsx writer', () => {
  const sheet = {
    name: 'Raumliste',
    zeilen: [
      ['Nummer', 'Fläche [m²]', 'Belag', 'Geprüft'],
      ['1.01', 24.5, 'Linoleum', true],
      ['1.02', null, '', false],
      ['01.0010', 3, 'A & B <c>', null],
    ],
    spaltenformate: [undefined, 'zwei-dezimalen' as const],
  };

  it('writes every part a reader needs', () => {
    const names = xlsxFiles([sheet]).map((entry) => entry.name);
    expect(names).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
      'xl/sharedStrings.xml',
    ]);
  });

  it('leaves empty cells out, never writes 0', () => {
    const files = readZipStored(writeXlsx([sheet]));
    const sheetXml = textFrom(files, 'xl/worksheets/sheet1.xml') ?? '';
    expect(sheetXml).not.toContain('r="B3"');
    expect(sheetXml).not.toContain('r="C3"');
    expect(sheetXml).not.toContain('r="D4"');
    expect(sheetXml).toContain('<c r="B2" s="2"><v>24.5</v></c>');
    expect(sheetXml).toContain('<c r="D2" t="b"><v>1</v></c>');
    expect(sheetXml).toContain('state="frozen"');
    expect(sheetXml).toContain('<c r="A1" t="s" s="1">');
    expect(sheetXml).toContain('<cols>');
  });

  it('keeps text with leading zeros as text and escapes XML', () => {
    const files = readZipStored(writeXlsx([sheet]));
    const strings = textFrom(files, 'xl/sharedStrings.xml') ?? '';
    expect(strings).toContain('>01.0010<');
    expect(strings).toContain('A &amp; B &lt;c&gt;');
  });

  it('freezes down to a header below a marker row', () => {
    const files = readZipStored(
      writeXlsx([
        {
          name: 'A',
          zeilen: [['# Kennzeile'], ['Kopf', 'Preis'], ['x', 2]],
          kopfzeile: 2,
          spaltenformate: [undefined, 'zwei-dezimalen'],
        },
      ]),
    );
    const sheet = textFrom(files, 'xl/worksheets/sheet1.xml') ?? '';
    expect(sheet).toContain('<pane ySplit="2" topLeftCell="A3"');
    expect(sheet).toContain('<c r="A2" t="s" s="1">');
    expect(sheet).not.toContain('<c r="A1" t="s" s="1">');
    expect(sheet).toContain('<c r="B3" s="2"><v>2</v></c>');
    const none = textFrom(
      readZipStored(writeXlsx([{ name: 'A', zeilen: [['a']], kopfzeile: false }])),
      'xl/worksheets/sheet1.xml',
    );
    expect(none).not.toContain('frozen');
  });

  it('writes inline strings on request', () => {
    const files = readZipStored(writeXlsx([sheet], { texte: 'inline' }));
    expect(files['xl/sharedStrings.xml']).toBeUndefined();
    expect(textFrom(files, 'xl/worksheets/sheet1.xml')).toContain('t="inlineStr"');
    expect(textFrom(files, '[Content_Types].xml')).not.toContain('sharedStrings');
  });

  it('writes several sheets with unique, valid names', () => {
    const files = readZipStored(
      writeXlsx([
        { name: 'Räume/EG', zeilen: [['a']] },
        { name: 'räume eg', zeilen: [['b']] },
        { name: 'R'.repeat(40), zeilen: [['c']] },
      ]),
    );
    const workbook = textFrom(files, 'xl/workbook.xml') ?? '';
    expect(workbook).toContain('name="Räume EG"');
    expect(workbook).toContain('name="räume eg (2)"');
    expect(workbook).toContain(`name="${'R'.repeat(31)}"`);
    expect(files['xl/worksheets/sheet3.xml']).toBeDefined();
  });

  it('compresses when asked', async () => {
    const big = { name: 'A', zeilen: Array.from({ length: 300 }, (_, i) => [`Raum ${i}`, i]) };
    const stored = writeXlsx([big]);
    const packed = await writeXlsxCompressed([big]);
    expect(packed.length).toBeLessThan(stored.length);
    expect(Object.keys(await readZip(packed))).toContain('xl/worksheets/sheet1.xml');
  });

  it('refuses what Excel cannot hold instead of cutting it', () => {
    expect(() => writeXlsx([{ name: 'A', zeilen: [[Number.NaN]] }])).toThrow(XlsxWriteError);
    expect(() => writeXlsx([{ name: 'A', zeilen: [['x'.repeat(40000)]] }])).toThrow(/32767/);
    expect(() => writeXlsx([])).toThrow(XlsxWriteError);
  });

  it('helpers', () => {
    expect(columnLetter(0)).toBe('A');
    expect(columnLetter(25)).toBe('Z');
    expect(columnLetter(26)).toBe('AA');
    expect(columnLetter(701)).toBe('ZZ');
    expect(columnLetter(702)).toBe('AAA');
    expect(ooxmlText('a\u0001b')).toBe('a_x0001_b');
    expect(ooxmlText('_x0041_')).toBe('_x005F_x0041_');
    expect(sheetName('')).toBe('Tabelle');
  });
});

describe('csv writer', () => {
  it('writes German CSV by default', () => {
    const out = writeCsv([
      ['Nummer', 'Fläche', 'Text'],
      ['1.01', 24.5, 'Wand; gestrichen'],
      ['1.02', null, 'sagt "ja"'],
      ['1.03', 1e21, ' Leerzeichen'],
    ]);
    expect(out.startsWith('﻿')).toBe(true);
    expect(out).toBe(
      '﻿Nummer;Fläche;Text\r\n' +
        '1.01;24,5;"Wand; gestrichen"\r\n' +
        '1.02;;"sagt ""ja"""\r\n' +
        '1.03;1000000000000000000000;" Leerzeichen"\r\n',
    );
  });

  it('writes English CSV on request', () => {
    const out = writeCsv(
      [
        ['a', 1.5, true],
        ['b,c', 2, false],
      ],
      {
        trennzeichen: ',',
        dezimalkomma: false,
        bom: false,
        zeilenende: '\n',
        wahrheitswerte: ['TRUE', 'FALSE'],
      },
    );
    expect(out).toBe('a,1.5,TRUE\n"b,c",2,FALSE\n');
  });

  it('quotes a decimal comma under a comma separator', () => {
    expect(writeCsv([[1.5, 2]], { trennzeichen: ',', bom: false })).toBe('"1,5",2\r\n');
  });

  it('encodes UTF-8 with BOM bytes', () => {
    const bytes = csvBytes([['ä']]);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(text(bytes.slice(3))).toBe('ä\r\n');
  });

  it('formats numbers without exponent', () => {
    expect(numberAsText(0.0000001, true)).toBe('0,0000001');
    expect(numberAsText(-3, true)).toBe('-3');
    expect(() => numberAsText(Number.POSITIVE_INFINITY, true)).toThrow();
  });
});
