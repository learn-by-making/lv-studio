/**
 * Where the backup of the open project is kept (NB2): IndexedDB, beside the autosave and the project
 * folders' handles, under one key. One backup per browser: the project last worked on.
 *
 * IndexedDB holds the whole project file with its files' contents: the browser gives an origin a share
 * of the disk (hundreds of megabytes and more), not the few megabytes of `localStorage`. Where IndexedDB is
 * unusable (private mode, some `file://` pages) nothing is kept, and nothing fails.
 */
import type { Backup } from '../backup.js';
import { idbDelete, idbGet, idbPut, STORE_AUTOSAVE } from './idb.js';

const BACKUP_KEY = 'projekt-sicherung';

/** Keep the backup; false when the browser did not take it. */
export function backupPut(backup: Backup): Promise<boolean> {
  return idbPut(STORE_AUTOSAVE, backup, BACKUP_KEY);
}

/** The kept record as it is, unread (`readBackup` reads it), or null. */
export function backupGet(): Promise<unknown> {
  return idbGet<unknown>(STORE_AUTOSAVE, BACKUP_KEY).then((r) => r ?? null);
}

/** Forget the backup: after a save, or when the planner discards it. */
export function backupDelete(): Promise<void> {
  return idbDelete(STORE_AUTOSAVE, BACKUP_KEY);
}
