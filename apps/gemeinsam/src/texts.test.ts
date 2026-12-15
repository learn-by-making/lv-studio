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
    // The AVA page's lead and its XSD sentence went with NF8 (hints instead of sentences); its words still must not say it.
    const written = [TEXTS.projectPages.export.unvalidated, JSON.stringify(TEXTS.ava)].join(' ');
    expect(written).not.toMatch(/keine AVA importiert|GAEB-Dateien sind gegen XSD 3\.3 geprüft, in AVA-Software noch nicht getestet|beides in AVA-Software/);
  });
});

describe('the words of the Arten (NE2.3)', () => {
  it('no shared word names one of the four old station groups or an Art the glossary avoids', () => {
    const written = JSON.stringify(TEXTS);
    expect(written).not.toMatch(/Arbeitsbaustein|Stationsgruppe|Bausteinart|ohne Gruppe|Umwandler/);
    // The Fahrplan names a stop by the Art of its block; one level up a stop is a Workflow (NE3).
    expect(Object.keys(TEXTS.transitMap.net.kinds)).toEqual(['uebersetzer', 'hauptbaustein', 'ausgabe', 'ansicht', 'struktur', 'workflow']);
    expect(TEXTS.transitMap.net.kinds.hauptbaustein).toBe('Hauptbaustein');
  });
});
