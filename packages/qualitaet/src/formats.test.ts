import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { textFrom, readZipStored } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import {
  docxLv,
  docxText,
  excelLv,
  textAsDocxBlocks,
  textFile,
  detectFormat,
  LV_EXPORT_COLUMNS,
  type LvData,
  detectLvExport,
  lvExportMarker,
  textLv,
  wordText,
} from './index.js';
import { EXAMPLES, demoLv, NORDTOR, pos } from './test-helpers.js';

const G90 = ['00', '01', '02']
  .map((s, i) => `${s}${'X'.repeat(72)}${String(i + 1).padStart(6, '0')}`)
  .join('\r\n');

describe('Formate erkennen', () => {
  it('GAEB DA XML (Nordtor X83) ist lesbar', () => {
    const e = detectFormat(
      '01_LV_Trockenbau_Nordtor.X83',
      readFileSync(join(EXAMPLES, NORDTOR)),
    );
    expect(e).toMatchObject({ format: 'gaeb-xml', phase: '83', lesbar: true });
  });

  it('GAEB 90 wird erkannt und nicht gelesen — mit der vereinbarten Meldung', () => {
    const e = detectFormat('lv.D83', G90);
    expect(e.meldung).toBe(
      'Format erkannt: GAEB 90 (D83) — Lesen nicht unterstützt, Spezifikation nicht frei verfügbar',
    );
    expect(e.lesbar).toBe(false);
    expect(e.belege.find((b) => b.label === 'Inhalt')?.value).toContain('Sekundärquelle');
  });

  it('GAEB 2000 an „#begin[" und an der Endung', () => {
    const e = detectFormat('lv.p83', '#begin[GAEB]\r\n#begin[GAEBInfo]');
    expect(e).toMatchObject({ format: 'gaeb-2000', phase: '83', lesbar: false });
    expect(e.meldung).toContain('GAEB 2000 (P83)');
  });

  it('der Inhalt gilt vor der Endung, und der Widerspruch wird genannt', () => {
    const e = detectFormat('umbenannt.D83', readFileSync(join(EXAMPLES, NORDTOR), 'utf8'));
    expect(e.format).toBe('gaeb-xml');
    expect(e.belege.find((b) => b.label === 'Widerspruch')?.value).toContain('der Inhalt gilt');
  });

  it('nur die Endung genügt für eine Meldung; ÖNORM wird nicht erkannt', () => {
    expect(detectFormat('alt.D81', 'irgendwas').format).toBe('gaeb-90');
    const o = detectFormat('lv.xml', '<?xml version="1.0"?><onlv/>');
    expect(o.format).toBe('unbekannt');
    expect(o.meldung).toContain('ÖNORM-Dateien nicht');
  });
});

function lvWithGaps(): LvData {
  return {
    name: 'Muster & Co',
    titles: [{ key: '01', name: 'Trockenbau' }],
    positions: [
      pos('01.0010', 'Wand <100 mm>', 'Ständerwand\nzweite Zeile', { unitPrice: 42.5 }),
      pos('01.0020', 'Bedarf Stundenlohn', '', { kind: 'bedarf', unit: 'h', quantityMissing: true }),
    ],
  };
}

describe('Excel-LV', () => {
  it('unbepreist: Markerzeile, Kopfzeile mit Schlüsseln, „fehlt" statt 0', () => {
    const r = excelLv(lvWithGaps());
    expect(r.mitMarker).toBe(true);
    const lines = r.blatt.zeilen;
    expect(lines[0]?.[0]).toBe(lvExportMarker('Muster & Co'));
    expect(detectLvExport(lines)).toMatchObject({
      version: 'lv-export/1',
      art: 'lv-preise',
      name: 'Muster & Co',
    });
    const header = lines.findIndex((z) => z[0] === 'OZ');
    expect(lines[header]).toEqual([...LV_EXPORT_COLUMNS]);
    expect(r.blatt.kopfzeile).toBe(header + 1);
    const contingency = lines.find((z) => z[0] === '01.0020');
    expect(contingency?.[3]).toBe('fehlt');
    expect(contingency?.[5]).toBeNull();
    // Bedarf mit GP is out of the total by default and says so.
    expect(contingency?.[7]).toBe('Bedarfsposition · GP nicht in der Summe');
    expect(r.hinweise[0]).toContain('als „fehlt" geschrieben');
  });

  it('bepreist ohne Langtext: kein Marker, EP und GP, Lücke gemeldet', () => {
    const r = excelLv(lvWithGaps(), { preise: 'mit', langtexte: false });
    expect(r.mitMarker).toBe(false);
    expect(detectLvExport(r.blatt.zeilen)).toBeNull();
    const header = r.blatt.zeilen.find((z) => z[0] === 'OZ');
    expect(header).not.toContain('Langtext');
    const wall = r.blatt.zeilen.find((z) => z[0] === '01.0010');
    expect(wall?.slice(4, 6)).toEqual([42.5, 425]);
    expect(r.hinweise.some((h) => h.includes('ohne Einheitspreis'))).toBe(true);
  });

  it('schreibt eine gültige XLSX-Datei mit dem Marker im Text', () => {
    const files = readZipStored(excelLv(demoLvData()).bytes);
    expect(Object.keys(files)).toContain('xl/worksheets/sheet1.xml');
    const everything = Object.values(files)
      .map((d) => new TextDecoder().decode(d))
      .join('');
    expect(everything).toContain('lv-export/1');
    expect(everything).toContain('Metallständerwand 100 mm');
  });
});

