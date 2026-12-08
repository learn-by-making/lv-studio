/**
 * The index chain (4d3): which construction price index series indexes a price.
 *
 * The own settings hold every series read in (Destatis table 61261: overall per building type,
 * series per trade) or typed by hand. Which one applies is decided by a chain; the first stage that
 * is set wins:
 *
 * 1. **Projekt · Gewerk** — the project's choice for this Gewerk;
 * 2. **eigene Einstellung · Gewerk** — the own choice for this Gewerk, in every project;
 * 3. **Projekt · Bauwerksart** — the project's overall series (its building type);
 * 4. **eigener Standard** — the own overall index.
 *
 * In the Default settings everything is empty, so only a Standard the planner sets applies, and no
 * Gewerk is assigned. Every indexed price names its series and the stage it came from; where a
 * Gewerk series applies, its distance to the overall index stands beside it, because some trades
 * move very differently from the whole. A stage that names a series the own settings no longer
 * hold is passed over **and said** — never silently.
 *
 * Prices are stored as offered with their date; indexing happens when they are read, so a series
 * entered later makes every earlier price right without touching it.
 */
import type { IndexSettings, IndexSeries, PriceDatabaseData, PriceIndex } from './types.js';
import { emptyIndexSettings } from './types.js';

export type IndexTier = 'projekt-gewerk' | 'eigene-gewerk' | 'projekt-bauwerksart' | 'eigene-standard';

/** Label form (switch, origin, column head): `default · eigene · projekt`. */
export const TIER_TAG: Readonly<Record<IndexTier, string>> = {
  'projekt-gewerk': 'projekt · Gewerk',
  'eigene-gewerk': 'eigene · Gewerk',
  'projekt-bauwerksart': 'projekt · Bauwerksart',
  'eigene-standard': 'eigene · Standard',
};

/** Sentence form (Rechenweg, tips): „Projekteinstellung", „eigene Einstellung". */
export const TIER_SENTENCE: Readonly<Record<IndexTier, string>> = {
  'projekt-gewerk': 'Projekteinstellung · Gewerk',
  'eigene-gewerk': 'eigene Einstellung · Gewerk',
  'projekt-bauwerksart': 'Projekteinstellung · Bauwerksart',
  'eigene-standard': 'eigene Einstellung · Standard',
};

/**
 * The project's part of the chain, kept in the project (`werkzeuge.preisindex` of the stack): series
 * keys of the own settings. Empty by default — a project that says nothing takes the own settings.
 */
export interface ProjectIndexChoice {
  /** Projekt · Bauwerksart: the overall series of this project; `null` = not set. */
  bauwerksart: string | null;
  /** Projekt · Gewerk: Gewerk name → series key. */
  gewerke: Record<string, string>;
}

export function emptyProjectIndexChoice(): ProjectIndexChoice {
  return { bauwerksart: null, gewerke: {} };
}

const isText = (x: unknown): x is string => typeof x === 'string';
const isNumber = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

function readAssignment(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((x): x is [string, string] => isText(x[1]) && x[0].trim() !== ''));
}

/** A project's choice as stored; anything that does not fit is left out, never repaired. */
export function readProjectIndexChoice(raw: unknown): ProjectIndexChoice {
  if (!raw || typeof raw !== 'object') return emptyProjectIndexChoice();
  const o = raw as Partial<ProjectIndexChoice>;
  return { bauwerksart: isText(o.bauwerksart) ? o.bauwerksart : null, gewerke: readAssignment(o.gewerke) };
}

function readValues(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((x): x is [string, number] => isNumber(x[1]) && x[1] > 0));
}

/** The key of a series typed by hand: its name. */
export function manualKey(name: string): string {
  return `hand:${name.trim()}`;
}

/** A series of the own settings from a Preisindex (typed, or one Destatis series). */
export function asSeries(index: PriceIndex, keyText = manualKey(index.name)): IndexSeries {
  return { schluessel: keyText, name: index.name, quelle: index.quelle, werte: { ...index.werte } };
}

/**
 * The index part of a stored database. A `/1` file had one series (`index`): it becomes the only
 * series and the Standard, so a `/1` database indexes exactly as with its one series.
 */
