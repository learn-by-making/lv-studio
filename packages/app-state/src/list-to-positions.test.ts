// @vitest-environment jsdom
/**
 * KA6.7: any list (a dropped file, the BIM evaluation) goes to IN, is read by a „Liste“ and named by
 * „Listen → Positionen“ behind it — the store holds no list of its own any more.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { allBlocks, blockAt } from '@lv-studio/workflow';
import { beforeAll, describe, expect, it } from 'vitest';
import { listToPositions } from './examples-sources.js';
import { loadExample } from './examples.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const FOLDER = fileURLToPath(new NodeURL('../../../beispiele/kita-lerchenbuehl/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(FOLDER)) FILES[`kita-lerchenbuehl/${name}`] = new Uint8Array(readFileSync(join(FOLDER, name)));
const s = () => useStore.getState();

beforeAll(async () => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  await loadExample('lerchenbuehl', FILES);
}, 60_000);

describe('listToPositions', () => {
  it('loads the table at IN into a „Liste“ and names it in „Listen → Positionen“, which turns it into positions', async () => {
    const csv = 'Nr.;Leuchte;Anzahl\n1;Pendel;2\n2;Pendel;3\n3;Strahler;1\n';
    const r = await listToPositions({ name: 'Leuchten.csv', inhalt: new TextEncoder().encode(csv) });
    expect(r.refused).toBeUndefined();
    // The store holds no list of its own.
    expect(s().workStateList).toBeNull();
    const ltl = allBlocks(s().workflow).find((f) => f.block.definition === 'list2lv');
    const rid = ltl ? [...ltl.path, ltl.block.id].join('/') : '';
    expect(blockAt(s().workflow, rid)?.config.liste).toBe('Leuchten.csv');
    // Choose how the columns work, then run: the positions come from this list.
    s().setBlockConfig(ltl?.block.id as string, { uses: { Leuchte: 'trennt' }, template: undefined });
    await s().generateLv();
    const gave = (s().runReport?.outputs.get(rid)?.positions ?? []) as { proposals: { shortText: string; quantity: number }[] }[];
    expect(gave.flatMap((g) => g.proposals).map((p) => [p.shortText, p.quantity])).toEqual([
      ['Pendel', 2],
      ['Strahler', 1],
    ]);
  });
});
