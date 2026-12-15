/**
 * Back to the start page (14 Dec 2026): the open project is closed, and nothing of it stays — the stack and the
 * open Workflow, the store's project, LV, working state, run, selection and Baukasten path (`closedProjectFields`),
 * the project file's handle, the linked project folder of this session, a run's progress. What belongs to this
 * browser stays (light/dark, the recent projects, the libraries, a backup offer: answered elsewhere).
 *
 * It asks nothing. Whether there is unsaved work to ask about is `projectUnsavedNow()`: the one flag every change
 * goes through (`useStore.dirty`), the same the browser's question before a reload reads.
 */
import { useRunProgress } from './frozen-output.js';
import { useProjectFolder } from './project-folder.js';
import { useStack } from './stack-store.js';
import { projectFolder } from './storage/folder.js';
import { useStore } from './store.js';

/** A project is open and has work that is not saved. */
export function projectUnsavedNow(): boolean {
  const s = useStore.getState();
  return s.project !== null && s.dirty;
}

/** Close the open project: afterwards no project is open, nothing is unsaved, the start page shows. */
export function closeOpenProject(): void {
  // The stack first, so nothing that follows the stack writes the closing project's state onto a Spur.
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, activeNode: null, loaded: null, message: null, ifcPerTrack: {} });
  useStore.getState().leaveProject();
  // The folder belongs to the project it was connected for: let go of it in this session; it stays kept in
  // this browser, so opening the project again connects it as before.
  if (projectFolder.projectId !== null) projectFolder.release();
  useProjectFolder.setState({ status: 'kein', name: null, check: null, message: null });
  useStore.setState({ folderName: null });
  useRunProgress.setState({ progress: null, target: null });
}
