import { provenanceLabel } from '@lv-studio/lv-model';
import type { BandValue } from '@lv-studio/rueckimport';
import type { Measurement, PositionSum } from './measurement.js';
import { measurementPerAgreementOz, type Agreement } from './agreement.js';

/**
 * Aufmaßprüfung: the measured quantities against the contract. A check **reports**, it never
 * changes a quantity: Mehr- and Mindermengen outside a band, positions measured but not in the
 * contract (a Nachtrag?), contract positions nobody measured yet, lines that could not be
 * evaluated, Schätzmengen. The band ships **empty**: whether a deviation matters
 * contractually is the office's question — it enters its own value and knows where it comes from.
 * Empty means „nicht geprüft“, never 0.
 */

export function defaultQuantityBand(): BandValue {
  return { value: null, source: 'vorbelegt', confirmed: false };
}

export type QuantityFinding = 'ok' | 'mehrmenge' | 'mindermenge' | 'ohneAufmass' | 'ohneVertragsmenge' | 'unvollstaendig' | 'nichtImVertrag';

export interface CheckRow {
  oz: string;
  kurztext: string;
  einheit: string;
  vertragsmenge: number | null;
  aufmassmenge: number | null;
  /** (Aufmaß − Vertrag) / Vertrag in %, one decimal. */
  abweichungProzent: number | null;
  befund: QuantityFinding;
  schaetz: boolean;
  text: string;
}

export interface MeasurementCheck {
  zeilen: CheckRow[];
  band: BandValue;
  zahlen: Record<QuantityFinding, number>;
}

const PERCENT = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const QUANTITY = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 });

function bandText(b: BandValue): string {
  return `Band ±${b.value} %, ${b.confirmed ? 'bestätigt' : `${provenanceLabel(b.source)}, vom Planer zu bestätigen`}`;
}

export function checkMeasurement(agreement: Agreement, measurements: readonly Measurement[], bandValue: BandValue = defaultQuantityBand()): MeasurementCheck {
  const { je: per, fremd: foreign } = measurementPerAgreementOz(agreement, measurements);
  const lines: CheckRow[] = agreement.positionen.map((p) => {
    const s: PositionSum | undefined = per.get(p.oz);
    const base = { oz: p.oz, kurztext: p.kurztext, einheit: p.einheit, vertragsmenge: p.menge, aufmassmenge: s?.summe ?? null, schaetz: s?.schaetz ?? false };
    if (!s) return { ...base, abweichungProzent: null, befund: 'ohneAufmass' as const, text: 'noch kein Aufmaß' };
    if (s.offen > 0) {
      return { ...base, abweichungProzent: null, befund: 'unvollstaendig' as const, text: `${s.offen} Ansatz/Ansätze ohne Ergebnis — Summe unvollständig: ${s.gruende.join('; ')}` };
    }
    if (p.menge === null || p.menge === 0 || s.summe === null) {
      return { ...base, abweichungProzent: null, befund: 'ohneVertragsmenge' as const, text: 'keine Vertragsmenge zum Vergleich' };
    }
    const percent = Math.round(((s.summe - p.menge) / p.menge) * 1000) / 10;
    const estimated = s.schaetz ? ' · enthält Schätzmenge' : '';
    if (bandValue.value === null) return { ...base, abweichungProzent: percent, befund: 'ok' as const, text: `Mengenband leer — nicht geprüft${estimated}` };
    if (Math.abs(percent) <= bandValue.value) return { ...base, abweichungProzent: percent, befund: 'ok' as const, text: `${PERCENT.format(percent)} % (${bandText(bandValue)})${estimated}` };
    const more = percent > 0;
    return {
      ...base,
      abweichungProzent: percent,
      befund: more ? ('mehrmenge' as const) : ('mindermenge' as const),
      text: `${more ? 'Mehrmenge' : 'Mindermenge'} ${PERCENT.format(Math.abs(percent))} %: ${QUANTITY.format(s.summe)} statt ${QUANTITY.format(p.menge)} ${p.einheit} (${bandText(bandValue)}) — auffällig, nicht falsch${estimated}`,
    };
  });
  for (const s of foreign) {
    lines.push({
      oz: s.oz,
      kurztext: '',
      einheit: '',
      vertragsmenge: null,
      aufmassmenge: s.summe,
      abweichungProzent: null,
      befund: 'nichtImVertrag',
      schaetz: s.schaetz,
      text: 'aufgemessen, aber nicht im Auftrags-LV — Nachtrag oder falsche OZ?',
    });
  }
  const numbers = { ok: 0, mehrmenge: 0, mindermenge: 0, ohneAufmass: 0, ohneVertragsmenge: 0, unvollstaendig: 0, nichtImVertrag: 0 };
  for (const z of lines) numbers[z.befund] += 1;
  return { zeilen: lines, band: bandValue, zahlen: numbers };
}
