/**
 * A minimal Word document writer (OOXML, ECMA-376 — a freely downloadable
 * standard) and the LV as a Word document and as plain text.
 *
 * Kept deliberately small: headings, paragraphs, one kind of table. Four parts
 * in the package — content types, package relationships, the document and its
 * styles — the least a WordprocessingML package needs to open with headings.
 * The Word LV goes out to be read, not to come back: it carries no marker, but
 * it says in its first paragraph that it is not GAEB.
 */

import { writeZip } from '@lv-studio/datei';
import { eur, fmt, POSITION_KIND_WORD } from '@lv-studio/lv-model';
import {
  NO_GAEB_HINT,
  type LvData,
  type LvExportOptions,
  type LvRow,
  lvRows,
  quantityCell,
} from './lv-table.js';

export type DocxBlock =
  | { art: 'ueberschrift'; ebene: 1 | 2; text: string }
  | { art: 'absatz'; text: string; fett?: boolean }
  | { art: 'tabelle'; kopf: string[]; zeilen: string[][] };

/** Control characters other than tab/LF/CR, and U+FFFE/U+FFFF, are not allowed in XML 1.0. */
function forbidden(code: number): boolean {
  return (
    (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) ||
    code === 0xfffe ||
    code === 0xffff
  );
}

/** XML-escape; characters XML 1.0 forbids are replaced by a space (WordprocessingML has no escape for them). */
export function wordText(value: string): string {
  return value
    .replace(/[\s\S]/gu, (c) => (forbidden(c.codePointAt(0) ?? 0) ? ' ' : c))
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';

/** A run per line, joined by `<w:br/>`: a line break inside a paragraph stays one. */
function runs(text: string, bold = false): string {
  const rPr = bold ? '<w:rPr><w:b/></w:rPr>' : '';
  return text
    .split(/\r?\n/)
    .map(
      (line, i) =>
        `${i > 0 ? `<w:r>${rPr}<w:br/></w:r>` : ''}<w:r>${rPr}<w:t xml:space="preserve">${wordText(line)}</w:t></w:r>`,
    )
    .join('');
}

function paragraph(text: string, style?: string, bold = false): string {
  const pPr = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : '';
  return `<w:p>${pPr}${runs(text, bold)}</w:p>`;
}

function table(header: readonly string[], lines: readonly (readonly string[])[]): string {
  const margin = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']
    .map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`)
    .join('');
  const cell = (t: string, bold: boolean) => `<w:tc>${paragraph(t, undefined, bold)}</w:tc>`;
  const rowEntry = (r: readonly string[], bold: boolean) =>
    `<w:tr>${header.map((_, i) => cell(r[i] ?? '', bold)).join('')}</w:tr>`;
  return [
    '<w:tbl>',
    `<w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${margin}</w:tblBorders></w:tblPr>`,
    `<w:tblGrid>${header.map(() => '<w:gridCol/>').join('')}</w:tblGrid>`,
    rowEntry(header, true),
    ...lines.map((r) => rowEntry(r, false)),
    '</w:tbl>',
  ].join('');
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W}"><w:docDefaults><w:rPrDefault><w:rPr><w:sz w:val="20"/><w:lang w:val="de-DE"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Standard"><w:name w:val="Normal"/><w:pPr><w:spacing w:after="80"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Standard"/><w:next w:val="Standard"/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Standard"/><w:next w:val="Standard"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style></w:styles>`;

const CONTENT_TYPES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;

const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;

const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

export function docxDocumentXml(blocks: readonly DocxBlock[]): string {
  const body = blocks
    .map((b) => {
      if (b.art === 'ueberschrift') return paragraph(b.text, `Heading${b.ebene}`);
      if (b.art === 'absatz') return paragraph(b.text, undefined, b.fett);
      // A table must be followed by a paragraph before the section end.
      return table(b.kopf, b.zeilen);
    })
    .join('');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}"><w:body>${body}<w:p/><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`;
}

/** The package as bytes (stored, deterministic). */
export function writeDocx(blocks: readonly DocxBlock[]): Uint8Array {
  return writeZip([
    { name: '[Content_Types].xml', daten: CONTENT_TYPES },
    { name: '_rels/.rels', daten: RELS },
    { name: 'word/document.xml', daten: docxDocumentXml(blocks) },
    { name: 'word/_rels/document.xml.rels', daten: DOC_RELS },
    { name: 'word/styles.xml', daten: STYLES },
  ]);
}

function quantityText(z: Pick<LvRow, 'menge' | 'mitMengeUndPreis'>): string {
  return quantityCell(z, fmt);
}

function totalPriceText(z: LvRow): string {
  if (z.gpVermerk === 'ohne GP') return 'ohne GP';
  return `${eur(z.gp)}${z.gpVermerk ? ` (${z.gpVermerk})` : ''}`;
}

function kindAndReference(z: LvRow): string {
  return [z.positionsart, z.verweis].filter(Boolean).join(' · ');
}

/** The LV as Word blocks: one heading per title, then a table (with long texts as paragraphs when asked). */
export function lvAsDocxBlocks(lv: LvData, options: LvExportOptions = {}): DocxBlock[] {
  const longTexts = options.langtexte !== false;
  const prices = options.preise ?? 'ohne';
  const blocks: DocxBlock[] = [
    { art: 'ueberschrift', ebene: 1, text: `Leistungsverzeichnis ${lv.name}`.trim() },
    { art: 'absatz', text: NO_GAEB_HINT },
  ];
  const header = ['OZ', 'Kurztext', 'Menge', 'Einheit', ...(prices === 'mit' ? ['EP', 'GP'] : [])];
  const lines = lvRows(lv);
  for (let i = 0; i < lines.length; i += 1) {
    const t = lines[i];
    if (t?.art !== 'titel') continue;
    blocks.push({ art: 'ueberschrift', ebene: 2, text: `${t.oz} ${t.kurztext}` });
    const pos = [];
    for (let j = i + 1; j < lines.length; j += 1) {
      const z = lines[j];
      if (z?.art !== 'position') break;
      pos.push(z);
    }
    if (pos.length === 0) {
      blocks.push({ art: 'absatz', text: 'Keine Positionen.' });
      continue;
    }
    if (longTexts) {
      for (const p of pos) {
        // A Dokument (Vortext) is a text block: no OZ, no quantity line (0047).
        const headerRow = p.dokument
          ? p.kurztext
          : [p.oz, p.kurztext, kindAndReference(p) ? `(${kindAndReference(p)})` : '']
              .filter(Boolean)
              .join('  ');
        blocks.push({ art: 'absatz', text: headerRow, fett: true });
        if (p.langtext.trim() !== '') blocks.push({ art: 'absatz', text: p.langtext });
        if (!p.mitMengeUndPreis) {
          if (p.positionsart === POSITION_KIND_WORD.ausfuehrungsbeschreibung)
            blocks.push({ art: 'absatz', text: 'Menge —' });
          continue;
        }
        const price =
          prices === 'mit'
            ? `   EP ${eur(p.ep)}   GP ${totalPriceText(p)}`
            : '   EP ________   GP ________';
        blocks.push({ art: 'absatz', text: `Menge ${quantityText(p)} ${p.einheit}${price}` });
      }
    } else {
      blocks.push({
        art: 'tabelle',
        kopf: header,
        zeilen: pos.map((p) => [
          p.dokument ? '' : p.oz,
          kindAndReference(p) ? `${p.kurztext} (${kindAndReference(p)})` : p.kurztext,
          quantityText(p),
          p.einheit,
          ...(prices === 'mit' ? (p.mitMengeUndPreis ? [eur(p.ep), totalPriceText(p)] : ['', '']) : []),
        ]),
      });
    }
  }
  return blocks;
}

export function docxLv(lv: LvData, options: LvExportOptions = {}): Uint8Array {
  return writeDocx(lvAsDocxBlocks(lv, options));
}

/** Plain text (UTF-8, CRLF) for pasting anywhere. */
export function textLv(lv: LvData, options: LvExportOptions = {}): string {
  const longTexts = options.langtexte !== false;
  const prices = options.preise ?? 'ohne';
  const out: string[] = [`Leistungsverzeichnis ${lv.name}`.trim(), NO_GAEB_HINT, ''];
  for (const z of lvRows(lv)) {
    if (z.art === 'titel') {
      out.push('', `${z.oz}  ${z.kurztext}`.toUpperCase(), '');
      continue;
    }
    const kindWord = kindAndReference(z);
    out.push(`${z.dokument ? '' : `${z.oz}  `}${z.kurztext}${kindWord ? `  (${kindWord})` : ''}`);
    if (longTexts && z.langtext.trim() !== '')
      out.push(...z.langtext.split(/\r?\n/).map((l) => `    ${l}`));
    if (!z.mitMengeUndPreis) {
      out.push('');
      continue;
    }
    const price = prices === 'mit' ? `  EP ${eur(z.ep)}  GP ${totalPriceText(z)}` : '';
    out.push(`    Menge ${quantityText(z)} ${z.einheit}${price}`, '');
  }
  return out.join('\r\n');
}
