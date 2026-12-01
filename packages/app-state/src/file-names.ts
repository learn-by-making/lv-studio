/**
 * The pattern of result file names on three levels: `default` (ours),
 * `eigene` (the planner's own, in this browser under `lv-studio:file-names`) and `projekt`
 * (`ProjectStack.fileNamePattern`, travels with the project file). The nearest level wins.
 *
 * A pattern with an unknown placeholder is never stored: the setter returns the reason. A stored one
 * that became unreadable (an older browser value) falls back to the next level and says so.
 */
import { DEFAULT_INPUT_NAME_PATTERN, DEFAULT_RESULT_NAME_PATTERN, inputNamePatternProblem, resultNamePatternProblem } from '@lv-studio/ablage';
import type { ProjectStack } from '@lv-studio/stapel';
import { create } from 'zustand';
import { useStack } from './stack-store.js';

/** The app's own storage key (not part of any project). */
export const FILE_NAMES_KEY = 'lv-studio:file-names';

export type FileNameLevel = 'default' | 'eigene' | 'projekt';

/** The pattern in force and where it comes from. */
export interface FileNamePattern {
  pattern: string;
  level: FileNameLevel;
  /** A stored pattern that could not be used, with its reason; the next level was taken. */
  problem?: string;
}

/** Where there is no `localStorage` the own pattern lives for the session only. */
let inTheSession: string | null = null;

function storage(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null;
  }
}

/** The own pattern from this browser, or null. */
export function ownFileNamePattern(): string | null {
  let text: string | null = inTheSession;
  try {
    text = storage()?.getItem(FILE_NAMES_KEY) ?? inTheSession;
  } catch {
    /* storage blocked: the session copy */
  }
  if (!text) return null;
  try {
    const v = JSON.parse(text) as { pattern?: unknown };
    return typeof v.pattern === 'string' ? v.pattern : null;
  } catch {
    return null;
  }
}

/** The pattern for a project: projekt, else eigene, else default. */
export function fileNamePatternFor(stack: Pick<ProjectStack, 'fileNamePattern'> | null, own: string | null = ownFileNamePattern()): FileNamePattern {
  const problems: string[] = [];
  for (const [level, pattern] of [
    ['projekt', stack?.fileNamePattern],
    ['eigene', own],
  ] as const) {
    if (typeof pattern !== 'string' || pattern === '') continue;
    const problem = resultNamePatternProblem(pattern);
    if (!problem) return { pattern, level, ...(problems.length > 0 ? { problem: problems.join(' ') } : {}) };
    problems.push(`${level === 'projekt' ? 'Projekt' : 'Eigene'}: ${problem}`);
  }
  return { pattern: DEFAULT_RESULT_NAME_PATTERN, level: 'default', ...(problems.length > 0 ? { problem: problems.join(' ') } : {}) };
}

interface FileNamesState {
  /** The own pattern (null: none, the default applies). */
  own: string | null;
  /** Set or clear (null) the own pattern; returns the reason it was refused, or null. */
  setOwn: (pattern: string | null) => string | null;
  /** Set or clear (null) the project's pattern; returns the reason it was refused, or null. */
  setProject: (pattern: string | null) => string | null;
}

export const useFileNames = create<FileNamesState>((set) => ({
  own: ownFileNamePattern(),
  setOwn: (pattern) => {
    const value = pattern?.trim() || null;
    if (value) {
      const problem = resultNamePatternProblem(value);
      if (problem) return problem;
    }
    const text = value ? JSON.stringify({ pattern: value }) : null;
    inTheSession = text;
    try {
      if (text) storage()?.setItem(FILE_NAMES_KEY, text);
      else storage()?.removeItem(FILE_NAMES_KEY);
    } catch {
      /* storage blocked: the session copy stays */
    }
    set({ own: value });
    return null;
  },
  setProject: (pattern) => {
    const value = pattern?.trim() || null;
    if (value) {
      const problem = resultNamePatternProblem(value);
      if (problem) return problem;
    }
    return useStack.getState().aendere((stack) => {
      const { fileNamePattern: _, ...rest } = stack;
      return value ? { ...rest, fileNamePattern: value } : rest;
    });
  },
}));

