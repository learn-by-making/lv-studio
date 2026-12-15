import { pdfPageLines } from '@lv-studio/leselv';
import type { Position } from '@lv-studio/lv-model';
import { buildLvPdf } from '@lv-studio/pdf';
import { describe, expect, it } from 'vitest';

/**
 * The characters the Windows encoding keeps at 128…159 (€ „ “ – — •) survive a printed LV.
 *
 * `wrap()` hands its lines on already encoded, and the page encodes what it draws; encoding twice
 * turned every one of them into „?“ (found in NE12, proved and fixed in NE16.1). The PDF is read
 * back with the app's own PDF reader, so the test sees what a reader of the file sees.
 */

const LONG =
  'Sockelleiste „Eiche“ – 60 mm hoch — gerade • Zulage je Stück 4,50 € (Kosten ‚netto‘), Länge … laut Plan';

function position(): Position {
  return {
    key: 'k1',
    oz: '01.0010',
    title: '01',
    unit: 'm',
    source: { shortText: 'Sockelleiste „Eiche“ – gerade', longText: LONG, quantity: 12 },
    unitPrice: 4.5,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
  } as Position;
}

describe('a printed LV keeps € „ “ – — •', () => {
  it('reads the long text and the short text back as written', async () => {
    const result = buildLvPdf([{ oz: '01', name: 'Bodenbelag – Sockel' }], [position()], {
      projectName: 'Kita Erlengrund',
      vat: 19,
      date: new Date('2026-12-10T12:00:00.000Z'),
      producer: 'LV-Studio test',
      withPrices: true,
    });
    const read = await pdfPageLines(result.bytes);
    expect(read.ok).toBe(true);
    const text = read.seiten.flatMap((page) => page.zeilen).join(' ');
    for (const piece of [
      '„Eiche“',
      '– 60 mm',
      '— gerade',
      '• Zulage',
      '4,50 €',
      '‚netto‘',
      'Länge …',
    ]) {
      expect(text).toContain(piece);
    }
    expect(text).toContain('Sockelleiste „Eiche“ – gerade');
    expect(text).toContain('Bodenbelag – Sockel');
    expect(text).not.toMatch(/Sockelleiste \?Eiche\?/);
  });
});
