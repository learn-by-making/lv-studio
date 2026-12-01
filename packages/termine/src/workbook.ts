/**
 * The Terminplan as an Excel workbook (0041): Vergabeterminplan, To-do,
 * Gantt, LV-Terminplan, Kalender and Info, linked by formulas, readable back
 * by `terminplanAusWorkbook()` through the marker line in A1.
 *
 * The Gantt needs no macro: every timeline cell is a formula that returns a
 * letter (S/I/Ü/Z/A), and conditional formatting colours the letter. The
 * VBA module (`vba.ts`) is an optional extra.
 *
 * Where a person types (To-do: Status, begonnen am, erledigt am, Zuständig,
 * Notiz) is yellow and marked „von Hand"; what LV-Studio computed is grey and
 * marked „aus LV-Studio, nicht überschreiben"; a formula is blue. Every date
 * LV-Studio could not compute stays an empty cell — never 0, never a guess.
 *
 * The To-do sheet is an Excel table and may be sorted and filtered, so every
 * formula that reads it looks the row up by its key (INDEX/MATCH over
 * `ToDo_Schluessel`). The other sheets are not meant to be sorted and refer
 * to each other directly.
 */
import {
  sheetRef,
  columnLetter,
  type XlsxCondition,
  type XlsxWriteSheet,
  type XlsxLink,
  type XlsxName,
  type XlsxOptions,
  type XlsxStyle,
  type XlsxValue,
  writeXlsx,
  writeXlsxCompressed,
} from '@lv-studio/datei';
import { germanDate, holidays, type IsoDate, plusKT, weekdayName } from './calendar.js';
import { lvDates } from './lv-dates.js';
import {
  ganttFreeFormula,
  ganttFreeSign,
  ganttTodayFormula,
  ganttTodaySign,
  ganttWeekFormula,
  ganttKwText,
  ganttLotFormula,
  ganttLotSign,
  ganttStepFormula,
  ganttStepSign,
} from './workbook-gantt.js';
import {
  SHEET,
  FILES,
  HEADER,
  MARKING,
  NAME,
  TODO_STATUS,
  type TodoStatus,
  templateRow,
} from './workbook-text.js';
import type { ActualDate, Status, Schedule } from './plan';
import type { Calculation, LotDates, StepDate } from './calculation.js';
import { type RuleValue, rule } from './rule.js';

export interface ScheduleFolderOptions {
  /** The date the workbook speaks for (marker, Info, cached values). Default: `berechnung.heute`. */
  stand?: IsoDate;
  /** Gantt columns: one per week (default) or per day. */
  raster?: 'woche' | 'tag';
  /** Gantt range; default from the earliest to the latest date of the plan. */
  von?: IsoDate;
  bis?: IsoDate;
  /**
   * Days before a due date the To-do says „bald fällig". Default 14 KT,
   * `vorbelegt` — a working habit, not a rule; the planner changes it on the
   * Info sheet.
   */
  vorwarnungKT?: number;
}

export interface ScheduleFolder {
  dateiname: string;
  blaetter: XlsxWriteSheet[];
  optionen: XlsxOptions;
}

const AREA: Record<string, string> = { eu: 'EU-weit', national: 'national', privat: 'privat' };

/** Plan status ↔ To-do word. */
export const STATUS_TO_TODO: Record<Status, TodoStatus> = {
  geplant: 'offen',
  laufend: 'in Arbeit',
  erledigt: 'erledigt',
  verschoben: 'verschoben',
};
export const TODO_TO_STATUS: Record<TodoStatus, Status> = {
  offen: 'geplant',
  'in Arbeit': 'laufend',
  erledigt: 'erledigt',
  verschoben: 'verschoben',
};

/** The Vorwarnzeit as a rule value: vorbelegt, unconfirmed, no citation (a habit, not a norm). */
export function prewarningRule(value = 14): RuleValue {
  return rule('Vorwarnzeit „bald fällig" im To-do', value, 'KT');
}

// --- colours and styles -------------------------------------------------------

const COLOUR = {
  wert: 'F2F2F2',
  formel: 'E3EEFA',
  hand: 'FFF2CC',
  kopf: 'D6DCE4',
  los: 'DDE4EE',
  text: '595959',
};

const TAB = {
  info: '595959',
  plan: '1F4E79',
  todo: 'C55A11',
  gantt: '548235',
  lv: '7030A0',
  kalender: '7F7F7F',
};

type ScheduleKind = keyof typeof MARKING;

const cellStyle = (kindValue: ScheduleKind, extra: XlsxStyle = {}): XlsxStyle => ({
  hintergrund: COLOUR[kindValue],
  rahmen: true,
  ...extra,
});
const HEADER_STYLE: XlsxStyle = { fett: true, hintergrund: COLOUR.kopf, rahmen: true, umbruch: true };
const MARK_STYLE: XlsxStyle = { kursiv: true, schriftfarbe: COLOUR.text, umbruch: true };
const TITLE: XlsxStyle = { fett: true };
const HINT: XlsxStyle = { kursiv: true, schriftfarbe: COLOUR.text };

function text(v: string | number | null, kindValue: ScheduleKind, extra: XlsxStyle = {}): XlsxValue {
  return { wert: v, stil: cellStyle(kindValue, extra) };
}
function date(d: IsoDate | null, kindValue: ScheduleKind, extra: XlsxStyle = {}): XlsxValue {
  return { datum: d, stil: cellStyle(kindValue, extra) };
}
function formula(
  f: string,
  cache: string | number | null,
  kindValue: ScheduleKind = 'formel',
  extra: XlsxStyle = {},
): XlsxValue {
  return { formel: f, wert: cache ?? '', stil: cellStyle(kindValue, extra) };
}
function formulaDate(f: string, cache: IsoDate | null, extra: XlsxStyle = {}): XlsxValue {
  // An empty result is the text "", not 0: `IF(x="","",x)`.
  return cache
    ? { formel: f, datum: cache, stil: cellStyle('formel', extra) }
    : { formel: f, wert: '', stil: cellStyle('formel', { ...extra, format: 'datum' }) };
}
function marking(kinds: (ScheduleKind | null)[]): XlsxValue[] {
  return kinds.map((a) => (a ? { wert: MARKING[a], stil: MARK_STYLE } : null));
}
function header(title: string[]): XlsxValue[] {
  return title.map((t) => ({ wert: t, stil: HEADER_STYLE }));
}

