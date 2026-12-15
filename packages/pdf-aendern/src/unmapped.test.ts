import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { unreadableChars } from './redact.js';
import { unmappedChars } from './unmapped.js';

/*
 * Codes a composite font does not map (fifth review, A6b): a ToUnicode map that lacks the ligature „fi“. No font program
 * is needed to read the codes; what pdf.js would read for the lacking code is the code itself as a character.
 */

const hex = (codes: number[]) => `<${codes.map((c) => c.toString(16).padStart(4, '0')).join('')}>`;
/** Codes 0x0101… for the letters of `s`, the code 0x0295 for the ligature „ﬁ“ (as a font's glyph ids). */
const codesOf = (s: string) => [...s].map((ch) => (ch === 'ﬁ' ? 0x0295 : 0x0100 + (ch.codePointAt(0) as number)));

async function doc(lines: string[], mapLigature = false): Promise<PDFDocument> {
  const d = await PDFDocument.create({ updateMetadata: false });
  const c = d.context;
  const letters = [...new Set(lines.join(''))].filter((ch) => ch !== 'ﬁ');
  const map = [...letters.map((ch) => `<${(0x0100 + (ch.codePointAt(0) as number)).toString(16).padStart(4, '0')}> <${(ch.codePointAt(0) as number).toString(16).padStart(4, '0')}>`), ...(mapLigature ? ['<0295> <00660069>'] : [])];
  const cmap = `/CIDInit /ProcSet findresource begin 12 dict begin begincmap 1 begincodespacerange <0000> <FFFF> endcodespacerange ${map.length} beginbfchar ${map.join(' ')} endbfchar endcmap end end`;
  const font = c.register(c.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: PDFName.of('Test'), Encoding: PDFName.of('Identity-H'), DescendantFonts: [], ToUnicode: c.register(c.flateStream(cmap)) }));
  const page = d.addPage([595, 842]);
  page.node.set(PDFName.of('Resources'), c.obj({ Font: { F1: font } }));
  page.node.set(PDFName.of('Contents'), c.register(c.flateStream(lines.map((l, i) => `BT /F1 11 Tf 72 ${700 - 20 * i} Td ${hex(codesOf(l))} Tj ET`).join('\n'))));
  return d;
}

describe('codes a composite font does not map', () => {
  it('the ligature between two letters is named as pdf.js reads it (the code as a character); mapped, nothing', async () => {
    expect(unmappedChars(await doc(['Max Hoﬁnger', 'Rechnung an Max Hofinger']), 0)).toBe('ʕ');
    expect(unmappedChars(await doc(['Max Hoﬁnger'], true), 0)).toBe('');
  });
  it('at a word’s edge it is no sign', async () => {
    expect(unmappedChars(await doc(['ﬁnger', 'Hoﬁ']), 0)).toBe('');
  });
  it('per page, for the search: only pages with any', async () => {
    const d = await doc(['Max Hoﬁnger']);
    expect(await unreadableChars(await d.save())).toEqual([{ page: 1, chars: 'ʕ' }]);
  });
});
