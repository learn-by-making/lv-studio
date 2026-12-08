/**
 * A setting group of a Baustein, locked or not. The Baukasten locks a group
 * (a tick per group); the window „Eigenschaften“ — the normal view — then shows it read only, with a
 * sign and the word „gesperrt“. In the Baukasten a locked group stays editable.
 *
 * Every part that draws a lockable group wraps it in `SettingGroup` with the view it is drawn for;
 * the group decides once whether its controls appear, so the read-only state does not depend on the
 * layout. Like every shared part it writes no class of its own and no colour: the layouts draw it by
 * `data-setting-group`, `data-setting-locked`, `data-setting-locked-mark` and `data-setting-lock-toggle`.
 */
import { setBlockSettingLock, useStore } from '@lv-studio/app-state';
import { isSettingLocked, reportId, type SettingKey, workflowAtPath } from '@lv-studio/workflow';
import type { ReactNode } from 'react';
import { useDesign } from '../controls/design.js';

/** Where a Baustein's settings are drawn: the Baukasten's node window, or the window „Eigenschaften“. */
export type SettingsView = 'kit' | 'normal';

/** Whether group `setting` of block `id` (plain id on the Baukasten's level) is locked. */
export function useSettingLocked(id: string, setting: SettingKey): boolean {
  return useStore((s) => {
    const block = workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id);
    return block ? isSettingLocked(block, setting) : false;
  });
}

/** In the Baukasten: the tick that locks the group for the normal view. */
function SettingLockToggle({ id, setting, locked }: { id: string; setting: SettingKey; locked: boolean }) {
  const { ui, texts } = useDesign();
  return (
    <div data-setting-lock-toggle={setting}>
      <ui.Tick
        label={texts.node.lockToggle(texts.node.settingGroup[setting])}
        on={locked}
        onSwitch={() => {
          const s = useStore.getState();
          setBlockSettingLock(reportId(s.kitPath, id), setting, !locked);
        }}
      />
    </div>
  );
}

/** In the normal view: the sign, the word „gesperrt“ and where the lock is lifted. */
function SettingLockedMark({ setting }: { setting: SettingKey }) {
  const { texts, classes } = useDesign();
  const t = texts.properties;
  const label = t.lockedLabel(texts.node.settingGroup[setting]);
  return (
    <p data-setting-locked-mark={setting}>
      <span role="img" aria-label={label} title={label}>
        {t.lockedSign}
      </span>{' '}
      <span className={classes.strong}>{t.locked}</span> <span className={classes.quiet}>{t.lockedSentence}</span>
    </p>
  );
}

/**
 * One lockable setting group. `children` draws it, editable or read only as it is told: in the
 * Baukasten always editable, with the tick; in the normal view read only while it is locked, with
 * the mark. Draw it only where the group exists for the block, so a tick never locks nothing.
 */
export function SettingGroup({
  id,
  setting,
  view,
  children,
}: {
  id: string;
  setting: SettingKey;
  view: SettingsView;
  children: (editable: boolean) => ReactNode;
}) {
  const locked = useSettingLocked(id, setting);
  const editable = view === 'kit' || !locked;
  return (
    <div data-setting-group={setting} data-setting-locked={locked ? setting : undefined}>
      {editable ? null : <SettingLockedMark setting={setting} />}
      {children(editable)}
      {view === 'kit' ? <SettingLockToggle id={id} setting={setting} locked={locked} /> : null}
    </div>
  );
}
