import type { Column, ConvertedTable, CellValue } from '@lv-studio/wandler';
import { type ComparisonRow, type CostComparison, gaps } from './comparison.js';
import { eur, fmtPercent, ruleText } from './base.js';
import { similarityText, LAYER_TEXT, type PriceFan } from './fan.js';
import { type KeyFigureComparison, CAUSE_TEXT } from './key-figures.js';
import type { CostCalculation } from './cost-calculation.js';
import type { EstimatedPrice } from './estimated-prices.js';

/**
 * Output as `Tabelle` rows: the app writes them with `tabelleZuXlsx` /
 * `tabelleZuCsv` from `@lv-studio/wandler`. An empty value is an empty cell,
 * never 0. Money columns carry the unit `€` so the XLSX writer formats them.
 */

const s = (key: string, label: string, unit?: string): Column =>
  unit ? { key, label, einheit: unit } : { key, label };

const STATUS: Record<ComparisonRow['status'], string> = {
  'im-band': 'im Band',
  auffaellig: 'auffällig',
  'nicht-geprueft': 'nicht geprüft',
};

/** The KB's groups with stated and computed sums. */
export function costGroupTable(kb: CostCalculation): ConvertedTable {
  return {
    name: 'KG-Summen',
    spalten: [
      s('kg', 'KG'),
      s('ebene', 'Ebene'),
      s('name', 'Bezeichnung (aus der Datei)'),
      s('angegeben', 'Summe angegeben', '€'),
      s('berechnet', 'Summe aus Zeilen', '€'),
      s('ohne_betrag', 'Zeilen ohne Betrag'),
      s('hinweis', 'Hinweis'),
    ],
    zeilen: kb.gruppen.map((g) => ({
      kg: g.kg,
      ebene: g.ebene,
      name: g.name,
      angegeben: g.angegeben,
      berechnet: g.zeilen.length + g.kinder.length > 0 ? g.berechnet : null,
      ohne_betrag: g.ohneBetrag,
      hinweis: g.abgeleitet ? 'nur aus den Nummern abgeleitet, keine Zeile in der Datei' : null,
    })),
    hinweise: [`Aus ${kb.name}${kb.stand ? `, Stand ${kb.stand}` : ''}`],
  };
}

function comparisonRows(lines: readonly ComparisonRow[]): Record<string, CellValue>[] {
  return lines.map((z) => ({
    schluessel: z.schluessel,
    name: z.art === 'kg' ? z.name : null,
    kb: z.kb,
    lv: z.lv.positionen > 0 ? z.lv.summe : null,
    differenz: z.lv.positionen > 0 ? z.differenz : null,
    prozent: z.lv.positionen > 0 ? z.differenzProzent : null,
    positionen: z.lv.positionen,
    ohne_preis: z.lv.ohnePreis,
    ohne_menge: z.lv.ohneMenge,
    vorschlag: z.lv.vorschlag,
    status: STATUS[z.status],
    grund: z.grund,
  }));
}

/** Kostenabgleich per KG or per Gewerk. */
export function comparisonTable(comparison: CostComparison, kindWord: 'kg' | 'gewerk'): ConvertedTable {
  return {
    name: kindWord === 'kg' ? 'Abgleich je KG' : 'Abgleich je Gewerk',
    spalten: [
      s('schluessel', kindWord === 'kg' ? 'KG' : 'Gewerk'),
      ...(kindWord === 'kg' ? [s('name', 'Bezeichnung (aus der Datei)')] : []),
      s('kb', 'Kostenberechnung', '€'),
      s('lv', 'LV (EP × Menge)', '€'),
      s('differenz', 'Differenz', '€'),
      s('prozent', 'Differenz', '%'),
      s('positionen', 'Positionen'),
      s('ohne_preis', 'ohne Preis'),
      s('ohne_menge', 'ohne Menge'),
      s('vorschlag', 'Zuordnung nur Vorschlag'),
      s('status', 'Status'),
      s('grund', 'Begründung'),
    ],
    zeilen: comparisonRows(kindWord === 'kg' ? comparison.kg : comparison.gewerke),
    hinweise: [`Toleranz: ${ruleText(comparison.toleranz)}`],
  };
}

