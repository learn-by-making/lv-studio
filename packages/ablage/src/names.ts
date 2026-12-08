/**
 * Names that survive an office server.
 *
 * The folder is read on Windows file servers, through SMB from a Mac, inside a
 * ZIP and in a browser. Umlauts are the usual casualty there (NFC against NFD,
 * code pages in old ZIP tools), so a path segment holds only ASCII letters,
 * digits, `.`, `_` and `-`. German letters are transcribed, never dropped:
 * „Fußbodenaufbau" becomes `Fussbodenaufbau`, not `Fubodenaufbau`.
 */

/**
 * Longest relative path below the project folder: it leaves about 110 of Windows' 260 characters
 * for the server share and the project folder.
 */
export const MAX_RELATIVE_PATH = 150;
/** Longest single folder or file name. */
export const MAX_SEGMENT = 60;
/** Longest project folder name, so the server prefix keeps room. */
export const MAX_PROJECT_FOLDER = 40;

const TRANSCRIPTION: Record<string, string> = {
  ä: 'ae',
  ö: 'oe',
  ü: 'ue',
  Ä: 'Ae',
  Ö: 'Oe',
  Ü: 'Ue',
  ß: 'ss',
  ẞ: 'SS',
};

/** Names Windows refuses as a file or folder, whatever the extension. */
const RESERVED = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

/**
 * One path segment: transcribed, spaces to `_`, everything else a server or a
 * ZIP tool dislikes to `-`, no leading or trailing dot, never empty.
 */
export function pathPart(value: string, max = MAX_SEGMENT): string {
  let text = value.replace(/[äöüÄÖÜßẞ]/g, (z) => TRANSCRIPTION[z] ?? z);
  // Remaining accents (é, č, ø …): decompose and drop the combining marks.
  text = text.normalize('NFD').replace(/[̀-ͯ]/g, '');
  text = text
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/_{2,}/g, '_')
    .replace(/^[-_.]+|[-_.]+$/g, '');
  if (text.length > max) text = text.slice(0, max).replace(/[-_.]+$/g, '');
  if (text === '') text = 'ohne_Namen';
  const stemName = text.split('.')[0] ?? text;
  if (RESERVED.test(stemName)) text = `${text}_`;
  return text;
}

/** A file extension without dot, lower case, ASCII only. */
export function extensionOf(extension: string): string {
  const e = extension
    .replace(/^\.+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  return e === '' ? 'dat' : e.slice(0, 12);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** `YYYY-MM-DD` in local time — what the person in the office calls „heute". */
export function dayOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** `YYYY-MM-DD_HHMM` in local time, the name of a backup folder. */
export function timestampOf(date: Date): string {
  return `${dayOf(date)}_${pad(date.getHours())}${pad(date.getMinutes())}`;
}

/**
 * The day of an ISO string. A plain date („2026-10-14") is taken as written —
 * a plan dated the 14th must not become the 13th west of Greenwich. A full
 * timestamp is read in local time. Anything else yields null: a missing date
 * stays missing.
 */
export function dayFromText(value: string | undefined | null): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return dayOf(date);
}

/** Forward slashes, no `./`, no leading slash — the one spelling of a path. */
export function normalisePath(path: string): string {
  return path
    .replace(/\\/g, '/')
    .replace(/^(\.\/)+/, '')
    .replace(/^\/+/, '')
    .replace(/\/{2,}/g, '/');
}
