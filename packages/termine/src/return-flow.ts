/**
 * The way back (0041 §3): Ist dates, statuses and notes from the To-do sheet
 * of a workbook LV-Studio wrote — or from the CSV the macro
 * `IstZurueckschreiben` writes — compared against the plan.
 *
 * Nothing is guessed: the file must carry our marker line, columns are found
 * by their exact headings, rows by their key. The result is a proposal
 * (`vorschlaege`) and a report; `uebernehmeIstVorschlaege()` applies it once
 * the planner has confirmed. Rules:
 *  - An empty cell never clears a recorded value (silence is not „delete").
 *  - A row whose fields contradict each other (erledigt am set, status
 *    „in Arbeit") is reported and not proposed.
 *  - A key the plan does not know is reported, never matched by position.
 */
import { readCsv, readXlsx, XlsxError } from '@lv-studio/import';
import { type IsoDate, isIsoDate } from './calendar.js';
import { TODO_TO_STATUS } from './workbook.js';
import {
  SHEET,
  FILES,
  HEADER,
  readTemplatesRow,
  TODO_STATUS,
  type TodoStatus,
  type TemplatesDetail,
} from './workbook-text.js';
import { type ActualDate, setActual, type Schedule } from './plan';
import { calculateSchedule } from './calculation.js';

export type ReturnMessageKind =
  | 'unbekannte-zeile'
  | 'doppelte-zeile'
  | 'ungueltiges-datum'
  | 'ungueltiger-status'
  | 'widerspruch'
  | 'leer-bleibt'
  | 'fehlende-zeilen'
  | 'andere-fassung'
  | 'hinweis';

export interface ReturnMessage {
  art: ReturnMessageKind;
  schwere: 'fehler' | 'warnung' | 'hinweis';
  /** Row in the file (1-based), `null` for the whole file. */
  zeile: number | null;
  schluessel: string | null;
  text: string;
}

export interface ActualProposal {
  schluessel: string;
  zeile: number;
  gewerkName: string;
  label: string;
  bisher: ActualDate | null;
  neu: ActualDate;
  /** What changes, in words („Status: offen → erledigt"). */
  aenderungen: string[];
}

export type DateReturnFlow =
  | {
      ok: true;
      quelle: 'xlsx' | 'csv';
      vorlage: TemplatesDetail;
      vorschlaege: ActualProposal[];
      unveraendert: number;
      meldungen: ReturnMessage[];
    }
  | { ok: false; grund: string };

const STATUS_WORD = new Map(TODO_STATUS.map((s) => [s.toLowerCase(), s]));
const PLAN_TO_TODO: Record<ActualDate['status'], TodoStatus> = {
  geplant: 'offen',
  laufend: 'in Arbeit',
  erledigt: 'erledigt',
  verschoben: 'verschoben',
};

const MS_PER_DAY = 86_400_000;

/**
 * A date cell as the readers give it back: `TT.MM.JJJJ` (a date-formatted
 * cell), ISO, or an Excel serial number (the column is a date column by
 * the marker, so a bare number there is a date, not a guess). Two-digit
 * years are refused: the century would be a guess.
 */
export function readActualDate(text: string): { ok: true; datum: IsoDate } | { ok: false } {
  const t = text.trim();
  let iso: string | null = null;
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  if (de) iso = `${de[3]}-${de[2]!.padStart(2, '0')}-${de[1]!.padStart(2, '0')}`;
  else if (/^\d{4}-\d{2}-\d{2}$/.test(t)) iso = t;
  else if (/^\d{5}$/.test(t)) {
    const n = Number(t);
    iso = new Date(Date.UTC(1899, 11, 30) + n * MS_PER_DAY).toISOString().slice(0, 10);
  }
  if (!iso || !isIsoDate(iso) || iso < '2000-01-01' || iso > '2099-12-31') return { ok: false };
  return { ok: true, datum: iso };
}

interface ScheduleColumns {
  schluessel: number;
  status: number;
  begonnen: number;
  erledigt: number;
  notiz: number;
}

