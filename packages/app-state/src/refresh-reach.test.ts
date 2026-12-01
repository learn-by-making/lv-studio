// @vitest-environment jsdom
/**
 * Package N „Aktualisieren erreichbar“, the app-state half:
 * opening a saved project keeps „nicht aktuell“ (1), but only on what was not current when saved (2),
 * and a Workflow node with a block inside that is not current reads „veraltet“ itself (3).
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { beforeEach, describe, expect, it } from 'vitest';
import { LINDENHOF_IDS } from './example-lindenhof.js';
import { loadExample } from './examples.js';
import { nodeStates } from './node-state.js';
import { lvStale, openProjectText, refreshMainLv, runMarksNow, sourceLoaded } from './refresh.js';
import { useStack } from './stack-store.js';
import { fingerprintFilesNow } from './stands.js';
import { useStore } from './store.js';

const EXAMPLES = '../../../beispiele/';
const LINDENHOF = fileURLToPath(new NodeURL(`${EXAMPLES}lindenhof/`, import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(LINDENHOF)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(LINDENHOF, name)));
}
const MAIN = `wf-lv-assembly/${LINDENHOF_IDS.main}`;
const s = () => useStore.getState();

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  s().newProject();
});

/** Lindenhof with one room changed and loaded: the room list blocks ran, everything behind is not current. */
async function lindenhofWithNewRooms(): Promise<void> {
  await loadExample('lindenhof', FILES);
  const rooms = s().rooms.map((r, i) => (i === 0 ? { ...r, floorArea: (r.floorArea ?? 0) + 1 } : r));
  useStore.setState({ rooms });
  await sourceLoaded({ kind: 'raumliste' });
}

const staleSorted = () => [...runMarksNow().changed].sort();

describe('opening a saved project keeps „nicht aktuell“', () => {
  it('a .lvstudio saved while not current opens with the same Bausteine „nicht aktuell“ and an unchanged LV', async () => {
    await lindenhofWithNewRooms();
    const stale = staleSorted();
    expect(stale).toContain(MAIN);
    const lv = structuredClone(s().project?.positions);
    const text = useStack.getState().saveStack();
    const r = await openProjectText(text, 'lindenhof.lvstudio');
    expect(r).toEqual({ ok: true });
    expect(staleSorted()).toEqual(stale);
    expect(lvStale().stale).toBe(true);
    expect(s().project?.positions).toEqual(lv);
    expect(s().dirty).toBe(false);
  }, 90_000);

  it('a file that cannot be read is refused with the reason, nothing runs', async () => {
    const r = await openProjectText('kein Projekt', 'kaputt.lvstudio');
    expect(r.ok).toBe(false);
  });
});

describe('opening marks only what was not current when saved', () => {
  it('saved after ↻ on the LV with the checks behind it still not current: after opening the LV is current, the checks are not', async () => {
    await lindenhofWithNewRooms();
    await refreshMainLv();
    expect(lvStale().stale).toBe(false);
    const behind = staleSorted();
    // Something behind the main LV is still not current, so the pending source stays.
    expect(behind.length).toBeGreaterThan(0);
    expect(behind).not.toContain(MAIN);
    expect(s().pendingSources).toEqual([{ kind: 'raumliste' }]);
    const lv = structuredClone(s().project?.positions);
    const text = useStack.getState().saveStack();
    expect(text).toContain('"staleBlocks"');
    await openProjectText(text, 'lindenhof.lvstudio');
    expect(lvStale().stale).toBe(false);
    expect(staleSorted()).toEqual(behind);
    expect(s().project?.positions).toEqual(lv);
  }, 120_000);
});

describe('a Workflow node reads „nicht aktuell“', () => {
  it('a node with a block inside that is not current is „veraltet“ on the top level, with its reason', async () => {
    await lindenhofWithNewRooms();
    const changed = runMarksNow().changed;
    const all = fingerprintFilesNow(s());
    const states = nodeStates({
      workflow: s().workflow,
      report: s().runReport,
      path: [],
      state: { run: s().runFingerprints ?? {}, files: (id) => all[id] ?? [] },
      marks: runMarksNow(),
    });
    const nodes = s().workflow.blocks.filter((b) => [...changed].some((k) => k.startsWith(`${b.id}/`)));
    expect(nodes.length).toBeGreaterThan(0);
    for (const n of nodes) expect(states.get(n.id)?.stage).toBe('veraltet');
    expect(states.get('wf-lv-assembly')?.warnings[0]?.kind).toBe('geaendert');
  }, 90_000);
});