export function readIndexSettings(o: { indizes?: unknown; index?: unknown }): IndexSettings {
  if (o.indizes && typeof o.indizes === 'object') {
    const raw = o.indizes as Partial<IndexSettings>;
    const seriesList = (Array.isArray(raw.reihen) ? raw.reihen : [])
      .filter((r) => r && isText(r.schluessel) && isText(r.name))
      .map((r) => ({ schluessel: r.schluessel, name: r.name, quelle: isText(r.quelle) ? r.quelle : '', werte: readValues(r.werte) }));
    return {
      reihen: seriesList,
      standard: isText(raw.standard) ? raw.standard : null,
      gewerke: readAssignment(raw.gewerke),
    };
  }
  const old = o.index as Partial<PriceIndex> | null | undefined;
  if (old && isText(old.name) && old.werte && typeof old.werte === 'object') {
    const series = asSeries({ name: old.name, quelle: isText(old.quelle) ? old.quelle : '', werte: readValues(old.werte) });
    return { reihen: [series], standard: series.schluessel, gewerke: {} };
  }
  return emptyIndexSettings();
}

/* ---------------- keeping the series ---------------- */

/**
 * Add or replace series (by key). The first series of an empty setting becomes the Standard — one
 * series is the index, as before; with more, the planner chooses.
 */
export function setSeries(on: IndexSettings, fresh: readonly IndexSeries[]): IndexSettings {
  const keys = new Set(fresh.map((r) => r.schluessel));
  const seriesList = [...on.reihen.filter((r) => !keys.has(r.schluessel)), ...fresh];
  const defaultValue = on.standard ?? (on.reihen.length === 0 && fresh.length === 1 ? (fresh[0] as IndexSeries).schluessel : null);
  return { ...on, reihen: seriesList, standard: defaultValue };
}

/** Remove a series; the Standard and Gewerk assignments that named it are cleared with it. */
export function removeSeries(on: IndexSettings, keyText: string): { ein: IndexSettings; geloest: string[] } {
  const solved = Object.entries(on.gewerke)
    .filter(([, k]) => k === keyText)
    .map(([g]) => g);
  return {
    ein: {
      reihen: on.reihen.filter((r) => r.schluessel !== keyText),
      standard: on.standard === keyText ? null : on.standard,
      gewerke: Object.fromEntries(Object.entries(on.gewerke).filter(([, k]) => k !== keyText)),
    },
    geloest: solved,
  };
}

/** Folded Gewerk name: „ Malerarbeiten" and „malerarbeiten" are one Gewerk. */
export function tradeKey(trade: string): string {
  return trade.trim().toLocaleLowerCase('de-DE');
}

/** Set (or with `null` take back) a Gewerk's series in an assignment, one entry per folded name. */
export function assignTrade(assignment: Readonly<Record<string, string>>, trade: string, keyText: string | null): Record<string, string> {
  const g = tradeKey(trade);
  const without = Object.fromEntries(Object.entries(assignment).filter(([name]) => tradeKey(name) !== g));
  return keyText === null || trade.trim() === '' ? without : { ...without, [trade.trim()]: keyText };
}

function assigned(assignment: Readonly<Record<string, string>>, trade: string | null): string | null {
  if (!trade || trade.trim() === '') return null;
  const g = tradeKey(trade);
  for (const [name, k] of Object.entries(assignment)) if (tradeKey(name) === g) return k;
  return null;
}

/* ---------------- the chain ---------------- */

export interface ChosenSeries {
  reihe: IndexSeries;
  stufe: IndexTier;
}

export interface SeriesChoice {
  /** The series that indexes; `null` = no stage set — prices as offered. */
  gilt: ChosenSeries | null;
  /** Where a Gewerk series applies: the overall series beside it (stage 3 or 4), or `null` when none is set. */
  gesamt: ChosenSeries | null;
  /** Stages that name a series the own settings do not hold: passed over, said. */
  uebergangen: string[];
}

export interface IndexContext {
  /** The Gewerk of the price (its source), else of the open Spur. */
  gewerk?: string | null;
  /** The open project's part of the chain; absent = no project open. */
  projekt?: ProjectIndexChoice | null;
}