const emptyOr = (ref: string) => `IF(${ref}="","",${ref})`;

/** Looks a To-do column up by the key in `$A<zeile>`; empty stays "", never 0. */
function todoLookup(name: string, line: number): string {
  const x = `INDEX(${name},MATCH($A${line},${NAME.todoSchluessel},0))`;
  return `IFERROR(IF(${x}="","",${x}),"")`;
}
function planLookup(name: string, line: number): string {
  const x = `INDEX(${name},MATCH($A${line},${NAME.planSchluessel},0))`;
  return `IFERROR(IF(${x}="","",${x}),"")`;
}

/** „Lage" of a step: the To-do and the plan sheet use the same words. */
export function layerText(
  status: string | null,
  due: IsoDate | null,
  resolvedAt: IsoDate | null,
  today: IsoDate,
  prewarningKT: number,
): string {
  if (status === 'erledigt') {
    return resolvedAt && due && resolvedAt > due ? 'erledigt, verspätet' : 'erledigt';
  }
  if (!due) return '';
  if (due < today) return 'überfällig';
  if (due <= plusKT(today, prewarningKT)) return 'bald fällig';
  return '';
}

function layerFormula(status: string, due: string, resolved: string): string {
  return `IF(${status}="erledigt",IF(AND(${resolved}<>"",${due}<>"",${resolved}>${due}),"erledigt, verspätet","erledigt"),IF(${due}="","",IF(${due}<TODAY(),"überfällig",IF(${due}-TODAY()<=${NAME.vorwarnung},"bald fällig",""))))`;
}

function layerRules(range: string, column: string, firstRow: number): XlsxCondition[] {
  const z = `$${column}${firstRow}`;
  return [
    {
      bereich: range,
      formel: `${z}="überfällig"`,
      stil: { hintergrund: 'C00000', schriftfarbe: 'FFFFFF', fett: true },
    },
    { bereich: range, formel: `${z}="bald fällig"`, stil: { hintergrund: 'FFE699', fett: true } },
    { bereich: range, formel: `LEFT(${z},8)="erledigt"`, stil: { schriftfarbe: '375623' } },
  ];
}

// --- the model shared by all sheets --------------------------------------------

interface ScheduleStep {
  key: string;
  los: LotDates;
  s: StepDate;
  ist: ActualDate | undefined;
  status: TodoStatus;
}

interface ScheduleModel {
  b: Calculation;
  plan: Schedule;
  stand: IsoDate;
  fassung: number | null;
  raster: number;
  vorwarnung: number;
  schritte: ScheduleStep[];
  /** Plan sheet row per key (Los key = losId). */
  planZeile: Map<string, number>;
  ganttVon: IsoDate;
  ganttSpalten: number;
  freie: { datum: IsoDate; art: string; name: string }[];
}

export const stepKey = (lotId: string, stepId: string) => `${lotId}/${stepId}`;

function monday(d: IsoDate): IsoDate {
  const w = weekdayName(d);
  return plusKT(d, -((w + 6) % 7));
}

function model(b: Calculation, plan: Schedule, opt: ScheduleFolderOptions): ScheduleModel {
  const state = opt.stand ?? b.heute;
  const grid = opt.raster === 'tag' ? 1 : 7;
  const prewarning = opt.vorwarnungKT ?? 14;
  if (!Number.isInteger(prewarning) || prewarning < 0) {
    throw new Error(`Vorwarnzeit muss eine ganze Zahl ≥ 0 sein: ${prewarning}`);
  }
  const steps: ScheduleStep[] = [];
  const data: IsoDate[] = [state];
  for (const l of b.lose) {
    data.push(l.ausfuehrungsbeginn);
    for (const s of l.schritte) {
      const actual = plan.ist.find((i) => i.losId === l.losId && i.schrittId === s.schrittId);
      steps.push({
        key: stepKey(l.losId, s.schrittId),
        los: l,
        s,
        ist: actual,
        status: STATUS_TO_TODO[s.status],
      });
      for (const d of [s.spaetestBeginn, s.spaetestEnde, s.istBeginn, s.istEnde])
        if (d) data.push(d);
    }
  }
  data.sort();
  const from = monday(opt.von ?? data[0]!);
  const until = opt.bis ?? plusKT(data[data.length - 1]!, grid);
  const days = Math.max(1, Math.round((Date.parse(until) - Date.parse(from)) / 86_400_000) + 1);
  const ganttColumns = Math.ceil(days / grid);
  if (ganttColumns > 3000) {
    throw new Error(
      `Zeitleiste mit ${ganttColumns} Spalten ist zu lang; Wochenraster wählen oder Zeitraum begrenzen.`,
    );
  }

  // Free days for the calendar sheet: holidays of the Land in every year of the range, closures.
  const end = plusKT(from, ganttColumns * grid);
  const freeOnes: ScheduleModel['freie'] = [];
  for (let year = Number(from.slice(0, 4)); year <= Number(end.slice(0, 4)); year += 1) {
    for (const f of holidays(year, plan.kalender.land)) {
      if (f.datum >= from && f.datum < end) {
        freeOnes.push({
          datum: f.datum,
          art: f.geltung === 'bundesweit' ? 'Feiertag (bundesweit)' : `Feiertag (${f.geltung})`,
          name: f.name,
        });
      }
    }
  }
  for (const s of plan.kalender.schliesszeiten) {
    for (let d = s.von; d <= s.bis; d = plusKT(d, 1)) {
      freeOnes.push({ datum: d, art: 'Schließzeit', name: s.grund });
    }
  }
  freeOnes.sort((a, c) => a.datum.localeCompare(c.datum) || a.art.localeCompare(c.art));

  return {
    b,
    plan,
    stand: state,
    fassung: plan.fassungen[plan.fassungen.length - 1]?.nr ?? null,
    raster: grid,
    vorwarnung: prewarning,
    schritte: steps,
    planZeile: new Map(),
    ganttVon: from,
    ganttSpalten: ganttColumns,
    freie: freeOnes,
  };
}

const marker = (m: ScheduleModel, sheet: string) =>
  templateRow(sheet, m.b.projektName, m.stand, m.fassung);

