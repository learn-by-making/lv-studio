/**
 * The Gantt sheet's cell logic, twice: as an Excel formula (what the cell
 * computes whenever the workbook is open) and as a TypeScript function (the
 * cached value LV-Studio writes, and what the tests check). Both must say
 * the same thing; `mappe.test.ts` evaluates the rules on the demo.
 *
 * Letters, so the chart reads without colour:
 *   S = Soll (spätester Zeitraum)   I = Ist (begonnen/erledigt)
 *   Ü = überfällig (Soll-Ende vorbei, nicht erledigt)
 *   Z = Zuschlag   A = Ausführungsbeginn
 *   F = frei (Feiertag/Schließzeit)   W = Wochenende (nur im Tagesraster)
 */

import { dateToDay, type IsoDate, plusKT, weekdayName } from './calendar.js';
import { NAME } from './workbook-text.js';

export type GanttSign = '' | 'S' | 'I' | 'Ü' | 'Z' | 'A';

export interface GanttStepData {
  sollBeginn: IsoDate | null;
  sollEnde: IsoDate | null;
  istBeginn: IsoDate | null;
  istEnde: IsoDate | null;
  /** The To-do word (`erledigt` …) or `null`. */
  status: string | null;
  zuschlag: boolean;
}

/** The letter of one timeline cell of a step row. `d` is the first day of the cell. */
export function ganttStepSign(
  d: IsoDate,
  grid: number,
  x: GanttStepData,
  today: IsoDate,
): GanttSign {
  const e = plusKT(d, grid - 1);
  if (
    x.status !== 'erledigt' &&
    !x.istEnde &&
    x.sollEnde &&
    x.sollEnde < today &&
    d <= today &&
    e > x.sollEnde
  ) {
    return 'Ü';
  }
  if (x.istEnde || x.istBeginn) {
    const until = x.istEnde ?? today;
    const from = x.istBeginn ?? x.sollBeginn;
    if (from && d <= until && e >= from) return 'I';
  }
  if (x.zuschlag && x.sollEnde && d <= x.sollEnde && e >= x.sollEnde) return 'Z';
  if (x.sollBeginn && x.sollEnde && d <= x.sollEnde && e >= x.sollBeginn) return 'S';
  return '';
}

/** The letter of a Los row: `A` in the cell holding the Ausführungsbeginn. */
export function ganttLotSign(
  d: IsoDate,
  grid: number,
  execution: IsoDate | null,
): GanttSign {
  if (!execution) return '';
  return d <= execution && plusKT(d, grid - 1) >= execution ? 'A' : '';
}

/**
 * Step-row formula for the timeline cell in column `x`; the step's dates sit
 * in C (Soll Beginn), D (Soll Ende), E (Ist Beginn), F (Ist Ende), G (Status)
 * of the same row, the cell's first day in row `kopf`.
 */
export function ganttStepFormula(
  x: string,
  line: number,
  header: number,
  surcharge: boolean,
): string {
  const d = `${x}$${header}`;
  const e = `${d}+${NAME.ganttRaster}-1`;
  const [C, D, E, F, G] = ['C', 'D', 'E', 'F', 'G'].map((s) => `$${s}${line}`) as [
    string,
    string,
    string,
    string,
    string,
  ];
  const ue = `AND(${G}<>"erledigt",${F}="",${D}<>"",${D}<TODAY(),${d}<=TODAY(),${e}>${D})`;
  const actual = `AND(OR(${F}<>"",${E}<>""),${d}<=IF(${F}<>"",${F},TODAY()),${e}>=IF(${E}<>"",${E},${C}))`;
  const target = `AND(${C}<>"",${D}<>"",${d}<=${D},${e}>=${C})`;
  const z = `AND(${D}<>"",${d}<=${D},${e}>=${D})`;
  const inside = surcharge ? `IF(${z},"Z",IF(${target},"S",""))` : `IF(${target},"S","")`;
  return `IF(${ue},"Ü",IF(${actual},"I",${inside}))`;
}

/** Los-row formula: `A` where the Ausführungsbeginn (column D) falls. */
export function ganttLotFormula(x: string, line: number, header: number): string {
  const d = `${x}$${header}`;
  return `IF(AND($D${line}<>"",${d}<=$D${line},${d}+${NAME.ganttRaster}-1>=$D${line}),"A","")`;
}

/** Row „heute": ▼ in the cell that holds today. */
export function ganttTodayFormula(x: string, header: number): string {
  const d = `${x}$${header}`;
  return `IF(AND(TODAY()>=${d},TODAY()<${d}+${NAME.ganttRaster}),"▼","")`;
}

export function ganttTodaySign(d: IsoDate, grid: number, today: IsoDate): string {
  return today >= d && today <= plusKT(d, grid - 1) ? '▼' : '';
}

/**
 * ISO calendar week with functions every Excel since 2007 and LibreOffice
 * know (ISOWEEKNUM needs Excel 2013 and an `_xlfn.` prefix in the file).
 */
export function weekFormula(cell: string): string {
  const year = `YEAR(${cell}-WEEKDAY(${cell}-1)+4)`;
  return `INT((${cell}-DATE(${year},1,3)+WEEKDAY(DATE(${year},1,3))+5)/7)`;
}

/** Row „KW / Tag". */
export function ganttWeekFormula(x: string, header: number): string {
  const d = `${x}$${header}`;
  return `IF(${NAME.ganttRaster}>=7,"KW "&${weekFormula(d)},CHOOSE(WEEKDAY(${d},2),"Mo","Di","Mi","Do","Fr","Sa","So"))`;
}

const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

export function ganttKwText(d: IsoDate, grid: number): string {
  if (grid >= 7) {
    // ISO week as in isoWoche(), number only.
    const day = dateToDay(d);
    const w = weekdayName(d) || 7;
    const thursday = day + 4 - w;
    const year = new Date(thursday * 86_400_000).getUTCFullYear();
    const no = Math.floor((thursday - dateToDay(`${year}-01-01`)) / 7) + 1;
    return `KW ${no}`;
  }
  return DAYS[weekdayName(d)]!;
}

/** Row „frei": F when a holiday or closure day falls in the cell, W for a weekend day. */
export function ganttFreeFormula(x: string, header: number): string {
  const d = `${x}$${header}`;
  return `IF(COUNTIFS(${NAME.freieTage},">="&${d},${NAME.freieTage},"<"&(${d}+${NAME.ganttRaster}))>0,"F",IF(AND(${NAME.ganttRaster}=1,WEEKDAY(${d},2)>5),"W",""))`;
}

export function ganttFreeSign(
  d: IsoDate,
  grid: number,
  freeOnes: ReadonlySet<IsoDate>,
): string {
  for (let k = 0; k < grid; k += 1) if (freeOnes.has(plusKT(d, k))) return 'F';
  const w = weekdayName(d);
  return grid === 1 && (w === 0 || w === 6) ? 'W' : '';
}
