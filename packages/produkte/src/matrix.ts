/**
 * Produktmatrix: required criteria against candidate products, as a basis for
 * the planner's decision — never the decision itself.
 *
 * Rows are criteria (Merkmal + Anforderung, Pflicht or Wunsch), columns are
 * candidates, a cell says erfüllt / nicht erfüllt / **unklar** with the value it
 * looked at and where that value came from. Three rules carry it:
 *
 *  - **A missing value is not a „no".** No value, no number, no unit, an
 *    incomparable unit, a class without an order the planner gave: `unklar`,
 *    with the reason. Only a value that was read and compared can fail.
 *  - **A value says where it came from** (`Quelle`: Datenblatt with file, page
 *    and line; Herstellertext; Recherche (extern); KI-Vorschlag; Planer) and
 *    when. Everything not typed by the planner starts unconfirmed; the planner
 *    confirms per cell (`PlanerEintrag`).
 *  - **No automatic winner.** The summary counts; a ranking exists only where
 *    the planner gave weights, and ties share a place.
 *
 * Class orders (R9 < R10 < R11, Bfl-s1 vs Cfl-s1 …) are the planner's: the
 * matrix ships `KLASSENORDNUNGEN_LEER`, and without an order only equality is
 * judged. Numbers are compared across units of one dimension (2,5 mm vs 0,3 cm).
 */

import type { Message } from '@lv-studio/wandler';
import { type KeyFigure, readKeyFigures } from './key-figures.js';
import type { ReferenceProduct } from './reference-products.js';

export type MatrixVerdict = 'erfuellt' | 'nicht-erfuellt' | 'unklar';

export const VERDICT_WORD: Readonly<Record<MatrixVerdict, string>> = {
  erfuellt: 'erfüllt',
  'nicht-erfuellt': 'nicht erfüllt',
  unklar: 'unklar',
};

export type SourceKind =
  | 'datenblatt'
  | 'herstellertext'
  | 'recherche-extern'
  | 'ki-vorschlag'
  | 'planer';

export const SOURCE_WORD: Readonly<Record<SourceKind, string>> = {
  datenblatt: 'Datenblatt',
  herstellertext: 'Herstellertext',
  'recherche-extern': 'Recherche (extern)',
  'ki-vorschlag': 'KI-Vorschlag',
  planer: 'Planer',
};

/** Where a value was found. Every field that is not known is `null`, never guessed. */
export interface CandidateSource {
  art: SourceKind;
  /** File the value was read from (data sheet, manufacturer text, research file). */
  datei: string | null;
  /** Sheet of a workbook, where the file is one. */
  blatt: string | null;
  /** 1-based page (PDF). */
  seite: number | null;
  /** 1-based line (text, page) or row (sheet). */
  zeile: number | null;
  /** The address a researcher named. Shown as text; the app never opens it. */
  url: string | null;
  /** The exact words the value was read from. */
  fundstelle: string;
  /** ISO date: when the file was read, the page retrieved or the planner typed it. */
  datum: string | null;
}

export interface CandidateValue {
  merkmal: string;
  /** As written, e.g. „2,5 mm", „R10", „unter 0,10 mm". */
  wert: string;
  zahl: number | null;
  einheit: string | null;
  quelle: CandidateSource;
  /** Only the planner's own values start confirmed. */
  bestaetigt: boolean;
}

export interface ProductCandidate {
  id: string;
  hersteller: string;
  produkt: string;
  /** Where the candidate came from, in words („Datenblatt …", „Recherche-Datei …"). */
  quelle: string;
  url: string | null;
}

export interface CandidateWithValues {
  kandidat: ProductCandidate;
  werte: CandidateValue[];
}

export type Direction = 'mindestens' | 'hoechstens';

export type Requirement =
  /** A number; `richtung: null` = the source stated a value but not whether it is a floor or a ceiling. */
  | { art: 'zahl'; wert: number; einheit: string | null; richtung: Direction | null }
  /** A class; „or better" only through the planner's order for this Merkmal. */
  | { art: 'klasse'; klasse: string }
  /** One of these values. */
  | { art: 'werteliste'; werte: string[] }
  /** Free text — found or left to the planner, never failed automatically. */
  | { art: 'text'; text: string };

