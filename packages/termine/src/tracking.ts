/**
 * Tracking: frozen Fassungen (append-only), comparison between them, Soll/Ist,
 * and a Bauzeitenplan update that is proposed, never applied silently.
 */
import { buildLots, type ScheduleProcess } from './construction-schedule.js';
import type { ScheduleFinding } from './finding.js';
import {
  workingDaysBetween,
  type IsoDate,
  isIsoDate,
  type ScheduleCalendar,
  calendarDaysBetween,
} from './calendar.js';
import {
  type ScheduleVersion,
  type VersionDate,
  clone,
  lotPlanningFor,
  type Status,
  type Schedule,
} from './plan';
import { type Calculation, calculateSchedule } from './calculation.js';

export class ScheduleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TerminplanFehler';
  }
}

function deepFreeze<T>(x: T): T {
  if (x && typeof x === 'object' && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x as Record<string, unknown>)) deepFreeze(v);
  }
  return x;
}

function datesFrom(b: Calculation): VersionDate[] {
  return b.lose.flatMap((l) =>
    l.schritte.map((s) => ({
      losId: l.losId,
      gewerk: l.gewerk,
      schrittId: s.schrittId,
      label: s.label,
      spaetestBeginn: s.spaetestBeginn,
      spaetestEnde: s.spaetestEnde,
      fruehestEnde: s.fruehestEnde,
    })),
  );
}

export interface VersionDetail {
  datum: IsoDate;
  grund: string;
  /** Calculation date; defaults to `datum`. */
  heute?: IsoDate;
}

/**
 * Freezes the current plan as a new Fassung and returns a new plan. The old
 * plan object and every earlier Fassung stay untouched; there is no path to
 * edit or delete a Fassung.
 */
export function newVersion(plan: Schedule, a: VersionDetail): Schedule {
  if (a.grund.trim() === '') throw new ScheduleError('Eine Fassung braucht einen Grund');
  if (!isIsoDate(a.datum)) throw new ScheduleError(`Datum „${a.datum}" ist kein ISO-Datum`);
  const today = a.heute ?? a.datum;
  const b = calculateSchedule(plan, today);
  const last = plan.fassungen[plan.fassungen.length - 1];
  const f: ScheduleVersion = deepFreeze({
    nr: (last?.nr ?? 0) + 1,
    datum: a.datum,
    grund: a.grund.trim(),
    heute: today,
    eingaben: clone({
      vorgaenge: plan.vorgaenge,
      lose: plan.lose,
      terminschienen: plan.terminschienen,
      einstellungen: plan.einstellungen,
      kalender: plan.kalender,
    }),
    termine: datesFrom(b),
  });
  return { ...plan, fassungen: Object.freeze([...plan.fassungen, f]) };
}

export interface Shift {
  losId: string;
  gewerk: string;
  schrittId: string;
  label: string;
  feld: 'spaetestEnde' | 'fruehestEnde';
  von: IsoDate | null;
  nach: IsoDate | null;
  /** Calendar days moved (positive = later). `null` when one side is missing. */
  tageKT: number | null;
  tageAT: number | null;
}

export interface VersionComparison {
  von: number;
  nach: number;
  verschoben: Shift[];
  neu: VersionDate[];
  entfallen: VersionDate[];
}

const keyText = (t: VersionDate) => `${t.losId}\u0000${t.schrittId}`;

function compareDates(a: VersionDate[], b: VersionDate[], cal: ScheduleCalendar) {
  const mapA = new Map(a.map((t) => [keyText(t), t]));
  const mapB = new Map(b.map((t) => [keyText(t), t]));
  const moved: Shift[] = [];
  for (const tb of b) {
    const ta = mapA.get(keyText(tb));
    if (!ta) continue;
    for (const field of ['spaetestEnde', 'fruehestEnde'] as const) {
      if (ta[field] === tb[field]) continue;
      const both = ta[field] !== null && tb[field] !== null;
      moved.push({
        losId: tb.losId,
        gewerk: tb.gewerk,
        schrittId: tb.schrittId,
        label: tb.label,
        feld: field,
        von: ta[field],
        nach: tb[field],
        tageKT: both ? calendarDaysBetween(ta[field]!, tb[field]!) : null,
        tageAT: both ? workingDaysBetween(ta[field]!, tb[field]!, cal) : null,
      });
    }
  }
  return {
    verschoben: moved,
    neu: b.filter((t) => !mapA.has(keyText(t))),
    entfallen: a.filter((t) => !mapB.has(keyText(t))),
  };
}

/** Which dates moved by how much between two Fassungen. */
export function compareVersions(a: ScheduleVersion, b: ScheduleVersion): VersionComparison {
  return { von: a.nr, nach: b.nr, ...compareDates(a.termine, b.termine, b.eingaben.kalender) };
}

export interface TargetActualRow {
  losId: string;
  gewerkName: string;
  schrittId: string;
  label: string;
  /** Baseline: the latest end of the reference Fassung, else of the current plan. */
  sollEnde: IsoDate | null;
  /** Current latest end. */
  aktuellEnde: IsoDate | null;
  istEnde: IsoDate | null;
  status: Status;
  /** Arbeitstage Ist (or, if not done, today/forecast) after Soll. Positive = late. */
  abweichungAT: number | null;
  basis: string;
}