/** Positions without a cost group — listed, not booked anywhere. */
export function withoutCostGroupTable(comparison: CostComparison): ConvertedTable {
  return {
    name: 'Positionen ohne KG',
    spalten: [s('lv', 'LV'), s('oz', 'OZ'), s('kurztext', 'Kurztext'), s('gewerk', 'Gewerk')],
    zeilen: comparison.ohneKg.map((z) => ({
      lv: z.lv,
      oz: z.position.oz,
      kurztext: z.position.kurztext,
      gewerk: z.gewerk,
    })),
    hinweise: [],
  };
}

/** Schätzpreise with candidates' range and reason. */
export function estimatedPriceTable(proposals: readonly EstimatedPrice[]): ConvertedTable {
  return {
    name: 'Schätzpreise',
    spalten: [
      s('lv', 'LV'),
      s('oz', 'OZ'),
      s('kurztext', 'Kurztext'),
      s('einheit', 'Einheit'),
      s('vorschlag', 'Schätzpreis', '€'),
      s('min', 'min', '€'),
      s('median', 'Median', '€'),
      s('max', 'max', '€'),
      s('kandidaten', 'Ansätze'),
      s('grund', 'Begründung'),
      s('hinweise', 'Hinweise'),
    ],
    zeilen: proposals.map((v) => ({
      lv: v.lv,
      oz: v.oz,
      kurztext: v.kurztext,
      einheit: v.einheit,
      vorschlag: v.vorschlag,
      min: v.min,
      median: v.median,
      max: v.max,
      kandidaten: v.kandidaten.length,
      grund: v.grund,
      hinweise: v.hinweise.length > 0 ? v.hinweise.join(' ') : null,
    })),
    hinweise: [
      'Vorschläge, nicht übernommen. Übernahme je Position als manueller Wert mit Begründung.',
    ],
  };
}

/** One sentence per Gewerk. */
export function summaryPerTrade(comparison: CostComparison): string[] {
  return comparison.gewerke.map((z) => {
    const pieces = [`${z.schluessel}: Kostenberechnung ${eur(z.kb)}`];
    if (z.lv.positionen === 0) pieces.push('keine LV-Position zugeordnet');
    else {
      pieces.push(`LV ${eur(z.lv.summe)} aus ${z.lv.positionen} Position(en)`);
      if (z.differenz !== null) {
        pieces.push(`Differenz ${eur(z.differenz)} (${fmtPercent(z.differenzProzent)})`);
      }
      const l = gaps(z.lv);
      if (l) pieces.push(l);
      if (z.lv.vorschlag > 0)
        pieces.push(`${z.lv.vorschlag} Position(en) nur per Vorschlag zugeordnet`);
    }
    const statusValue =
      z.status === 'auffaellig'
        ? `auffällig (${z.grund}; Toleranz ${ruleText(comparison.toleranz)})`
        : z.status === 'im-band'
          ? `im Band (${z.grund})`
          : `nicht geprüft (${z.grund})`;
    return `${pieces.join(', ')} — ${statusValue}.`;
  });
}

/**
 * Kostenberechnung ↔ LV in quantities and prices, one row per cost group, and
 * below each its positions with ratio and share of the Kennwert.
 */