export type CriterionOrigin = 'planer' | 'herstellertext' | 'leitfabrikat' | 'datenblatt';

export interface Criterion {
  id: string;
  merkmal: string;
  /** Other names the same property goes by in a source. */
  aliase?: string[];
  anforderung: Requirement;
  /** Pflicht (`true`) or Wunsch (`false`). */
  pflicht: boolean;
  /** The planner's weight for a ranking; `null` = no weight, no ranking from it. */
  gewicht: number | null;
  herkunft: CriterionOrigin;
  /** Where the criterion was read, when it was derived. */
  fundstelle: string | null;
}

/** The planner's word on one cell: confirm, type a value, or decide the verdict. */
export interface PlannerEntry {
  kriteriumId: string;
  kandidatId: string;
  datum: string;
  bestaetigt?: boolean;
  wert?: string;
  einheit?: string | null;
  urteil?: MatrixVerdict;
}

export interface Cell {
  kriteriumId: string;
  kandidatId: string;
  urteil: MatrixVerdict;
  /** The value judged, `null` when none was found. */
  wert: string | null;
  quelle: CandidateSource | null;
  bestaetigt: boolean;
  /** Why — with the numbers, e.g. „2,5 mm < 3 mm (Mindestwert)". */
  grund: string;
  /** Other values for the same Merkmal (other sources), kept visible. */
  weitere: CandidateValue[];
  /** The verdict was set by the planner, not computed. */
  vomPlaner: boolean;
}

export interface Summary {
  kandidatId: string;
  pflicht: number;
  pflichtErfuellt: number;
  pflichtNichtErfuellt: number;
  pflichtUnklar: number;
  wunsch: number;
  wunschErfuellt: number;
  /** Cells with a verdict (erfüllt / nicht erfüllt) that rest on an unconfirmed value. */
  unbestaetigt: number;
  text: string;
}

export interface ProductMatrix {
  kriterien: Criterion[];
  kandidaten: ProductCandidate[];
  /** `zellen[i][j]`: criterion i, candidate j. */
  zellen: Cell[][];
  zusammenfassung: Summary[];
  meldungen: Message[];
}

/** Class orders by Merkmal, weakest first. The planner's; ships empty. */
export type ClassOrders = Readonly<Record<string, readonly string[]>>;
export const CLASS_ORDERS_EMPTY: ClassOrders = Object.freeze({});

export interface MatrixOptions {
  klassenordnungen?: ClassOrders;
  planer?: readonly PlannerEntry[];
}

/* ---------- small helpers ---------- */

export function standardFeature(text: string): string {
  return text.toLowerCase().replace(/\s+/g, ' ').trim();
}

function standardValue(text: string): string {
  return text
    .toLowerCase()
    .replace(/^klasse\s*/, '')
    .replace(/\s+/g, '')
    .trim();
}

/** A stable id: lowercase, umlauts spelled out, anything else a hyphen. */
export function slug(text: string): string {
  return (
    text
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'x'
  );
}

const NUMBER_FORMAT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 4 });
export function numberText(n: number): string {
  return NUMBER_FORMAT.format(n);
}

/** The single number in a value; `null` for none or several („30 x 60"). */
export function numberFromValue(value: string): number | null {
  const all = value.match(/\d+(?:[.,]\d+)?/g) ?? [];
  if (all.length !== 1) return null;
  return Number((all[0] as string).replace(',', '.'));
}

const UPPER_LIMIT = /(?:^|\s)(?:unter|kleiner|bis|max\.?|maximal|höchstens)\s|[<≤]/i;
const LOWER_LIMIT = /(?:^|\s)(?:über|größer|ab|mind\.?|mindestens)\s|[>≥]/i;

