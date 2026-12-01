import {
  appendLog,
  ProjectFormatError,
  parseProject,
  projectFileName,
  serializeProject,
} from '@lv-studio/core';
import { emptyProject, type Position, type Title } from '@lv-studio/lv-model';
import {
  lvToTable,
  type Message,
  type ConvertedTable,
  tableToLv,
  type ConverterResult,
} from '@lv-studio/wandler';

/**
 * LV-Studio's own JSON — the project file (`.gbn`, `schemaVersion`) — ⇄ LV
 * table (0042).
 *
 * The file is self-describing: `schemaVersion` is its marker, and reading goes
 * through core's `parseProject()` with every migration, so an older file is
 * read the way the app reads it, and a newer one is refused with core's reason.
 * Only the LV travels: titles and positions with their effective values. The
 * rest of a project (rooms, rules, log, Arbeitsstand) has no column in a table
 * and is counted in the report, not silently dropped.
 */

export interface ProjectLv {
  name: string;
  titel: Title[];
  positionen: Position[];
}

export function readProject(text: string): ConverterResult<ProjectLv> {
  try {
    const p = parseProject(text);
    const report: Message[] = [];
    const rest: string[] = [];
    if (p.rooms.length > 0) rest.push(`${p.rooms.length} Räume`);
    if (p.log.length > 0) rest.push(`${p.log.length} Protokolleinträge`);
    if (p.manualHistory.length > 0) rest.push(`${p.manualHistory.length} Änderungen am Handwert`);
    if (Object.keys(p.workState).length > 0) rest.push('Arbeitsstand der Bausteine');
    if (Object.keys(p.settings).length > 0) rest.push('Einstellungen');
    if (rest.length > 0) {
      report.push({
        art: 'verworfen',
        text: `Aus dem Projekt geht nur das LV weiter; nicht übernommen: ${rest.join(', ')}.`,
      });
    }
    return {
      ok: true,
      ergebnis: { name: p.name, titel: p.titles, positionen: p.positions },
      bericht: report,
    };
  } catch (error) {
    return {
      ok: false,
      fehler:
        error instanceof ProjectFormatError
          ? `Kein lesbares LV-Studio-Projekt: ${error.message}`
          : `Kein lesbares LV-Studio-Projekt: ${error instanceof Error ? error.message : String(error)}`,
      bericht: [],
    };
  }
}

/** Project JSON → LV table (effective values, missing stays empty). */
export function projectToTable(text: string): ConverterResult<ConvertedTable> {
  const lv = readProject(text);
  if (!lv.ok) return lv;
  const t = lvToTable(lv.ergebnis.name, lv.ergebnis.titel, lv.ergebnis.positionen);
  return { ...t, bericht: [...lv.bericht, ...t.bericht] };
}

export interface ProjectOptions {
  /** Project name; default the table name. */
  name?: string;
  /** Timestamp of the log line; without it the project gets no log line, and the report says so. */
  datum?: Date;
}

/**
 * LV table → a new project file. Rows that make no position are reported and
 * left out (the same rule as Tabelle → GAEB); the positions are hand
 * positions whose formula names table and row. Checked by reading it back
 * through `parseProject()` before it is handed out.
 */
export function tableToProject(
  table: ConvertedTable,
  settings: ProjectOptions = {},
): ConverterResult<{ text: string; dateiname: string; positionen: number }> {
  const lv = tableToLv(table);
  if (!lv.ok) return lv;
  const report = [...lv.bericht];
  const name = settings.name ?? table.name;
  const project = emptyProject(name);
  project.sourceFile = table.name;
  project.titles = lv.ergebnis.titel;
  project.positions = lv.ergebnis.positionen;
  if (settings.datum) {
    project.log = appendLog(
      [],
      'import',
      `LV aus Tabelle „${table.name}“ gewandelt: ${lv.ergebnis.positionen.length} Positionen.`,
      settings.datum.toISOString(),
    );
  } else {
    report.push({
      art: 'info',
      text: 'Kein Datum übergeben: das Projekt bekommt keinen Protokolleintrag.',
    });
  }
  const text = serializeProject(project);
  try {
    parseProject(text);
  } catch (error) {
    return {
      ok: false,
      fehler: `Projektdatei wäre nicht lesbar: ${error instanceof Error ? error.message : String(error)}`,
      bericht: report,
    };
  }
  report.push({
    art: 'info',
    text: `${lv.ergebnis.positionen.length} Positionen als LV-Studio-Projekt (${project.schemaVersion}) geschrieben; Mengen ohne Raumbezug, Herkunft „aus Tabelle …, Zeile n“.`,
  });
  return {
    ok: true,
    ergebnis: { text, dateiname: projectFileName(name), positionen: lv.ergebnis.positionen.length },
    bericht: report,
  };
}
