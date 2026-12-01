/**
 * Outputs: plain table rows (the app writes CSV/XLSX with packages/datei), an
 * iCalendar file for milestones, and a Gantt layout model the apps draw as SVG.
 */
import { germanDate, type IsoDate, calendarDaysBetween, plusKT } from './calendar.js';
import { lvDates } from './lv-dates.js';
import type { Calculation } from './calculation.js';
import type { StepKind } from './procedure.js';

export type ScheduleCell = string | number | null;

export interface OutputTable {
  kopf: string[];
  zeilen: ScheduleCell[][];
}

const AREA: Record<string, string> = { eu: 'EU-weit', national: 'national', privat: 'privat' };

/** Vergabeterminplan as rows: one row per Los and step. Missing stays `null`. */
export function awardScheduleTable(b: Calculation): OutputTable {
  const header = [
    'Los',
    'Gewerk',
    'Vergabeart',
    'Kontingent',
    'Verfahren',
    'Schritt',
    'Verantwortlich',
    'Dauer',
    'Einheit',
    'Spätestens Beginn',
    'Spätestens Ende',
    'Frühestens Ende',
    'Puffer AT',
    'Status',
    'Ist Ende',
  ];
  const lines: ScheduleCell[][] = [];
  for (const l of b.lose) {
    const headerPart: ScheduleCell[] = [
      l.losNr ?? l.losId,
      l.gewerkName,
      l.bereich ? AREA[l.bereich]! : 'offen',
      l.imKontingent ? 'ja' : 'nein',
      l.verfahrenLabel,
    ];
    if (!l.berechnet) {
      lines.push([
        ...headerPart,
        `nicht berechnet: ${l.grund ?? ''}`,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
      ]);
      continue;
    }
    for (const s of l.schritte) {
      lines.push([
        ...headerPart,
        s.label,
        s.verantwortlich,
        s.dauer,
        s.einheit,
        s.spaetestBeginn,
        s.spaetestEnde,
        s.fruehestEnde,
        s.pufferAT,
        s.status,
        s.istEnde,
      ]);
    }
  }
  return { kopf: header, zeilen: lines };
}

/** LV-Terminplan as rows: one row per Gewerk. */
export function lvScheduleTable(b: Calculation): OutputTable {
  const header = [
    'Gewerk-ID',
    'Gewerk',
    'Lose',
    'LV-Bearbeitung von',
    'LV-Bearbeitung bis',
    'LV an AG zur Prüfung',
    'Versand',
    'Puffer AT',
  ];
  const lines = Object.values(lvDates(b)).map((t) => [
    t.gewerk,
    t.gewerkName,
    t.lose.join(', '),
    t.lvBearbeitungVon,
    t.lvBearbeitungBis,
    t.lvAnAg,
    t.versand,
    t.pufferAT,
  ]);
  return { kopf: header, zeilen: lines };
}

// --- iCalendar --------------------------------------------------------------

/** RFC 5545 §3.3.11 TEXT escaping. */
export function icsEscape(s: string): string {
  return s
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r\n|\r|\n/g, '\\n');
}

const enc = new TextEncoder();

/** RFC 5545 §3.1 folding: lines of at most 75 octets, never inside a UTF-8 sequence. */
export function foldIcs(line: string): string {
  const pieces: string[] = [];
  let current = '';
  let bytes = 0;
  let limit = 75;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    if (bytes + n > limit) {
      pieces.push(current);
      current = '';
      bytes = 0;
      limit = 74; // continuation lines start with one space
    }
    current += ch;
    bytes += n;
  }
  pieces.push(current);
  return pieces.join('\r\n ');
}

export interface IcsOptions {
  /** Fixed DTSTAMP (UTC, `YYYYMMDDTHHMMSSZ`) so the file is reproducible. */
  dtstamp: string;
  /** Domain part of the UIDs. */
  uidDomain?: string;
  /** Which step kinds become events. */
  arten?: StepKind[];
  /** Also an event for each Ausführungsbeginn. Default true. */
  ausfuehrungsbeginn?: boolean;
}

const DEFAULT_KINDS: StepKind[] = ['lv-bearbeitung', 'versand', 'submission', 'zuschlag'];

const compact = (d: IsoDate) => d.replace(/-/g, '');

