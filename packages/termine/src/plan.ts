import { buildLots, type ScheduleLot, type ScheduleProcess } from './construction-schedule.js';
import { type IsoDate, type ScheduleCalendar, defaultCalendar } from './calendar.js';
import { type RuleValue, rule, QUOTES } from './rule.js';
import {
  exampleDateRails,
  bindingPeriods,
  type ScheduleDuration,
  type DateRail,
  type ProcedureKind,
} from './procedure.js';

export const SCHEDULE_FORMAT = 'lvstudio-terminplan/1' as const;

export type Client = 'oeffentlich' | 'privat' | 'sektor';

/** Land-specific value limits for national procedures: project settings, never law. */
export interface StateValueLimits {
  beschraenktOhneTw: RuleValue;
  freihaendig: RuleValue;
  direktauftrag: RuleValue;
}

export interface ProjectSettings {
  auftraggeber: Client;
  schwellenwertBau: RuleValue;
  /** 80/20: share of the total value that may be awarded nationally (in %). */
  kontingentAnteil: RuleValue;
  /** 80/20: per-lot limit for Bauleistungen (lot value must be below it). */
  losgrenze: RuleValue;
  /** `null` = not applied (default). Set per project from Landesrecht. */
  landesWertgrenzen: StateValueLimits | null;
  /** More Submissionen than this in one ISO week is reported. `null` = not checked. */
  maxSubmissionenProWoche: RuleValue;
  bindefristEu: RuleValue;
  bindefristNational: RuleValue;
  /** Electronic submission accepted (affects only the example minimums). */
  elektronischeAngebote: boolean;
}

export function defaultSettings(
  client: Client = 'oeffentlich',
): ProjectSettings {
  const bf = bindingPeriods();
  return {
    auftraggeber: client,
    schwellenwertBau: rule(
      'EU-Schwellenwert Bauleistungen',
      5_404_000,
      '€ netto',
      QUOTES.schwelle_bau(),
    ),
    kontingentAnteil: rule('Kontingent für nationale Vergabe (80/20)', 20, '%', QUOTES.vgv_3_9()),
    losgrenze: rule(
      'Losgrenze Bauleistungen im Kontingent (unter)',
      1_000_000,
      '€ netto',
      QUOTES.vgv_3_9(),
    ),
    landesWertgrenzen: null,
    maxSubmissionenProWoche: rule('Höchstens Submissionen je Woche', null, 'Anzahl'),
    bindefristEu: bf.eu,
    bindefristNational: bf.national,
    elektronischeAngebote: true,
  };
}

/** An empty, not-applied set of Landeswertgrenzen for the planner to fill. */
export function emptyStateValueLimits(): StateValueLimits {
  return {
    beschraenktOhneTw: rule(
      'Wertgrenze Beschränkte Ausschreibung ohne TW (Landesrecht)',
      null,
      '€ netto',
    ),
    freihaendig: rule('Wertgrenze Freihändige Vergabe (Landesrecht)', null, '€ netto'),
    direktauftrag: rule('Wertgrenze Direktauftrag (Landesrecht)', null, '€ netto'),
  };
}

/** The planner's decisions per Los. */
export interface LotPlanning {
  losId: string;
  /** `null` = not chosen yet; a proposal is used and marked as such. */
  verfahren: ProcedureKind | null;
  /** `null` = the project's first Terminschiene for the procedure. */
  terminschieneId: string | null;
  imKontingent: boolean;
}

export type Status = 'geplant' | 'laufend' | 'erledigt' | 'verschoben';

export interface ActualDate {
  losId: string;
  schrittId: string;
  status: Status;
  beginn?: IsoDate;
  ende?: IsoDate;
  notiz?: string;
}

/** Frozen dates of one step at the time of a Fassung. */
export interface VersionDate {
  losId: string;
  gewerk: string;
  schrittId: string;
  label: string;
  spaetestBeginn: IsoDate | null;
  spaetestEnde: IsoDate | null;
  fruehestEnde: IsoDate | null;
}

export interface ScheduleVersion {
  nr: number;
  datum: IsoDate;
  grund: string;
  /** The date the calculation was made against. */
  heute: IsoDate;
  eingaben: {
    vorgaenge: ScheduleProcess[];
    lose: LotPlanning[];
    terminschienen: DateRail[];
    einstellungen: ProjectSettings;
    kalender: ScheduleCalendar;
  };
  termine: VersionDate[];
}

export interface Schedule {
  format: typeof SCHEDULE_FORMAT;
  projektName: string;
  einstellungen: ProjectSettings;
  kalender: ScheduleCalendar;
  /** Per project: copied from the examples, then edited. */
  terminschienen: DateRail[];
  vorgaenge: ScheduleProcess[];
  lose: LotPlanning[];
  ist: ActualDate[];
  /** Append-only. Each entry is deep-frozen. */
  fassungen: readonly ScheduleVersion[];
}

