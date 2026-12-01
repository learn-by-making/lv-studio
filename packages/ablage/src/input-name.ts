/**
 * The name of a loaded file in the project folder (2026-11-19):
 * a pattern with German placeholders, like the names of result files (`result-name.ts`) and with
 * the same mechanism — an empty placeholder drops out with one separator beside it, the result goes
 * through `pathPart` (ASCII, umlauts transcribed), an unknown placeholder is refused with its reason.
 *
 * `{datum}` is the date of the content when the planner gave one, else the day of loading;
 * `{name}` is the file's own name without its extension; `{version}` the Stand's number;
 * `{art}` what the file is in German (Raumliste, Modell, Angebot …); `{gewerk}` and `{projekt}`.
 * The extension is always the original file's.
 */
import { dayFromText, dayOf, extensionOf, pathPart } from './names.js';
import { fillPattern, parsePattern, patternProblem } from './pattern.js';

/** Longest name of a loaded file, extension included (as for result files). */
export const INPUT_NAME_MAX = 100;

/** The placeholders an input name pattern may use, in the planner's words. */
export const INPUT_NAME_PLACEHOLDERS = ['datum', 'name', 'version', 'art', 'gewerk', 'projekt'] as const;
export type InputNamePlaceholder = (typeof INPUT_NAME_PLACEHOLDERS)[number];

/** The pattern every loaded file gets until the planner sets another one. */
export const DEFAULT_INPUT_NAME_PATTERN = '{datum}_{name}';

/** What a loaded file's name is made of. Everything but the file name and the load time may be missing. */
export interface InputNameParts {
  /** The file's name as loaded, with its extension. */
  fileName: string;
  /** The date of the content as the planner stated it (ISO date). */
  contentDate?: string | null;
  /** When it was loaded: an ISO timestamp, or a Date (read in local time). */
  loadedAt: Date | string;
  /** The Stand's number. */
  version?: number | null;
  /** What the file is, in German (`{art}`). */
  kind?: string | null;
  trade?: string | null;
  project?: string | null;
}

export type InputName =
  | {
      /** The name with its extension. */
      name: string;
      /** The name without its extension. */
      stem: string;
      /** The original file's extension, as the Ablage writes extensions (lower case, ASCII). */
      ext: string;
    }
  | { reason: string };

/** `Raumbuch EG.xlsx` → `{ stem: 'Raumbuch EG', ext: 'xlsx' }`; a folder in front is dropped. */
export function splitFileName(fileName: string): { stem: string; ext: string } {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  const dot = base.lastIndexOf('.');
  return dot > 0 ? { stem: base.slice(0, dot), ext: base.slice(dot + 1) } : { stem: base, ext: '' };
}

/** Why an input name pattern cannot be used, or null. */
export function inputNamePatternProblem(pattern: string): string | null {
  return patternProblem(pattern, INPUT_NAME_PLACEHOLDERS);
}

/** The day `{datum}` stands for: the content's date when given and readable, else the loading day. */
export function inputNameDay(parts: Pick<InputNameParts, 'contentDate' | 'loadedAt'>): string | null {
  return (
    dayFromText(parts.contentDate ?? null) ??
    (typeof parts.loadedAt === 'string' ? dayFromText(parts.loadedAt) : dayOf(parts.loadedAt))
  );
}

/** One loaded file's name, ASCII only, at most `INPUT_NAME_MAX` characters with its extension. */
export function inputFileName(pattern: string, parts: InputNameParts): InputName {
  const parsed = parsePattern(pattern, INPUT_NAME_PLACEHOLDERS);
  if ('reason' in parsed) return parsed;
  const { stem: own, ext: originalExt } = splitFileName(parts.fileName);
  const version = parts.version;
  const values: Record<InputNamePlaceholder, string> = {
    datum: inputNameDay(parts) ?? '',
    name: own.trim(),
    version: typeof version === 'number' && Number.isFinite(version) && version > 0 ? String(version) : '',
    art: parts.kind?.trim() ?? '',
    gewerk: parts.trade?.trim() ?? '',
    projekt: parts.project?.trim() ?? '',
  };
  const raw = fillPattern(parsed, values);
  if (raw === null) return { reason: 'Das Muster ergibt keinen Namen.' };
  const ext = extensionOf(originalExt);
  const stem = pathPart(raw, INPUT_NAME_MAX - ext.length - 1);
  return { name: `${stem}.${ext}`, stem, ext };
}
