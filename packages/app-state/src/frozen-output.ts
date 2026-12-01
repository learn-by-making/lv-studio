/**
 * What a frozen block keeps, and how far a run is. Without a store of
 * its own beyond the progress, so the engine store can use it without a loop of imports.
 */
import type { BlockInstance, Bundle, RunProgress } from '@lv-studio/workflow';
import { create } from 'zustand';
import { base64ToBytes, bytesToBase64 } from './kette.js';

const BYTES = '$bytes';

/**
 * A bundle as JSON for the project file: bytes as base64. What JSON cannot hold (a Map, a
 * function, a class instance with methods) is named by its port in `lost`, never dropped silently.
 */
export function bundleToJson(bundle: Bundle): { json: string; lost: string[] } {
  const lost = new Set<string>();
  let port = '';
  const json = JSON.stringify(bundle, function (this: unknown, key: string, value: unknown) {
    if (this === bundle) port = key;
    if (value instanceof Uint8Array) return { [BYTES]: bytesToBase64(value) };
    if (value instanceof Map || value instanceof Set || typeof value === 'function') {
      lost.add(port);
      return undefined;
    }
    return value;
  });
  return { json, lost: [...lost] };
}

/** The bundle back out of `bundleToJson`; undefined when it cannot be read. */
export function bundleFromJson(json: string): Bundle | undefined {
  try {
    const value = JSON.parse(json, (_key, v: unknown) =>
      v && typeof v === 'object' && !Array.isArray(v) && typeof (v as Record<string, unknown>)[BYTES] === 'string' && Object.keys(v).length === 1
        ? base64ToBytes((v as Record<string, string>)[BYTES] as string)
        : v,
    ) as unknown;
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Bundle) : undefined;
  } catch {
    return undefined;
  }
}

/** The kept output of a frozen block, or undefined (not frozen, nothing kept, unreadable). */
export function frozenBundleOf(block: BlockInstance | undefined): Bundle | undefined {
  return block?.frozen && block.frozenOutput ? bundleFromJson(block.frozenOutput.json) : undefined;
}

/** The run in progress: how far, and up to which node (null: everything). Null when none runs. */
export interface RunProgressState {
  progress: RunProgress | null;
  target: string | null;
}

export const useRunProgress = create<RunProgressState>(() => ({ progress: null, target: null }));
