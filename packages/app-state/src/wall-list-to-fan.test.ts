// @vitest-environment jsdom
/**
 * B5.24: the Mengenfächer reads the Liste on its wire with the groups of its own config — the store
 * holds no component list any more. The demo wall list goes to IN, is read by a „Liste“ and named by
 * the Mengenfächer behind it; the groups the planner changes are written into the block's config.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { addFilter, addFilterColumn, DEMO_WALL_FILE, type QuantityGroup } from '@lv-studio/mengenfaecher';
import { allBlocks, blockAt } from '@lv-studio/workflow';
import { beforeAll, describe, expect, it } from 'vitest';
import { arrivedAt } from './arrived.js';
import { demoWallListFile, wallListToFan } from './examples-sources.js';
import { loadExample } from './examples.js';
import { listenAt } from './liste-read.js';
import { quantityGroupsChosen, quantityGroupsOf, quantityGroupsPatch, quantityListeOf, quantityTableOf } from './mengenfaecher.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const FOLDER = fileURLToPath(new NodeURL('../../../beispiele/kita-lerchenbuehl/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(FOLDER)) FILES[`kita-lerchenbuehl/${name}`] = new Uint8Array(readFileSync(join(FOLDER, name)));
const s = () => useStore.getState();

let rid = '';
let plain = '';
const config = () => blockAt(s().workflow, rid)?.config ?? {};
const gave = () =>
  ((s().runReport?.outputs.get(rid)?.positions ?? []) as { proposals: { shortText: string; quantity: number; mengeFehlt?: boolean }[] }[])
    .flatMap((g) => g.proposals)
    .map((p) => [p.shortText, p.mengeFehlt ? null : p.quantity]);
const SUGGESTED = [
  ['Beton STB-Wand 25', 52.95],
  ['Beton STB-Wand 30', 37.38],
  ['Beton STB-Wand 20', 16.9],
  ['Wandfläche', 447.6],
  ['Schalung', 843.2],
  ['Anschluss oben', 210.3],
  ['Anschluss unten', 210.3],
];

beforeAll(async () => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  await loadExample('lerchenbuehl', FILES);
  const r = await wallListToFan(demoWallListFile());
  expect(r.refused).toBeUndefined();
  const f = allBlocks(s().workflow).find((x) => x.block.definition === 'mengenfaecher');
  rid = f ? [...f.path, f.block.id].join('/') : '';
  plain = f?.block.id ?? '';
  await s().generateLv();
}, 60_000);

describe('the Mengenfächer on its wire (B5.24)', () => {
  it('the demo wall list at IN is named by the Mengenfächer, and the table’s suggestion gives its positions', () => {
    expect(rid).not.toBe('');
    expect(config().liste).toBe(DEMO_WALL_FILE);
    expect(quantityGroupsChosen(config())).toBe(false);
    expect(gave()).toEqual(SUGGESTED);
    // Into the LV through the one path, keyed by the block.
    const inLv = (s().project?.positions ?? []).filter((p) => p.key.startsWith(`mengenfaecher:${plain}:`));
    expect(inLv).toHaveLength(SUGGESTED.length);
    // The store holds no component list of its own.
    expect(s().workStateFans).toBeNull();
  });

  it('a group the planner changes is written into the block’s config; a second filter column combines', async () => {
    const liste = quantityListeOf(listenAt(arrivedAt(s().workflow, s().runReport?.outputs, rid)), config());
    const table = quantityTableOf(liste);
    const groups = quantityGroupsOf(config(), table);
    let beton = addFilterColumn(groups[0] as QuantityGroup, 'Geschoss');
    const kg = addFilter(beton, table, 'kg');
    if ('why' in kg) throw new Error(kg.why);
    beton = kg.group;
    s().setBlockConfig(plain, quantityGroupsPatch([beton]));
    expect(quantityGroupsChosen(config())).toBe(true);
    await s().generateLv();
    expect(gave()).toEqual([
      ['Beton STB-Wand 25, KG', 20.18],
      ['Beton STB-Wand 30, KG', 37.38],
    ]);
  });

  it('an older config of the block reads as the suggestion, never guessed', async () => {
    // Before B5.24 the block kept nothing of this in its config; a shape it does not know is no list of groups.
    s().setBlockConfig(plain, { groups: { mapping: { quantities: [] }, derived: [] } });
    expect(quantityGroupsChosen(config())).toBe(false);
    await s().generateLv();
    expect(gave()).toEqual(SUGGESTED);
  });
});

