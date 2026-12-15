// @vitest-environment jsdom
/**
 * Locking a setting of a Baustein on the Lindenhof example: the Baukasten's
 * node window locks a setting group; the window „Eigenschaften“ (the normal view) then shows it read
 * only, with sign and word, and offers no control for it. In the Baukasten it stays editable.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { loadExample, setBlockSettingLock, trackLastRun, useStack, useStore } from '@lv-studio/app-state';
import { blockAt, innerWorkflow, isSettingLocked, type SettingKey } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { SURFACES } from '../blocks/index.js';
import { DesignFrame } from '../controls/design.js';
import { setNavigator } from './frame.js';
import { lvTable, lvTableView } from '../lv/lv-table.js';
import { NodeParameter, showNodeView } from './node.js';
import { PropertiesWindow, showProperties } from './properties.js';
import { select } from './selection.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { standAt } from './workflow-tabs.js';

const ROOT = fileURLToPath(new NodeURL('../../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(ROOT)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(ROOT, name)));
}

const view = lvTableView();
const table = lvTable({
  view,
  set: view.set,
  columns: [{ k: 'oz', w: 90 }],
  texts: { noCount: '', justificationMissing: '', quantityReason: '', priceReason: '', textReason: '', newTitle: '', copied: () => '' },
  hint: () => {},
});

/** Blocks that load a file at the node (`fileLoad` in their surface record). */
const LOADS_FILE = new Set<string>(Object.values(SURFACES).flatMap((s) => (s.fileLoad ? [s.id] : [])));

let stop: () => void = () => undefined;
let unregister: () => void = () => undefined;
/** A block of Lindenhof that loads a file, inside a Workflow node. */
let fileBlock = { node: '', id: '' };

beforeAll(async () => {
  stop = trackLastRun();
  await loadExample('lindenhof', FILES);
  unregister = setNavigator((target) => {
    if (target.kind === 'workflow') standAt(target);
  });
  for (const node of useStore.getState().workflow.blocks) {
    const found = innerWorkflow(node)?.blocks.find((b) => LOADS_FILE.has(b.definition));
    if (found) {
      fileBlock = { node: node.id, id: found.id };
      break;
    }
  }
  if (!fileBlock.id) throw new Error('Lindenhof: no block that loads a file');
});
afterAll(() => {
  unregister();
  stop();
});
afterEach(() => {
  cleanup();
  showProperties(false);
  select(null);
  // Every lock off again, so the tests do not depend on their order.
  for (const [node, id] of [
    [fileBlock.node, fileBlock.id],
    ['wf-lv-assembly', 'lv'],
  ] as const) {
    for (const k of ['name', 'files', 'resultFormats', 'refresh'] as const) setBlockSettingLock(`${node}/${id}`, k, false);
  }
});

const track = () => useStack.getState().activeTrack as string;
function goTo(node: string, station: string): void {
  const tr = useStack.getState().stack?.tracks.find((x) => x.id === track());
  if (!tr) throw new Error('no track');
  act(() => {
    standAt({ kind: 'workflow', phase: tr.phase, track: tr.id, trade: tr.trade ?? null, station, node });
  });
}
const lock = (node: string, id: string, k: SettingKey) => act(() => setBlockSettingLock(`${node}/${id}`, k, true));

const drawProperties = () => {
  showProperties(true);
  render(
    <DesignFrame value={BARE}>
      <PropertiesWindow table={table} />
    </DesignFrame>,
  );
  return document.querySelector('[data-properties]') as HTMLElement;
};
const drawKit = (id: string) => {
  act(() => showNodeView('einstellungen'));
  render(
    <DesignFrame value={BARE}>
      <NodeParameter id={id} onClose={() => {}} />
    </DesignFrame>,
  );
  return document.querySelector('[data-knoten-parameter]') as HTMLElement;
};
const nameInput = (root: ParentNode) => root.querySelector(`input[aria-label="${TEXTS.node.name}"]`);