/**
 * Soll/Ist. Soll comes from Fassung `fassungNr` (default: the first one —
 * the baseline), else from the current calculation.
 */
export function targetActual(plan: Schedule, today: IsoDate, versionNo?: number): TargetActualRow[] {
  const b = calculateSchedule(plan, today);
  const ref =
    versionNo !== undefined ? plan.fassungen.find((f) => f.nr === versionNo) : plan.fassungen[0];
  if (versionNo !== undefined && !ref)
    throw new ScheduleError(`Fassung ${versionNo} gibt es nicht`);
  const cal = plan.kalender;
  return b.lose.flatMap((l) =>
    l.schritte.map((s) => {
      const t = ref?.termine.find((x) => x.losId === l.losId && x.schrittId === s.schrittId);
      const target = ref ? (t?.spaetestEnde ?? null) : s.spaetestEnde;
      const comparison = s.status === 'erledigt' ? s.istEnde : s.fruehestEnde;
      return {
        losId: l.losId,
        gewerkName: l.gewerkName,
        schrittId: s.schrittId,
        label: s.label,
        sollEnde: target,
        aktuellEnde: s.spaetestEnde,
        istEnde: s.istEnde,
        status: s.status,
        abweichungAT: target && comparison ? workingDaysBetween(target, comparison, cal) : null,
        basis: ref ? `Fassung ${ref.nr} vom ${ref.datum}` : 'aktueller Plan',
      };
    }),
  );
}

/** Delay findings only (subset of the calculation's findings). */
export function delayFindings(plan: Schedule, today: IsoDate): ScheduleFinding[] {
  return calculateSchedule(plan, today).befunde.filter(
    (b) =>
      b.code === 'verzug' ||
      b.code === 'ausfuehrungsbeginn-nicht-haltbar' ||
      b.code === 'erledigt-mit-verzug',
  );
}

export interface StartChange {
  losId: string;
  gewerkName: string;
  von: IsoDate;
  nach: IsoDate;
  tageKT: number;
  tageAT: number;
}

export interface ConstructionScheduleUpdate {
  /** The plan as it would be. Not adopted; pass to `uebernehmeAktualisierung()`. */
  vorschlag: Schedule;
  beginnGeaendert: StartChange[];
  kostenGeaendert: { losId: string; von: number | null; nach: number | null }[];
  neueLose: string[];
  entfalleneLose: string[];
  termine: { verschoben: Shift[]; neu: VersionDate[]; entfallen: VersionDate[] };
  befundeNeu: ScheduleFinding[];
}

/** A new Bauzeitenplan: recompute and report what moves. Nothing is applied. */
export function updateConstructionSchedule(
  plan: Schedule,
  newProcesses: ScheduleProcess[],
  today: IsoDate,
): ConstructionScheduleUpdate {
  const old = buildLots(plan.vorgaenge);
  const isNew = buildLots(newProcesses);
  const proposal: Schedule = {
    ...plan,
    vorgaenge: clone(newProcesses),
    lose: lotPlanningFor(isNew, plan.lose),
  };
  const cal = plan.kalender;
  const startChanged: StartChange[] = [];
  const costsChanged: { losId: string; von: number | null; nach: number | null }[] = [];
  for (const n of isNew) {
    const a = old.find((x) => x.id === n.id);
    if (!a) continue;
    if (a.ausfuehrungsbeginn !== n.ausfuehrungsbeginn) {
      startChanged.push({
        losId: n.id,
        gewerkName: n.gewerkName,
        von: a.ausfuehrungsbeginn,
        nach: n.ausfuehrungsbeginn,
        tageKT: calendarDaysBetween(a.ausfuehrungsbeginn, n.ausfuehrungsbeginn),
        tageAT: workingDaysBetween(a.ausfuehrungsbeginn, n.ausfuehrungsbeginn, cal),
      });
    }
    if (a.kostenschaetzung !== n.kostenschaetzung) {
      costsChanged.push({ losId: n.id, von: a.kostenschaetzung, nach: n.kostenschaetzung });
    }
  }
  const bOld = calculateSchedule(plan, today);
  const bNew = calculateSchedule(proposal, today);
  const oldCodes = new Set(
    bOld.befunde.map((b) => `${b.code}|${b.losId ?? ''}|${b.schrittId ?? ''}`),
  );
  return {
    vorschlag: proposal,
    beginnGeaendert: startChanged,
    kostenGeaendert: costsChanged,
    neueLose: isNew.filter((n) => !old.some((a) => a.id === n.id)).map((n) => n.id),
    entfalleneLose: old.filter((a) => !isNew.some((n) => n.id === a.id)).map((a) => a.id),
    termine: compareDates(datesFrom(bOld), datesFrom(bNew), cal),
    befundeNeu: bNew.befunde.filter(
      (b) => !oldCodes.has(`${b.code}|${b.losId ?? ''}|${b.schrittId ?? ''}`),
    ),
  };
}

/** Adopts a proposed update and records it as a new Fassung with its reason. */
export function adoptUpdate(
  a: ConstructionScheduleUpdate,
  detail: VersionDetail,
): Schedule {
  return newVersion(a.vorschlag, detail);
}