function demoLvData(): LvData {
  const lv = demoLv(NORDTOR);
  return { name: lv.projectName, titles: lv.titles, positions: lv.positions };
}

/** Every opened tag is closed in order: enough to know the XML is well-formed in shape. */
function wellFormed(xml: string): boolean {
  const stack: string[] = [];
  for (const m of xml.replace(/<\?[^>]*\?>/g, '').matchAll(/<(\/?)([\w:]+)[^>]*?(\/?)>/g)) {
    if (m[3] === '/') continue;
    if (m[1] === '/') {
      if (stack.pop() !== m[2]) return false;
    } else stack.push(m[2] as string);
  }
  return stack.length === 0;
}

describe('Word-LV (OOXML)', () => {
  it('Paket mit Inhaltstypen, Beziehungen, Dokument und Formatvorlagen', () => {
    const files = readZipStored(docxLv(demoLvData()));
    expect(Object.keys(files).sort()).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'word/_rels/document.xml.rels',
      'word/document.xml',
      'word/styles.xml',
    ]);
    for (const name of Object.keys(files))
      expect(wellFormed(textFrom(files, name) ?? '')).toBe(true);
  });

  it('Überschriften, Absätze, Zeilenumbruch, maskierte Zeichen, „fehlt"', () => {
    const doc = textFrom(readZipStored(docxLv(lvWithGaps())), 'word/document.xml') ?? '';
    expect(doc).toContain('<w:pStyle w:val="Heading1"/>');
    expect(doc).toContain('Muster &amp; Co');
    expect(doc).toContain('Wand &lt;100 mm&gt;');
    expect(doc).toContain('<w:br/>');
    expect(doc).toContain('Menge fehlt h');
    expect(doc).toContain('Kein GAEB');
  });

  it('ohne Langtexte eine Tabelle je Titel', () => {
    const doc =
      textFrom(
        readZipStored(docxLv(demoLvData(), { langtexte: false })),
        'word/document.xml',
      ) ?? '';
    expect(doc.match(/<w:tbl>/g)).toHaveLength(4);
    expect(wellFormed(doc)).toBe(true);
  });
});

describe('Text als Word (NF5c)', () => {
  const text = ['Vorbemerkungen', '{{ol}}{{b}}Baustelle{{/b}} & Zufahrt', '{{ol:2}}nur werktags {{Feld:auftraggeber}}', '{{ul}}Punkt'].join('\n');
  const fields = { auftraggeber: { label: 'Auftraggeber', value: '' } };

  it('Absätze, fett als fetter Lauf, Listen eingerückt mit ihrer Nummer in der Tiefe der Gliederung, fehlendes Feld in Worten', () => {
    const blocks = textAsDocxBlocks(text, { fields, outlineDepth: 2 }, 'Vorbemerkungen (fiktiv)');
    expect(blocks.map((b) => (b.art === 'tabelle' ? '' : b.text))).toEqual([
      'Vorbemerkungen (fiktiv)',
      'Vorbemerkungen',
      '1. Baustelle & Zufahrt',
      '1.1. nur werktags [Auftraggeber fehlt]',
      '• Punkt',
    ]);
    const doc = textFrom(readZipStored(docxText(text, { fields, outlineDepth: 2 })), 'word/document.xml') ?? '';
    expect(wellFormed(doc)).toBe(true);
    expect(doc).toContain('<w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve">Baustelle</w:t></w:r>');
    expect(doc).toContain('&amp; Zufahrt');
    expect(doc).toContain('<w:ind w:left="568" w:hanging="284"/>');
    expect(doc).toContain('1.1. ');
  });

  it('dieselben Nummern und Werte als Text (CRLF) und als Markdown', () => {
    const txt = textFile(text, 'txt', { fields, outlineDepth: 2 }, 'Vorbemerkungen (fiktiv)');
    expect(txt.ext).toBe('txt');
    expect(new TextDecoder().decode(txt.bytes)).toBe(
      ['Vorbemerkungen (fiktiv)', '', 'Vorbemerkungen', '1. Baustelle & Zufahrt', '  1.1. nur werktags [Auftraggeber fehlt]', '• Punkt', ''].join('\r\n'),
    );
    const md = new TextDecoder().decode(textFile(text, 'md', { fields }).bytes);
    expect(md).toBe(['Vorbemerkungen', '', '1. **Baustelle** & Zufahrt', '   1. nur werktags \\[Auftraggeber fehlt\\]', '- Punkt', ''].join('\n'));
    expect(textFile(text, 'docx', {}).mime).toContain('wordprocessingml');
  });
});

describe('Text-LV', () => {
  it('sagt „Kein GAEB", schreibt fehlende Mengen als „fehlt" und Preise nur auf Wunsch', () => {
    const t = textLv(lvWithGaps(), { preise: 'mit' });
    expect(t).toContain('Kein GAEB');
    expect(t).toContain('Menge fehlt h');
    expect(t).toContain('EP 42,50 €');
    expect(t).toContain('EP ohne Preis');
    expect(textLv(lvWithGaps())).not.toContain('EP');
  });
});

describe('Word-Text', () => {
  it('ersetzt in XML verbotene Steuerzeichen und maskiert Sonderzeichen', () => {
    expect(wordText('ab	c & "d" <e>')).toBe('a b	c &amp; &quot;d&quot; &lt;e&gt;');
  });
});