function eventEntry(
  uid: string,
  date: IsoDate,
  title: string,
  description: string,
  dtstamp: string,
): string[] {
  return [
    'BEGIN:VEVENT',
    `UID:${uid}`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART;VALUE=DATE:${compact(date)}`,
    `DTEND;VALUE=DATE:${compact(plusKT(date, 1))}`,
    `SUMMARY:${icsEscape(title)}`,
    `DESCRIPTION:${icsEscape(description)}`,
    'TRANSP:TRANSPARENT',
    'END:VEVENT',
  ];
}

/** Milestones (latest dates) as an all-day iCalendar file. No network, CRLF line ends. */
export function scheduleIcs(b: Calculation, opt: IcsOptions): string {
  if (!/^\d{8}T\d{6}Z$/.test(opt.dtstamp))
    throw new Error(`DTSTAMP „${opt.dtstamp}" nicht im Format JJJJMMTTThhmmssZ`);
  const domain = opt.uidDomain ?? 'termine.lv-studio.invalid';
  const kinds = opt.arten ?? DEFAULT_KINDS;
  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//LV-Studio//Terminplan//DE',
    'CALSCALE:GREGORIAN',
    `X-WR-CALNAME:${icsEscape(`Vergabeterminplan ${b.projektName}`)}`,
  ];
  const uidPart = (s: string) => s.replace(/[^A-Za-z0-9._-]/g, '_');
  for (const l of b.lose) {
    for (const s of l.schritte) {
      if (!kinds.includes(s.art) || !s.spaetestEnde) continue;
      const title =
        s.art === 'lv-bearbeitung'
          ? `${l.gewerkName}: LV an AG zur Prüfung`
          : `${l.gewerkName}: ${s.label}`;
      lines.push(
        ...eventEntry(
          `${uidPart(l.losId)}-${uidPart(s.schrittId)}@${domain}`,
          s.spaetestEnde,
          title,
          `Spätester Termin. ${l.verfahrenLabel}. Verantwortlich: ${s.verantwortlich}. Puffer: ${s.pufferAT ?? '–'} AT.`,
          opt.dtstamp,
        ),
      );
    }
    if (opt.ausfuehrungsbeginn ?? true) {
      lines.push(
        ...eventEntry(
          `${uidPart(l.losId)}-ausfuehrungsbeginn@${domain}`,
          l.ausfuehrungsbeginn,
          `${l.gewerkName}: Ausführungsbeginn`,
          `Laut Bauzeitenplan, ${germanDate(l.ausfuehrungsbeginn)}.`,
          opt.dtstamp,
        ),
      );
    }
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcs).join('\r\n')}\r\n`;
}

// --- Gantt layout -------------------------------------------------------------

export interface GanttBar {
  schrittId: string;
  label: string;
  art: StepKind;
  verantwortlich: string;
  /** Days from the chart start. */
  x: number;
  breite: number;
  status: string;
  /** Earliest-date ghost bar, if different. */
  fruehX: number | null;
  fruehBreite: number | null;
}

export interface GanttMilestone {
  x: number;
  label: string;
  art: 'submission' | 'zuschlag' | 'ausfuehrungsbeginn';
}

export interface GanttRow {
  losId: string;
  label: string;
  /** Row index (0-based). */
  y: number;
  berechnet: boolean;
  /** Buffer for the label; status is never colour alone. */
  pufferAT: number | null;
  balken: GanttBar[];
  meilensteine: GanttMilestone[];
}

export interface GanttModel {
  start: IsoDate;
  ende: IsoDate;
  tage: number;
  zeilen: GanttRow[];
  /** Days from the start; `null` if today is outside the range. */
  heuteX: number | null;
  monate: { x: number; label: string }[];
}

const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];

/** Pure layout: x and width in days; the app scales and draws. */
export function ganttModel(
  b: Calculation,
  opt: { von?: IsoDate; bis?: IsoDate } = {},
): GanttModel {
  const data: IsoDate[] = [b.heute];
  for (const l of b.lose) {
    data.push(l.ausfuehrungsbeginn);
    for (const s of l.schritte) {
      for (const d of [s.spaetestBeginn, s.spaetestEnde, s.fruehestBeginn, s.fruehestEnde])
        if (d) data.push(d);
    }
  }
  data.sort();
  const start = opt.von ?? `${data[0]!.slice(0, 7)}-01`;
  const end = opt.bis ?? plusKT(data[data.length - 1]!, 1);
  const x = (d: IsoDate) => calendarDaysBetween(start, d);
  const lines: GanttRow[] = b.lose.map((l, y) => ({
    losId: l.losId,
    label: l.losNr ? `${l.losNr} ${l.gewerkName}` : l.gewerkName,
    y,
    berechnet: l.berechnet,
    pufferAT: l.pufferAT,
    balken: l.schritte
      .filter((s) => s.spaetestBeginn && s.spaetestEnde)
      .map((s) => {
        const fr = s.fruehestBeginn && s.fruehestEnde;
        return {
          schrittId: s.schrittId,
          label: s.label,
          art: s.art,
          verantwortlich: s.verantwortlich,
          x: x(s.spaetestBeginn!),
          breite: calendarDaysBetween(s.spaetestBeginn!, s.spaetestEnde!) + 1,
          status: s.status,
          fruehX: fr ? x(s.fruehestBeginn!) : null,
          fruehBreite: fr ? calendarDaysBetween(s.fruehestBeginn!, s.fruehestEnde!) + 1 : null,
        };
      }),
    meilensteine: [
      ...l.schritte
        .filter((s) => (s.art === 'submission' || s.art === 'zuschlag') && s.spaetestEnde)
        .map((s) => ({
          x: x(s.spaetestEnde!),
          label: s.label,
          art: s.art as 'submission' | 'zuschlag',
        })),
      {
        x: x(l.ausfuehrungsbeginn),
        label: 'Ausführungsbeginn',
        art: 'ausfuehrungsbeginn' as const,
      },
    ],
  }));
  const days = calendarDaysBetween(start, end);
  const months: { x: number; label: string }[] = [];
  let m = `${start.slice(0, 7)}-01`;
  while (m < end) {
    if (m >= start)
      months.push({ x: x(m), label: `${MONTHS[Number(m.slice(5, 7)) - 1]} ${m.slice(0, 4)}` });
    const year = Number(m.slice(0, 4));
    const mon = Number(m.slice(5, 7));
    m = mon === 12 ? `${year + 1}-01-01` : `${year}-${String(mon + 1).padStart(2, '0')}-01`;
  }
  const hx = x(b.heute);
  return { start, ende: end, tage: days, zeilen: lines, heuteX: hx >= 0 && hx <= days ? hx : null, monate: months };
}
