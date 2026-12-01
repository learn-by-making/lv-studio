/**
 * The name of a result file (C): a pattern
 * with German placeholders the planner can read and change — `{datum}_{projekt}_{spur}_{baustein}_{art}`
 * by default. The name is ASCII only (umlauts transcribed through `pfadteil`, never dropped), so it
 * survives a Windows server, a Mac over SMB and a ZIP tool alike.
 *
 * A placeholder without a value drops out together with one separator next to it, so a project
 * without a name gives `2026-11-08_Bodenbelag_LVZ_LV.x83`, not `2026-11-08__Bodenbelag…`. An unknown
 * placeholder is refused with its reason, never left in the name or guessed.
 */
import { extensionOf, pathPart, dayOf } from './names.js';
import { fillPattern, parsePattern, patternProblem } from './pattern.js';

/**
 * Longest result file name, extension included: longer than a folder segment of the Ablage
 * (`MAX_SEGMENT`), because the default pattern names five things; a ZIP folder plus the name stays
 * within `MAX_RELATIVER_PFAD`.
 */
export const RESULT_NAME_MAX = 100;

/** The placeholders a pattern may use, in the planner's words. */
export const RESULT_NAME_PLACEHOLDERS = ['datum', 'projekt', 'spur', 'baustein', 'art'] as const;
export type ResultNamePlaceholder = (typeof RESULT_NAME_PLACEHOLDERS)[number];

/** The pattern every result file gets until the planner sets another one. */
export const DEFAULT_RESULT_NAME_PATTERN = '{datum}_{projekt}_{spur}_{baustein}_{art}';

/** What a result file's name is made of. */
export interface ResultNameParts {
  /** The day of the run; a string is taken as written (`2026-11-08`). */
  date: Date | string;
  project: string;
  /** The track (the Gewerk of an LV track). */
  track: string;
  /** The block's name. */
  block: string;
  /** What the file holds (LV, Räume, Befunde …). */
  kind: string;
  /** The extension, without dot. */
  ext: string;
}

export type ResultName = { name: string } | { reason: string };

/** Why a pattern cannot be used, or null. */
export function resultNamePatternProblem(pattern: string): string | null {
  return patternProblem(pattern, RESULT_NAME_PLACEHOLDERS);
}

/** One result file's name, ASCII only, at most `RESULT_NAME_MAX` characters with its extension. */
export function resultFileName(pattern: string, parts: ResultNameParts): ResultName {
  const parsed = parsePattern(pattern, RESULT_NAME_PLACEHOLDERS);
  if ('reason' in parsed) return parsed;
  const values: Record<ResultNamePlaceholder, string> = {
    datum: typeof parts.date === 'string' ? parts.date.trim() : dayOf(parts.date),
    projekt: parts.project.trim(),
    spur: parts.track.trim(),
    baustein: parts.block.trim(),
    art: parts.kind.trim(),
  };
  const raw = fillPattern(parsed, values);
  if (raw === null) return { reason: 'Das Muster ergibt keinen Namen.' };
  const ext = extensionOf(parts.ext);
  // `pfadteil` keeps a dot; the extension is added after it, so a name never ends up with two.
  const stem = pathPart(raw, RESULT_NAME_MAX - ext.length - 1);
  return { name: `${stem}.${ext}` };
}

/**
 * Names made unique in their list: the second `a.xlsx` becomes `a-2.xlsx`, the third `a-3.xlsx`,
 * compared without regard to case (Windows and macOS do not tell them apart).
 */
export function uniqueResultNames(names: readonly string[]): string[] {
  const taken = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let candidate = name;
    for (let n = 2; taken.has(candidate.toLowerCase()); n += 1) candidate = `${stem}-${n}${ext}`;
    taken.add(candidate.toLowerCase());
    return candidate;
  });
}