/** Whether a value states a bound rather than a value („unter 0,10 mm"). */
function bound(value: string): 'ober' | 'unter' | null {
  if (UPPER_LIMIT.test(value)) return 'ober';
  if (LOWER_LIMIT.test(value)) return 'unter';
  return null;
}

/** Units of one dimension, with the factor to its base. A unit not listed is only equal to itself. */
const UNITS: Readonly<Record<string, readonly [string, number]>> = {
  mm: ['länge', 1],
  cm: ['länge', 10],
  dm: ['länge', 100],
  m: ['länge', 1000],
  g: ['masse', 1],
  kg: ['masse', 1000],
  'g/m²': ['flächengewicht', 1],
  'kg/m²': ['flächengewicht', 1000],
  'ml/m²': ['verbrauch', 1],
  'l/m²': ['verbrauch', 1000],
  db: ['pegel', 1],
  '%': ['anteil', 1],
};

function normalisedUnit(e: string): string {
  return e.trim().replace(/m2\b/g, 'm²').toLowerCase();
}

/** Factor that turns a value in `von` into `nach`, or `null` when they do not compare. */
export function conversion(from: string, after: string): number | null {
  const a = normalisedUnit(from);
  const b = normalisedUnit(after);
  if (a === b) return 1;
  const ea = UNITS[a];
  const eb = UNITS[b];
  if (!ea || !eb || ea[0] !== eb[0]) return null;
  return ea[1] / eb[1];
}

/** The requirement in words, e.g. „mindestens 3 mm", „R10 oder besser". */
export function requirementText(a: Requirement, order?: readonly string[]): string {
  switch (a.art) {
    case 'zahl': {
      const w = `${numberText(a.wert)}${a.einheit ? ` ${a.einheit}` : ''}`;
      if (a.richtung === 'mindestens') return `mindestens ${w}`;
      if (a.richtung === 'hoechstens') return `höchstens ${w}`;
      return w;
    }
    case 'klasse':
      return order?.some((k) => standardValue(k) === standardValue(a.klasse))
        ? `${a.klasse} oder besser`
        : a.klasse;
    case 'werteliste':
      return a.werte.join(' oder ');
    case 'text':
      return a.text;
  }
}

/* ---------- comparing one value ---------- */

export interface Comparison {
  urteil: MatrixVerdict;
  grund: string;
}

interface ValueDetail {
  wert: string;
  zahl: number | null;
  einheit: string | null;
}

function compareNumber(a: Extract<Requirement, { art: 'zahl' }>, v: ValueDetail): Comparison {
  const number = v.zahl ?? numberFromValue(v.wert);
  if (number === null) return { urteil: 'unklar', grund: `kein Zahlenwert lesbar in „${v.wert}"` };
  let value = number;
  if (a.einheit !== null || v.einheit !== null) {
    if (a.einheit === null || v.einheit === null) {
      return {
        urteil: 'unklar',
        grund: `Einheit fehlt (${v.einheit === null ? 'beim Wert' : 'bei der Anforderung'})`,
      };
    }
    const f = conversion(v.einheit, a.einheit);
    if (f === null) {
      return {
        urteil: 'unklar',
        grund: `${v.einheit} ist nicht mit ${a.einheit} vergleichbar`,
      };
    }
    value = number * f;
  }
  const e = a.einheit ? ` ${a.einheit}` : '';
  const actual = `${numberText(value)}${e}`;
  const target = `${numberText(a.wert)}${e}`;
  const eps = 1e-9 * Math.max(1, Math.abs(a.wert));
  const gl = Math.abs(value - a.wert) <= eps;
  const limit = bound(v.wert);
  if (a.richtung === null) {
    if (gl && limit === null) return { urteil: 'erfuellt', grund: `${actual} = ${target}` };
    return {
      urteil: 'unklar',
      grund: `${v.wert} gegen ${target}: ob Mindest- oder Höchstwert, ist nicht festgelegt`,
    };
  }
  if (a.richtung === 'mindestens') {
    if (limit === 'ober') {
      return {
        urteil: 'unklar',
        grund: `„${v.wert}" nennt nur eine Obergrenze (Mindestwert ${target})`,
      };
    }
    if (value >= a.wert - eps)
      return { urteil: 'erfuellt', grund: `${actual} ≥ ${target} (Mindestwert)` };
    if (limit === 'unter') {
      return {
        urteil: 'unklar',
        grund: `„${v.wert}" nennt nur eine Untergrenze (Mindestwert ${target})`,
      };
    }
    return { urteil: 'nicht-erfuellt', grund: `${actual} < ${target} (Mindestwert)` };
  }
  if (limit === 'unter') {
    return {
      urteil: 'unklar',
      grund: `„${v.wert}" nennt nur eine Untergrenze (Höchstwert ${target})`,
    };
  }
  if (value <= a.wert + eps) return { urteil: 'erfuellt', grund: `${actual} ≤ ${target} (Höchstwert)` };
  if (limit === 'ober') {
    return {
      urteil: 'unklar',
      grund: `„${v.wert}" nennt nur eine Obergrenze (Höchstwert ${target})`,
    };
  }
  return { urteil: 'nicht-erfuellt', grund: `${actual} > ${target} (Höchstwert)` };
}

