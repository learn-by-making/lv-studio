import { ozKey } from '@lv-studio/rueckimport';
import type { Agreement } from './agreement.js';
import { findPosition } from './agreement.js';

/**
 * The Leistungsmeldung of Bauablauf-Studio (`bauablauf-kosten/1`, 0057, 0061): how far the work of
 * each LV position is by the status date, from the model and the reported actuals. It is the
 * **state of work next to the LV** — never an LV quantity and never an Aufmaß; for invoicing the
 * LV's own quantities and the measurement count.
 *
 * Read as untrusted input, like the Positionsdatei: only the fields its description names are
 * taken, every number is checked, `null` stays unknown and `0` is zero. Rows are matched to the
 * Auftrags-LV by Los and OZ; an OZ the contract does not have, a Los that is not this contract's
 * and a unit that differs are reported, never guessed.
 */

export const CONSTRUCTION_PLAN_COSTS_FORMAT = 'bauablauf-kosten/1';

export interface ServiceRow {
  oz: string;
  kurztext: string;
  /** The contract's unit; the model's when the contract has none for this OZ. */
  einheit: string;
  /** The LV quantity of the contract (for comparison only). */
  lvMenge: number | null;
  /** Quantity of the position in the model. */
  modellMenge: number | null;
  /** Planned to date (after the baseline, or the current plan without one). */
  sollMenge: number | null;
  /** Built to date, cumulative. */
  istMenge: number | null;
  prozent: number | null;
  /** Earned value to date: istMenge × the contract's EP when it has one, else the file's. */
  leistungswert: number | null;
  /** Where the EP of the earned value came from. */
  preisAus: 'vertrag' | 'datei' | null;
}

export interface Week {
  kw: string;
  von: string;
  bis: string;
  sollBasisKum: number | null;
  sollAktuellKum: number | null;
  evKum: number | null;
  acKum: number | null;
}

export type ServiceProgressResult =
  | {
      ok: true;
      stichtag: string | null;
      statusdatum: string | null;
      basisplan: string | null;
      zeilen: ServiceRow[];
      /** Sum of the earned values that could be computed; `null` when none could. */
      leistungswert: number | null;
      wochen: Week[];
      meldungen: string[];
    }
  | { ok: false; grund: string };

const number = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const date = (v: unknown): string | null => {
  const t = text(v);
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
};
const round = (n: number, s = 2) => Math.round(n * 10 ** s) / 10 ** s;

/** The cost object wherever it sits: top level, under `kosten` (plan) or `auswertung` (project). */
export function findConstructionPlanCosts(data: unknown): Record<string, unknown> | null {
  if (!data || typeof data !== 'object') return null;
  const o = data as Record<string, unknown>;
  if (o.format === CONSTRUCTION_PLAN_COSTS_FORMAT) return o;
  for (const k of ['kosten', 'auswertung']) {
    const x = o[k] as Record<string, unknown> | undefined;
    if (x && typeof x === 'object' && x.format === CONSTRUCTION_PLAN_COSTS_FORMAT) return x;
  }
  return null;
}

/** The Los of an OZ: its first part without leading zeros („01.02.0010" → „1"). */
function lotOf(oz: string): string | null {
  const t = (oz.split('.')[0] ?? '').trim();
  if (!t) return null;
  return /^\d+$/.test(t) ? String(Number.parseInt(t, 10)) : t;
}

const sameUnit = (a: string, b: string) => a.replace(/\s+/g, '').replace('m2', 'm²').replace('m3', 'm³').toLowerCase() === b.replace(/\s+/g, '').replace('m2', 'm²').replace('m3', 'm³').toLowerCase();

/**
 * The Leistungsmeldung for one contract. `daten` is the parsed file (a plan, a project file or the
 * cost object itself). The contract's Lose are the first OZ parts of its positions.
 */