// --- Vergabeterminplan ----------------------------------------------------------

const PLAN_HEADER_ROW = 4;

function planSheet(m: ScheduleModel, linked: boolean): XlsxWriteSheet {
  const lines: XlsxValue[][] = [
    [{ wert: marker(m, SHEET.plan), stil: HINT }],
    [
      {
        wert: `Vergabeterminplan ${m.b.projektName} · Stand ${germanDate(m.stand)} · je Los eine Zeile, darunter (aufklappbar) die Schritte. Ist-Termine und Status werden im Blatt „${SHEET.todo}" eingetragen.`,
        stil: TITLE,
      },
    ],
    marking([
      'wert',
      'wert',
      'wert',
      'wert',
      'wert',
      'wert',
      'wert',
      'wert',
      'wert',
      'wert',
      'wert',
      'wert',
      'wert',
      'wert',
      linked ? 'formel' : 'wert',
      linked ? 'formel' : 'wert',
      linked ? 'formel' : 'wert',
      'formel',
    ]),
    header([
      HEADER.schluessel,
      HEADER.los,
      HEADER.gewerk,
      HEADER.vergabeart,
      HEADER.kontingent,
      HEADER.verfahren,
      HEADER.schritt,
      HEADER.verantwortlich,
      HEADER.dauer,
      HEADER.einheit,
      HEADER.sollBeginn,
      HEADER.sollEnde,
      HEADER.fruehestEnde,
      HEADER.puffer,
      HEADER.istBeginn,
      HEADER.istEnde,
      HEADER.status,
      HEADER.lage,
    ]),
  ];
  const groups: { von: number; bis: number }[] = [];
  for (const l of m.b.lose) {
    const no = lines.length + 1;
    m.planZeile.set(l.losId, no);
    const lotStyle: XlsxStyle = { fett: true };
    const headerPart: XlsxValue[] = [
      text(l.losId, 'wert', lotStyle),
      text(l.losNr ?? null, 'wert', lotStyle),
      text(l.gewerkName, 'wert', lotStyle),
      text(l.bereich ? AREA[l.bereich]! : 'offen', 'wert', lotStyle),
      text(l.imKontingent ? 'ja' : 'nein', 'wert', lotStyle),
      text(
        l.verfahrenQuelle === 'vorlaeufig' ? `${l.verfahrenLabel} (vorläufig)` : l.verfahrenLabel,
        'wert',
        lotStyle,
      ),
    ];
    const firstOne = l.schritte[0];
    lines.push([
      ...headerPart,
      text(
        l.berechnet ? 'Los gesamt bis Ausführungsbeginn' : `nicht berechnet: ${l.grund ?? ''}`,
        'wert',
        lotStyle,
      ),
      text(null, 'wert'),
      text(null, 'wert'),
      text(null, 'wert'),
      date(firstOne?.spaetestBeginn ?? null, 'wert', lotStyle),
      date(l.ausfuehrungsbeginn, 'wert', lotStyle),
      date(l.fruehesterAusfuehrungsbeginn, 'wert', lotStyle),
      text(l.pufferAT, 'wert', lotStyle),
    ]);
    const start = lines.length + 1;
    for (const s of m.schritte.filter((x) => x.los === l)) {
      const r = lines.length + 1;
      m.planZeile.set(s.key, r);
      const actual = linked
        ? [
            formulaDate(todoLookup(NAME.todoBeginn, r), s.s.istBeginn),
            formulaDate(todoLookup(NAME.todoErledigt, r), s.s.istEnde),
            formula(todoLookup(NAME.todoStatus, r), s.status),
          ]
        : [date(s.s.istBeginn, 'wert'), date(s.s.istEnde, 'wert'), text(s.status, 'wert')];
      lines.push([
        text(s.key, 'wert'),
        text(l.losNr ?? null, 'wert'),
        text(l.gewerkName, 'wert'),
        text(null, 'wert'),
        text(null, 'wert'),
        text(null, 'wert'),
        text(s.s.label, 'wert'),
        text(s.s.verantwortlich, 'wert'),
        text(s.s.dauer, 'wert'),
        text(s.s.einheit, 'wert'),
        date(s.s.spaetestBeginn, 'wert'),
        date(s.s.spaetestEnde, 'wert'),
        date(s.s.fruehestEnde, 'wert'),
        text(s.s.pufferAT, 'wert'),
        ...actual,
        formula(
          layerFormula(`Q${r}`, `L${r}`, `P${r}`),
          layerText(s.status, s.s.spaetestEnde, s.s.istEnde, m.stand, m.vorwarnung),
        ),
      ]);
    }
    if (lines.length >= start) groups.push({ von: start, bis: lines.length });
  }
  const last = Math.max(PLAN_HEADER_ROW + 1, lines.length);
  return {
    name: SHEET.plan,
    zeilen: lines,
    kopfzeile: PLAN_HEADER_ROW,
    fixiert: { zeilen: PLAN_HEADER_ROW, spalten: 3 },
    tabFarbe: TAB.plan,
    spaltenbreiten: [22, 5, 24, 10, 10, 30, 36, 14, 7, 7, 12, 12, 12, 8, 12, 12, 12, 18],
    zeilenhoehen: [undefined, undefined, 30, 32],
    zeilenGruppen: groups,
    bedingteFormate: layerRules(`R${PLAN_HEADER_ROW + 1}:R${last}`, 'R', PLAN_HEADER_ROW + 1),
    autofilter: `A${PLAN_HEADER_ROW}:R${last}`,
  };
}

// --- To-do ---------------------------------------------------------------------

const TODO_HEADER_ROW = 4;

