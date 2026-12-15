// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { allBlocks, workflowAtPath } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { ablageOf } from './ablage.js';
import { EXAMPLES_WITHOUT_RUN, loadExample } from './examples.js';
import { nodeState } from './node-state.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/**
 * NE5.1: „Demo starten“ builds an example's project with its Vergabeeinheit and Workflows and puts its
 * files at IN into the Ablage, but runs nothing (`loadExample(…, { run: false })`).
 */

const read = (folder: string) => {
  const dir = fileURLToPath(new NodeURL(`../../../beispiele/${folder}/`, import.meta.url));
  const out: Record<string, Uint8Array> = {};
  for (const name of readdirSync(dir)) out[`${folder}/${name}`] = new Uint8Array(readFileSync(join(dir, name)));
  return out;
};
const s = () => useStore.getState();
const reset = () => useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });

describe('loadExample(…, { run: false }) (NE5.1)', () => {
  for (const [id, folder, files] of [
    ['lerchenbuehl', 'kita-lerchenbuehl', 4],
    ['kiebitzhang', 'realschule-kiebitzhang', 3],
  ] as const) {
    it(`${id}: the Vergabeeinheit, its Workflows and the files in the Ablage; nothing has run, every block says so`, async () => {
      reset();
      const r = await loadExample(id, read(folder), { run: false });
      expect(r.ok).toBe(true);
      expect(r.trades).toHaveLength(1);
      expect(r.trades[0]?.notLoaded).toEqual([]);
      expect(r.trades[0]?.positions).toBe(0);
      expect(ablageOf(s().workflow, s().blockFiles)).toHaveLength(files);
      // No list read at IN, no LV.
      expect(s().runReport).toBeNull();
      expect(s().project?.positions ?? []).toEqual([]);
      expect(s().workflow.blocks.filter((b) => b.definition === 'workflow').length).toBeGreaterThan(3);
      // It stands in the first Workflow, whose IN holds the files.
      expect(useStack.getState().activeNode).toBe('wf-planning');
      expect(s().kitPath).toEqual(['wf-planning']);
      for (const f of allBlocks(s().workflow)) {
        const z = nodeState({ workflow: workflowAtPath(s().workflow, f.path), report: s().runReport, path: f.path }, f.block.id);
        expect(z.run, f.block.id).toBe(false);
        expect(z.ran, f.block.id).toBe(false);
        expect(z.results, f.block.id).toEqual([]);
      }
    }, 60_000);
  }

  it('the finished example (default) still runs to its LV', async () => {
    reset();
    await loadExample('lerchenbuehl', read('kita-lerchenbuehl'));
    expect(s().runReport?.ran.length).toBeGreaterThan(5);
    expect((s().project?.positions ?? []).length).toBeGreaterThan(5);
  }, 60_000);

  it('only the two examples open without a run; another is refused with one sentence', async () => {
    expect([...EXAMPLES_WITHOUT_RUN]).toEqual(['lerchenbuehl', 'kiebitzhang']);
    const r = await loadExample('lindenhof', read('lindenhof'), { run: false });
    expect(r.ok).toBe(false);
    expect(r.hints).toEqual(['„Bürohaus Lindenhof“ gibt es nur als fertiges Beispiel, nicht als Demo.']);
  });
});
