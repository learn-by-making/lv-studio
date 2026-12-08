// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { allBlocks, INPUT_NODE_ID, readPlugs, workflowAtPath } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { ablageOf, inOfBlock } from './ablage.js';
import { listEnsure } from './examples-sources.js';
import { listenAt } from './liste-read.js';
import { sourcesOfBlock } from './stands.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const EXAMPLES = '../../../beispiele/';
const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new NodeURL(`${EXAMPLES}${name}`, import.meta.url))));
const s = () => useStore.getState();
const sp = () => useStack.getState();

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  sp().newProject('2d', 'Testbau Am Kiesweg', ['Bodenbelag']);
  const track = sp().stack?.tracks.find((t) => t.phase === 'lv-erstellung');
  if (track) sp().openTrack(track.id);
});

/** The report id of a block wherever it sits. */
function rid(id: string): string {
  const f = allBlocks(s().workflow).find((x) => x.block.id === id);
  return f ? [...f.path, id].join('/') : id;
}

describe('IN loads everything (KA3)', () => {
  it('a room list loaded for a Liste goes into the Ablage at IN, a plug names it, a wire feeds the Liste', async () => {
    const liste = listEnsure('raeume');
    const r = await s().inFileLoad('liste', { name: 'Raumliste_Sonnenhof.csv', inhalt: bytes('Raumliste_Sonnenhof.csv') }, { instanceId: liste });
    expect(r.atIn).toBe(true);
    // The block holds no file; IN does.
    expect(s().blockFiles[liste]).toBeUndefined();
    const at = inOfBlock(s().workflow, liste);
    expect(at).not.toBeNull();
    const level = workflowAtPath(s().workflow, at?.path ?? []);
    const input = level.blocks.find((b) => b.definition === INPUT_NODE_ID);
    const plugs = readPlugs(input?.config ?? {});
    const plug = plugs.findIndex((p) => p.source?.file === 'Raumliste_Sonnenhof.csv');
    expect(plugs[plug]?.kind).toBe('list');
    expect(level.connections).toContainEqual({ from: input?.id, to: liste, fromPort: 'list', toPort: 'list', plug });
    expect(ablageOf(s().workflow, s().blockFiles).map((e) => e.name)).toEqual(['Raumliste_Sonnenhof.csv']);
    // The file is a source of the Liste: loading it runs the Liste.
    expect(sourcesOfBlock(s().workflow, rid(liste), s().blockFiles)).toContainEqual({ kind: 'bausteindatei', block: input?.id, file: 'Raumliste_Sonnenhof.csv' });

    await s().generateLv();
    const read = listenAt(s().runReport?.outputs.get(rid(liste)), 'raeume')[0];
    expect(read?.zeilen.length).toBeGreaterThan(0);
    expect((s().project?.positions ?? []).length).toBeGreaterThan(0);
  });

  it('two lists of one kind come in on two plugs of IN, each wire carrying its own file', async () => {
    const rooms = listEnsure('raeume');
    const doors = listEnsure('tueren');
    await s().inFileLoad('liste', { name: 'Raumliste_Sonnenhof.csv', inhalt: bytes('Raumliste_Sonnenhof.csv') }, { instanceId: rooms });
    await s().inFileLoad('liste', { name: 'Tuerliste_Sonnenhof_EG.csv', inhalt: bytes('Tuerliste_Sonnenhof_EG.csv') }, { instanceId: doors });
    await s().generateLv();
    expect(listenAt(s().runReport?.outputs.get(rid(rooms)))[0]?.name).toBe('Raumliste_Sonnenhof.csv');
    expect(listenAt(s().runReport?.outputs.get(rid(doors)))[0]?.name).toBe('Tuerliste_Sonnenhof_EG.csv');
    expect(s().runReport?.skipped.filter((x) => x.id === rid(rooms) || x.id === rid(doors))).toEqual([]);
  });

  it('a file IN cannot read is refused with the formats it reads', async () => {
    const at = inOfBlock(s().workflow, listEnsure('raeume'));
    const reason = await s().inFileAdd(at?.path ?? [], at?.inId ?? '', { name: 'Notiz.docx', inhalt: new Uint8Array([1, 2]) });
    expect(reason).toMatch(/^„Notiz\.docx“ kann IN nicht lesen\. IN liest Tabellen \(xlsx, CSV\)/);
  });

  it('a planner without the Baukasten loads a file on the page of a Workflow: the same plug and wire the Baukasten shows', async () => {
    const liste = listEnsure('raeume');
    const node = allBlocks(s().workflow).find((x) => x.block.id === liste)?.path ?? [];
    expect(await s().nodeFileAdd(node, { name: 'Raumliste_Sonnenhof.csv', inhalt: bytes('Raumliste_Sonnenhof.csv') })).toBeNull();
    const level = workflowAtPath(s().workflow, node);
    const input = level.blocks.find((b) => b.definition === INPUT_NODE_ID);
    const plug = readPlugs(input?.config ?? {}).findIndex((p) => p.source?.file === 'Raumliste_Sonnenhof.csv');
    expect(plug).toBeGreaterThanOrEqual(0);
    expect(level.connections).toContainEqual({ from: input?.id, to: liste, fromPort: 'list', toPort: 'list', plug });
    // Choosing another file of the Ablage for the plug on the page changes its source, the wire stays.
    await s().inFileAdd(node, input?.id ?? '', { name: 'Tuerliste_Sonnenhof_EG.csv', inhalt: bytes('Tuerliste_Sonnenhof_EG.csv') });
    expect(s().kitPlugFile(input?.id ?? '', plug, 'Tuerliste_Sonnenhof_EG.csv', node)).toBeNull();
    const after = workflowAtPath(s().workflow, node);
    expect(readPlugs(after.blocks.find((b) => b.id === input?.id)?.config ?? {})[plug]?.source?.file).toBe('Tuerliste_Sonnenhof_EG.csv');
    expect(after.connections).toContainEqual({ from: input?.id, to: liste, fromPort: 'list', toPort: 'list', plug });
  });
});
