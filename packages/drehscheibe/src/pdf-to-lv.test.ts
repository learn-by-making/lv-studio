import { describe, expect, it } from 'vitest';
import { PDF_LV_STEPS, pdfLvRefusal, pdfToLv } from './pdf-to-lv.js';
import { letterPdf, printedLvPdf, scannedPdf } from './test-data/printed-lv.js';

/** The printed LV of `test-data/printed-lv.ts` (invented) → titles and positions. */
async function read() {
  const r = await pdfToLv(printedLvPdf(), 'LV_Kita_Lerchenbuehl_gedruckt.pdf');
  if (!r.ok) throw new Error(r.fehler);
  return r;
}

describe('pdfToLv: a printed LV → LV (LV aus PDF lesen)', () => {
  it('reads the titles and every position with its figures as printed; an OZ without a lot keeps none (KA4.2)', async () => {
    const { ergebnis: lv } = await read();
    expect(lv.name).toBe('LV_Kita_Lerchenbuehl_gedruckt');
    expect(lv.titel).toEqual([
      { key: '01', name: 'Estricharbeiten' },
      { key: '02', name: 'Bodenbeschichtung' },
    ]);
    expect(lv.positionen.map((p) => [p.oz, p.title, p.source.shortText, p.unit, p.unitPrice])).toEqual([
      ['01.0010', '01', 'Baustelle einrichten', 'psch', 850],
      ['01.0020', '01', 'Trennlage PE-Folie', 'm²', 1.8],
      ['01.0030', '01', 'Zementestrich CT-C25-F4, d = 50 mm', 'm²', 24.6],
      ['01.0040', '01', 'Randdämmstreifen', 'm', 1.2],
      ['02.0010', '02', 'Grundierung Epoxidharz', 'm²', 6.5],
      ['02.0020', '02', 'Beschichtung Technikraum', 'm²', 31.8],
      ['02.0030', '02', 'Ausgleichsspachtel bis 5 mm', '', null],
    ]);
    expect(lv.positionen[2]?.source.quantity).toBe(412.5);
    expect(lv.positionen[1]?.source.longText).toBe('Trennlage aus PE-Folie, d = 0,2 mm, Stöße 10 cm überlappt, an den Wänden hochgezogen.');
  });

  it('keeps a position without quantity as missing, never as 0', async () => {
    const { ergebnis: lv } = await read();
    const p = lv.positionen.find((x) => x.oz === '02.0030');
    expect(p?.quantityMissing).toBe(true);
    expect(lv.positionen.filter((x) => x.quantityMissing === true)).toHaveLength(1);
  });

  it('reports the line that became nothing with its number, the page head and foot, the bold Kurztext and the GP that differs', async () => {
    const { bericht } = await read();
    const unread = bericht.filter((m) => m.art === 'verworfen');
    expect(unread).toHaveLength(1);
    expect(unread[0]).toMatchObject({ zeile: 4, schritt: PDF_LV_STEPS.read });
    expect(unread[0]?.text).toContain('Hinweis: Mengen nach Plan, Stand Index B');
    const texts = bericht.map((m) => m.text);
    expect(texts).toContain('Kopf-/Fußzeile auf 2 Seiten entfernt: „Atelier Wendrich Architekten Seite 1 von 2“.');
    expect(texts).toContain('Kurztext = fette Zeilen unter der OZ (Schriftschnitt aus der PDF gelesen).');
    const gp = bericht.find((m) => m.oz === '01.0040' && m.text.includes('weicht von Menge × EP'));
    expect(gp).toMatchObject({ art: 'unklar', zeile: 15 });
    // Reported, never fixed: the LV computes GP from Menge × EP and says so.
    expect(bericht.some((m) => m.schritt === PDF_LV_STEPS.lv && m.text.startsWith('GP wird nicht übernommen'))).toBe(true);
  });
});

describe('pdfToLv: nothing fits', () => {
  it('a scan gives no LV, said in one German sentence', async () => {
    const r = await pdfToLv(scannedPdf(), 'Scan.pdf');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toBe('„Scan.pdf“ enthält keinen lesbaren Text (ein Scan wird nicht gelesen), daraus entsteht kein LV.');
  });

  it('a PDF without an OZ column gives no LV, said in one German sentence', async () => {
    const r = await pdfToLv(letterPdf(), 'Anschreiben.pdf');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toBe('In „Anschreiben.pdf“ steht keine OZ-Spalte, daraus entsteht kein LV.');
  });

  it('any other reason of the reader is kept, in one sentence', () => {
    expect(pdfLvRefusal('a.pdf', 'Keine Zeile ergibt eine Position.')).toBe('Aus „a.pdf“ entsteht kein LV: Keine Zeile ergibt eine Position.');
  });
});
