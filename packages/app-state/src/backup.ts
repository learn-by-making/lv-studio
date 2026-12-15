/**
 * The backup of the open project (NB2): the whole project as its file is written — every Gewerk,
 * Workflow and LV, the phases, the Offene Punkte, the Ablage with its files' contents (`serialize` of
 * the stack with the open Spur folded in, `stackWithOpenTrack`) — kept in this browser while there is
 * unsaved work, so a reload or a crash does not cost it. The project format is not touched: the
 * backup carries the project file's text as it is.
 *
 * Pure: the record, and reading it back. The adapter that keeps it is `storage/backup-store.ts`, the
 * session's actions (write, look at the start, restore, discard) are `recovery.ts`.
 */
import { parseProject } from '@lv-studio/core';
import { parse, type ProjectStack, serialize } from '@lv-studio/stapel';

/** What a backup record says it is; a record of another kind is not read. */
export const BACKUP_KIND = 'lvstudio-sicherung/1';

export interface Backup {
  kind: typeof BACKUP_KIND;
  /** The project's id (`ProjectStack.id`). */
  projectId: string;
  /** The project's name, for the offer. */
  name: string;
  /** When the backup was written (ISO). */
  at: string;
  /** The project file's text, as saving would write it. */
  text: string;
}

/** The backup of a project at a time. */
export function backupOf(stack: ProjectStack, at: string): Backup {
  return { kind: BACKUP_KIND, projectId: stack.id, name: stack.name, at, text: serialize(stack) };
}

export type BackupRead = { ok: true; backup: Backup; stack: ProjectStack } | { ok: false };

/**
 * Read a kept record back, whole or not at all: the record's shape, the project file in it, and the
 * content of every Workflow it holds must read, or nothing is offered for loading (a backup is never
 * half-loaded). Never throws.
 */
export function readBackup(raw: unknown): BackupRead {
  if (typeof raw !== 'object' || raw === null) return { ok: false };
  const r = raw as Partial<Backup>;
  if (r.kind !== BACKUP_KIND || typeof r.text !== 'string' || typeof r.at !== 'string' || Number.isNaN(Date.parse(r.at))) return { ok: false };
  let stack: ProjectStack;
  try {
    stack = parse(r.text);
    for (const track of stack.tracks) if (track.content !== undefined) parseProject(JSON.stringify(track.content));
  } catch {
    return { ok: false };
  }
  return {
    ok: true,
    backup: { kind: BACKUP_KIND, projectId: stack.id, name: typeof r.name === 'string' && r.name ? r.name : stack.name, at: r.at, text: r.text },
    stack,
  };
}