export function clone<T>(x: T): T {
  return structuredClone(x);
}

export interface NewPlan {
  projektName: string;
  vorgaenge: ScheduleProcess[];
  einstellungen?: ProjectSettings;
  kalender?: ScheduleCalendar;
}

export function newSchedule(p: NewPlan): Schedule {
  const settings = p.einstellungen ?? defaultSettings();
  const plan: Schedule = {
    format: SCHEDULE_FORMAT,
    projektName: p.projektName,
    einstellungen: clone(settings),
    kalender: clone(p.kalender ?? defaultCalendar()),
    terminschienen: exampleDateRails({
      elektronisch: settings.elektronischeAngebote,
    }).map((s) => ({
      ...clone(s),
      id: s.id.replace(/^beispiel-/, 'projekt-'),
      name: s.name.replace(/^Beispiel: /, ''),
    })),
    vorgaenge: clone(p.vorgaenge),
    lose: [],
    ist: [],
    fassungen: [],
  };
  plan.lose = lotPlanningFor(buildLots(plan.vorgaenge), []);
  return plan;
}

/** Keeps existing decisions, adds new Lose with no decision. */
export function lotPlanningFor(lots: ScheduleLot[], soFar: LotPlanning[]): LotPlanning[] {
  return lots.map(
    (l) =>
      clone(soFar.find((b) => b.losId === l.id)) ?? {
        losId: l.id,
        verfahren: null,
        terminschieneId: null,
        imKontingent: false,
      },
  );
}

export function lots(plan: Schedule): ScheduleLot[] {
  return buildLots(plan.vorgaenge);
}

// --- immutable edits -------------------------------------------------------

function withLot(plan: Schedule, lotId: string, f: (l: LotPlanning) => LotPlanning): Schedule {
  if (!plan.lose.some((l) => l.losId === lotId)) throw new Error(`Los „${lotId}" unbekannt`);
  return { ...plan, lose: plan.lose.map((l) => (l.losId === lotId ? f({ ...l }) : l)) };
}

export function setProcedure(
  plan: Schedule,
  lotId: string,
  procedure: ProcedureKind | null,
): Schedule {
  return withLot(plan, lotId, (l) => ({ ...l, verfahren: procedure }));
}

export function setDateRail(
  plan: Schedule,
  lotId: string,
  dateRailId: string | null,
): Schedule {
  return withLot(plan, lotId, (l) => ({ ...l, terminschieneId: dateRailId }));
}

/** Sets the 80/20 contingent to exactly these Lose (the planner's decision). */
export function setQuota(plan: Schedule, lotIds: string[]): Schedule {
  const set = new Set(lotIds);
  return { ...plan, lose: plan.lose.map((l) => ({ ...l, imKontingent: set.has(l.losId) })) };
}

/** Edits a step's planned duration: the value becomes the planner's and is unconfirmed. */
export function setDuration(
  plan: Schedule,
  railId: string,
  stepId: string,
  value: number | null,
  unit?: ScheduleDuration['einheit'],
): Schedule {
  if (value !== null && (!Number.isInteger(value) || value < 0)) {
    throw new Error(`Dauer muss eine ganze Zahl ≥ 0 sein: ${value}`);
  }
  return {
    ...plan,
    terminschienen: plan.terminschienen.map((s) =>
      s.id !== railId
        ? s
        : {
            ...s,
            schritte: s.schritte.map((x) =>
              x.id !== stepId
                ? x
                : {
                    ...x,
                    dauer: {
                      wert: value,
                      einheit: unit ?? x.dauer.einheit,
                      quelle: 'planer',
                      bestaetigt: false,
                    },
                  },
            ),
          },
    ),
  };
}

/** Adds a project Terminschiene (e.g. a copy of an example, edited). */
export function addDateRail(plan: Schedule, rail: DateRail): Schedule {
  if (plan.terminschienen.some((s) => s.id === rail.id)) {
    throw new Error(`Terminschiene „${rail.id}" gibt es schon`);
  }
  return { ...plan, terminschienen: [...plan.terminschienen, clone(rail)] };
}

/** Records an actual date/status. Replaces the entry for the same step. */
export function setActual(plan: Schedule, actual: ActualDate): Schedule {
  const rest = plan.ist.filter((i) => !(i.losId === actual.losId && i.schrittId === actual.schrittId));
  return { ...plan, ist: [...rest, { ...actual }] };
}

export function setSettings(plan: Schedule, e: Partial<ProjectSettings>): Schedule {
  return { ...plan, einstellungen: { ...plan.einstellungen, ...clone(e) } };
}
