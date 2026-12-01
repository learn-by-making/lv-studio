import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { importGaeb } from '@lv-studio/gaeb';
import { excelToTable } from '@lv-studio/wandler';
import { describe, expect, it } from 'vitest';
import {
  asOpenItems,
  readAnswers,
  incorporateTargets,
  hintTable,
  commentsFromCsv,
  type ReadComment,
  readAnnotations,
  OZ_FROM_PAGE_TEXT,
} from './index.js';

const FOLDER = join(import.meta.dirname, '..', '..', '..', 'beispiele', 'feuerwache-nordtor');
const bytes = (name: string) => new Uint8Array(readFileSync(join(FOLDER, name)));
const lv = importGaeb(
  readFileSync(join(FOLDER, '01_LV_Trockenbau_Nordtor.X83'), 'utf8'),
  'lv.X83',
).positions;

async function fromPdf(): Promise<ReadComment[]> {
  const r = await readAnnotations(bytes('05_Lese-LV_Trockenbau_Nordtor_mit_Kommentaren.pdf'));
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis.kommentare;
}

function fromCsv(): ReadComment[] {
  const r = commentsFromCsv(bytes('06_Kommentare_Lese-LV_Nordtor.csv'), 'Kommentare');
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis.kommentare;
}

describe('Feuerwache Nordtor — annotated PDF (05)', () => {
  it('reads the 8 text annotations on 3 pages', async () => {
    const k = await fromPdf();
    expect(k).toHaveLength(8);
    expect(k.map((x) => x.seite)).toEqual([1, 2, 2, 2, 2, 2, 3, 3]);
    expect(k.every((x) => x.art === 'Text')).toBe(true);
  });

  it('decodes PDFDocEncoding (umlauts, ß, en dash, quotes) and the author', async () => {
    const k = await fromPdf();
    const f90 = k.find((x) => x.text.startsWith('Wand Atemschutzwerkstatt'))!;
    expect(f90.text).toBe(
      'Wand Atemschutzwerkstatt/Flur: lt. Brandschutzkonzept F90 – Menge prüfen, eher 96 m².',
    );
    expect(f90.verfasser).toBe('M. Thalberg (Brandschutz)');
    expect(f90.datum).toBe('2026-10-16T10:00:00');
    expect(f90.rect).toEqual([548, 515, 566, 533]);
    expect(k.find((x) => x.text.startsWith('Fahrzeughalle'))!.text).toContain(
      'Reicht "feuchtebeständig"?',
    );
  });

  it('assigns 7 OZ from the page text (to check), the cover comment none', async () => {
    const k = await fromPdf();
    expect(k.map((x) => x.oz)).toEqual([
      null,
      '01.0010',
      '01.0020',
      '01.0040',
      '02.0010',
      '02.0030',
      '03.0010',
      '04.0020',
    ]);
    expect(
      k
        .filter((x) => x.ozHerkunft === 'seitentext')
        .every((x) => x.ozHinweis === OZ_FROM_PAGE_TEXT),
    ).toBe(true);
    expect(k[0]!.ozHinweis).toMatch(/keine OZ/);
  });

  it('PDF and CSV give the same comments', async () => {
    const pdf = await fromPdf();
    const csv = fromCsv();
    const keyText = (x: ReadComment) =>
      `${x.oz ?? ''}|${x.seite}|${x.text}|${x.verfasser}|${x.datum?.slice(0, 10)}`;
    expect(pdf.map(keyText).sort()).toEqual(csv.map(keyText).sort());
  });

  it('the plain Lese-LV (04) has no annotations and says so', async () => {
    const r = await readAnnotations(bytes('04_Lese-LV_Trockenbau_Nordtor.pdf'));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.ergebnis.kommentare).toHaveLength(0);
      expect(r.ergebnis.bericht.at(-1)!.text).toMatch(/^0 Kommentar/);
    }
  });
});

describe('Feuerwache Nordtor — annotation list (06)', () => {
  it('reads 8 comments, 7 with OZ, one cover comment without', () => {
    const k = fromCsv();
    expect(k).toHaveLength(8);
    expect(k.filter((x) => x.oz !== null)).toHaveLength(7);
    expect(k[7]).toMatchObject({
      oz: null,
      seite: 1,
      text: 'Deckblatt: Vergabenummer fehlt noch.',
    });
    expect(k[0]!.datum).toBe('2026-10-15');
  });
});

describe('Feuerwache Nordtor — Hinweistabelle and answers (07)', () => {
  it('numbers PDF comments like the office list: by OZ, cover last', async () => {
    const { zeilen: lines } = hintTable(await fromPdf(), {
      positionen: lv,
      spur: 'trockenbau/lese-lv',
    });
    expect(lines.map((z) => z.oz)).toEqual([
      '1.01.0010',
      '1.01.0020',
      '1.01.0040',
      '1.02.0010',
      '1.02.0030',
      '1.03.0010',
      '1.04.0020',
      null,
    ]);
    expect(lines.map((z) => z.nr)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(lines[0]!.positionKey).toBe('import:1.01.0010');
  });

  it('reads the 7 answers back, Nr. 6 stays open', async () => {
    const { zeilen: lines } = hintTable(fromCsv(), { positionen: lv });
    const t = await excelToTable(bytes('07_Offene-Punkte_Antworten_Nordtor.xlsx'));
    if (!t.ok) throw new Error(t.fehler);
    const r = readAnswers(lines, t.ergebnis);
    expect(r.uebernommen).toEqual([1, 2, 3, 4, 5, 7, 8]);
    expect(r.zeilen.find((z) => z.nr === 6)).toMatchObject({ status: 'offen', antwort: '' });
    expect(r.zeilen.find((z) => z.nr === 8)!.antwort).toBe(
      'Vergabenummer wird von der Vergabestelle nachgereicht.',
    );
    expect(r.bericht.some((m) => m.text.includes('„beantwortet“ als „erledigt“'))).toBe(true);
    expect(r.bericht.filter((m) => m.art === 'verworfen')).toHaveLength(0);

    const items = asOpenItems(r.zeilen, { spur: 'offene-punkte' });
    expect(items.filter((p) => !p.erledigt)).toHaveLength(1);
    expect(items[0]).toMatchObject({
      art: 'kommentar',
      nr: 1,
      oz: '1.01.0010',
      von: 'R. Albrecht (Bauherr)',
    });
    expect(incorporateTargets(r.zeilen)).toEqual([
      expect.objectContaining({ nr: 6, positionKey: 'import:1.03.0010', grund: '' }),
    ]);
  });
});