/** One value against one requirement. */
export function compare(a: Requirement, v: ValueDetail, order?: readonly string[]): Comparison {
  switch (a.art) {
    case 'zahl':
      return compareNumber(a, v);
    case 'klasse': {
      const actual = standardValue(v.wert);
      const target = standardValue(a.klasse);
      if (actual === target) return { urteil: 'erfuellt', grund: `${v.wert} = ${a.klasse}` };
      if (!order || order.length === 0) {
        return {
          urteil: 'unklar',
          grund: `${v.wert} gegen ${a.klasse}: keine Reihenfolge der Klassen hinterlegt`,
        };
      }
      const standard = order.map(standardValue);
      const i = standard.indexOf(actual);
      const j = standard.indexOf(target);
      if (i < 0 || j < 0) {
        return {
          urteil: 'unklar',
          grund: `${i < 0 ? v.wert : a.klasse} steht nicht in der hinterlegten Reihenfolge`,
        };
      }
      return i > j
        ? {
            urteil: 'erfuellt',
            grund: `${v.wert} besser als ${a.klasse} (Reihenfolge des Planers)`,
          }
        : {
            urteil: 'nicht-erfuellt',
            grund: `${v.wert} schwächer als ${a.klasse} (Reihenfolge des Planers)`,
          };
    }
    case 'werteliste': {
      const actual = standardValue(v.wert);
      if (a.werte.some((w) => standardValue(w) === actual)) {
        return { urteil: 'erfuellt', grund: `${v.wert} steht in der Liste` };
      }
      return {
        urteil: 'nicht-erfuellt',
        grund: `${v.wert} steht nicht in der Liste (${a.werte.join(', ')})`,
      };
    }
    case 'text': {
      const actual = standardValue(v.wert);
      // „PVC-frei: ja" — a stated yes or no under the criterion's own Merkmal.
      if (/^(ja|vorhanden|gegeben|erfüllt)$/.test(actual))
        return { urteil: 'erfuellt', grund: `angegeben: ${v.wert}` };
      if (/^(nein|nicht(vorhanden|gegeben|erfüllt))$/.test(actual)) {
        return { urteil: 'nicht-erfuellt', grund: `angegeben: ${v.wert}` };
      }
      const target = standardValue(a.text);
      if (actual !== '' && (actual.includes(target) || target.includes(actual))) {
        return { urteil: 'erfuellt', grund: `„${v.wert}" enthält „${a.text}"` };
      }
      return { urteil: 'unklar', grund: 'Freitext — vom Planer zu beurteilen' };
    }
  }
}

/* ---------- the matrix ---------- */

function fits(k: Criterion, feature: string): boolean {
  const m = standardFeature(feature);
  return standardFeature(k.merkmal) === m || (k.aliase ?? []).some((a) => standardFeature(a) === m);
}

