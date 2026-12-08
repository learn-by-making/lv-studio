import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pdfToLv } from '../pdf-to-lv.js';
import { printedLvPdf } from './printed-lv.js';

const NAME = 'LV_Kita_Lerchenbuehl_gedruckt.pdf';
const FILE = join(import.meta.dirname, '..', '..', '..', '..', 'beispiele', NAME);

describe(`Beispieldatei ${NAME} (LV aus PDF lesen)`, () => {
  it('ist genau das, was der Generator schreibt', () => {
    const fresh = printedLvPdf();
    // DREHSCHEIBE_FIXTURE_SCHREIBEN=1 npx vitest run packages/drehscheibe/src/test-data
    if (process.env.DREHSCHEIBE_FIXTURE_SCHREIBEN === '1') writeFileSync(FILE, fresh);
    expect(Buffer.from(readFileSync(FILE)).equals(Buffer.from(fresh))).toBe(true);
  });

  it('wird als LV gelesen: 7 Positionen in 2 Titeln, eine Zeile nicht übernommen, ein GP gemeldet, eine Menge fehlt', async () => {
    const r = await pdfToLv(new Uint8Array(readFileSync(FILE)), NAME);
    if (!r.ok) throw new Error(r.fehler);
    expect(r.ergebnis.positionen).toHaveLength(7);
    expect(r.ergebnis.titel.map((t) => t.name)).toEqual(['Estricharbeiten', 'Bodenbeschichtung']);
    expect(r.bericht.filter((m) => m.art === 'verworfen').map((m) => m.zeile)).toEqual([4]);
    expect(r.bericht.filter((m) => m.text.includes('weicht von Menge × EP'))).toHaveLength(1);
    expect(r.ergebnis.positionen.filter((p) => p.quantityMissing === true).map((p) => p.oz)).toEqual(['1.02.0030']);
  });
});