function todoSheet(m: ScheduleModel, linked: boolean): XlsxWriteSheet {
  const lines: XlsxValue[][] = [
    [{ wert: marker(m, SHEET.todo), stil: HINT }],
    [
      {
        wert: `To-do ${m.b.projektName}: eine Zeile je Schritt und Los. Gelbe Spalten von Hand; Status aus der Auswahlliste. Sortieren und Filtern ist erlaubt.`,
        stil: TITLE,
      },
    ],
    marking([
      'wert',
      'wert',
      'wert',
      'wert',
      'wert',
      linked ? 'formel' : 'wert',
      'formel',
      'hand',
      'hand',
      'hand',
      'hand',
      'hand',
    ]),
    header([
      HEADER.schluessel,
      HEADER.los,
      HEADER.gewerk,
      HEADER.aufgabe,
      HEADER.verantwortlich,
      HEADER.faellig,
      HEADER.lage,
      HEADER.todoStatus,
      HEADER.begonnen,
      HEADER.erledigt,
      HEADER.zustaendig,
      HEADER.notiz,
    ]),
  ];
  // Due dates first; a step without a date at the end.
  const sorted = [...m.schritte].sort(
    (a, c) =>
      (a.s.spaetestEnde ?? '9999').localeCompare(c.s.spaetestEnde ?? '9999') ||
      a.key.localeCompare(c.key),
  );
  for (const s of sorted) {
    const r = lines.length + 1;
    lines.push([
      text(s.key, 'wert'),
      text(s.los.losNr ?? null, 'wert'),
      text(s.los.gewerkName, 'wert'),
      text(s.s.label, 'wert'),
      text(s.s.verantwortlich, 'wert'),
      linked
        ? formulaDate(planLookup(NAME.planSollEnde, r), s.s.spaetestEnde)
        : date(s.s.spaetestEnde, 'wert'),
      formula(
        layerFormula(`H${r}`, `F${r}`, `J${r}`),
        layerText(s.status, s.s.spaetestEnde, s.s.istEnde, m.stand, m.vorwarnung),
      ),
      text(s.status, 'hand'),
      date(s.s.istBeginn, 'hand'),
      date(s.s.istEnde, 'hand'),
      text(null, 'hand'),
      text(s.ist?.notiz ?? null, 'hand', { umbruch: true }),
    ]);
  }
  const first = TODO_HEADER_ROW + 1;
  const last = lines.length;
  const withRows = last >= first;
  const sheet: XlsxWriteSheet = {
    name: SHEET.todo,
    zeilen: lines,
    kopfzeile: TODO_HEADER_ROW,
    fixiert: { zeilen: TODO_HEADER_ROW, spalten: 0 },
    tabFarbe: TAB.todo,
    spaltenbreiten: [24, 5, 24, 36, 14, 12, 18, 13, 13, 13, 16, 40],
    zeilenhoehen: [undefined, undefined, 30, 30],
  };
  if (withRows) {
    sheet.tabelle = {
      name: 'ToDoListe',
      bereich: `A${TODO_HEADER_ROW}:L${last}`,
      stil: 'TableStyleLight1',
    };
    sheet.pruefungen = [
      {
        art: 'liste',
        bereich: `H${first}:H${last}`,
        werte: TODO_STATUS,
        leerErlaubt: true,
        titel: 'Status',
        hinweis: 'offen, in Arbeit, erledigt oder verschoben',
        fehlertitel: 'Status',
        fehler: 'Bitte einen Wert aus der Liste wählen: offen, in Arbeit, erledigt, verschoben.',
      },
      {
        art: 'datum',
        bereich: `I${first}:J${last}`,
        von: '2000-01-01',
        bis: '2099-12-31',
        titel: 'Datum',
        hinweis: 'Datum als TT.MM.JJJJ',
        fehlertitel: 'Datum',
        fehler: 'Bitte ein Datum eingeben (TT.MM.JJJJ).',
      },
    ];
    sheet.bedingteFormate = [
      ...layerRules(`G${first}:G${last}`, 'G', first),
      {
        bereich: `A${first}:F${last} H${first}:L${last}`,
        formel: `$G${first}="überfällig"`,
        stil: { hintergrund: 'FCE4E4' },
      },
    ];
  }
  return sheet;
}

// --- Gantt ---------------------------------------------------------------------

const GANTT_HEADER = 7;
const GANTT_FIRST_COLUMN = 7; // H

