/**
 * Locking a setting of a Baustein (3b-2).
 *
 * A planner edits a Baustein's settings in the window „Eigenschaften“ (the normal view); the
 * Baukasten is for whoever edits the workflow. There a setting group can be locked: the window then
 * shows it read only, with its sign and the word „gesperrt“. In the Baukasten it stays editable.
 *
 * The lock is stored on the block (`BlockInstance.lockedSettings`), outside `config` and outside the
 * fingerprint: locking changes no run. Optional: a file without it reads as before, so no format step.
 *
 * Pure: no React, no DOM. What a group covers on screen is the window's business (`apps/gemeinsam`).
 */
import { changeBlockAt } from './checkpoint.js';
import type { BlockInstance, Workflow } from './workflow.js';

/**
 * The groups of settings the window „Eigenschaften“ shows, in the order it shows them: the node's
 * name, its files (loaded at the node), the formats of its result files, and „aktualisieren aus“
 * with the Prüfpunkt. The plugs of IN and OUT are workflow editing and cannot be locked.
 */
export const SETTING_KEYS = ['name', 'files', 'resultFormats', 'refresh'] as const;

export type SettingKey = (typeof SETTING_KEYS)[number];

export function isSettingKey(v: unknown): v is SettingKey {
  return typeof v === 'string' && (SETTING_KEYS as readonly string[]).includes(v);
}

/** The raw list as stored, or an empty one when the field is missing or no list. */
function stored(block: Pick<BlockInstance, 'lockedSettings'>): readonly unknown[] {
  return Array.isArray(block.lockedSettings) ? block.lockedSettings : [];
}

/**
 * The locked groups of a block, in `SETTING_KEYS` order. A value this version does not know (a
 * newer file's) is ignored here and kept in the field: it locks nothing this version shows.
 */
export function lockedSettingsOf(block: Pick<BlockInstance, 'lockedSettings'>): SettingKey[] {
  const list = stored(block);
  return SETTING_KEYS.filter((k) => list.includes(k));
}

/** Whether the group `key` of the block is locked. */
export function isSettingLocked(block: Pick<BlockInstance, 'lockedSettings'>, key: SettingKey): boolean {
  return stored(block).includes(key);
}

/**
 * The block with `key` locked (`on`) or unlocked. The known groups in `SETTING_KEYS` order, then what
 * a newer file brought; the field is removed when nothing is left, never written as an empty list.
 * Nothing to change returns the same block.
 */
export function withSettingLock<B extends BlockInstance>(block: B, key: SettingKey, on: boolean): B {
  if (isSettingLocked(block, key) === on) return block;
  const known = new Set<SettingKey>(lockedSettingsOf(block));
  if (on) known.add(key);
  else known.delete(key);
  const unknown = [...new Set(stored(block).filter((v) => !isSettingKey(v)))];
  const next = [...SETTING_KEYS.filter((k) => known.has(k)), ...unknown] as SettingKey[];
  const { lockedSettings: _, ...rest } = block;
  return (next.length > 0 ? { ...rest, lockedSettings: next } : rest) as B;
}

/** `root` with the group locked or unlocked on the block at report id `rid` (`wf-x/id`), on any level. */
export function setSettingLock(root: Workflow, rid: string, key: SettingKey, on: boolean): Workflow {
  return changeBlockAt(root, rid, (b) => withSettingLock(b, key, on));
}
