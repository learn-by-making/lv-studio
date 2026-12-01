/**
 * Names in the Terminplan workbook that more than one place relies on: the
 * writer, the reader (`rueckfluss.ts`) and the VBA module (`vba.ts`). One
 * source, so a heading cannot drift between them.
 */

export const SCHEDULE_TEMPLATE = 'terminplan/1' as const;
export const TEMPLATE_PREFIX = `# lv-studio-Vorlage ${SCHEDULE_TEMPLATE}` as const;

export const SHEET = {
  info: 'Info',
  plan: 'Vergabeterminplan',
  todo: 'To-do',
  gantt: 'Gantt',
  lv: 'LV-Terminplan',
  kalender: 'Kalender',
} as const;

/** Column headings. The reader and the macros find columns by these exact texts. */
export const HEADER = {
  schluessel: 'Schlüssel',
  // Vergabeterminplan
  los: 'Los',
  gewerk: 'Gewerk',
  vergabeart: 'Vergabeart',
  kontingent: 'Kontingent',
  verfahren: 'Verfahren',
  schritt: 'Schritt',
  verantwortlich: 'Verantwortlich',
  dauer: 'Dauer',
  einheit: 'Einheit',
  sollBeginn: 'Soll Beginn (spätestens)',
  sollEnde: 'Soll Ende (spätestens)',
  fruehestEnde: 'frühestens Ende',
  puffer: 'Puffer AT',
  istBeginn: 'Ist Beginn (aus To-do)',
  istEnde: 'Ist Ende (aus To-do)',
  status: 'Status (aus To-do)',
  lage: 'Lage',
  // To-do
  aufgabe: 'Aufgabe',
  faellig: 'fällig',
  todoStatus: 'Status',
  begonnen: 'begonnen am',
  erledigt: 'erledigt am',
  zustaendig: 'Zuständig',
  notiz: 'Notiz',
  // Gantt
  ganttName: 'Los / Schritt',
  ganttSollBeginn: 'Soll Beginn',
  ganttSollEnde: 'Soll Ende',
  ganttIstBeginn: 'Ist Beginn',
  ganttIstEnde: 'Ist Ende',
  ganttStatus: 'Status',
} as const;

/** The four words of the Status dropdown, and what they mean in the plan. */
export const TODO_STATUS = ['offen', 'in Arbeit', 'erledigt', 'verschoben'] as const;
export type TodoStatus = (typeof TODO_STATUS)[number];

/** Defined names in the workbook. */
export const NAME = {
  planSchluessel: 'Plan_Schluessel',
  planSollBeginn: 'Plan_SollBeginn',
  planSollEnde: 'Plan_SollEnde',
  todoSchluessel: 'ToDo_Schluessel',
  todoStatus: 'ToDo_Status',
  todoBeginn: 'ToDo_Beginn',
  todoErledigt: 'ToDo_Erledigt',
  freieTage: 'Freie_Tage',
  ganttStart: 'Gantt_Start',
  ganttRaster: 'Gantt_Raster',
  stand: 'Stand',
  vorwarnung: 'Vorwarnung_KT',
} as const;

/** The default file names of the separate-files option and of the single workbook. */
export const FILES = {
  plan: 'Vergabeterminplan.xlsx',
  todo: 'To-do.xlsx',
  gantt: 'Gantt.xlsx',
} as const;

export const MARKING = {
  wert: 'aus LV-Studio, nicht überschreiben',
  formel: 'Formel (verknüpft), nicht überschreiben',
  hand: 'von Hand',
} as const;

/** The marker line in A1 of every sheet. */
export function templateRow(
  sheet: string,
  project: string,
  state: string,
  version: number | null,
): string {
  return `${TEMPLATE_PREFIX} · ${sheet} · ${project} · Stand ${state} · Fassung ${
    version === null ? '–' : version
  }`;
}

export interface TemplatesDetail {
  blatt: string;
  projekt: string;
  stand: string;
  fassung: number | null;
}

/** Reads a marker line; `null` when it is not ours (no guessing on anything else). */
export function readTemplatesRow(line: string): TemplatesDetail | null {
  const text = line.trim();
  if (!text.startsWith(`${TEMPLATE_PREFIX} · `)) return null;
  const m = /^(.+?) · (.+) · Stand (\d{4}-\d{2}-\d{2}) · Fassung (\d+|–)$/.exec(
    text.slice(TEMPLATE_PREFIX.length + 3),
  );
  if (!m) return null;
  return {
    blatt: m[1]!,
    projekt: m[2]!,
    stand: m[3]!,
    fassung: m[4] === '–' ? null : Number(m[4]),
  };
}