function ganttSheet(m: ScheduleModel, linked: boolean, planFile: string | null): XlsxWriteSheet {
  const n = m.ganttSpalten;
  const column = (k: number) => columnLetter(GANTT_FIRST_COLUMN + k);
  const day = (k: number) => plusKT(m.ganttVon, k * m.raster);
  const freeSet = new Set(m.freie.map((f) => f.datum));
  const empty = (k: number): XlsxValue[] => Array.from({ length: k }, () => null);

  const lines: XlsxValue[][] = [
    [{ wert: marker(m, SHEET.gantt), stil: HINT }],
    [
      null,
      { wert: 'Zeitleiste ab', stil: TITLE },
      { datum: m.ganttVon, stil: cellStyle('hand', { fett: true }) },
      { wert: 'Tage je Spalte', stil: TITLE },
      { wert: m.raster, stil: cellStyle('hand', { fett: true }) },
      {
        wert: '7 = Wochen, 1 = Tage. Ein anderes Startdatum verschiebt die ganze Zeitleiste.',
        stil: HINT,
      },
    ],
    [
      null,
      {
        wert: 'S = Soll (spätester Zeitraum) · I = Ist · Ü = überfällig · Z = Zuschlag · A = Ausführungsbeginn · F = Feiertag/Schließzeit · W = Wochenende · ▼ = heute',
        stil: HINT,
      },
    ],
    [null, { wert: 'heute', stil: HINT }, ...empty(5)],
    [null, { wert: m.raster >= 7 ? 'KW' : 'Tag', stil: HINT }, ...empty(5)],
    [null, { wert: 'frei', stil: HINT }, ...empty(5)],
    header([
      HEADER.schluessel,
      HEADER.ganttName,
      HEADER.ganttSollBeginn,
      HEADER.ganttSollEnde,
      HEADER.ganttIstBeginn,
      HEADER.ganttIstEnde,
      HEADER.ganttStatus,
    ]),
  ];
  const timeStyle: XlsxStyle = { ausrichtung: 'mitte' };
  for (let k = 0; k < n; k += 1) {
    const x = column(k);
    const d = day(k);
    lines[3]!.push({
      formel: ganttTodayFormula(x, GANTT_HEADER),
      wert: ganttTodaySign(d, m.raster, m.stand),
      stil: timeStyle,
    });
    lines[4]!.push({
      formel: ganttWeekFormula(x, GANTT_HEADER),
      wert: ganttKwText(d, m.raster),
      stil: { ...timeStyle, schriftfarbe: COLOUR.text },
    });
    lines[5]!.push({
      formel: ganttFreeFormula(x, GANTT_HEADER),
      wert: ganttFreeSign(d, m.raster, freeSet),
      stil: timeStyle,
    });
    lines[6]!.push({
      formel: k === 0 ? NAME.ganttStart : `${column(k - 1)}${GANTT_HEADER}+${NAME.ganttRaster}`,
      datum: d,
      stil: { fett: true, hintergrund: COLOUR.kopf, format: 'datum-kurz', ausrichtung: 'mitte' },
    });
  }

  const planRef = (columnLetterOf: string, r: number) =>
    `${sheetRef(SHEET.plan)}$${columnLetterOf}$${r}`;
  const groups: { von: number; bis: number }[] = [];
  const linkTo = (r: number): XlsxLink =>
    planFile
      ? { datei: planFile, blatt: SHEET.plan, zelle: `B${r}`, tipp: 'im Vergabeterminplan öffnen' }
      : { blatt: SHEET.plan, zelle: `B${r}`, tipp: 'zum Vergabeterminplan' };
  const linkedDate = (columnIndex: string, pr: number | undefined, value: IsoDate | null): XlsxValue =>
    linked && pr ? formulaDate(emptyOr(planRef(columnIndex, pr)), value) : date(value, 'wert');
  const linkedText = (columnIndex: string, pr: number | undefined, value: string | null): XlsxValue =>
    linked && pr ? formula(emptyOr(planRef(columnIndex, pr)), value) : text(value, 'wert');

  for (const l of m.b.lose) {
    const r = lines.length + 1;
    const pr = m.planZeile.get(l.losId);
    const label = `${l.losNr ? `${l.losNr} ` : ''}${l.gewerkName}${l.berechnet ? '' : ' (nicht berechnet)'}`;
    const firstOne = l.schritte[0]?.spaetestBeginn ?? null;
    const row: XlsxValue[] = [
      text(l.losId, 'wert'),
      {
        wert: label,
        stil: { fett: true, hintergrund: COLOUR.los, rahmen: true },
        link: pr ? linkTo(pr) : undefined,
      },
      linkedDate('K', pr, firstOne),
      linkedDate('L', pr, l.ausfuehrungsbeginn),
      text(null, 'wert'),
      text(null, 'wert'),
      text(null, 'wert'),
    ];
    for (let k = 0; k < n; k += 1) {
      row.push({
        formel: ganttLotFormula(column(k), r, GANTT_HEADER),
        wert: ganttLotSign(day(k), m.raster, l.ausfuehrungsbeginn),
        stil: timeStyle,
      });
    }
    lines.push(row);
    const start = lines.length + 1;
    for (const s of m.schritte.filter((x) => x.los === l)) {
      const rs = lines.length + 1;
      const ps = m.planZeile.get(s.key);
      const surcharge = s.s.art === 'zuschlag';
      const srow: XlsxValue[] = [
        text(s.key, 'wert'),
        { wert: `   ${s.s.label}`, stil: cellStyle('wert'), link: ps ? linkTo(ps) : undefined },
        linkedDate('K', ps, s.s.spaetestBeginn),
        linkedDate('L', ps, s.s.spaetestEnde),
        linkedDate('O', ps, s.s.istBeginn),
        linkedDate('P', ps, s.s.istEnde),
        linkedText('Q', ps, s.status),
      ];
      const data = {
        sollBeginn: s.s.spaetestBeginn,
        sollEnde: s.s.spaetestEnde,
        istBeginn: s.s.istBeginn,
        istEnde: s.s.istEnde,
        status: s.status,
        zuschlag: surcharge,
      };
      for (let k = 0; k < n; k += 1) {
        srow.push({
          formel: ganttStepFormula(column(k), rs, GANTT_HEADER, surcharge),
          wert: ganttStepSign(day(k), m.raster, data, m.stand),
          stil: timeStyle,
        });
      }
      lines.push(srow);
    }
    if (lines.length >= start) groups.push({ von: start, bis: lines.length });
  }

  const first = column(0);
  const lastColumn = column(n - 1);
  const firstRow = GANTT_HEADER + 1;
  const lastRow = Math.max(firstRow, lines.length);
  const time = `${first}${firstRow}:${lastColumn}${lastRow}`;
  const z = `${first}${firstRow}`;
  const todayRule = `AND(TODAY()>=${first}$${GANTT_HEADER},TODAY()<${first}$${GANTT_HEADER}+${NAME.ganttRaster})`;
  const conditionalFormats: XlsxCondition[] = [
    {
      bereich: time,
      formel: `${z}="Ü"`,
      stil: { hintergrund: 'C00000', schriftfarbe: 'FFFFFF', fett: true },
    },
    {
      bereich: time,
      formel: `${z}="I"`,
      stil: { hintergrund: 'A9D08E', schriftfarbe: '375623', fett: true },
    },
    {
      bereich: time,
      formel: `OR(${z}="Z",${z}="A")`,
      stil: { hintergrund: '404040', schriftfarbe: 'FFFFFF', fett: true },
    },
    { bereich: time, formel: `${z}="S"`, stil: { hintergrund: '9DC3E6', schriftfarbe: '1F4E79' } },
    { bereich: time, formel: `${first}$6<>""`, stil: { hintergrund: 'D9D9D9' } },
    {
      bereich: `${first}4:${lastColumn}${lastRow}`,
      formel: todayRule,
      stil: { rahmen: { farbe: 'C00000', seiten: ['links', 'rechts'] } },
    },
    {
      bereich: `${first}4:${lastColumn}4`,
      formel: `${first}4<>""`,
      stil: { hintergrund: 'C00000', schriftfarbe: 'FFFFFF', fett: true },
    },
    {
      bereich: `${first}6:${lastColumn}6`,
      formel: `${first}6<>""`,
      stil: { hintergrund: 'D9D9D9', fett: true },
    },
  ];
  return {
    name: SHEET.gantt,
    zeilen: lines,
    kopfzeile: GANTT_HEADER,
    fixiert: { zeilen: GANTT_HEADER, spalten: GANTT_FIRST_COLUMN },
    tabFarbe: TAB.gantt,
    spaltenbreiten: [
      22,
      34,
      10.5,
      10.5,
      10.5,
      10.5,
      10,
      ...Array.from({ length: n }, () => (m.raster >= 7 ? 5.5 : 3.2)),
    ],
    ausgeblendeteSpalten: [0],
    zeilenGruppen: groups,
    bedingteFormate: conditionalFormats,
    pruefungen: [
      {
        art: 'datum',
        bereich: 'C2',
        von: '2000-01-01',
        bis: '2099-12-31',
        fehler: 'Bitte ein Datum eingeben (TT.MM.JJJJ).',
      },
      {
        art: 'ganzzahl',
        bereich: 'E2',
        von: 1,
        bis: 31,
        leerErlaubt: false,
        hinweis: '7 = Wochen, 1 = Tage',
        fehler: 'Eine ganze Zahl von 1 bis 31.',
      },
    ],
  };
}

