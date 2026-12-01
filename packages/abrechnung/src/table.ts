import type { ConvertedTable, CellValue } from '@lv-studio/wandler';
import { type Measurement, newMeasurement, type CalculationApproach } from './measurement.js';

/**
 * An Aufmaß from a table (Excel/CSV): one row per Rechenansatz. The columns are **proposed** from
 * the headings and confirmed by the planner (the same intermediate step as the component lists) —
 * a quantity in the wrong column is a wrong invoice. A row needs an OZ and either a quantity or an
 * expression; a row without is named, not read as 0.
 */

export type MeasurementField = 'oz' | 'menge' | 'ausdruck' | 'erlaeuterung' | 'faktor' | 'abzug' | 'einheit';

export const MEASUREMENT_SYNONYMS: Record<MeasurementField, readonly string[]> = {
  oz: ['oz', 'pos', 'position', 'ordnungszahl', 'posnr', 'positionsnummer'],
  menge: ['menge', 'ergebnis', 'summe', 'aufmass', 'aufmaß', 'istmenge', 'ist'],
  ausdruck: ['ansatz', 'rechenansatz', 'formel', 'berechnung', 'rechnung'],
  erlaeuterung: ['erlaeuterung', 'erläuterung', 'ort', 'raum', 'bemerkung', 'achse', 'bezeichnung'],
  faktor: ['faktor', 'anzahl', 'stueck', 'stück'],
  abzug: ['abzug', 'vorzeichen'],
  einheit: ['einheit', 'eh', 'me'],
};

export type MeasurementAssignment = Partial<Record<MeasurementField, string>>;

function standard(s: string): string {
  return s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');
}

/** Columns proposed from the headings; each column at most once. */
export function measurementColumnsProposal(t: ConvertedTable): MeasurementAssignment {
  const out: MeasurementAssignment = {};
  const awarded = new Set<string>();
  for (const field of Object.keys(MEASUREMENT_SYNONYMS) as MeasurementField[]) {
    const targets = MEASUREMENT_SYNONYMS[field].map(standard);
    const s = t.spalten.find((columnIndex) => !awarded.has(columnIndex.key) && targets.includes(standard(columnIndex.label)));
    if (s) {
      out[field] = s.key;
      awarded.add(s.key);
    }
  }
  return out;
}

function text(v: CellValue | undefined): string {
  return v === null || v === undefined ? '' : String(v).trim();
}

function number(v: CellValue | undefined): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const t = text(v);
  if (t === '') return null;
  const n = Number(t.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

export function measurementFromTable(
  t: ConvertedTable,
  z: MeasurementAssignment,
  header: { id: string; name: string; quelle: string; datum: string | null },
): Measurement {
  const a: Measurement = { ...newMeasurement(header.id, header.name, header.datum), quelle: header.quelle };
  if (!z.oz) {
    a.meldungen.push('Keine Spalte für die OZ zugeordnet — nichts gelesen.');
    return a;
  }
  if (!z.menge && !z.ausdruck) {
    a.meldungen.push('Weder Menge noch Rechenansatz zugeordnet — nichts gelesen.');
    return a;
  }
  t.zeilen.forEach((row, i) => {
    const oz = text(row[z.oz as string]);
    if (oz === '') return;
    const expressionRaw = z.ausdruck ? text(row[z.ausdruck]) : '';
    const quantity = z.menge ? number(row[z.menge]) : null;
    if (expressionRaw === '' && quantity === null) {
      a.meldungen.push(`Zeile ${i + 2} (${oz}): keine Menge und kein Ansatz — nicht gelesen`);
      return;
    }
    const factor = z.faktor ? number(row[z.faktor]) : null;
    const deductionText = z.abzug ? text(row[z.abzug]).toLowerCase() : '';
    const rate: CalculationApproach = {
      id: `${header.id}:${i + 1}`,
      oz,
      v: '',
      kz: '',
      erlaeuterung: z.erlaeuterung ? text(row[z.erlaeuterung]) : '',
      abzug: ['-', 'ja', 'x', 'abzug'].includes(deductionText),
      faktor: factor,
      fn: '91',
      // The expression wins over a stated result: it is the calculation path.
      ausdruck: expressionRaw !== '' ? expressionRaw.replace(/^=/, '') : String(quantity).replace('.', ','),
      adresse: null,
    };
    a.ansaetze.push(rate);
  });
  return a;
}
