/**
 * Calendar: Kalendertage (KT) and Arbeitstage (AT).
 *
 * Dates are ISO strings `YYYY-MM-DD` and are computed as whole UTC days, so no
 * time zone or daylight-saving change can shift a deadline. An Arbeitstag is
 * Monday–Friday that is no public holiday of the chosen Land and no closure
 * day of the project.
 */

export type IsoDate = string;
export type DurationUnit = 'AT' | 'KT';

export type FederalState =
  | 'BW'
  | 'BY'
  | 'BE'
  | 'BB'
  | 'HB'
  | 'HH'
  | 'HE'
  | 'MV'
  | 'NI'
  | 'NW'
  | 'RP'
  | 'SL'
  | 'SN'
  | 'ST'
  | 'SH'
  | 'TH';

export interface ClosingTime {
  von: IsoDate;
  bis: IsoDate;
  grund: string;
}

export interface ScheduleCalendar {
  /** `null` = nationwide holidays only. Default `BE`. */
  land: FederalState | null;
  /** Project closure days, e.g. Weihnachtspause. Inclusive ranges. */
  schliesszeiten: ClosingTime[];
}

export function defaultCalendar(): ScheduleCalendar {
  return { land: 'BE', schliesszeiten: [] };
}

const MS_PER_DAY = 86_400_000;

export function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return dayToDate(dateToDay(s)) === s;
}

/** Days since 1970-01-01. */
export function dateToDay(d: IsoDate): number {
  const [y, m, t] = d.split('-').map(Number) as [number, number, number];
  return Math.round(Date.UTC(y, m - 1, t) / MS_PER_DAY);
}

export function dayToDate(n: number): IsoDate {
  const d = new Date(n * MS_PER_DAY);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const t = String(d.getUTCDate()).padStart(2, '0');
  return `${String(y).padStart(4, '0')}-${m}-${t}`;
}

export function plusKT(d: IsoDate, n: number): IsoDate {
  return dayToDate(dateToDay(d) + n);
}

export function calendarDaysBetween(a: IsoDate, b: IsoDate): number {
  return dateToDay(b) - dateToDay(a);
}

/** 0 = Sunday … 6 = Saturday. */
export function weekdayName(d: IsoDate): number {
  return (((dateToDay(d) + 4) % 7) + 7) % 7;
}

/** Gregorian Easter Sunday (Meeus/Jones/Butcher). */
export function easterSunday(year: number): IsoDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export interface Holiday {
  datum: IsoDate;
  name: string;
  /** `bundesweit` or the Land the day belongs to. */
  geltung: 'bundesweit' | FederalState;
}

function fixed(year: number, mmtt: string): IsoDate {
  return `${year}-${mmtt}`;
}

/**
 * Statewide holidays per Land. Holidays that only apply in parts of a Land
 * (Fronleichnam in parts of SN/TH, Mariä Himmelfahrt in parts of BY,
 * Augsburger Friedensfest) and one-off holidays are deliberately left out:
 * the project enters them as closure days.
 */
function stateHolidays(year: number, stateCode: FederalState, easter: IsoDate): Holiday[] {
  const r: Holiday[] = [];
  const add = (date: IsoDate, name: string, states: FederalState[], from = 0) => {
    if (states.includes(stateCode) && year >= from) r.push({ datum: date, name, geltung: stateCode });
  };
  add(fixed(year, '01-06'), 'Heilige Drei Könige', ['BW', 'BY', 'ST']);
  add(fixed(year, '03-08'), 'Internationaler Frauentag', ['BE'], 2019);
  add(fixed(year, '03-08'), 'Internationaler Frauentag', ['MV'], 2023);
  add(easter, 'Ostersonntag', ['BB']);
  add(plusKT(easter, 49), 'Pfingstsonntag', ['BB']);
  add(plusKT(easter, 60), 'Fronleichnam', ['BW', 'BY', 'HE', 'NW', 'RP', 'SL']);
  add(fixed(year, '08-15'), 'Mariä Himmelfahrt', ['SL']);
  add(fixed(year, '09-20'), 'Weltkindertag', ['TH'], 2019);
  add(fixed(year, '10-31'), 'Reformationstag', ['BB', 'MV', 'SN', 'ST', 'TH']);
  add(fixed(year, '10-31'), 'Reformationstag', ['HB', 'HH', 'NI', 'SH'], 2018);
  add(fixed(year, '11-01'), 'Allerheiligen', ['BW', 'BY', 'NW', 'RP', 'SL']);
  if (stateCode === 'SN') {
    // Wednesday before 23 November.
    let d = fixed(year, '11-22');
    while (weekdayName(d) !== 3) d = plusKT(d, -1);
    r.push({ datum: d, name: 'Buß- und Bettag', geltung: 'SN' });
  }
  return r;
}

