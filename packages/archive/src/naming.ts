import type { OutputPurpose } from '@lv-studio/lv-model';

/**
 * What a produced file is called. Where it goes is the Ablage's business (`packages/ablage`,
 * `outputFilingEntry`): since the linked project folder the old folders `eingang/`,
 * `ausgang/`, `versendet/` and `schnittstelle/` are gone; „versendet“ is a fact in the record
 * (`OutputRecord.sentAt`), not a place.
 */

/** Only drafts are disposable. The other two are records. */
export function isDisposable(purpose: OutputPurpose): boolean {
  return purpose === 'arbeitsstand';
}

/**
 * Make a fragment safe for a file name without turning it into mush.
 * German letters survive; everything a file system dislikes becomes a dash.
 */
export function slug(value: string): string {
  return value
    .trim()
    .replace(/[^\w äöüÄÖÜß.-]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '');
}

function stamp(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  const time = `${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `${day}_${time}`;
}

export interface NameParts {
  /** What the file is, e.g. `LV_X83` or `Mengenermittlung`. */
  label: string;
  extension: string;
  date: Date;
  /** Recipient or target tool, appended after a double dash. */
  qualifier?: string;
}

/**
 * `2026-10-06_1510_LV_X83__Muster-GmbH.x83`
 *
 * The timestamp leads so the folder sorts itself chronologically, and there is
 * deliberately no place for a version word — nothing here will ever be called
 * `final_v2`.
 */
export function outputFileName(parts: NameParts): string {
  const tail = parts.qualifier ? `__${slug(parts.qualifier)}` : '';
  const extension = parts.extension.replace(/^\./, '');
  return `${stamp(parts.date)}_${slug(parts.label)}${tail}.${extension}`;
}

/** Same shape for files taken in, so the input folder sorts the same way. */
export function inputFileName(originalName: string, date: Date): string {
  const dot = originalName.lastIndexOf('.');
  const base = dot > 0 ? originalName.slice(0, dot) : originalName;
  const extension = dot > 0 ? originalName.slice(dot + 1) : 'dat';
  return `${stamp(date)}_${slug(base)}.${extension}`;
}