/** Which series applies to a price of this Gewerk: the first stage that is set wins. */
export function chooseSeries(on: IndexSettings, context: IndexContext = {}): SeriesChoice {
  const skipped: string[] = [];
  const find = (tier: IndexTier, keyText: string | null): ChosenSeries | null => {
    if (keyText === null) return null;
    const series = on.reihen.find((r) => r.schluessel === keyText);
    if (!series) {
      skipped.push(`${TIER_SENTENCE[tier]}: Reihe „${keyText.replace(/^(hand|destatis):/, '')}“ fehlt in den eigenen Einstellungen — übergangen`);
      return null;
    }
    return { reihe: series, stufe: tier };
  };
  const p = context.projekt ?? null;
  const trade = context.gewerk ?? null;
  const tradeSeries =
    (p ? find('projekt-gewerk', assigned(p.gewerke, trade)) : null) ?? find('eigene-gewerk', assigned(on.gewerke, trade));
  const total = (p ? find('projekt-bauwerksart', p.bauwerksart) : null) ?? find('eigene-standard', on.standard);
  if (tradeSeries && total?.reihe.schluessel !== tradeSeries.reihe.schluessel) return { gilt: tradeSeries, gesamt: total, uebergangen: skipped };
  // The Gewerk names the overall series itself: it is the overall index, without a distance to itself.
  if (tradeSeries) return { gilt: tradeSeries, gesamt: null, uebergangen: skipped };
  return { gilt: total, gesamt: null, uebergangen: skipped };
}

/** Is any series set that could apply (a Standard, or a Gewerk assignment)? */
export function indexSet(on: IndexSettings, project?: ProjectIndexChoice | null): boolean {
  return (
    on.standard !== null ||
    Object.keys(on.gewerke).length > 0 ||
    (project != null && (project.bauwerksart !== null || Object.keys(project.gewerke).length > 0))
  );
}

/* ---------------- indexing with one series ---------------- */

/**
 * The year and quarter of a price level: a date (`2024-05-13` → 2024, Q2), a quarter (`2024-Q2`) or
 * a year (`2024`, quarter unknown). Anything else is no price level.
 */
export function priceLevelParts(state: string | null): { jahr: number; quartal: number | null } | null {
  if (!state) return null;
  const q = /^(\d{4})-Q([1-4])$/.exec(state);
  if (q) return { jahr: Number(q[1]), quartal: Number(q[2]) };
  const d = /^(\d{4})-(\d{2})-\d{2}$/.exec(state);
  if (d) return { jahr: Number(d[1]), quartal: Math.floor((Number(d[2]) - 1) / 3) + 1 };
  const j = /^(\d{4})$/.exec(state);
  return j ? { jahr: Number(j[1]), quartal: null } : null;
}

/**
 * The index value for a price level: the quarter where the series has quarters and the level names
 * one, the year where the series has annual values, else — quarter unknown — the mean of the four
 * quarters of that year, said in the label. `null` when the series does not cover it.
 */
function indexValue(values: Readonly<Record<string, number>>, year: number, quarter: number | null): { wert: number; label: string } | null {
  if (quarter !== null && values[`${year}-Q${quarter}`] !== undefined) return { wert: values[`${year}-Q${quarter}`] as number, label: `${year}/Q${quarter}` };
  if (values[String(year)] !== undefined) return { wert: values[String(year)] as number, label: String(year) };
  const q = [1, 2, 3, 4].map((n) => values[`${year}-Q${n}`]);
  if (quarter === null && q.every((x) => x !== undefined)) {
    return { wert: Math.round(((q as number[]).reduce((a, b) => a + b, 0) / 4) * 100) / 100, label: `Jahresmittel ${year}` };
  }
  return null;
}

/** The target: the latest quarter of the target year the series has, else its annual value. */
function targetValue(values: Readonly<Record<string, number>>, targetYear: number): { wert: number; label: string } | null {
  for (const n of [4, 3, 2, 1]) {
    const w = values[`${targetYear}-Q${n}`];
    if (w !== undefined) return { wert: w, label: `${targetYear}/Q${n}` };
  }
  const w = values[String(targetYear)];
  return w !== undefined ? { wert: w, label: String(targetYear) } : null;
}

type IndexFactor =
  | { ok: true; von: { wert: number; label: string }; nach: { wert: number; label: string } }
  | { ok: false; fehlt: string };

function factor(values: Readonly<Record<string, number>>, parts: { jahr: number; quartal: number | null }, targetYear: number): IndexFactor {
  const from = indexValue(values, parts.jahr, parts.quartal);
  const after = targetValue(values, targetYear);
  if (from === null || after === null || from.wert === 0) {
    return { ok: false, fehlt: from === null ? (parts.quartal ? `${parts.jahr}/Q${parts.quartal}` : String(parts.jahr)) : String(targetYear) };
  }
  return { ok: true, von: from, nach: after };
}

const MONEY = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const NUMBER = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const PERCENT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const vz = (n: number) => `${n >= 0 ? '+' : ''}${PERCENT.format(n)} %`;

export interface IndexResult {
  /** The indexed price, or the EP as offered. */
  preis: number;
  /** The Rechenweg, or why not indexed; `null` when no index is set at all (prices as offered). */
  text: string | null;
  indexiert: boolean;
  /** The series and stage that applied, where one did. */
  reihe: ChosenSeries | null;
  /** „Gewerk +6,8 % gegenüber gesamt", or why no comparison; `null` when the overall index itself applied. */
  abstand: string | null;
}