// --- LV-Terminplan ---------------------------------------------------------------

function lvSheet(m: ScheduleModel, linked: boolean): XlsxWriteSheet {
  const lines: XlsxValue[][] = [
    [{ wert: marker(m, SHEET.lv), stil: HINT }],
    [
      {
        wert: `LV-Terminplan ${m.b.projektName}: je Gewerk die spätesten LV-Termine, aus dem Vergabeterminplan. Mehrere Lose eines Gewerks: der früheste Termin gilt.`,
        stil: TITLE,
      },
    ],
    marking([
      'wert',
      'wert',
      'wert',
      linked ? 'formel' : 'wert',
      linked ? 'formel' : 'wert',
      linked ? 'formel' : 'wert',
      linked ? 'formel' : 'wert',
      'wert',
      linked ? 'formel' : 'wert',
    ]),
    header([
      'Gewerk-ID',
      'Gewerk',
      'Lose',
      'LV-Bearbeitung von',
      'LV-Bearbeitung bis',
      'LV an AG zur Prüfung',
      'Versand',
      HEADER.puffer,
      'LV-Status (aus To-do)',
    ]),
  ];
  const lv = lvDates(m.b);
  for (const t of Object.values(lv)) {
    const lots = m.b.lose.filter((l) => t.lose.includes(l.losId));
    const linesOf = (kindValue: string) =>
      lots.flatMap((l) => {
        const s = l.schritte.find((x) => x.art === kindValue);
        const r = s ? m.planZeile.get(stepKey(l.losId, s.schrittId)) : undefined;
        return r ? [r] : [];
      });
    const earliestOne = (columnIndex: string, rows: number[]) => {
      const refs = rows.map((r) => `${sheetRef(SHEET.plan)}$${columnIndex}$${r}`);
      if (refs.length === 1) return emptyOr(refs[0]!);
      return `IF(COUNT(${refs.join(',')})=0,"",MIN(${refs.join(',')}))`;
    };
    const lvRows = linesOf('lv-bearbeitung');
    const dispatchRows = linesOf('versand');
    const cellDate = (columnIndex: string, rows: number[], value: IsoDate | null) =>
      linked && rows.length > 0 ? formulaDate(earliestOne(columnIndex, rows), value) : date(value, 'wert');
    const lvStep = lots
      .map((l) => m.schritte.find((x) => x.los === l && x.s.art === 'lv-bearbeitung'))
      .filter((x): x is ScheduleStep => x !== undefined);
    const statusText = lvStep.map((x) => x.status).join(' / ');
    lines.push([
      text(t.gewerk, 'wert'),
      text(t.gewerkName, 'wert'),
      text(t.lose.join(', '), 'wert'),
      cellDate('K', lvRows, t.lvBearbeitungVon),
      cellDate('L', lvRows, t.lvBearbeitungBis),
      cellDate('L', lvRows, t.lvAnAg),
      cellDate('L', dispatchRows, t.versand),
      text(t.pufferAT, 'wert'),
      linked && lvRows.length > 0
        ? formula(
            lvRows.map((r) => `${sheetRef(SHEET.plan)}$Q$${r}`).join('&" / "&'),
            statusText,
          )
        : text(statusText || null, 'wert'),
    ]);
  }
  return {
    name: SHEET.lv,
    zeilen: lines,
    kopfzeile: 4,
    fixiert: { zeilen: 4, spalten: 2 },
    tabFarbe: TAB.lv,
    spaltenbreiten: [16, 26, 22, 14, 14, 14, 12, 9, 16],
    zeilenhoehen: [undefined, undefined, 30, 32],
  };
}

// --- Kalender ----------------------------------------------------------------------

const WEEKDAY = ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag'];

function calendarSheet(m: ScheduleModel): XlsxWriteSheet {
  const stateCode = m.plan.kalender.land;
  const lines: XlsxValue[][] = [
    [{ wert: marker(m, SHEET.kalender), stil: HINT }],
    [
      {
        wert: `Freie Tage im Zeitraum der Zeitleiste: Feiertage ${stateCode ? `bundesweit und in ${stateCode}` : 'bundesweit'}, Schließzeiten des Projekts. Nur landesweite Feiertage; regionale Feiertage als Schließzeit in LV-Studio eintragen.`,
        stil: TITLE,
      },
    ],
    marking(['wert', 'wert', 'wert', 'wert']),
    header(['Datum', 'Wochentag', 'Art', 'Bezeichnung']),
  ];
  for (const f of m.freie) {
    lines.push([
      date(f.datum, 'wert'),
      text(WEEKDAY[weekdayName(f.datum)]!, 'wert'),
      text(f.art, 'wert'),
      text(f.name, 'wert'),
    ]);
  }
  return {
    name: SHEET.kalender,
    zeilen: lines,
    kopfzeile: 4,
    fixiert: { zeilen: 4, spalten: 0 },
    tabFarbe: TAB.kalender,
    spaltenbreiten: [12, 12, 22, 36],
    zeilenhoehen: [undefined, undefined, 30],
  };
}

// --- Info ----------------------------------------------------------------------

type FileKind = 'gesamt' | 'plan' | 'todo' | 'gantt';

/** Rows of the Info sheet the defined names point at. */
const INFO_ROW_STATE = 5;
const INFO_ROW_PREWARNING = 9;

