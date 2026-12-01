import type { Project } from '@lv-studio/lv-model';

/**
 * The storage contract.
 *
 * Every file access in the app goes through this interface. That is what keeps
 * the desktop option (Tauri, real paths, file watching) open without touching
 * anything above it, and it is why this file contains no DOM API: the browser
 * adapter lives in the app, the Tauri adapter would live next to it.
 */

/** How the current adapter can persist — shown in the status bar, because it changes what Save does. */
export type SaveMode =
  /** File System Access API: Save writes back into the same file. */
  | 'file'
  /** No file handle: Save produces a download. */
  | 'download'
  /** Browser storage only (autosave, recent projects). */
  | 'browser';

export interface OpenedProject {
  project: Project;
  /** Display name of the source, e.g. the file name. */
  fileName: string;
  /** True when the adapter can write back to this exact file. */
  writable: boolean;
}

export interface RecentProject {
  id: string;
  name: string;
  /** ISO timestamp of the last edit. */
  edited: string;
  /** Modules that produced content, for the subtitle in the project list. */
  modules: string[];
}

export interface Storage {
  readonly mode: SaveMode;
  /** Ask the user for a file and read it. `null` when they cancel. */
  open(): Promise<OpenedProject | null>;
  /** Write back to the opened file, or fall back to `saveAs`. */
  save(project: Project): Promise<void>;
  /** Always asks for a destination. */
  saveAs(project: Project): Promise<void>;
  /** Silent, frequent, crash-safety only — never a substitute for saving. */
  autosave(project: Project): Promise<void>;
  /** Restore the last autosave, e.g. after a tab crash. */
  loadAutosave(): Promise<Project | null>;
  recent(): Promise<RecentProject[]>;
  openRecent(id: string): Promise<OpenedProject | null>;
  forgetRecent(id: string): Promise<void>;
}
