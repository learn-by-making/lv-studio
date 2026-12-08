/**
 * Shared contract of the module blocks of the areas: Pläne,
 * IFC-Ansicht, Vorlagen, Übergeordnet/Kosten/Termine, Qualität,
 * Produktmatrix, Post.
 *
 * Each area lives in its own file under `areas/` and exports the same things, which `areas/index.ts`
 * gathers once for `store.ts` (`m3Actions`), `module-results.ts` (`m3ResultsOf`,
 * `EMPTY_M3_RESULTS`) and `work-state.ts` (`m3Save`, `m3Load`):
 *
 * - `<area>Actions(set, get)` — its store state (initial values) and actions;
 * - `<area>ResultsOf(values)` + `EMPTY_<AREA>_RESULTS` — its slice of
 *   `moduleResults` (every field an array: empty = did not run);
 * - `<area>Save(s)` / `<area>Load(saved)` — its per-Spur working state in
 *   `workState.m3.<key>` (Load resets every field it owns when nothing is stored);
 * - optional `example…(h)` steps the demo loader (`examples.ts`) calls.
 *
 * The runners of its blocks are in their behaviour records (`blocks/<id>.ts`); what a runner
 * shares with its area sits in a leaf file beside it (`plans-run.ts`, `quality-run.ts` …).
 *
 * The stack (`useStack`) is reached through `StoreState.stackAccess`, which
 * `stack-store.ts` sets when it is loaded — the store never imports the
 * stack store (that would be a module cycle).
 */
import type { Result, PhaseKey, ProjectStack, When } from '@lv-studio/stapel';
import type { StoreApi } from 'zustand';
import type { ExampleSource } from '../examples-sources.js';
import type { StoreState } from '../store.js';

export type SetState = StoreApi<StoreState>['setState'];
export type Read = StoreApi<StoreState>['getState'];

/** What the store may do with the project stack. Set by `stapel-store.ts`; null without one. */
export interface StackAccess {
  /** The stack as it is now (the open Spur not yet written back). */
  read: () => ProjectStack | null;
  /** The open Spur's id, or null. */
  activeTrack: () => string | null;
  /** The Workflow node whose tab is open in the LV track (`useStack.activeNode`), or null. */
  activeNode: () => string | null;
  /** Apply a pure function of `@lv-studio/stapel`. Returns the refusal reason, or null. */
  change: (fn: (stack: ProjectStack, when: When) => ProjectStack | Result) => string | null;
  /**
   * Hand an output of a Spur on as a new revision (stapel `publish`), which is
   * what makes the reading Spuren „nachziehen". `spur` defaults to the open one.
   */
  pass: (output: string, occasion: string, track?: string) => Promise<boolean>;
}

/** Everything one run produced on each port, over all blocks that ran (in run order). */
export interface ResultValues {
  list: unknown[];
  text: unknown[];
  findings: unknown[];
  positions: unknown[];
  lv: unknown[];
}

type Tagged = { kind: string };

/** Values of one tag, in order. */
export function tagged<T extends Tagged>(values: readonly unknown[], kind: T['kind']): T[] {
  return values.filter(
    (v): v is T => typeof v === 'object' && v !== null && (v as Tagged).kind === kind,
  );
}

/** The helpers the demo loader hands to an area's demo step. */
export interface ExampleHelp {
  /** The demo folder (`kulturspeicher-kranhafen`, …). */
  folder: string;
  /** The first file of the folder whose name (`post/01_….eml` for subfolders) matches, or null — recorded as missing. */
  file: (pattern: RegExp, description: string) => ExampleSource | null;
  /** Every matching file, sorted by name. */
  all: (pattern: RegExp) => ExampleSource[];
  /** Open the Spur of a phase (gewerk `null` = project-wide) and clear the engine's sources. */
  open: (phase: PhaseKey, trade: string | null) => string | null;
  /**
   * The last `open` found its Spur open already: since `lvprojekt/4` the old LV kinds are one
   * LV-Erstellung, and what an earlier step put into it (the LV, its blocks) is still there.
   */
  stayed: () => boolean;
  /** A project-level line for the Bericht. */
  hint: (text: string) => void;
  /** Record a file read into a Gewerk's line of the Bericht. */
  loaded: (trade: string, file: string) => void;
  /** Record what was not loaded in a Gewerk, and why. */
  notLoaded: (trade: string, reason: string) => void;
  /** Derive and report the open Spur's Fahrplan (call after the last run in that Spur). */
  finish: (track: string) => void;
}
