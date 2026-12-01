import type { ImportedLv } from '@lv-studio/gaeb';
import { shortTextOf } from '@lv-studio/lv-model';
import type { Message, ConvertedTable, ConverterResult } from '@lv-studio/wandler';
import {
  eur,
  fmtNumber,
  type CostRules,
  median,
  round2,
  findColumns,
  stateFrom,
  defaultRules,
  textFrom,
  words,
  numberFrom,
} from './base.js';
import { headerTexts, readTables } from './read.js';
import type { Lv, CostLvPosition } from './lv.js';

/**
 * Schätzpreise from the office's own sources: price tables (Preisansätze),
 * earlier priced LVs. A proposal is never written into the LV here — the app
 * applies it as a manual value with its reason (`alsManuellerWert`), or not.
 */

export interface PriceApproach {
  oz?: string | null;
  kurztext: string;
  einheit: string | null;
  /** `null` when the source has none („Preis fehlt") — never a candidate. */
  ep: number | null;
  quelle: string;
  datum: string | null;
  /** The source as one column of the Preisauffächerung, where `quelle` carries more (an index path). */
  gruppe?: string;
  /** The price as the source wrote it, where `ep` was indexed. */
  epQuelle?: number | null;
  /** The index path in words, where one applied. */
  index?: string | null;
}

export type PriceField = 'oz' | 'kurztext' | 'einheit' | 'ep' | 'quelle' | 'datum';

export const PRICE_SYNONYMS: Record<PriceField, readonly string[]> = {
  oz: ['oz', 'pos', 'pos_nr', 'position', 'ordnungszahl', 'positionsnummer'],
  kurztext: [
    'kurztext',
    'belag_leistung',
    'leistung',
    'bezeichnung',
    'beschreibung',
    'text',
    'positionstext',
  ],
  einheit: ['einheit', 'eh', 'me', 'mengeneinheit'],
  ep: ['ep', 'ep_netto', 'einheitspreis', 'einheitspreis_netto', 'preis', 'preis_netto'],
  quelle: ['quelle', 'herkunft'],
  datum: ['datum', 'stand', 'preisstand'],
};

/* ------------------------------------------------------------------ *
 * Price bases
 * ------------------------------------------------------------------ */

export interface PriceBasis {
  ansaetze: PriceApproach[];
  bericht: Message[];
}

/** A price table → Preisansätze. `quelle`/`datum` fill rows that have none of their own. */
export function priceBasisFromTable(
  table: ConvertedTable,
  header: { quelle?: string; datum?: string | null } = {},
): PriceBasis {
  const report: Message[] = [];
  const { zuordnung: sp, ungenutzt: unused } = findColumns(table, PRICE_SYNONYMS);
  if (!sp.kurztext || !sp.ep) {
    report.push({
      art: 'unklar',
      text: `„${table.name}“: keine Spalte für ${!sp.kurztext ? 'den Kurztext' : 'den Einheitspreis'} gefunden; keine Preisansätze übernommen.`,
    });
    return { ansaetze: [], bericht: report };
  }
  if (unused.length > 0) {
    report.push({
      art: 'info',
      text: `„${table.name}“: nicht ausgewertete Spalten ${unused.map((u) => `„${u}“`).join(', ')}.`,
    });
  }
  const approaches: PriceApproach[] = [];
  const withoutPrice: string[] = [];
  table.zeilen.forEach((z) => {
    const shortText = textFrom(z[sp.kurztext as string]);
    if (!shortText) return;
    const ep = numberFrom(z[sp.ep as string]);
    if (ep === null) withoutPrice.push(shortText);
    approaches.push({
      oz: sp.oz ? textFrom(z[sp.oz]) : null,
      kurztext: shortText,
      einheit: sp.einheit ? textFrom(z[sp.einheit]) : null,
      ep,
      quelle: (sp.quelle ? textFrom(z[sp.quelle]) : null) ?? header.quelle ?? table.name,
      datum: (sp.datum ? textFrom(z[sp.datum]) : null) ?? header.datum ?? null,
    });
  });
  if (withoutPrice.length > 0) {
    report.push({
      art: 'unklar',
      text: `„${table.name}“: ${withoutPrice.length} Ansatz/Ansätze ohne Preis (kein Kandidat): ${withoutPrice.join(', ')}.`,
    });
  }
  return { ansaetze: approaches, bericht: report };
}

/**
 * An earlier priced LV (as `importGaeb` reads it: X82) → Preisansätze.
 * Positions without a price are left out and counted.
 */