/** The pattern in force for the open project, kept current with both levels. */
export function useFileNamePattern(): FileNamePattern {
  const own = useFileNames((s) => s.own);
  const projectPattern = useStack((s) => s.stack?.fileNamePattern);
  return fileNamePatternFor(projectPattern === undefined ? null : { fileNamePattern: projectPattern }, own);
}

/* ------------------------------------------------- the names of loaded files */

/**
 * The naming rule of loaded files in the project folder, on the
 * same three levels as the result names: `default` (`{datum}_{name}`), `eigene` (this browser, under
 * `lv-studio:input-names`) and `projekt` (`ProjectStack.inputNamePattern`, an optional field without
 * a format step). The nearest usable level wins; a stored one that cannot be used says so.
 */
export const INPUT_NAMES_KEY = 'lv-studio:input-names';

let inputInTheSession: string | null = null;

/** The own input name pattern from this browser, or null. */
export function ownInputNamePattern(): string | null {
  let text: string | null = inputInTheSession;
  try {
    text = storage()?.getItem(INPUT_NAMES_KEY) ?? inputInTheSession;
  } catch {
    /* storage blocked: the session copy */
  }
  if (!text) return null;
  try {
    const v = JSON.parse(text) as { pattern?: unknown };
    return typeof v.pattern === 'string' ? v.pattern : null;
  } catch {
    return null;
  }
}

/** The input name pattern for a project: projekt, else eigene, else default. */
export function inputNamePatternFor(stack: Pick<ProjectStack, 'inputNamePattern'> | null, own: string | null = ownInputNamePattern()): FileNamePattern {
  const problems: string[] = [];
  for (const [level, pattern] of [
    ['projekt', stack?.inputNamePattern],
    ['eigene', own],
  ] as const) {
    if (typeof pattern !== 'string' || pattern === '') continue;
    const problem = inputNamePatternProblem(pattern);
    if (!problem) return { pattern, level, ...(problems.length > 0 ? { problem: problems.join(' ') } : {}) };
    problems.push(`${level === 'projekt' ? 'Projekt' : 'Eigene'}: ${problem}`);
  }
  return { pattern: DEFAULT_INPUT_NAME_PATTERN, level: 'default', ...(problems.length > 0 ? { problem: problems.join(' ') } : {}) };
}

interface InputNamesState {
  own: string | null;
  /** Set or clear (null) the own input name pattern; returns the reason it was refused, or null. */
  setOwn: (pattern: string | null) => string | null;
  /** Set or clear (null) the project's input name pattern; returns the reason it was refused, or null. */
  setProject: (pattern: string | null) => string | null;
}

export const useInputNames = create<InputNamesState>((set) => ({
  own: ownInputNamePattern(),
  setOwn: (pattern) => {
    const value = pattern?.trim() || null;
    if (value) {
      const problem = inputNamePatternProblem(value);
      if (problem) return problem;
    }
    const text = value ? JSON.stringify({ pattern: value }) : null;
    inputInTheSession = text;
    try {
      if (text) storage()?.setItem(INPUT_NAMES_KEY, text);
      else storage()?.removeItem(INPUT_NAMES_KEY);
    } catch {
      /* storage blocked: the session copy stays */
    }
    set({ own: value });
    return null;
  },
  setProject: (pattern) => {
    const value = pattern?.trim() || null;
    if (value) {
      const problem = inputNamePatternProblem(value);
      if (problem) return problem;
    }
    return useStack.getState().aendere((stack) => {
      const { inputNamePattern: _, ...rest } = stack;
      return value ? { ...rest, inputNamePattern: value } : rest;
    });
  },
}));

/** The input name pattern in force for the open project, kept current with both levels. */
export function useInputNamePattern(): FileNamePattern {
  const own = useInputNames((s) => s.own);
  const projectPattern = useStack((s) => s.stack?.inputNamePattern);
  return inputNamePatternFor(projectPattern === undefined ? null : { inputNamePattern: projectPattern }, own);
}