function orderFor(k: Criterion, orders: ClassOrders): readonly string[] | undefined {
  const key = Object.keys(orders).find((m) => fits(k, m));
  return key ? orders[key] : undefined;
}

function plannerSource(e: PlannerEntry): CandidateSource {
  return {
    art: 'planer',
    datei: null,
    blatt: null,
    seite: null,
    zeile: null,
    url: null,
    fundstelle: e.wert ?? '',
    datum: e.datum,
  };
}

function buildCell(
  k: Criterion,
  candidate: CandidateWithValues,
  order: readonly string[] | undefined,
  entries: readonly PlannerEntry[],
): Cell {
  const base = { kriteriumId: k.id, kandidatId: candidate.kandidat.id };
  let values = candidate.werte.filter((w) => fits(k, w.merkmal));
  // Free text may stand under another heading („Bindemittel: … Silikat …"): a find counts, a miss does not.
  if (values.length === 0 && k.anforderung.art === 'text') {
    const target = standardValue(k.anforderung.text);
    values = candidate.werte.filter((w) => standardValue(w.wert).includes(target));
  }
  const own = [...entries].reverse().find((e) => e.wert !== undefined);
  const verdictEntry = [...entries].reverse().find((e) => e.urteil !== undefined);
  const confirmed = entries.some((e) => e.bestaetigt === true);

  if (own?.wert !== undefined) {
    const ownValue: CandidateValue = {
      merkmal: k.merkmal,
      wert: own.wert,
      zahl: numberFromValue(own.wert),
      einheit: own.einheit ?? null,
      quelle: plannerSource(own),
      bestaetigt: true,
    };
    values = [ownValue, ...values.filter((w) => w.quelle.art !== 'planer')];
  }

  let cell: Cell;
  if (values.length === 0) {
    cell = {
      ...base,
      urteil: 'unklar',
      wert: null,
      quelle: null,
      bestaetigt: false,
      grund: 'kein Wert gefunden',
      weitere: [],
      vomPlaner: false,
    };
  } else {
    // The planner's value decides; otherwise confirmed values before unconfirmed ones.
    const decisive =
      values[0]?.quelle.art === 'planer'
        ? [values[0]]
        : values.some((w) => w.bestaetigt)
          ? values.filter((w) => w.bestaetigt)
          : values;
    const verdicts = decisive.map((w) => ({ w, v: compare(k.anforderung, w, order) }));
    const clear = verdicts.filter((u) => u.v.urteil !== 'unklar');
    const kinds = new Set(clear.map((u) => u.v.urteil));
    let chosen: (typeof verdicts)[number];
    let verdict: MatrixVerdict;
    let reason: string;
    if (k.anforderung.art === 'text' && clear.length > 0) {
      chosen = clear[0] as (typeof verdicts)[number];
      verdict = chosen.v.urteil;
      reason = chosen.v.grund;
    } else if (kinds.size > 1) {
      chosen = verdicts[0] as (typeof verdicts)[number];
      verdict = 'unklar';
      reason = `Quellen widersprechen sich: ${verdicts
        .map((u) => `${u.w.wert} (${SOURCE_WORD[u.w.quelle.art]}: ${VERDICT_WORD[u.v.urteil]})`)
        .join('; ')}`;
    } else if (clear.length > 0) {
      chosen = clear[0] as (typeof verdicts)[number];
      verdict = chosen.v.urteil;
      reason = chosen.v.grund;
    } else {
      chosen = verdicts[0] as (typeof verdicts)[number];
      verdict = 'unklar';
      reason = chosen.v.grund;
    }
    cell = {
      ...base,
      urteil: verdict,
      wert: chosen.w.wert,
      quelle: chosen.w.quelle,
      bestaetigt: chosen.w.bestaetigt,
      grund: reason,
      weitere: values.filter((w) => w !== chosen.w),
      vomPlaner: false,
    };
  }
  if (confirmed) cell.bestaetigt = true;
  if (verdictEntry?.urteil) {
    cell.grund = `vom Planer entschieden (${verdictEntry.datum}); berechnet: ${VERDICT_WORD[cell.urteil]} — ${cell.grund}`;
    cell.urteil = verdictEntry.urteil;
    cell.bestaetigt = true;
    cell.vomPlaner = true;
  }
  return cell;
}

