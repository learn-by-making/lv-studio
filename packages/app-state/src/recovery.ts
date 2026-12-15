/**
 * „Wiederherstellen“ after a reload (NB2): the session's side of the backup (`backup.ts`).
 *
 * - `writeBackup` keeps the whole project while there is unsaved work (the session calls it two
 *   seconds after the last change); a save forgets it (`saveProjectFile`), so a backup that is there
 *   is always newer than the last save.
 * - `checkBackup` looks at the start: a readable backup becomes the offer (name, date and time), one
 *   that cannot be read is said, never loaded.
 * - `restoreBackup` rebuilds the whole project through the one open path (`openProjectText`) and
 *   marks it unsaved; `discardBackup` forgets it.
 *
 * The offer is made once: answered, or left when a project is opened another way.
 */
import { create } from 'zustand';
import { backupOf, readBackup } from './backup.js';
import { openProjectText } from './refresh.js';
import { stackWithOpenTrack, useStack } from './stack-store.js';
import { backupDelete, backupGet, backupPut } from './storage/backup-store.js';
import { useStore } from './store.js';

export interface RecoveryState {
  /** A readable backup found at the start, offered once: the project's name and when it was written (ISO). */
  offer: { name: string; at: string } | null;
  /** The backup found at the start cannot be read: it is said, and only discarding is offered. */
  unreadable: boolean;
}

export const useRecovery = create<RecoveryState>(() => ({ offer: null, unreadable: false }));

/** The project file's text of the backup offered. */
let offered: string | null = null;

function closeOffer(): void {
  offered = null;
  useRecovery.setState({ offer: null, unreadable: false });
}

/** Keep the open project as a backup in this browser. False without a project, or when the browser did not take it. */
export async function writeBackup(at: string = new Date().toISOString()): Promise<boolean> {
  const stack = stackWithOpenTrack();
  if (!stack) return false;
  return backupPut(backupOf(stack, at));
}

/** At the start: is there a backup? Readable, it is offered; unreadable, it is said. */
export async function checkBackup(): Promise<void> {
  const raw = await backupGet();
  if (raw === null || raw === undefined) {
    closeOffer();
    return;
  }
  const r = readBackup(raw);
  if (!r.ok) {
    offered = null;
    useRecovery.setState({ offer: null, unreadable: true });
    return;
  }
  offered = r.backup.text;
  useRecovery.setState({ offer: { name: r.backup.name, at: r.backup.at }, unreadable: false });
}

/**
 * „Wiederherstellen“: the whole project of the backup (every Gewerk, Workflow, LV and file of the
 * Ablage), opened as a saved file is and marked unsaved. False when there is nothing readable to restore.
 */
export async function restoreBackup(): Promise<boolean> {
  const text = offered;
  if (text === null) return false;
  closeOffer();
  const r = await openProjectText(text);
  if (!r.ok) return false;
  // Restored work is by definition unsaved.
  useStore.setState({ dirty: true, saved: false });
  return true;
}

/** „Verwerfen“: the backup is forgotten. */
export async function discardBackup(): Promise<void> {
  closeOffer();
  await backupDelete();
}

// A project opened another way (new, open, example) answers the offer: it is not made again.
useStack.subscribe((s, before) => {
  if (s.stack && !before.stack && (useRecovery.getState().offer || useRecovery.getState().unreadable)) closeOffer();
});
