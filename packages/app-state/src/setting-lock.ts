/**
 * Locking a setting of a Baustein in the app (3b-2): the Baukasten locks a setting group, the window
 * „Eigenschaften“ then shows it read only. The same path as „aktualisieren aus“ and the Prüfpunkt
 * (`refresh.ts`): one change of the store's workflow, marked unsaved; the live stack takes it from
 * there. Locking changes no run (`lockedSettings` is outside the fingerprint), so nothing runs.
 */
import { blockAt, isSettingLocked, type SettingKey, setSettingLock } from '@lv-studio/workflow';
import { useStore } from './store.js';

/** Lock (`on`) or unlock a setting group of the block at report id `rid` (`wf-x/id`), on any level. */
export function setBlockSettingLock(rid: string, key: SettingKey, on: boolean): void {
  const s = useStore.getState();
  const block = blockAt(s.workflow, rid);
  if (!block || isSettingLocked(block, key) === on) return;
  useStore.setState({ workflow: setSettingLock(s.workflow, rid, key, on), dirty: true, saved: false });
}