describe('a setting locked in the Baukasten (3b-2)', () => {
  it('unlocked, the window „Eigenschaften“ offers the file load and the name, and no lock tick', () => {
    goTo(fileBlock.node, fileBlock.id);
    const root = drawProperties();
    expect(root.querySelector('[data-kp-datei-laden]')).toBeTruthy();
    expect(nameInput(root)).toBeTruthy();
    expect(root.querySelector('[data-setting-locked]')).toBeNull();
    expect(root.querySelector('[data-setting-lock-toggle]')).toBeNull();
  });

  it('a lock on „files“: the window offers no way to load a file and says „gesperrt“ with its sign', () => {
    goTo(fileBlock.node, fileBlock.id);
    lock(fileBlock.node, fileBlock.id, 'files');
    const root = drawProperties();
    expect(root.querySelector('[data-kp-datei-laden]')).toBeNull();
    const group = root.querySelector('[data-setting-locked="files"]') as HTMLElement;
    expect(group).toBeTruthy();
    const mark = group.querySelector('[data-setting-locked-mark="files"]') as HTMLElement;
    expect(mark.textContent).toContain(TEXTS.properties.lockedSign);
    expect(mark.textContent).toContain(TEXTS.properties.locked);
    // No hint where the lock is lifted (NB1.4).
    expect(mark.textContent).not.toContain('Baukasten');
    expect(mark.querySelector('[role="img"]')?.getAttribute('aria-label')).toBe(TEXTS.properties.lockedLabel(TEXTS.node.settingGroup.files));
    // The name is not locked: still offered.
    expect(nameInput(root)).toBeTruthy();
  });

  it('a lock on „name“: no input for the name; the name is shown as text', () => {
    goTo(fileBlock.node, fileBlock.id);
    lock(fileBlock.node, fileBlock.id, 'name');
    const root = drawProperties();
    expect(nameInput(root)).toBeNull();
    expect(root.querySelector('[data-properties-settings] input')).toBeNull();
    const shown = root.querySelector('[data-setting-locked="name"] [data-setting-value="name"]');
    const label = useStore.getState().workflow.blocks.find((b) => b.id === fileBlock.node);
    const block = label ? innerWorkflow(label)?.blocks.find((b) => b.id === fileBlock.id) : undefined;
    expect(shown?.textContent).toContain(block?.label ?? '');
    // The file load is not locked: still offered.
    expect(root.querySelector('[data-kp-datei-laden]')).toBeTruthy();
  });

  it('the same block in the Baukasten’s node window still offers both, plus the ticks, ticked', () => {
    goTo(fileBlock.node, fileBlock.id);
    lock(fileBlock.node, fileBlock.id, 'files');
    lock(fileBlock.node, fileBlock.id, 'name');
    const kit = drawKit(fileBlock.id);
    expect(kit.querySelector('[data-kp-datei-laden]')).toBeTruthy();
    expect(kit.querySelector('[data-setting-locked-mark]')).toBeNull();
    const files = kit.querySelector('[data-setting-lock-toggle="files"] input[type="checkbox"]') as HTMLInputElement;
    expect(files.checked).toBe(true);
    expect(kit.querySelector('[data-setting-lock-toggle="files"]')?.textContent).toBe(TEXTS.node.lockToggle(TEXTS.node.settingGroup.files));
    act(() => showNodeView('allgemein'));
    expect(nameInput(kit)).toBeTruthy();
    expect((kit.querySelector('[data-setting-lock-toggle="name"] input') as HTMLInputElement).checked).toBe(true);
  });

  it('the tick in the Baukasten locks and unlocks; the window follows', () => {
    goTo(fileBlock.node, fileBlock.id);
    const kit = drawKit(fileBlock.id);
    const tick = () => kit.querySelector('[data-setting-lock-toggle="files"] input') as HTMLInputElement;
    expect(tick().checked).toBe(false);
    act(() => {
      fireEvent.click(tick());
    });
    const rid = `${fileBlock.node}/${fileBlock.id}`;
    expect(isSettingLocked(blockAt(useStore.getState().workflow, rid) ?? { lockedSettings: [] }, 'files')).toBe(true);
    expect(tick().checked).toBe(true);
    const root = drawProperties();
    expect(root.querySelector('[data-kp-datei-laden]')).toBeNull();
    act(() => {
      fireEvent.click(tick());
    });
    expect(blockAt(useStore.getState().workflow, rid)?.lockedSettings).toBeUndefined();
    expect(root.querySelector('[data-kp-datei-laden]')).toBeTruthy();
  });

  it('a lock on result formats: its value as words, no choice; a lock of „refresh“ kept in a file is read as it came and stops nothing (14 Dec 2026)', () => {
    goTo('wf-lv-assembly', 'lv');
    const before = drawProperties();
    expect(before.querySelector('[data-result-formats] select')).toBeTruthy();
    expect(before.querySelector('[data-node-checkpoint-settings] [role="switch"]')).toBeTruthy();
    cleanup();
    lock('wf-lv-assembly', 'lv', 'resultFormats');
    lock('wf-lv-assembly', 'lv', 'refresh');
    // Kept on the block as it came (the project format does not change) …
    expect(blockAt(useStore.getState().workflow, 'wf-lv-assembly/lv')?.lockedSettings).toEqual(['resultFormats', 'refresh']);
    const root = drawProperties();
    expect(root.querySelector('[data-result-formats] select')).toBeNull();
    expect(root.querySelector('[data-setting-locked="resultFormats"] [data-setting-value="resultFormats"]')?.textContent).toBeTruthy();
    // … but „Ergebnis festhalten“ and the Prüfpunkt act in every view: no lock group, no lock mark for them.
    expect(root.querySelector('[data-setting-group="refresh"], [data-setting-locked="refresh"]')).toBeNull();
    expect(root.querySelector('[data-node-hold]')?.hasAttribute('disabled')).toBe(false);
    expect(root.querySelector('[data-node-checkpoint-settings] [role="switch"]')?.hasAttribute('disabled')).toBe(false);
    // ↻ is an action, not a setting: no lock hides it.
    expect(root.querySelector('[data-node-refresh-now-button]')).toBeTruthy();
    // In the Baukasten: the result formats keep their tick, „refresh“ has none any more.
    const kit = drawKit('lv');
    expect(kit.querySelector('[data-result-formats] select')).toBeTruthy();
    expect(kit.querySelector('[data-setting-lock-toggle="resultFormats"]')).toBeTruthy();
    expect(kit.querySelector('[data-setting-lock-toggle="refresh"]')).toBeNull();
    expect(kit.querySelectorAll('[data-node-checkpoint-settings] [role="switch"]').length).toBe(1);
  });
});
