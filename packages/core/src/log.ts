import type { LogEntry, LogKind } from '@lv-studio/lv-model';

/**
 * The log is append-only and not deletable — that is the whole point of it. No
 * function in this file edits or removes an entry, and nothing else in the app
 * may either; a module cannot reach it at all.
 *
 * Entries are kept newest-first, which is how they are read.
 */

export interface LogDetails {
  sections: {
    title: string;
    rows: { kind: string; subject: string; before: string; after: string }[];
  }[];
}

export function appendLog(
  log: readonly LogEntry[],
  kind: LogKind,
  text: string,
  now: string,
  details?: LogDetails,
): LogEntry[] {
  const nextId = log.reduce((max, e) => Math.max(max, e.id), 0) + 1;
  const entry: LogEntry = details
    ? { id: nextId, ts: now, kind, text, details }
    : { id: nextId, ts: now, kind, text };
  return [entry, ...log];
}

/** What the log says for a value by hand whose „Grund / Quelle“ the planner left empty. */
export const NO_REASON = 'ohne Angabe';

/**
 * The reason or source of a value by hand as the log writes it: the planner's words, or „ohne
 * Angabe“ when none was given (the source may be given once at a higher level).
 * Never an invented reason.
 */
export function reasonText(reason: string | undefined): string {
  const t = reason?.trim() ?? '';
  return t === '' ? NO_REASON : t;
}

/** CSV for the log view's export: semicolon-separated, so Excel de-DE opens it directly. */
export function logToCsv(log: readonly LogEntry[]): string {
  const quote = (v: string): string => (/[";\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const rows = [
    ['Zeitpunkt', 'Art', 'Eintrag'].join(';'),
    ...log.map((e) => [e.ts, e.kind, quote(e.text)].join(';')),
  ];
  // BOM so Excel detects UTF-8 and German umlauts survive the round trip.
  return `﻿${rows.join('\r\n')}\r\n`;
}
