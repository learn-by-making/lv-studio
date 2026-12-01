import { describe, expect, it } from 'vitest';
import { FINDING, checkReport } from './check-report.js';
import { tableToCsv } from './table.js';
import type { Message, ConvertedTable } from './types.js';

const lv: ConvertedTable = {
  name: 'LV',
  spalten: [
    { key: 'oz', label: 'OZ' },
    { key: 'kurztext', label: 'Kurztext' },
    { key: 'menge', label: 'Menge' },
    { key: 'einheit', label: 'Einheit' },
  ],
  zeilen: [
    { oz: '01.0010', kurztext: 'Baustelle einrichten', menge: 1, einheit: 'psch' },
    { oz: '01.0100', kurztext: 'Mauerwerk Innenwand', menge: 125.5, einheit: 'm²' },
    { oz: '01.0020', kurztext: 'Bodenplatte', menge: null, einheit: 'm³' },
  ],
  hinweise: [],
};

const report: Message[] = [
  { art: 'info', text: 'Spaltenköpfe erkannt.' },
  { art: 'verworfen', text: '1 gedrehte Textläufe nicht übernommen.' },
  { art: 'unklar', text: 'GP weicht ab.', oz: '01.0100', schritt: 'PDF → Tabelle' },
  { art: 'verworfen', text: 'ohne Menge, nicht übernommen.', oz: '01.0020', schritt: 'LV-Tabelle → GAEB' },
  { art: 'unklar', text: 'keine Menge erkannt.', oz: '01.0020', schritt: 'PDF → Tabelle' },
];

describe('pruefbericht', () => {
  const t = checkReport(lv, report, 'Fremdes_LV.pdf');
  const findings = t.zeilen.map((z) => [z.oz, z.befund]);

  it('stellt Meldungen ohne OZ voran, die schwersten zuerst', () => {
    expect(findings.slice(0, 2)).toEqual([
      [null, FINDING.verworfen],
      [null, FINDING.info],
    ]);
  });

  it('ordnet Positionen nach den Zahlen der OZ und nennt jede, auch ohne Meldung', () => {
    expect(findings.slice(2)).toEqual([
      ['01.0010', FINDING.ohne],
      ['01.0020', FINDING.verworfen],
      ['01.0020', FINDING.unklar],
      ['01.0100', FINDING.unklar],
    ]);
    expect(t.zeilen[2]).toMatchObject({ kurztext: 'Baustelle einrichten', meldung: null });
    expect(t.zeilen[3]).toMatchObject({ kurztext: 'Bodenplatte', schritt: 'LV-Tabelle → GAEB' });
  });

  it('zählt je Position und sagt, was „ohne Meldung“ nicht heißt', () => {
    expect(t.name).toBe('Fremdes_LV_Pruefbericht');
    expect(t.hinweise[1]).toBe('3 Position(en): 2 zu prüfen, 1 mit nicht Übernommenem, 1 ohne Meldung.');
    expect(t.hinweise[2]).toContain('nicht, dass die Position geprüft ist');
  });

  it('wird als CSV geschrieben, Hinweise über dem Kopf', () => {
    const csv = tableToCsv(t);
    if (!csv.ok) throw new Error(csv.fehler);
    expect(csv.ergebnis.dateiname).toBe('Fremdes_LV_Pruefbericht.csv');
    expect(csv.ergebnis.text).toContain('OZ;Kurztext;Befund;Schritt;Meldung');
  });
});
