/**
 * The chain arithmetic of one Terminschiene.
 *
 * Semantics: steps run one after the other. A step with duration n ends n
 * units after the end of the step before it (KT: calendar days, AT: the n-th
 * Arbeitstag). A KT deadline therefore counts from the day after the previous
 * end — the way § 10a EU and § 134 GWB count from the day after dispatch.
 * Every step end lands on an Arbeitstag: forwards it moves later, backwards it
 * moves earlier. That only ever lengthens a period, never shortens it.
 */
import { onWorkingDay, type IsoDate, type ScheduleCalendar, plusAT, plusDuration, plusKT } from './calendar.js';
import type { ActualDate } from './plan';
import type { ScheduleStep } from './procedure.js';

export interface DateLayer {
  beginn: IsoDate;
  ende: IsoDate;
}

export type ChainResult =
  | { ok: true; lagen: DateLayer[] }
  | { ok: false; schrittId: string; grund: string };

function checkDuration(steps: ScheduleStep[]): ChainResult | null {
  for (const s of steps) {
    if (s.dauer.wert === null) {
      return { ok: false, schrittId: s.id, grund: `Dauer für „${s.label}" ist nicht gesetzt` };
    }
  }
  return null;
}

function startAfter(beforeEnd: IsoDate, s: ScheduleStep, end: IsoDate, cal: ScheduleCalendar): IsoDate {
  if (s.dauer.wert === 0) return end;
  return s.dauer.einheit === 'AT' ? plusAT(beforeEnd, 1, cal) : plusKT(beforeEnd, 1);
}

/** Latest dates: the last step ends on or before `letztesEnde`. */
export function backwards(
  steps: ScheduleStep[],
  lastEnd: IsoDate,
  cal: ScheduleCalendar,
): ChainResult {
  const error = checkDuration(steps);
  if (error) return error;
  const ends: IsoDate[] = new Array(steps.length);
  const beforeEnds: IsoDate[] = new Array(steps.length);
  let end = onWorkingDay(lastEnd, cal, -1);
  for (let k = steps.length - 1; k >= 0; k--) {
    const s = steps[k]!;
    ends[k] = end;
    const anchor = plusDuration(end, -(s.dauer.wert as number), s.dauer.einheit, cal);
    const beforeEnd = onWorkingDay(anchor, cal, -1);
    beforeEnds[k] = beforeEnd;
    end = beforeEnd;
  }
  return {
    ok: true,
    lagen: steps.map((s, k) => ({
      beginn: startAfter(beforeEnds[k]!, s, ends[k]!, cal),
      ende: ends[k]!,
    })),
  };
}

/**
 * Earliest dates from `heute`. Actual dates override: an `erledigt` step ends
 * on its actual end; a `laufend` one ends n units after its actual start but
 * not before today; a step not yet started cannot start before tomorrow.
 */
export function forwards(
  steps: ScheduleStep[],
  today: IsoDate,
  cal: ScheduleCalendar,
  actual: ActualDate[] = [],
): ChainResult {
  const error = checkDuration(steps);
  if (error) return error;
  const layers: DateLayer[] = [];
  let beforeEnd = today;
  for (const s of steps) {
    const n = s.dauer.wert as number;
    const i = actual.find((x) => x.schrittId === s.id);
    let startDate: IsoDate;
    let end: IsoDate;
    if (i?.status === 'erledigt' && i.ende) {
      end = i.ende;
      startDate = i.beginn ?? startAfter(beforeEnd, s, end, cal);
    } else if (i?.status === 'laufend' && i.beginn) {
      startDate = i.beginn;
      const calculated = onWorkingDay(
        plusDuration(plusKT(i.beginn, -1), n, s.dauer.einheit, cal),
        cal,
        1,
      );
      const earliest = onWorkingDay(today, cal, 1);
      end = calculated > earliest ? calculated : earliest;
    } else {
      let anchor = beforeEnd > today ? beforeEnd : today;
      if (i?.status === 'verschoben' && i.beginn) {
        const isNew = plusKT(i.beginn, -1);
        if (isNew > anchor) anchor = isNew;
      }
      end = onWorkingDay(plusDuration(anchor, n, s.dauer.einheit, cal), cal, 1);
      startDate = startAfter(anchor, s, end, cal);
    }
    layers.push({ beginn: startDate, ende: end });
    beforeEnd = end;
  }
  return { ok: true, lagen: layers };
}