export function priceBasisFromLv(lv: ImportedLv, source: string, date: string | null): PriceBasis {
  const approaches: PriceApproach[] = [];
  let without = 0;
  for (const p of lv.positions) {
    if (p.unitPrice === null) {
      without += 1;
      continue;
    }
    approaches.push({
      oz: p.oz,
      kurztext: shortTextOf(p),
      einheit: p.unit.trim() === '' ? null : p.unit,
      ep: p.unitPrice,
      quelle: source,
      datum: date,
    });
  }
  const report: Message[] = [
    { art: 'info', text: `${approaches.length} Preisansätze aus „${source}“ (X${lv.phase}).` },
  ];
  if (without > 0)
    report.push({ art: 'unklar', text: `${without} Position(en) in „${source}“ ohne Preis.` });
  return { ansaetze: approaches, bericht: report };
}

/** A price file (`.xlsx`: every sheet; `.csv`) → Preisansätze. „Stand …" above a sheet's header gives its date. */
export async function priceBasisFromFile(
  bytes: Uint8Array,
  fileName: string,
  header: { quelle?: string; datum?: string | null } = {},
): Promise<ConverterResult<PriceBasis>> {
  const source = header.quelle ?? fileName.replace(/\.[^.]+$/, '');
  const readResult = await readTables(bytes, fileName, PRICE_SYNONYMS, ['kurztext', 'ep']);
  if (!readResult.ok) return readResult;
  const approaches: PriceApproach[] = [];
  const report: Message[] = [...readResult.bericht];
  for (const table of readResult.ergebnis) {
    // The date belongs to the sheet that states it; another sheet gets none.
    const state = stateFrom(headerTexts(readResult.bericht, table.name));
    const date = header.datum ?? state;
    if (!header.datum && state) {
      report.push({
        art: 'info',
        text: `„${table.name}“: Preisstand „${state}“ aus der Kopfzeile gelesen.`,
      });
    }
    const base = priceBasisFromTable(table, { quelle: `${source} / ${table.name}`, datum: date });
    approaches.push(...base.ansaetze);
    report.push(...base.bericht);
  }
  return { ok: true, ergebnis: { ansaetze: approaches, bericht: report }, bericht: report };
}

/* ------------------------------------------------------------------ *
 * Matching
 * ------------------------------------------------------------------ */

const UNITS: Record<string, string> = {
  m2: 'm²',
  qm: 'm²',
  'm²': 'm²',
  m3: 'm³',
  cbm: 'm³',
  'm³': 'm³',
  m: 'm',
  lfm: 'm',
  lfdm: 'm',
  st: 'St',
  stk: 'St',
  stck: 'St',
  stück: 'St',
  psch: 'psch',
  pauschal: 'psch',
  pau: 'psch',
  h: 'h',
  std: 'h',
  kg: 'kg',
  t: 't',
};

/** Spelling only (`Stk` = `St`, `m2` = `m²`); m and m² stay different units. */
export function normalUnit(unit: string | null | undefined): string | null {
  if (!unit) return null;
  const t = unit.trim().toLowerCase().replace(/\.$/, '');
  if (t === '') return null;
  return UNITS[t] ?? t;
}

/** Dice coefficient over normalised words (0…1). */
export function textSimilarity(a: string, b: string): number {
  const wa = new Set(words(a));
  const wb = new Set(words(b));
  if (wa.size === 0 || wb.size === 0) return 0;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared += 1;
  return (2 * shared) / (wa.size + wb.size);
}

/**
 * Numbers in a short text are dimensions or classes (100 mm, F30, 2,5 mm).
 * When both texts carry numbers and they differ, the texts describe different
 * things however many words they share.
 */
export function sameNumbers(a: string, b: string): boolean {
  const numbers = (t: string) => new Set(words(t).filter((w) => /\d/.test(w)));
  const za = numbers(a);
  const zb = numbers(b);
  if (za.size === 0 || zb.size === 0) return true;
  return za.size === zb.size && [...za].every((z) => zb.has(z));
}

export interface PriceCandidate {
  ansatz: PriceApproach;
  art: 'oz' | 'text';
  aehnlichkeit: number;
  /** EP × index factor when one is set, else the EP. */
  ep: number;
}

export interface EstimatedPrice {
  positionKey: string;
  lv: string;
  oz: string;
  kurztext: string;
  einheit: string | null;
  kandidaten: PriceCandidate[];
  min: number | null;
  median: number | null;
  max: number | null;
  /** The proposed EP: the single candidate, or the median of several; `null` = no proposal. */
  vorschlag: number | null;
  grund: string;
  hinweise: string[];
}

export interface EstimateOptions {
  /** Price development factor, the planner's value; `null` = not applied. */
  indexFaktor?: number | null;
  /** Also propose for positions that already have an EP. Default `false`. */
  auchMitPreis?: boolean;
}

function dateText(a: PriceApproach): string {
  return a.datum ? `, ${a.datum}` : ', ohne Datum';
}

