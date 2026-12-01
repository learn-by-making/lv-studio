import { describe, expect, it } from 'vitest';
import { filingPath } from './layout.js';
import { emptyManifest } from './manifest.js';
import { LINEAGE_FILE, lineagePathBeside, OUTPUT_VERSION, outputFilingEntry, outputFolderOf } from './output-filing.js';
import { planFiling } from './plan.js';

const bytes = new TextEncoder().encode('<GAEB/>');
const AT = '2026-11-20T09:15:00';

describe('where a produced file goes', () => {
  it('an LV file lies in <Gewerk>/1_Ausschreibung/LV/<Datum_Fassung>/ under its own name', () => {
    const e = outputFilingEntry({ place: 'lv', fileName: '2026-11-20_0915_LV_X83.x83', bytes, producedAt: AT, trade: 'Bodenbelag', lotNo: '03' });
    expect(filingPath(e)).toBe(`03_Bodenbelag/1_Ausschreibung/LV/2026-11-20_${OUTPUT_VERSION}/2026-11-20_0915_LV_X83.x83`);
    expect(e).toMatchObject({ art: 'lv', quelle: 'erzeugt', fassung: OUTPUT_VERSION, endung: 'x83' });
  });

  it('a rule set and a Messliste lie in <Gewerk>/1_Ausschreibung/Mengenermittlung', () => {
    const e = outputFilingEntry({ place: 'mengenermittlung', fileName: '2026-11-20_Regelsatz_Buero.json', bytes, producedAt: AT, trade: 'Maler' });
    expect(filingPath(e)).toBe('Los-offen_Maler/1_Ausschreibung/Mengenermittlung/2026-11-20_Regelsatz_Buero.json');
  });

  it('without a Gewerk the file lies under Projektweit and says so', () => {
    const e = outputFilingEntry({ place: 'lv', fileName: 'LV.pdf', bytes, producedAt: AT });
    expect(filingPath(e)).toBe(`Projektweit/1_Ausschreibung/LV/2026-11-20_${OUTPUT_VERSION}/LV.pdf`);
  });

  it('umlauts and spaces in the name are written out as the Ablage does', () => {
    const e = outputFilingEntry({ place: 'lv', fileName: 'LV Böden für Haus.xlsx', bytes, producedAt: AT, trade: 'Bodenbelag' });
    expect(filingPath(e)).toMatch(/\/LV_Boeden_fuer_Haus\.xlsx$/);
  });

  it('herkunft.json lies beside its output', () => {
    expect(LINEAGE_FILE).toBe('herkunft.json');
    expect(lineagePathBeside('03_Bodenbelag/1_Ausschreibung/LV/2026-11-20_Export/LV.x83')).toBe('03_Bodenbelag/1_Ausschreibung/LV/2026-11-20_Export/herkunft.json');
    expect(outputFolderOf('a/b/c.pdf')).toBe('a/b');
  });

  it('a second file of the same name and other content the same day gets the next Fassung, nothing is replaced', async () => {
    const e1 = outputFilingEntry({ place: 'lv', fileName: 'LV.x83', bytes, producedAt: AT, trade: 'Maler' });
    const p1 = await planFiling(emptyManifest('P', 'P', AT), [e1], { projekt: 'P', jetzt: AT });
    const e2 = outputFilingEntry({ place: 'lv', fileName: 'LV.x83', bytes: new TextEncoder().encode('<GAEB>2</GAEB>'), producedAt: AT, trade: 'Maler' });
    const p2 = await planFiling(p1.manifest, [e2], { projekt: 'P', jetzt: AT });
    const first = p1.vorgaenge.find((v) => v.art === 'anlegen' && 'pfad' in v && v.pfad.endsWith('.x83'));
    const second = p2.vorgaenge.find((v) => v.art === 'anlegen' && 'pfad' in v && v.pfad.endsWith('.x83'));
    expect(first && 'pfad' in first && first.pfad).toMatch(/\/LV\.x83$/);
    expect(second && 'pfad' in second && second.pfad).toMatch(/\/LV_F2\.x83$/);
  });
});