/**
 * One price through the chain to `zielJahr`. The Rechenweg names the series and its stage:
 * „12,00 € × 131,5 / 118,2 = +11,3 % (Reihe ‚Ausbau – Malerarbeiten‘ (eigene Einstellung · Gewerk),
 * 2021/Q2 → 2026/Q3) · Gewerk +6,8 % gegenüber gesamt".
 */
export function indexGone(db: Pick<PriceDatabaseData, 'indizes'>, unitPriceValue: number, priceLevel: string | null, targetYear: number, context: IndexContext = {}): IndexResult {
  const choice = chooseSeries(db.indizes, context);
  const upfront = choice.uebergangen.length > 0 ? `${choice.uebergangen.join('; ')}. ` : '';
  const applies = choice.gilt;
  if (!applies) {
    return { preis: unitPriceValue, text: upfront ? `${upfront}Kein Preisindex — wie angeboten` : null, indexiert: false, reihe: null, abstand: null };
  }
  const name = `Reihe ‚${applies.reihe.name}‘ (${TIER_SENTENCE[applies.stufe]})`;
  const parts = priceLevelParts(priceLevel);
  if (parts === null) return { preis: unitPriceValue, text: `${upfront}Preisstand unbekannt — nicht indexiert (${name})`, indexiert: false, reihe: applies, abstand: null };
  const f = factor(applies.reihe.werte, parts, targetYear);
  if (!f.ok) return { preis: unitPriceValue, text: `${upfront}${name}: Wert für ${f.fehlt} fehlt — nicht indexiert`, indexiert: false, reihe: applies, abstand: null };
  const price = Math.round(((unitPriceValue * f.nach.wert) / f.von.wert) * 100) / 100;
  const percent = Math.round(((f.nach.wert - f.von.wert) / f.von.wert) * 1000) / 10;
  let distance: string | null = null;
  if (applies.stufe === 'projekt-gewerk' || applies.stufe === 'eigene-gewerk') {
    if (!choice.gesamt) distance = 'kein Gesamtindex gesetzt — kein Vergleich mit gesamt';
    else {
      const g = factor(choice.gesamt.reihe.werte, parts, targetYear);
      distance = g.ok
        ? `Gewerk ${vz(Math.round(((f.nach.wert / f.von.wert / (g.nach.wert / g.von.wert)) - 1) * 1000) / 10)} gegenüber gesamt (${choice.gesamt.reihe.name})`
        : `Gesamtindex ‚${choice.gesamt.reihe.name}‘ ohne Wert für ${g.fehlt} — kein Vergleich mit gesamt`;
    }
  }
  return {
    preis: price,
    text: `${upfront}${MONEY.format(unitPriceValue)} € × ${NUMBER.format(f.nach.wert)} / ${NUMBER.format(f.von.wert)} = ${percent >= 0 ? '+' : ''}${NUMBER.format(percent)} % (${name}, ${f.von.label} → ${f.nach.label})${distance ? ` · ${distance}` : ''}`,
    indexiert: true,
    reihe: applies,
    abstand: distance,
  };
}

/** One line for the screen: what indexes, in this chain. */
export function indexState(on: IndexSettings, project?: ProjectIndexChoice | null): string {
  if (on.reihen.length === 0) return 'Kein Preisindex in den eigenen Einstellungen — Preise wie angeboten.';
  if (!indexSet(on, project)) return `${on.reihen.length} Indexreihe(n), keine gewählt (weder Standard noch Gewerk) — Preise wie angeboten.`;
  const parts: string[] = [];
  const name = (k: string) => on.reihen.find((r) => r.schluessel === k)?.name ?? `${k} (fehlt)`;
  if (project?.bauwerksart) parts.push(`${TIER_TAG['projekt-bauwerksart']}: ${name(project.bauwerksart)}`);
  if (on.standard) parts.push(`${TIER_TAG['eigene-standard']}: ${name(on.standard)}`);
  const gp = Object.keys(project?.gewerke ?? {}).length;
  const ge = Object.keys(on.gewerke).length;
  if (gp > 0) parts.push(`${TIER_TAG['projekt-gewerk']}: ${gp}`);
  if (ge > 0) parts.push(`${TIER_TAG['eigene-gewerk']}: ${ge}`);
  return `Preisindex — ${parts.join(' · ')}`;
}