function candidatesFor(
  p: CostLvPosition,
  approaches: readonly PriceApproach[],
  minimum: number | null,
  factor: number | null,
  hints: string[],
): PriceCandidate[] {
  const unit = normalUnit(p.einheit);
  const byOz: PriceCandidate[] = [];
  const byText: PriceCandidate[] = [];
  for (const a of approaches) {
    if (a.ep === null) continue;
    const similarity = round2(textSimilarity(p.kurztext, a.kurztext));
    const sameUnit = unit !== null && normalUnit(a.einheit) === unit;
    const ep = factor === null ? a.ep : round2(a.ep * factor);
    if (a.oz && a.oz.trim() === p.oz.trim()) {
      if (!sameUnit) {
        hints.push(
          `OZ ${p.oz} in „${a.quelle}“ mit Einheit ${a.einheit ?? '—'} statt ${p.einheit ?? '—'}: kein Kandidat.`,
        );
        continue;
      }
      if (minimum !== null && similarity < minimum) {
        hints.push(
          `OZ ${p.oz} in „${a.quelle}“: Kurztext weicht ab (Ähnlichkeit ${fmtNumber(similarity)}) — bitte prüfen.`,
        );
      }
      byOz.push({ ansatz: a, art: 'oz', aehnlichkeit: similarity, ep });
      continue;
    }
    if (!sameUnit || minimum === null || similarity < minimum) continue;
    if (!sameNumbers(p.kurztext, a.kurztext)) continue;
    byText.push({ ansatz: a, art: 'text', aehnlichkeit: similarity, ep });
  }
  // OZ matches win; text matches only when no source has the OZ.
  const list =
    byOz.length > 0 ? byOz : byText.sort((x, y) => y.aehnlichkeit - x.aehnlichkeit);
  return list;
}

/**
 * Proposals per position. A unit mismatch never matches, a missing unit
 * matches nothing, and a source row without a price is no candidate.
 */
export function estimatedPrices(
  lvs: readonly Lv[],
  base: readonly PriceApproach[],
  options: EstimateOptions = {},
  rules: CostRules = defaultRules(),
): EstimatedPrice[] {
  const factor = options.indexFaktor ?? null;
  const minimum = rules.mindestAehnlichkeit.value;
  const out: EstimatedPrice[] = [];
  for (const lv of lvs) {
    for (const p of lv.positionen) {
      if (p.ep !== null && !options.auchMitPreis) continue;
      const hints: string[] = [];
      if (p.einheit === null) hints.push('Position ohne Einheit: kein Abgleich möglich.');
      if (minimum === null) hints.push('Mindestähnlichkeit nicht gesetzt: nur OZ-Treffer.');
      const candidates = candidatesFor(p, base, minimum, factor, hints);
      const eps = candidates.map((k) => k.ep);
      const min = eps.length > 0 ? Math.min(...eps) : null;
      const max = eps.length > 0 ? Math.max(...eps) : null;
      const medianValue = median(eps);
      const proposal = medianValue === null ? null : round2(medianValue);
      if (candidates.some((k) => k.ansatz.ep === 0)) {
        hints.push(
          'Ein Ansatz hat EP 0 in der Quelle — bitte prüfen, ob die Leistung entfällt.',
        );
      }
      let reason = 'Kein Schätzpreis: kein passender Ansatz (Einheit und Kurztext/OZ).';
      if (candidates.length === 1) {
        const a = (candidates[0] as PriceCandidate).ansatz;
        reason = `Schätzpreis aus ${a.quelle}${dateText(a)}`;
      } else if (candidates.length > 1) {
        reason = `Schätzpreis Median aus ${candidates.length} Ansätzen (min ${eur(min)}, max ${eur(max)}): ${candidates
          .map((k) => `${k.ansatz.quelle}${dateText(k.ansatz)}`)
          .join('; ')}`;
      }
      if (candidates.length > 0 && factor !== null) {
        reason += `; Indexfaktor ${fmtNumber(factor)} (Planer) angewendet`;
      }
      out.push({
        positionKey: p.key,
        lv: lv.name,
        oz: p.oz,
        kurztext: p.kurztext,
        einheit: p.einheit,
        kandidaten: candidates,
        min,
        median: medianValue,
        max,
        vorschlag: proposal,
        grund: reason,
        hinweise: hints,
      });
    }
  }
  return out;
}

/**
 * What the app writes when the planner accepts a proposal: a manual value
 * with its reason. Returns `null` when there is nothing to apply.
 */
export function asManualValue(
  s: EstimatedPrice,
  origin: number | null = null,
): { positionKey: string; ep: number; original: number | null; grund: string } | null {
  if (s.vorschlag === null) return null;
  return { positionKey: s.positionKey, ep: s.vorschlag, original: origin, grund: s.grund };
}