export function keyFigureTable(a: KeyFigureComparison): ConvertedTable {
  const lines: Record<string, CellValue>[] = [];
  for (const z of a.zeilen) {
    lines.push({
      kg: z.kg,
      bezeichnung: z.name,
      einheit: z.kb.einheit,
      menge_kb: z.kb.menge,
      menge_lv: z.lv.leitmenge,
      menge_prozent: z.mengenProzent,
      kennwert_kb: z.kb.kennwert,
      kennwert_lv: z.lv.kennwert,
      kennwert_prozent: z.kennwertProzent,
      betrag_kb: z.kb.betrag,
      betrag_lv: z.lv.betrag,
      differenz: z.differenz,
      mengeneffekt: z.mengenEffekt,
      preiseffekt: z.preisEffekt,
      ursache: z.ursache ? CAUSE_TEXT[z.ursache] : null,
      status: STATUS[z.status],
      hinweis: [z.grund, `Leitmenge: ${z.lv.leitWeg}`].join(' · '),
    });
    for (const b of z.bestandteile) {
      lines.push({
        kg: z.kg,
        bezeichnung: `${b.oz} ${b.kurztext}`,
        einheit: b.einheit,
        menge_lv: b.menge,
        verhaeltnis: b.verhaeltnis,
        anteil: b.anteil,
        betrag_lv: b.gp,
        hinweis: b.leit ? 'Leitposition' : null,
      });
    }
  }
  return {
    name: 'Kennwerte',
    spalten: [
      s('kg', 'KG'),
      s('bezeichnung', 'Bezeichnung / Position'),
      s('einheit', 'Einheit'),
      s('menge_kb', 'Menge KB'),
      s('menge_lv', 'Menge LV'),
      s('menge_prozent', 'Menge Abw. %'),
      s('verhaeltnis', 'je Leiteinheit'),
      s('kennwert_kb', 'Kennwert KB', '€'),
      s('kennwert_lv', 'Kennwert LV', '€'),
      s('anteil', 'Anteil am Kennwert', '€'),
      s('kennwert_prozent', 'Kennwert Abw. %'),
      s('betrag_kb', 'Betrag KB', '€'),
      s('betrag_lv', 'Betrag LV', '€'),
      s('differenz', 'Differenz', '€'),
      s('mengeneffekt', 'davon Menge', '€'),
      s('preiseffekt', 'davon Kennwert', '€'),
      s('ursache', 'Ursache'),
      s('status', 'Status'),
      s('hinweis', 'Hinweis'),
    ],
    zeilen: lines,
    hinweise: [
      'Differenz = davon Menge + davon Kennwert. Menge: (Menge LV − Menge KB) × Kennwert KB; Kennwert: (Kennwert LV − Kennwert KB) × Menge LV.',
      `Toleranz: ${ruleText(a.toleranz)}`,
      ...a.nurBetrag.map((n) => `${n.was}: ${n.grund}`),
    ],
  };
}

/** The Preisauffächerung: own EP, range, and one EP column per reference (with its similarity). */
export function fanTable(a: PriceFan): ConvertedTable {
  const sourceColumns = a.quellen.flatMap((q, i) => [
    s(`q${i}_ep`, `${q} EP`, '€'),
    s(`q${i}_info`, `${q} Treffer`),
  ]);
  return {
    name: 'Preisauffächerung',
    spalten: [
      s('oz', 'OZ'),
      s('kurztext', 'Kurztext'),
      s('einheit', 'Einheit'),
      s('eigener', 'Eigener EP', '€'),
      s('min', 'min', '€'),
      s('median', 'Median', '€'),
      s('max', 'max', '€'),
      s('abweichung', 'Abw. zum Median %'),
      s('lage', 'Lage'),
      s('auffaellig', 'Eigener EP auffällig'),
      s('anzahl', 'Referenzen'),
      ...sourceColumns,
      s('hinweise', 'Hinweise'),
    ],
    zeilen: a.zeilen.map((z) => {
      const row: Record<string, CellValue> = {
        oz: z.oz,
        kurztext: z.kurztext,
        einheit: z.einheit,
        eigener: z.eigenerEp,
        min: z.min,
        median: z.median,
        max: z.max,
        abweichung: z.abweichungProzent,
        lage: LAYER_TEXT[z.lage],
        auffaellig: z.eigenerAuffaellig ? 'auffällig' : null,
        anzahl: z.anzahl,
        hinweise: z.hinweise.length > 0 ? z.hinweise.join(' ') : null,
      };
      a.quellen.forEach((q, i) => {
        const c = z.zellen[q];
        row[`q${i}_ep`] = c ? c.ep : null;
        row[`q${i}_info`] = c
          ? [
              `Ähnlichkeit ${similarityText(c)}`,
              c.ausreisser ? 'Ausreißer' : '',
              c.index ?? '',
              c.datum ? `Stand ${c.datum}` : '',
              c.kurztext,
            ]
              .filter(Boolean)
              .join(' · ')
          : null;
      });
      return row;
    }),
    hinweise: [
      `Band: ${ruleText(a.band)}`,
      `Mindestähnlichkeit: ${ruleText(a.mindestAehnlichkeit)}`,
      'Treffer: gleiche OZ, sonst gleiche Einheit, gleiche Zahlen im Kurztext und Ähnlichkeit ab der Mindestähnlichkeit. Je Quelle zählt der beste Treffer.',
    ],
  };
}