function columnsFrom(header: string[]): ScheduleColumns | string {
  const find = (t: string) => header.findIndex((k) => k.trim() === t);
  const s: ScheduleColumns = {
    schluessel: find(HEADER.schluessel),
    status: find(HEADER.todoStatus),
    begonnen: find(HEADER.begonnen),
    erledigt: find(HEADER.erledigt),
    notiz: find(HEADER.notiz),
  };
  const isMissing = Object.entries(s)
    .filter(([, i]) => i < 0)
    .map(
      ([k]) =>
        ({
          schluessel: HEADER.schluessel,
          status: HEADER.todoStatus,
          begonnen: HEADER.begonnen,
          erledigt: HEADER.erledigt,
          notiz: HEADER.notiz,
        })[k as keyof ScheduleColumns],
    );
  return isMissing.length > 0
    ? `Spalte${isMissing.length > 1 ? 'n' : ''} ${isMissing.map((f) => `„${f}"`).join(', ')} fehlt.`
    : s;
}

const same = (a: string | undefined, b: string | undefined) => (a ?? '') === (b ?? '');

/**
 * Evaluates rows that start with the marker line. Shared by the xlsx and
 * the CSV path, so both follow the same rules.
 */
function evaluate(
  rows: string[][],
  source: 'xlsx' | 'csv',
  expectedSheets: string[],
  plan: Schedule,
): DateReturnFlow {
  const template = readTemplatesRow(rows[0]?.[0] ?? '');
  if (!template) {
    return {
      ok: false,
      grund: `Keine LV-Studio-Terminplan-Datei: in A1 fehlt die Zeile „# lv-studio-Vorlage terminplan/1 · …". Andere Dateien werden nicht erraten.`,
    };
  }
  if (!expectedSheets.includes(template.blatt)) {
    return {
      ok: false,
      grund: `Die Kennzeile nennt „${template.blatt}", erwartet war ${expectedSheets.map((b) => `„${b}"`).join(' oder ')}.`,
    };
  }
  if (template.projekt !== plan.projektName) {
    return {
      ok: false,
      grund: `Die Datei gehört zum Projekt „${template.projekt}", geöffnet ist „${plan.projektName}". Nichts übernommen.`,
    };
  }
  const headerIndex = rows.findIndex((r, i) => i > 0 && (r[0] ?? '').trim() === HEADER.schluessel);
  if (headerIndex < 0) {
    return { ok: false, grund: `Keine Kopfzeile mit „${HEADER.schluessel}" in Spalte A gefunden.` };
  }
  const columns = columnsFrom(rows[headerIndex]!);
  if (typeof columns === 'string') return { ok: false, grund: columns };

  const messages: ReturnMessage[] = [];
  const report = (
    kindValue: ReturnMessageKind,
    severity: ReturnMessage['schwere'],
    line: number | null,
    keyText: string | null,
    text: string,
  ) => messages.push({ art: kindValue, schwere: severity, zeile: line, schluessel: keyText, text });

  const latestVersion = plan.fassungen[plan.fassungen.length - 1]?.nr ?? null;
  if (template.fassung !== latestVersion) {
    report(
      'andere-fassung',
      'hinweis',
      null,
      null,
      `Die Datei wurde zu ${template.fassung === null ? 'keiner gespeicherten Fassung' : `Fassung ${template.fassung}`} erzeugt, der Plan steht bei ${latestVersion === null ? 'keiner gespeicherten Fassung' : `Fassung ${latestVersion}`}. Schritte, die es nicht mehr gibt, werden gemeldet.`,
    );
  }

  // The steps the plan knows, with their labels.
  const b = calculateSchedule(plan, template.stand);
  const steps = new Map<
    string,
    { losId: string; schrittId: string; gewerkName: string; label: string }
  >();
  for (const l of b.lose) {
    for (const s of l.schritte) {
      steps.set(`${l.losId}/${s.schrittId}`, {
        losId: l.losId,
        schrittId: s.schrittId,
        gewerkName: l.gewerkName,
        label: s.label,
      });
    }
  }

  const proposals: ActualProposal[] = [];
  const seen = new Map<string, number>();
  let unchanged = 0;
  for (let i = headerIndex + 1; i < rows.length; i += 1) {
    const row = rows[i]!;
    const no = i + 1;
    const cell = (k: number) => (row[k] ?? '').trim();
    const keyText = cell(columns.schluessel);
    if (row.every((c) => (c ?? '').trim() === '')) continue;
    if (keyText === '') {
      report(
        'unbekannte-zeile',
        'warnung',
        no,
        null,
        `Zeile ${no}: ohne Schlüssel, nicht zuzuordnen.`,
      );
      continue;
    }
    const step = steps.get(keyText);
    if (!step) {
      report(
        'unbekannte-zeile',
        'warnung',
        no,
        keyText,
        `Zeile ${no}: Schlüssel „${keyText}" gibt es im Plan nicht; nicht übernommen.`,
      );
      continue;
    }
    if (seen.has(keyText)) {
      report(
        'doppelte-zeile',
        'fehler',
        no,
        keyText,
        `Zeile ${no}: Schlüssel „${keyText}" steht schon in Zeile ${seen.get(keyText)}; beide nicht übernommen.`,
      );
      continue;
    }
    seen.set(keyText, no);
    const place = `Zeile ${no} (${step.gewerkName}, ${step.label})`;

    const statusText = cell(columns.status);
    let status: TodoStatus | null = null;
    if (statusText !== '') {
      status = STATUS_WORD.get(statusText.toLowerCase()) ?? null;
      if (!status) {
        report(
          'ungueltiger-status',
          'fehler',
          no,
          keyText,
          `${place}: Status „${statusText}" ist keiner von ${TODO_STATUS.join(', ')}; Zeile nicht übernommen.`,
        );
        continue;
      }
    }
    const dateField = (k: number, name: string): IsoDate | null | 'fehler' => {
      const t = cell(k);
      if (t === '') return null;
      const d = readActualDate(t);
      if (!d.ok) {
        report(
          'ungueltiges-datum',
          'fehler',
          no,
          keyText,
          `${place}: „${name}" = „${t}" ist kein Datum (TT.MM.JJJJ); Zeile nicht übernommen.`,
        );
        return 'fehler';
      }
      return d.datum;
    };
    const startDate = dateField(columns.begonnen, HEADER.begonnen);
    const end = dateField(columns.erledigt, HEADER.erledigt);
    if (startDate === 'fehler' || end === 'fehler') continue;
    const note = cell(columns.notiz);

    const soFar =
      plan.ist.find((x) => x.losId === step.losId && x.schrittId === step.schrittId) ?? null;

    if (status === null) {
      if (startDate || end || note) {
        report(
          'widerspruch',
          'warnung',
          no,
          keyText,
          `${place}: Datum oder Notiz ohne Status; nicht übernommen.`,
        );
      } else if (soFar) {
        report(
          'leer-bleibt',
          'hinweis',
          no,
          keyText,
          `${place}: Status leer; im Plan bleibt „${PLAN_TO_TODO[soFar.status]}".`,
        );
        unchanged += 1;
      } else unchanged += 1;
      continue;
    }
    if (end && status !== 'erledigt') {
      report(
        'widerspruch',
        'warnung',
        no,
        keyText,
        `${place}: „${HEADER.erledigt}" gesetzt, aber Status „${status}"; nicht übernommen.`,
      );
      continue;
    }
    if (startDate && end && startDate > end) {
      report(
        'ungueltiges-datum',
        'fehler',
        no,
        keyText,
        `${place}: begonnen (${startDate}) nach erledigt (${end}); nicht übernommen.`,
      );
      continue;
    }

    // Empty cells keep what the plan has.
    const isNew: ActualDate = {
      losId: step.losId,
      schrittId: step.schrittId,
      status: TODO_TO_STATUS[status],
    };
    const b2 = startDate ?? soFar?.beginn;
    const e2 = end ?? soFar?.ende;
    const n2 = note !== '' ? note : soFar?.notiz;
    if (b2) isNew.beginn = b2;
    if (e2) isNew.ende = e2;
    if (n2) isNew.notiz = n2;
    for (const [field, value, name] of [
      ['beginn', startDate, HEADER.begonnen],
      ['ende', end, HEADER.erledigt],
    ] as const) {
      if (!value && soFar?.[field]) {
        report(
          'leer-bleibt',
          'hinweis',
          no,
          keyText,
          `${place}: „${name}" leer; im Plan bleibt ${soFar[field]}.`,
        );
      }
    }
    if (note === '' && soFar?.notiz) {
      report(
        'leer-bleibt',
        'hinweis',
        no,
        keyText,
        `${place}: Notiz leer; die Notiz im Plan bleibt.`,
      );
    }
    if (isNew.status === 'erledigt' && !isNew.ende) {
      report(
        'hinweis',
        'hinweis',
        no,
        keyText,
        `${place}: erledigt ohne „${HEADER.erledigt}"; der Plan rechnet mit dem Soll-Termin.`,
      );
    }

    const changes: string[] = [];
    const oldStatus = soFar ? PLAN_TO_TODO[soFar.status] : 'offen';
    if (oldStatus !== status) changes.push(`Status: ${oldStatus} → ${status}`);
    if (!same(soFar?.beginn, isNew.beginn))
      changes.push(`begonnen am: ${soFar?.beginn ?? '–'} → ${isNew.beginn ?? '–'}`);
    if (!same(soFar?.ende, isNew.ende))
      changes.push(`erledigt am: ${soFar?.ende ?? '–'} → ${isNew.ende ?? '–'}`);
    if (!same(soFar?.notiz, isNew.notiz)) changes.push('Notiz geändert');
    if (changes.length === 0) {
      unchanged += 1;
      continue;
    }
    proposals.push({
      schluessel: keyText,
      zeile: no,
      gewerkName: step.gewerkName,
      label: step.label,
      bisher: soFar,
      neu: isNew,
      aenderungen: changes,
    });
  }
  // Doubles: drop every proposal of a key that appeared twice.
  const duplicate = new Set(
    messages.filter((m) => m.art === 'doppelte-zeile').map((m) => m.schluessel),
  );
  const cleaned = proposals.filter((v) => !duplicate.has(v.schluessel));

  const missing = [...steps.keys()].filter((k) => !seen.has(k));
  if (missing.length > 0) {
    report(
      'fehlende-zeilen',
      'hinweis',
      null,
      null,
      `${missing.length} Schritt${missing.length === 1 ? '' : 'e'} des Plans ${missing.length === 1 ? 'steht' : 'stehen'} nicht in der Datei; für ${missing.length === 1 ? 'ihn' : 'sie'} ändert sich nichts.`,
    );
  }
  return { ok: true, quelle: source, vorlage: template, vorschlaege: cleaned, unveraendert: unchanged, meldungen: messages };
}

