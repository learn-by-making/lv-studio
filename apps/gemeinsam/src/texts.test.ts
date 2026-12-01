import { describe, expect, it } from 'vitest';
import { inLowerCase, TEXTS } from './texts.js';

describe('inKleinschreibung (Reiter voice, 0055)', () => {
  it('lowers the words of the set but never what a function is given', () => {
    const small = inLowerCase(TEXTS);
    expect(small.formSheets.showExample).toBe('beispiel ansehen');
    // A placeholder is syntax: {Submission} must stay {Submission}.
    expect(small.formSheets.placeholderOf('Submission')).toBe('{Submission}');
    expect(small.sourceValues.from('Raumliste-Rev2.xlsx')).toBe('seit Raumliste-Rev2.xlsx');
    expect(small.formSheets.fromPdf('Vergabevermerk.pdf', 2)).toBe('aus Vergabevermerk.pdf, 2 seiten');
    expect(small.construction.agreementRow('Hanseklar Trockenbau', 3, '1.000,00 €', 0)).toBe('Hanseklar Trockenbau · 3 positionen · auftragssumme 1.000,00 €');
    // Numbers still choose the plural.
    expect(small.sourceValues.title(1)).toBe('1 neuer quellwert');
  });

  it('a function that reshapes its argument is lowered as a whole, as before', () => {
    const small = inLowerCase({ kurz: (s: string) => `Name: ${s.slice(0, 3)}` });
    expect(small.kurz('ABCDEF')).toBe('name: abc');
  });
});

describe('the AVA sentence on the export page', () => {
  it('says the export was imported into an AVA; no shared text says any more that it was not', () => {
    expect(TEXTS.projectPages.export.unvalidated).toBe(
      'Der GAEB-Export ist gegen das Schema (XSD 3.3 und 3.2) geprüft und in einer AVA importiert worden. Vor dem Versand in der eigenen AVA öffnen und kontrollieren.',
    );
    const written = [TEXTS.projectPages.export.unvalidated, TEXTS.ava.lead, TEXTS.ava.draft].join(' ');
    expect(written).not.toMatch(/keine AVA importiert|GAEB-Dateien sind gegen XSD 3\.3 geprüft, in AVA-Software noch nicht getestet|beides in AVA-Software/);
  });
});

describe('the words of the station groups', () => {
  it('the German default is the model’s labels, so a layout without its own words shows what it showed before', async () => {
    const { STATION_GROUP_LABEL, STATION_GROUPS } = await import('@lv-studio/workflow');
    const { NO_STATION_GROUP_LABEL } = await import('@lv-studio/app-state');
    const { stationGroupWord, TEXTS_STATION_GROUPS } = await import('./texts.js');
    for (const g of STATION_GROUPS) expect(TEXTS_STATION_GROUPS[g]).toBe(STATION_GROUP_LABEL[g]);
    expect(TEXTS_STATION_GROUPS.ohne).toBe(NO_STATION_GROUP_LABEL);
    expect(stationGroupWord({}, 'arbeit')).toBe('Arbeit');
    expect(stationGroupWord({ stationGroups: { ...TEXTS_STATION_GROUPS, arbeit: 'work' } }, 'arbeit')).toBe('work');
    expect(stationGroupWord({}, null)).toBe('ohne Gruppe');
  });
});