function infoSheet(m: ScheduleModel, kindValue: FileKind, files: typeof FILES): XlsxWriteSheet {
  const z: XlsxValue[][] = [
    [{ wert: marker(m, SHEET.info), stil: HINT }],
    [{ wert: `Terminplan ${m.b.projektName}`, stil: { fett: true } }],
    [],
    [{ wert: 'Projekt', stil: TITLE }, text(m.b.projektName, 'wert')],
    [{ wert: 'Stand', stil: TITLE }, date(m.stand, 'wert')],
    [{ wert: 'Berechnet für', stil: TITLE }, date(m.b.heute, 'wert')],
    [
      { wert: 'Fassung', stil: TITLE },
      text(
        m.fassung === null
          ? 'keine Fassung gespeichert (aktueller Plan)'
          : (() => {
              const f = m.plan.fassungen[m.plan.fassungen.length - 1]!;
              return `Fassung ${f.nr} vom ${germanDate(f.datum)}: ${f.grund}`;
            })(),
        'wert',
      ),
    ],
    [
      { wert: 'Bundesland (Feiertage)', stil: TITLE },
      text(m.plan.kalender.land ?? 'nur bundesweite Feiertage', 'wert'),
    ],
    [
      { wert: 'Vorwarnzeit „bald fällig" (KT)', stil: TITLE },
      text(m.vorwarnung, 'hand'),
      { wert: 'default, keine Vorschrift; hier anpassbar', stil: HINT },
    ],
    [],
  ];
  const internal = (sheet: string): XlsxLink => ({ blatt: sheet, zelle: 'A1' });
  const external = (file: string, sheet: string): XlsxLink => ({ datei: file, blatt: sheet, zelle: 'A1' });
  const entry = (title: string, link: XlsxLink, description: string): XlsxValue[] => [
    { wert: title, stil: { schriftfarbe: '0563C1' }, link },
    { wert: description, stil: { umbruch: true } },
  ];
  z.push([{ wert: 'Blätter und wie sie zusammenhängen', stil: { fett: true } }]);
  const planHere = kindValue === 'gesamt' || kindValue === 'plan';
  const todoHere = kindValue === 'gesamt' || kindValue === 'todo';
  const ganttHere = kindValue === 'gesamt' || kindValue === 'gantt';
  const toPlan = planHere ? internal(SHEET.plan) : external(files.plan, SHEET.plan);
  const toTodo = todoHere ? internal(SHEET.todo) : external(files.todo, SHEET.todo);
  const toGantt = ganttHere ? internal(SHEET.gantt) : external(files.gantt, SHEET.gantt);
  z.push(
    entry(
      SHEET.plan,
      toPlan,
      `Je Los die Schritte mit Soll-Terminen aus LV-Studio. Ist Beginn, Ist Ende und Status ${
        kindValue === 'gesamt'
          ? 'holt das Blatt per Formel aus dem To-do (über den Schlüssel)'
          : 'stehen als Werte vom Stand der Datei'
      }.${planHere ? '' : ` (Datei ${files.plan})`}`,
    ),
    entry(
      SHEET.todo,
      toTodo,
      `Je Schritt und Los eine Aufgabe. Hier wird von Hand eingetragen: Status, begonnen am, erledigt am, Zuständig, Notiz. „fällig" ${
        kindValue === 'gesamt'
          ? 'kommt per Formel aus dem Vergabeterminplan, verschiebt sich also mit ihm'
          : 'ist der Soll-Termin vom Stand der Datei'
      }.${todoHere ? '' : ` (Datei ${files.todo})`}`,
    ),
    entry(
      SHEET.gantt,
      toGantt,
      `Balkenplan ohne Makros: jede Zelle der Zeitleiste ist eine Formel und zeigt einen Buchstaben, die Farbe kommt aus der bedingten Formatierung. Startdatum und Raster oben im Blatt.${ganttHere ? '' : ` (Datei ${files.gantt})`}`,
    ),
  );
  if (planHere) {
    z.push(
      entry(
        SHEET.lv,
        internal(SHEET.lv),
        'Je Gewerk die LV-Termine, per Formel aus dem Vergabeterminplan.',
      ),
    );
  }
  if (planHere || ganttHere) {
    z.push(
      entry(
        SHEET.kalender,
        internal(SHEET.kalender),
        'Feiertage und Schließzeiten; das Gantt markiert sie mit F.',
      ),
    );
  }
  if (kindValue !== 'gesamt') {
    z.push([
      {
        wert: `Diese Datei ist eine von drei getrennten Dateien. Formeln verbinden nur Blätter derselben Datei; den Abgleich zwischen den Dateien übernimmt das Makro „DateienVerknuepfen" (Terminplan_Makros.bas) oder ein neuer Export aus LV-Studio.`,
        stil: { umbruch: true },
      },
    ]);
  }
  z.push([]);
  z.push([{ wert: 'Farben und Spalten', stil: { fett: true } }]);
  z.push([
    text(MARKING.wert, 'wert'),
    {
      wert: 'grau: von LV-Studio berechnet; Änderungen hier gehen beim nächsten Export verloren und werden nicht zurückgelesen.',
      stil: { umbruch: true },
    },
  ]);
  z.push([
    text(MARKING.formel, 'formel'),
    { wert: 'blau: Formel, verknüpft mit einem anderen Blatt.', stil: { umbruch: true } },
  ]);
  z.push([
    text(MARKING.hand, 'hand'),
    {
      wert: 'gelb: hier wird eingetragen. Nur diese Spalten liest LV-Studio zurück.',
      stil: { umbruch: true },
    },
  ]);
  z.push([]);
  z.push([{ wert: 'Zurück zu LV-Studio', stil: { fett: true } }]);
  z.push([
    {
      wert: 'Die Datei (oder die CSV aus dem Makro „IstZurueckschreiben") in LV-Studio unter Termine einlesen. LV-Studio zeigt, was sich geändert hat, und übernimmt erst nach Bestätigung. Zeilen werden über den Schlüssel erkannt, nicht über die Position.',
      stil: { umbruch: true },
    },
  ]);
  if (m.b.befunde.length > 0 || m.b.nichtGeprueft.length > 0) {
    z.push([]);
    z.push([{ wert: 'Befunde der Berechnung (Stand der Datei)', stil: { fett: true } }]);
    const severity = { fehler: 'Fehler', warnung: 'Warnung', hinweis: 'Hinweis' } as const;
    for (const f of m.b.befunde) {
      z.push([
        { wert: severity[f.schwere], stil: { fett: f.schwere === 'fehler' } },
        { wert: f.text, stil: { umbruch: true } },
      ]);
    }
    for (const g of m.b.nichtGeprueft) {
      z.push([
        { wert: 'nicht geprüft' },
        { wert: `${g.pruefung}: ${g.grund}`, stil: { umbruch: true } },
      ]);
    }
  }
  return {
    name: SHEET.info,
    zeilen: z,
    kopfzeile: false,
    tabFarbe: TAB.info,
    spaltenbreiten: [34, 90, 40],
  };
}