/** Reads the To-do sheet of a Terminplan workbook (single or `To-do.xlsx`). */
export function scheduleFromWorkbook(bytes: Uint8Array, plan: Schedule): DateReturnFlow {
  let sheets: { name: string; rows: string[][] }[];
  try {
    sheets = readXlsx(bytes).sheets;
  } catch (e) {
    return {
      ok: false,
      grund: e instanceof XlsxError ? e.message : 'Die Datei ist keine lesbare .xlsx-Datei.',
    };
  }
  const todo = sheets.find((s) => s.name === SHEET.todo);
  if (!todo) {
    return {
      ok: false,
      grund: `Kein Blatt „${SHEET.todo}" in der Datei. Ist-Termine werden nur aus dem To-do gelesen (Gesamtmappe oder ${FILES.todo}).`,
    };
  }
  return evaluate(todo.rows, 'xlsx', [SHEET.todo], plan);
}

/** Reads the CSV the macro `IstZurueckschreiben` writes (UTF-8, `;`). */
export function scheduleFromCsv(bytes: Uint8Array, plan: Schedule): DateReturnFlow {
  const { rows } = readCsv(bytes, { delimiter: ';' });
  return evaluate(rows, 'csv', [ACTUAL_FEEDBACK], plan);
}

/** The sheet word in the marker of the macro's CSV. */
export const ACTUAL_FEEDBACK = 'Ist-Rückmeldung';

/** Applies confirmed proposals. Pure: returns a new plan, the old one is untouched. */
export function adoptActualProposals(
  plan: Schedule,
  proposals: readonly ActualProposal[],
): Schedule {
  return proposals.reduce((p, v) => setActual(p, v.neu), plan);
}