function summarise(
  criteria: readonly Criterion[],
  cells: readonly Cell[][],
  j: number,
  candidateId: string,
): Summary {
  const z: Summary = {
    kandidatId: candidateId,
    pflicht: 0,
    pflichtErfuellt: 0,
    pflichtNichtErfuellt: 0,
    pflichtUnklar: 0,
    wunsch: 0,
    wunschErfuellt: 0,
    unbestaetigt: 0,
    text: '',
  };
  criteria.forEach((k, i) => {
    const c = cells[i]?.[j] as Cell;
    if (c.urteil !== 'unklar' && !c.bestaetigt) z.unbestaetigt += 1;
    if (k.pflicht) {
      z.pflicht += 1;
      if (c.urteil === 'erfuellt') z.pflichtErfuellt += 1;
      else if (c.urteil === 'nicht-erfuellt') z.pflichtNichtErfuellt += 1;
      else z.pflichtUnklar += 1;
    } else {
      z.wunsch += 1;
      if (c.urteil === 'erfuellt') z.wunschErfuellt += 1;
    }
  });
  const parts = [
    `Pflicht erfüllt ${z.pflichtErfuellt}/${z.pflicht}`,
    `unklar ${z.pflichtUnklar}`,
    `nicht erfüllt ${z.pflichtNichtErfuellt}`,
  ];
  if (z.wunsch > 0) parts.push(`Wunsch erfüllt ${z.wunschErfuellt}/${z.wunsch}`);
  if (z.unbestaetigt > 0) parts.push(`${z.unbestaetigt} Urteil(e) auf unbestätigten Werten`);
  z.text = parts.join(' · ');
  return z;
}

/** Criteria × candidates → the matrix. Pure; nothing is chosen. */
export function productMatrix(
  criteria: readonly Criterion[],
  candidates: readonly CandidateWithValues[],
  options: MatrixOptions = {},
): ProductMatrix {
  const orders = options.klassenordnungen ?? CLASS_ORDERS_EMPTY;
  const planner = options.planer ?? [];
  const messages: Message[] = [];

  const ids = new Set<string>();
  const ks: Criterion[] = criteria.map((k) => {
    let id = k.id;
    for (let n = 2; ids.has(id); n += 1) id = `${k.id}-${n}`;
    if (id !== k.id)
      messages.push({
        art: 'unklar',
        text: `Kriterium-ID „${k.id}" doppelt — als „${id}" geführt.`,
      });
    ids.add(id);
    return id === k.id ? k : { ...k, id };
  });
  const kids = new Set<string>();
  for (const c of candidates) {
    if (kids.has(c.kandidat.id)) {
      messages.push({ art: 'unklar', text: `Kandidat-ID „${c.kandidat.id}" doppelt.` });
    }
    kids.add(c.kandidat.id);
  }
  for (const e of planner) {
    if (!ids.has(e.kriteriumId) || !kids.has(e.kandidatId)) {
      messages.push({
        art: 'verworfen',
        text: `Planer-Eintrag für ${e.kriteriumId} / ${e.kandidatId}: Kriterium oder Kandidat nicht in der Matrix.`,
      });
    }
  }
  for (const k of ks) {
    if (k.anforderung.art === 'zahl' && k.anforderung.richtung === null) {
      messages.push({
        art: 'unklar',
        text: `${k.merkmal}: ${requirementText(k.anforderung)} — Mindest- oder Höchstwert ist nicht festgelegt; nur Gleichheit wird beurteilt.`,
      });
    }
    if (k.anforderung.art === 'klasse' && !orderFor(k, orders)) {
      messages.push({
        art: 'info',
        text: `${k.merkmal}: keine Reihenfolge der Klassen hinterlegt — nur gleiche Klasse gilt als erfüllt, jede andere ist unklar.`,
      });
    }
  }

  const cells = ks.map((k) => {
    const order = orderFor(k, orders);
    return candidates.map((c) =>
      buildCell(
        k,
        c,
        order,
        planner.filter((e) => e.kriteriumId === k.id && e.kandidatId === c.kandidat.id),
      ),
    );
  });
  const summary = candidates.map((c, j) => summarise(ks, cells, j, c.kandidat.id));
  return {
    kriterien: ks,
    kandidaten: candidates.map((c) => c.kandidat),
    zellen: cells,
    zusammenfassung: summary,
    meldungen: messages,
  };
}