// --- names and assembly ----------------------------------------------------------------

function nameList(allSheets: XlsxWriteSheet[]): XlsxName[] {
  const has = (name: string) => allSheets.find((b) => b.name === name);
  const out: XlsxName[] = [
    { name: NAME.stand, bezug: `${sheetRef(SHEET.info)}$B$${INFO_ROW_STATE}` },
    {
      name: NAME.vorwarnung,
      bezug: `${sheetRef(SHEET.info)}$B$${INFO_ROW_PREWARNING}`,
      kommentar: 'Vorwarnzeit in Kalendertagen, default',
    },
  ];
  const range = (sheet: XlsxWriteSheet, columnIndex: string, from: number) =>
    `${sheetRef(sheet.name)}$${columnIndex}$${from}:$${columnIndex}$${Math.max(from, sheet.zeilen.length)}`;
  const plan = has(SHEET.plan);
  if (plan) {
    out.push(
      { name: NAME.planSchluessel, bezug: range(plan, 'A', PLAN_HEADER_ROW + 1) },
      { name: NAME.planSollBeginn, bezug: range(plan, 'K', PLAN_HEADER_ROW + 1) },
      { name: NAME.planSollEnde, bezug: range(plan, 'L', PLAN_HEADER_ROW + 1) },
    );
  }
  const todo = has(SHEET.todo);
  if (todo) {
    out.push(
      { name: NAME.todoSchluessel, bezug: range(todo, 'A', TODO_HEADER_ROW + 1) },
      { name: NAME.todoStatus, bezug: range(todo, 'H', TODO_HEADER_ROW + 1) },
      { name: NAME.todoBeginn, bezug: range(todo, 'I', TODO_HEADER_ROW + 1) },
      { name: NAME.todoErledigt, bezug: range(todo, 'J', TODO_HEADER_ROW + 1) },
    );
  }
  const cal = has(SHEET.kalender);
  if (cal) {
    out.push({ name: NAME.freieTage, bezug: range(cal, 'A', 5) });
  }
  if (has(SHEET.gantt)) {
    out.push(
      { name: NAME.ganttStart, bezug: `${sheetRef(SHEET.gantt)}$C$2` },
      { name: NAME.ganttRaster, bezug: `${sheetRef(SHEET.gantt)}$E$2` },
    );
  }
  return out;
}

function fileStem(project: string): string {
  const ascii = project
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/Ä/g, 'Ae')
    .replace(/Ö/g, 'Oe')
    .replace(/Ü/g, 'Ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return ascii.slice(0, 40) || 'Projekt';
}

/** `Terminplan_<Projekt>.xlsx` (ASCII, as the Ablage names files). */
export function scheduleFileName(projectName: string): string {
  return `Terminplan_${fileStem(projectName)}.xlsx`;
}

/** The single workbook as sheets and writer options (pure; tests look inside). */
export function scheduleFolder(
  b: Calculation,
  plan: Schedule,
  opt: ScheduleFolderOptions = {},
): ScheduleFolder {
  const m = model(b, plan, opt);
  const info = infoSheet(m, 'gesamt', FILES);
  const planB = planSheet(m, true);
  const todo = todoSheet(m, true);
  const gantt = ganttSheet(m, true, null);
  const lv = lvSheet(m, true);
  const cal = calendarSheet(m);
  const allSheets = [info, planB, todo, gantt, lv, cal];
  return {
    dateiname: scheduleFileName(b.projektName),
    blaetter: allSheets,
    optionen: { namen: nameList(allSheets), aktivesBlatt: 0, neuBerechnen: true },
  };
}

/** The single workbook as `.xlsx` bytes (stored, synchronous). */
export function scheduleWorkbook(
  b: Calculation,
  plan: Schedule,
  opt: ScheduleFolderOptions = {},
): Uint8Array {
  const x = scheduleFolder(b, plan, opt);
  return writeXlsx(x.blaetter, x.optionen);
}

/** The single workbook, deflated (smaller; the app's download path). */
export function scheduleWorkbookCompressed(
  b: Calculation,
  plan: Schedule,
  opt: ScheduleFolderOptions = {},
): Promise<Uint8Array> {
  const x = scheduleFolder(b, plan, opt);
  return writeXlsxCompressed(x.blaetter, x.optionen);
}

/**
 * Three separate files instead of one workbook (0041 §5): each is
 * self-contained — formulas only within the file, values from the other
 * files as of the Stand, hyperlinks to the sibling files by relative path.
 */
export function scheduleFileFolders(
  b: Calculation,
  plan: Schedule,
  opt: ScheduleFolderOptions = {},
): ScheduleFolder[] {
  const folder = (
    kindValue: FileKind,
    fileName: string,
    construction: (m: ScheduleModel) => XlsxWriteSheet[],
  ): ScheduleFolder => {
    const m = model(b, plan, opt);
    // The plan's row numbers are needed for links even where the sheet is not written.
    planSheet(m, false);
    const allSheets = [infoSheet(m, kindValue, FILES), ...construction(m)];
    return { dateiname: fileName, blaetter: allSheets, optionen: { namen: nameList(allSheets), neuBerechnen: true } };
  };
  return [
    folder('plan', FILES.plan, (m) => [planSheet(m, false), lvSheet(m, true), calendarSheet(m)]),
    folder('todo', FILES.todo, (m) => [todoSheet(m, false)]),
    folder('gantt', FILES.gantt, (m) => [ganttSheet(m, false, FILES.plan), calendarSheet(m)]),
  ];
}

/** The three separate files as bytes (stored), keyed by file name. */
export function scheduleFiles(
  b: Calculation,
  plan: Schedule,
  opt: ScheduleFolderOptions = {},
): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const x of scheduleFileFolders(b, plan, opt)) {
    out[x.dateiname] = writeXlsx(x.blaetter, x.optionen);
  }
  return out;
}