export function holidays(year: number, stateCode: FederalState | null = null): Holiday[] {
  const easter = easterSunday(year);
  const federal = (date: IsoDate, name: string): Holiday => ({
    datum: date,
    name,
    geltung: 'bundesweit',
  });
  const list: Holiday[] = [
    federal(fixed(year, '01-01'), 'Neujahr'),
    federal(plusKT(easter, -2), 'Karfreitag'),
    federal(plusKT(easter, 1), 'Ostermontag'),
    federal(fixed(year, '05-01'), 'Tag der Arbeit'),
    federal(plusKT(easter, 39), 'Christi Himmelfahrt'),
    federal(plusKT(easter, 50), 'Pfingstmontag'),
    federal(fixed(year, '10-03'), 'Tag der Deutschen Einheit'),
    federal(fixed(year, '12-25'), '1. Weihnachtstag'),
    federal(fixed(year, '12-26'), '2. Weihnachtstag'),
  ];
  if (stateCode) list.push(...stateHolidays(year, stateCode, easter));
  return list.sort((a, b) => a.datum.localeCompare(b.datum));
}

const cache = new Map<string, Map<IsoDate, string>>();

function holidayMap(stateCode: FederalState | null, year: number): Map<IsoDate, string> {
  const key = `${stateCode ?? '-'}|${year}`;
  let m = cache.get(key);
  if (!m) {
    m = new Map(holidays(year, stateCode).map((f) => [f.datum, f.name]));
    cache.set(key, m);
  }
  return m;
}

/** Why a day is not an Arbeitstag, or `null` if it is one. */
export function freeReason(d: IsoDate, cal: ScheduleCalendar): string | null {
  const w = weekdayName(d);
  if (w === 0) return 'Sonntag';
  if (w === 6) return 'Samstag';
  const year = Number(d.slice(0, 4));
  const holiday = holidayMap(cal.land, year).get(d);
  if (holiday) return holiday;
  for (const s of cal.schliesszeiten) {
    if (d >= s.von && d <= s.bis) return s.grund;
  }
  return null;
}

export function isWorkingDay(d: IsoDate, cal: ScheduleCalendar): boolean {
  return freeReason(d, cal) === null;
}

/** The day itself if it is an Arbeitstag, else the next (richtung 1) or previous (−1) one. */
export function onWorkingDay(d: IsoDate, cal: ScheduleCalendar, direction: 1 | -1): IsoDate {
  let x = d;
  let guard = 0;
  while (!isWorkingDay(x, cal)) {
    x = plusKT(x, direction);
    if (++guard > 3660) throw new Error('Kein Arbeitstag innerhalb von zehn Jahren');
  }
  return x;
}

/**
 * The n-th Arbeitstag after `d` (n > 0) or before it (n < 0). n = 0 returns
 * `d` unchanged. The start day itself is never counted.
 */
export function plusAT(d: IsoDate, n: number, cal: ScheduleCalendar): IsoDate {
  if (!Number.isInteger(n)) throw new Error(`Arbeitstage müssen ganzzahlig sein: ${n}`);
  const step = n > 0 ? 1 : -1;
  let rest = Math.abs(n);
  let x = d;
  let guard = 0;
  while (rest > 0) {
    x = plusKT(x, step);
    if (isWorkingDay(x, cal)) rest--;
    if (++guard > 36600) throw new Error('Arbeitstagrechnung läuft über');
  }
  return x;
}

/**
 * Signed count of Arbeitstage in (a, b] when b > a, or −(count in (b, a]) when
 * b < a. `arbeitstageZwischen(d, plusAT(d, n)) === n`.
 */
export function workingDaysBetween(a: IsoDate, b: IsoDate, cal: ScheduleCalendar): number {
  if (a === b) return 0;
  const beforeValue = a < b;
  const [from, until] = beforeValue ? [a, b] : [b, a];
  let n = 0;
  let x = from;
  while (x < until) {
    x = plusKT(x, 1);
    if (isWorkingDay(x, cal)) n++;
  }
  return beforeValue ? n : -n;
}

export function plusDuration(d: IsoDate, n: number, unit: DurationUnit, cal: ScheduleCalendar): IsoDate {
  return unit === 'AT' ? plusAT(d, n, cal) : plusKT(d, n);
}

/** ISO 8601 week key, e.g. `2027-W05`. */
export function isoWeek(d: IsoDate): string {
  const day = dateToDay(d);
  const w = weekdayName(d) || 7;
  const thursday = day + 4 - w;
  const year = Number(dayToDate(thursday).slice(0, 4));
  const firstOfJanuary = dateToDay(`${year}-01-01`);
  const no = Math.floor((thursday - firstOfJanuary) / 7) + 1;
  return `${year}-W${String(no).padStart(2, '0')}`;
}

export function germanDate(d: IsoDate): string {
  return `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}`;
}