/* ---------- ranking, only by the planner's weights ---------- */

export interface Place {
  kandidatId: string;
  /** Sum of the weights of fulfilled criteria. */
  punkte: number;
  /** Of which rest on unconfirmed values. */
  punkteUnbestaetigt: number;
  /** Sum of all weights. */
  moeglich: number;
  /** Weight of criteria that are unklar for this candidate. */
  offen: number;
  /** 1-based; equal points share a place. */
  rang: number;
  /** A Pflicht criterion is „nicht erfüllt". Stated, not filtered. */
  pflichtVerfehlt: boolean;
}

export interface Ranking {
  angewendet: boolean;
  grund: string;
  plaetze: Place[];
  /** Criteria without a weight, left out of the points. */
  ohneGewicht: string[];
}

/**
 * A ranking by the planner's stated weights. With no weight set there is none
 * (`angewendet: false`) — every criterion is null by default. Not a winner:
 * equal points share a place, unclear weight is shown, unmet Pflicht is flagged.
 */
export function ranking(matrix: ProductMatrix): Ranking {
  const weighted = matrix.kriterien
    .map((k, i) => ({ k, i }))
    .filter(({ k }) => k.gewicht !== null && k.gewicht > 0);
  const withoutWeight = matrix.kriterien.filter((k) => k.gewicht === null).map((k) => k.id);
  if (weighted.length === 0) {
    return {
      angewendet: false,
      grund: 'Keine Gewichte gesetzt — es gibt keine Rangfolge. Die Zusammenfassung zählt nur.',
      plaetze: [],
      ohneGewicht: withoutWeight,
    };
  }
  const possible = weighted.reduce((s, { k }) => s + (k.gewicht as number), 0);
  const raw = matrix.kandidaten.map((c, j) => {
    let points = 0;
    let pointsUnconfirmed = 0;
    let open = 0;
    for (const { k, i } of weighted) {
      const z = matrix.zellen[i]?.[j] as Cell;
      if (z.urteil === 'erfuellt') {
        points += k.gewicht as number;
        if (!z.bestaetigt) pointsUnconfirmed += k.gewicht as number;
      } else if (z.urteil === 'unklar') open += k.gewicht as number;
    }
    const requiredMissed = matrix.kriterien.some(
      (k, i) => k.pflicht && matrix.zellen[i]?.[j]?.urteil === 'nicht-erfuellt',
    );
    return {
      kandidatId: c.id,
      punkte: points,
      punkteUnbestaetigt: pointsUnconfirmed,
      moeglich: possible,
      offen: open,
      rang: 0,
      pflichtVerfehlt: requiredMissed,
    };
  });
  const sorted = [...raw].sort((a, b) => b.punkte - a.punkte);
  sorted.forEach((p, n) => {
    const before = sorted[n - 1];
    p.rang = before && before.punkte === p.punkte ? before.rang : n + 1;
  });
  return {
    angewendet: true,
    grund: `Nach den Gewichten des Planers (${weighted.length} von ${matrix.kriterien.length} Kriterien gewichtet).`,
    plaetze: sorted,
    ohneGewicht: withoutWeight,
  };
}

/** Weights from a returned sheet applied to the criteria (immutable). */
export function applyWeights(
  criteria: readonly Criterion[],
  weights: Readonly<Record<string, number | null>>,
): Criterion[] {
  return criteria.map((k) => (k.id in weights ? { ...k, gewicht: weights[k.id] ?? null } : k));
}

