import { sameName, round2, count } from './shared.js';

/**
 * Bauzeit per Gewerk from a Bauzeitenplan.
 *
 * Deliberately a plain input (`{ gewerk, beginn, ende }`), not a dependency on
 * `packages/termine`: whoever reads the plan (termine's `leseBauzeitenplan`, a
 * table, the planner) hands the rows over. Gewerk names are matched exactly
 * (case and spacing aside) — „Bodenbeläge" is not „Bodenbelag", and a
 * similarity guess would put one Gewerk's Bauzeit on another's container.
 *
 * Durations are calendar facts, not factors: weeks = Kalendertage ÷ 7, months
 * counted per calendar month in proportion (19 of 31 March days = 0,61). No
 * „30 Tage je Monat" — that would be a factor nobody chose.
 */

export interface Process {
  gewerk: string;
  /** ISO `2027-03-01` or `01.03.2027`. */
  beginn: string;
  /** Missing stays missing. */
  ende: string | null;
  bezeichnung?: string;
}

export interface ConstructionTime {
  gewerk: string;
  beginn: string;
  ende: string;
  /** Inclusive: first and last day count. */
  kalendertage: number;
  wochen: number;
  monate: number;
  /** How many activities the span covers. */
  vorgaenge: number;
  formel: string;
}

export interface ConstructionTimeResult {
  bauzeiten: ConstructionTime[];
  /** Gewerke asked for with no activity in the plan. */
  ohneVorgang: string[];
  /** Activities left out, with reason (no end, unreadable date, end before start). */
  ausgelassen: { vorgang: Process; grund: string }[];
  /** Activities whose Gewerk was not asked for — named, not assigned to anyone. */
  nichtZugeordnet: Process[];
}

const DAY = 86_400_000;

/** `2027-03-01` / `01.03.2027` / `1.3.27` → UTC ms, or `null`. */
export function readDate(text: string | null | undefined): number | null {
  if (!text) return null;
  const t = text.trim();
  let j: number;
  let m: number;
  let d: number;
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})$/.exec(t);
  if (iso) {
    j = Number(iso[1]);
    m = Number(iso[2]);
    d = Number(iso[3]);
  } else if (de) {
    d = Number(de[1]);
    m = Number(de[2]);
    j = Number(de[3]);
    if (j < 100) j += 2000;
  } else return null;
  const ms = Date.UTC(j, m - 1, d);
  const sample = new Date(ms);
  if (sample.getUTCFullYear() !== j || sample.getUTCMonth() !== m - 1 || sample.getUTCDate() !== d) {
    return null;
  }
  return ms;
}

/** UTC ms → `01.03.2027`. */
export function dateText(ms: number): string {
  const d = new Date(ms);
  const two = (n: number) => String(n).padStart(2, '0');
  return `${two(d.getUTCDate())}.${two(d.getUTCMonth() + 1)}.${d.getUTCFullYear()}`;
}

function isoText(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Calendar months in proportion: each month contributes covered days ÷ its days. */
export function proratedMonths(start: number, end: number): number {
  let sum = 0;
  let day = start;
  while (day <= end) {
    const d = new Date(day);
    const j = d.getUTCFullYear();
    const m = d.getUTCMonth();
    const daysInMonth = new Date(Date.UTC(j, m + 1, 0)).getUTCDate();
    const monthEnd = Date.UTC(j, m, daysInMonth);
    const until = Math.min(monthEnd, end);
    sum += ((until - day) / DAY + 1) / daysInMonth;
    day = until + DAY;
  }
  return sum;
}

/** One span → Bauzeit with its formula in words. */
export function constructionTimeFrom(trade: string, start: number, end: number, processes = 1): ConstructionTime {
  const calendarDays = Math.round((end - start) / DAY) + 1;
  const weeks = round2(calendarDays / 7);
  const months = round2(proratedMonths(start, end));
  const source = processes > 1 ? `Spanne über ${processes} Vorgänge` : 'aus dem Bauzeitenplan';
  return {
    gewerk: trade,
    beginn: isoText(start),
    ende: isoText(end),
    kalendertage: calendarDays,
    wochen: weeks,
    monate: months,
    vorgaenge: processes,
    formel:
      `Bauzeit „${trade}“ ${dateText(start)}–${dateText(end)} (${source}) = ` +
      `${calendarDays} Kalendertage = ${count(weeks)} Wochen (÷ 7) = ` +
      `${count(months)} Monate (anteilig je Kalendermonat)`,
  };
}

/**
 * Bauzeit for each asked Gewerk: from the earliest start to the latest end of
 * its activities. A Gewerk with several activities gets the span (gaps
 * included — the BE stands in between), and the formula says so.
 */
export function constructionTimePerTrade(
  processes: readonly Process[],
  trades: readonly string[],
): ConstructionTimeResult {
  const omitted: ConstructionTimeResult['ausgelassen'] = [];
  const readable: { vorgang: Process; beginn: number; ende: number }[] = [];
  for (const v of processes) {
    const start = readDate(v.beginn);
    const end = readDate(v.ende);
    if (start === null)
      omitted.push({ vorgang: v, grund: `Beginn „${v.beginn}“ nicht lesbar` });
    else if (v.ende === null || v.ende.trim() === '')
      omitted.push({ vorgang: v, grund: 'Ende fehlt' });
    else if (end === null)
      omitted.push({ vorgang: v, grund: `Ende „${v.ende}“ nicht lesbar` });
    else if (end < start) omitted.push({ vorgang: v, grund: 'Ende vor Beginn' });
    else readable.push({ vorgang: v, beginn: start, ende: end });
  }
  const constructionTimes: ConstructionTime[] = [];
  const withoutProcess: string[] = [];
  for (const g of trades) {
    const own = readable.filter((x) => sameName(x.vorgang.gewerk, g));
    if (own.length === 0) {
      withoutProcess.push(g);
      continue;
    }
    const start = Math.min(...own.map((x) => x.beginn));
    const end = Math.max(...own.map((x) => x.ende));
    constructionTimes.push(constructionTimeFrom(g, start, end, own.length));
  }
  const unassigned = processes.filter((v) => !trades.some((g) => sameName(v.gewerk, g)));
  return { bauzeiten: constructionTimes, ohneVorgang: withoutProcess, ausgelassen: omitted, nichtZugeordnet: unassigned };
}
