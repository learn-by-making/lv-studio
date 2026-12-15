// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { allBlocks, reportId, valuesOf, workflowAtPath } from '@lv-studio/workflow';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadExample } from './examples.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/**
 * NE16.2 (found in NE8): inserting a block that makes a Liste wired it in front of the first „Liste“ of the
 * Workflow, although that Liste already read its file from IN; in Kita Lerchenbühl the list then showed
 * „fehlt“. Inserting never feeds a reader a second time that already has a wire of that Datenart.
 */

const read = (folder: string) => {
  const dir = fileURLToPath(new NodeURL(`../../../beispiele/${folder}/`, import.meta.url));
  const out: Record<string, Uint8Array> = {};
  for (const name of readdirSync(dir))
    out[`${folder}/${name}`] = new Uint8Array(readFileSync(join(dir, name)));
  return out;
};
const s = () => useStore.getState();

beforeAll(async () => {
  useStack.setState({
    stack: null,
    activeTrack: null,
    activeTrade: null,
    loaded: null,
    message: null,
  });
  await loadExample('lerchenbuehl', read('kita-lerchenbuehl'));
}, 60_000);

describe('inserting a list maker (NE16.2)', () => {
  it('leaves a Liste that reads from IN alone, and the lists still arrive after a run', async () => {
    const lists = allBlocks(s().workflow).filter((f) => f.block.definition === 'liste');
    const first = lists[0];
    if (!first) throw new Error('keine Liste');
    const path = first.path;
    useStore.setState({ kitPath: [...path] });
    const incoming = (id: string) =>
      workflowAtPath(s().workflow, path).connections.filter((c) => c.to === id);
    const before = new Map(lists.map((f) => [f.block.id, incoming(f.block.id)]));
    for (const f of lists) expect(before.get(f.block.id)?.[0]?.from).toMatch(/^eingang/);

    expect(s().addBlockToWorkflow('modell-liste', { level: true })).toBeNull();
    const maker = allBlocks(s().workflow).find((f) => f.block.definition === 'modell-liste');
    if (!maker) throw new Error('kein Modell → Liste');
    expect(maker.path).toEqual(path);
    for (const f of lists) expect(incoming(f.block.id), f.block.id).toEqual(before.get(f.block.id));

    await s().generateLv();
    for (const f of lists) {
      const out = valuesOf(s().runReport?.outputs.get(reportId(f.path, f.block.id)), 'list');
      expect(out.length, f.block.id).toBeGreaterThan(0);
    }
  }, 120_000);

  it('still wires a new block behind the one whose output it takes', () => {
    const maker = allBlocks(s().workflow).find((f) => f.block.definition === 'modell-liste');
    if (!maker) throw new Error('kein Modell → Liste');
    expect(s().addBlockToWorkflow('liste', { level: true })).toBeNull();
    const added = s().selectedBlock;
    const wires = workflowAtPath(s().workflow, maker.path).connections.filter(
      (c) => c.to === added,
    );
    expect(wires.map((c) => c.from)).toEqual([maker.block.id]);
  });
});