export function serviceProgress(data: unknown, agreement: Agreement): ServiceProgressResult {
  const k = findConstructionPlanCosts(data);
  if (!k) return { ok: false, grund: `Keine Leistungsmeldung aus Bauablauf-Studio (${CONSTRUCTION_PLAN_COSTS_FORMAT} nicht gefunden).` };
  const messages: string[] = [];
  const ownLots = new Set(agreement.positionen.map((p) => lotOf(p.oz)).filter((l): l is string => l !== null));
  const lines: ServiceRow[] = [];
  const foreignLots = new Map<string, number>();
  const unknown: string[] = [];
  const raw = Array.isArray(k.leistungsmeldung) ? k.leistungsmeldung : [];
  if (!Array.isArray(k.leistungsmeldung)) messages.push('Angabe „leistungsmeldung" fehlt — kein Leistungsstand.');
  raw.forEach((r: unknown, i) => {
    const z = (r && typeof r === 'object' ? r : {}) as Record<string, unknown>;
    const oz = text(z.oz);
    const lotValue = text(z.los) ? lotOf(text(z.los)) : lotOf(oz);
    if (!oz) {
      messages.push(`Zeile ${i + 1}: ohne OZ — nicht übernommen`);
      return;
    }
    if (lotValue !== null && !ownLots.has(lotValue)) {
      foreignLots.set(lotValue, (foreignLots.get(lotValue) ?? 0) + 1);
      return;
    }
    if (lotValue !== null && lotOf(oz) !== lotValue) {
      messages.push(`${oz}: Los ${text(z.los)} passt nicht zur OZ — nicht übernommen`);
      return;
    }
    const pos = findPosition(agreement.positionen, oz);
    if (!pos) {
      unknown.push(oz);
      return;
    }
    if (lines.some((x) => ozKey(x.oz) === ozKey(pos.oz))) {
      messages.push(`${pos.oz}: zweimal gemeldet — nur die erste Zeile übernommen`);
      return;
    }
    const unit = text(z.einheit);
    if (unit && pos.einheit && !sameUnit(unit, pos.einheit)) {
      messages.push(`${pos.oz}: Einheit im Modell ${unit}, im LV ${pos.einheit} — Mengen nicht vergleichbar, nicht übernommen`);
      return;
    }
    const actual = number(z.istMenge);
    const quantity = number(z.menge);
    if (actual !== null && actual < 0) {
      messages.push(`${pos.oz}: Ist-Menge negativ — nicht übernommen`);
      return;
    }
    const epFile = number(z.ep);
    const unitPrice = pos.ep ?? epFile;
    lines.push({
      oz: pos.oz,
      kurztext: pos.kurztext || text(z.kurztext),
      einheit: pos.einheit || unit,
      lvMenge: pos.menge,
      modellMenge: quantity,
      sollMenge: number(z.sollMenge),
      istMenge: actual,
      prozent: number(z.prozent),
      leistungswert: actual !== null && unitPrice !== null ? round(actual * unitPrice) : null,
      preisAus: actual === null || unitPrice === null ? null : pos.ep !== null ? 'vertrag' : 'datei',
    });
    if (actual !== null && pos.menge !== null && actual > pos.menge) {
      messages.push(`${pos.oz}: gebaut ${actual} ${pos.einheit}, im LV ${pos.menge} — Mehrmenge? Die Aufmaßprüfung entscheidet.`);
    }
  });
  if (unknown.length) messages.push(`OZ, die das Auftrags-LV nicht hat: ${unknown.join(', ')}`);
  for (const [lotValue, n] of foreignLots) messages.push(`Los ${lotValue}: ${n} Zeile(n) gehören nicht zu diesem Auftrag — ausgelassen`);
  const without = agreement.positionen.filter((p) => !lines.some((z) => ozKey(z.oz) === ozKey(p.oz)));
  if (without.length && lines.length) messages.push(`${without.length} Position(en) des Auftrags ohne Meldung (kein Bauteil im Modell?)`);
  const values = lines.map((z) => z.leistungswert).filter((x): x is number => x !== null);
  const weeksRaw = (Array.isArray(k.wochen) ? k.wochen : []).map((w: unknown) =>
    w && typeof w === 'object' ? (w as Record<string, unknown>) : {},
  );
  const withoutDate = weeksRaw.filter((w) => !date(w.von) || !date(w.bis)).length;
  if (withoutDate > 0) messages.push(`${withoutDate} Woche(n) ohne lesbares Datum (von/bis) — nicht in der Zeitachse`);
  const weeks: Week[] = weeksRaw
    .filter((w) => date(w.von) && date(w.bis))
    .map((w) => ({
      kw: text(w.kw),
      von: date(w.von) as string,
      bis: date(w.bis) as string,
      sollBasisKum: number(w.sollBasisKum),
      sollAktuellKum: number(w.sollAktuellKum),
      evKum: number(w.evKum),
      acKum: number(w.acKum),
    }));
  return {
    ok: true,
    stichtag: date(k.stichtag),
    statusdatum: date(k.statusdatum),
    basisplan: text(k.basisplan) || null,
    zeilen: lines,
    leistungswert: values.length ? round(values.reduce((a, b) => a + b, 0)) : null,
    wochen: weeks,
    meldungen: messages,
  };
}