/* ---------- criteria from what is already there ---------- */

const CLASSES = new Set(
  [
    'Rutschhemmung',
    'Brandverhalten',
    'Emissionsklasse',
    'Abriebgruppe',
    'Nassabriebklasse',
    'Deckvermögen',
    'Nutzungsklasse',
  ].map(standardFeature),
);
const VALUE_LIST = new Set(['Glanzgrad'].map(standardFeature));

function directionFrom(value: string): Direction | null {
  const s = bound(value);
  return s === 'ober' ? 'hoechstens' : s === 'unter' ? 'mindestens' : null;
}

/** A Kennwert → the requirement it states. The direction is read („unter"), never assumed. */
export function requirementFromKeyFigure(k: KeyFigure): Requirement {
  const m = standardFeature(k.merkmal);
  if (CLASSES.has(m)) return { art: 'klasse', klasse: k.wert.replace(/^Klasse\s*/i, '').trim() };
  if (VALUE_LIST.has(m)) return { art: 'werteliste', werte: [k.wert] };
  if (k.zahl !== null && numberFromValue(k.wert) !== null) {
    return { art: 'zahl', wert: k.zahl, einheit: k.einheit, richtung: directionFrom(k.wert) };
  }
  return { art: 'text', text: k.wert };
}

function featureFor(k: KeyFigure): string {
  // Each „…frei" claim is its own row; a single „Eigenschaft" row would hold only one of them.
  return standardFeature(k.merkmal) === 'eigenschaft' ? k.wert : k.merkmal;
}

function criterionFromKeyFigure(
  k: KeyFigure,
  provenance: CriterionOrigin,
  foundAt: string | null,
): Criterion {
  const feature = featureFor(k);
  const requirement = requirementFromKeyFigure(k);
  return {
    id: slug(`${feature}-${requirementText(requirement)}`),
    merkmal: feature,
    aliase: feature !== k.merkmal ? [k.merkmal] : undefined,
    anforderung: requirement,
    pflicht: true,
    gewicht: null,
    herkunft: provenance,
    fundstelle: foundAt ?? k.fundstelle,
  };
}

function unique(ks: Criterion[]): Criterion[] {
  const seen = new Set<string>();
  return ks.filter((k) => {
    if (seen.has(k.id)) return false;
    seen.add(k.id);
    return true;
  });
}

/**
 * Criteria from the Kennwerte of a neutralised (or any) text. Colour and
 * consumption are not criteria (0027 §2) and stay out. All start Pflicht,
 * without a weight; a number without „unter"/„mindestens" has no direction.
 */
export function criteriaFromKeyFigures(
  keyFigures: readonly KeyFigure[],
  provenance: CriterionOrigin = 'herstellertext',
): Criterion[] {
  return unique(
    keyFigures.filter((k) => k.kriterium).map((k) => criterionFromKeyFigure(k, provenance, null)),
  );
}

/**
 * Criteria of one Leitfabrikat row: each written criterion is read with
 * `kennwerteLesen`; one that yields nothing stays free text under its own words.
 */
export function criteriaFromReferenceProduct(l: ReferenceProduct): Criterion[] {
  const where = `Leitfabrikat-Liste${l.zeile !== null ? ` Zeile ${l.zeile}` : ''}: ${l.produkt || l.hersteller}`;
  const out: Criterion[] = [];
  for (const text of l.kriterien) {
    const read = readKeyFigures(text).filter((k) => k.kriterium);
    if (read.length > 0) {
      for (const k of read)
        out.push(criterionFromKeyFigure(k, 'leitfabrikat', `${where} — „${text}"`));
    } else {
      out.push({
        id: slug(text),
        merkmal: text,
        anforderung: { art: 'text', text },
        pflicht: true,
        gewicht: null,
        herkunft: 'leitfabrikat',
        fundstelle: `${where} — „${text}"`,
      });
    }
  }
  for (const k of l.kennwerte) out.push(criterionFromKeyFigure(k, 'leitfabrikat', where));
  return unique(out);
}
