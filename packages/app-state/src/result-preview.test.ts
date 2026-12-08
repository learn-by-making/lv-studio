import { writeXlsx } from '@lv-studio/datei';
import { describe, expect, it } from 'vitest';
import { lvPreview, PREVIEW_MAX_ROWS, previewOf, searchPreview, thumbnailOf, thumbnailOfFile } from './result-preview.js';

const enc = new TextEncoder();
const file = (name: string, kind: string, bytes: Uint8Array, data?: Parameters<typeof previewOf>[0]['data']) => ({ name, kind, bytes, ...(data ? { data } : {}) });

const GAEB = `<?xml version="1.0" encoding="UTF-8"?>
<GAEB xmlns="http://www.gaeb.de/GAEB_DA_XML/DA83/3.3"><GAEBInfo><Version>3.3</Version></GAEBInfo><Award><DP>83</DP><BoQ><BoQInfo><Name>Böden</Name><BoQBkdn><Type>BoQLevel</Type><LblBoQ>Titel</LblBoQ><Length>2</Length></BoQBkdn><BoQBkdn><Type>Item</Type><Length>3</Length></BoQBkdn></BoQInfo><BoQBody><BoQCtgy RNoPart="01"><LblTx><p><span>Bodenbelag</span></p></LblTx><BoQBody><Itemlist><Item RNoPart="001"><Qty>12.5</Qty><QU>m2</QU><Description><CompleteText><OutlineText><OutlTxt><TextOutlTxt><p><span>Linoleum</span></p></TextOutlTxt></OutlTxt></OutlineText></CompleteText></Description></Item></Itemlist></BoQBody></BoQCtgy></BoQBody></BoQ></Award></GAEB>`;

describe('previewOf', () => {
  it('a table from the run data, at most 500 rows and the rest counted', async () => {
    const rows = Array.from({ length: 620 }, (_, i) => [String(i + 1), `Raum ${i + 1}`]);
    const p = await previewOf(file('r.xlsx', 'xlsx', new Uint8Array([1]), { kind: 'table', header: ['Nr', 'Name'], rows }));
    expect(p).toMatchObject({ kind: 'table', header: ['Nr', 'Name'], more: 120 });
    expect(p.kind === 'table' && p.rows.length).toBe(PREVIEW_MAX_ROWS);
  });

  it('an xlsx without run data is read back', async () => {
    const bytes = writeXlsx([{ name: 'A', zeilen: [['Nr', 'Name'], [1, 'Büro']] }]);
    const p = await previewOf(file('a.xlsx', 'xlsx', bytes));
    expect(p).toMatchObject({ kind: 'table', header: ['Nr', 'Name'], rows: [['1', 'Büro']], more: 0 });
  });

  it('text, a PDF as bytes, a GAEB file as LV, and a reason for the rest', async () => {
    expect(await previewOf(file('t.txt', 'txt', enc.encode('Zeile 1\nZeile 2')))).toEqual({ kind: 'text', text: 'Zeile 1\nZeile 2', more: 0 });
    const pdf = enc.encode('%PDF-1.4');
    expect(await previewOf(file('a.pdf', 'pdf', pdf))).toEqual({ kind: 'pdf', bytes: pdf });
    // A PDF written from an LV is shown as the PDF.
    expect((await previewOf(file('lv.pdf', 'pdf', pdf, { kind: 'lv', name: 'LV', titles: [], positions: [] }))).kind).toBe('pdf');
    const lv = await previewOf(file('b.x83', 'x83', enc.encode(GAEB)));
    expect(lv.kind).toBe('lv');
    if (lv.kind === 'lv') {
      expect(lv.titles.map((t) => t.name)).toEqual(['Bodenbelag']);
      expect(lv.positions[0]).toMatchObject({ shortText: 'Linoleum', quantity: 12.5, unitPrice: null, total: null });
    }
    const none = await previewOf(file('m.docx', 'docx', new Uint8Array([1])));
    expect(none.kind === 'none' && none.reason).toContain('.docx');
  });

  it('thumbnails: a few rows, lines or positions; PDFs drawn later', () => {
    expect(thumbnailOf({ kind: 'table', header: ['a', 'b'], rows: [['1', '2'], ['3', '4'], ['5', '6'], ['7', '8']], more: 0 })).toEqual({ kind: 'table', rows: [['a', 'b'], ['1', '2'], ['3', '4'], ['5', '6']] });
    expect(thumbnailOfFile({ kind: 'pdf' })).toEqual({ kind: 'pdf' });
    expect(thumbnailOfFile({ kind: 'pdf', data: { kind: 'lv', name: 'LV', titles: [], positions: [] } })).toEqual({ kind: 'pdf' });
    expect(thumbnailOfFile({ kind: 'ifc' })).toEqual({ kind: 'none' });
    expect(thumbnailOf(lvPreview('LV', [], []))).toEqual({ kind: 'lv', lines: [], count: 0 });
  });
});

describe('searchPreview', () => {
  it('keeps the rows and the lines that hold the query, case ignored, counts them and says where they stood', () => {
    const table = { kind: 'table' as const, header: ['Nr', 'Raum'], rows: [['1', 'Büro'], ['2', 'Flur'], ['3', 'BÜRO 2']], more: 4 };
    expect(searchPreview(table, 'büro')).toEqual({ preview: { ...table, rows: [['1', 'Büro'], ['3', 'BÜRO 2']] }, hits: 2, at: [0, 2] });
    // An umlaut is taken as typed.
    expect(searchPreview(table, 'buero')?.hits).toBe(0);
    const text = { kind: 'text' as const, text: 'Zeile eins\nzweite Zeile\nnichts', more: 0 };
    expect(searchPreview(text, 'ZEILE')).toEqual({ preview: { ...text, text: 'Zeile eins\nzweite Zeile' }, hits: 2, at: [0, 1] });
  });

  it('an empty query and a kind without such a search leave the preview as it is', () => {
    expect(searchPreview({ kind: 'text', text: 'a', more: 0 }, '  ')).toBeNull();
    expect(searchPreview({ kind: 'pdf', bytes: new Uint8Array([1]) }, 'a')).toBeNull();
    expect(searchPreview({ kind: 'lv', name: 'LV', titles: [], positions: [], more: 0 }, 'a')).toBeNull();
  });
});
