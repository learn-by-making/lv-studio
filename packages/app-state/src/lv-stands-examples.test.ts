// @vitest-environment jsdom
/**
 * NE9 · The Stände of an LV on the two fictional examples Kita Lerchenbühl and Realschule Am
 * Kiebitzhang (decision 0071): a file of „LV ausgeben“ handed out inside a Workflow becomes a Stand of
 * the main LV behind it; ten Stände go through save and open and through the browser backup unchanged;
 * and how large a project gets with ten Stände (printed, for the report).
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import type { Project } from '@lv-studio/lv-model';
import { serialize } from '@lv-studio/stapel';
import { allBlocks, reportId } from '@lv-studio/workflow';
import { describe, expect, it, vi } from 'vitest';
import { backupOf, readBackup } from './backup.js';
import { loadExample } from './examples.js';
import { lvStandsOf, standBlockOf } from './lv-stands.js';
import { stackWithOpenTrack, useStack } from './stack-store.js';
import { useStore } from './store.js';

vi.mock('./download.js', () => ({ download: () => undefined, downloadBytes: () => undefined }));

function filesOf(folder: string): Record<string, Uint8Array> {
  const path = fileURLToPath(new NodeURL(`../../../beispiele/${folder}/`, import.meta.url));
  const out: Record<string, Uint8Array> = {};
  for (const name of readdirSync(path))
    out[`${folder}/${name}`] = new Uint8Array(readFileSync(join(path, name)));
  return out;
}

const s = () => useStore.getState();
const project = () => s().project as Project;
const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;

async function tenStands(example: 'lerchenbuehl' | 'kiebitzhang', folder: string): Promise<void> {
  useStack.setState({
    stack: null,
    activeTrack: null,
    activeTrade: null,
    loaded: null,
    message: null,
  });
  expect((await loadExample(example, filesOf(folder))).ok).toBe(true);
  const main = standBlockOf(s().workflow);
  if (!main) throw new Error('kein Haupt-LV');
  const before = stackWithOpenTrack();
  if (!before) throw new Error('kein Stapel');
  const sizeBefore = serialize(before).length;

  // „LV ausgeben“ sits in the Workflow „Ausgabe“: a file of it handed out is a Stand of the main LV.
  const output = allBlocks(s().workflow).find((f) => f.block.definition === 'lv-ausgeben');
  if (!output) throw new Error('kein „LV ausgeben“');
  const out = reportId(output.path, output.block.id);
  const taken = s().lvStandsAtHandOut([{ file: { block: out, name: 'LV.x83' } }]);
  expect(taken).toHaveLength(1);
  expect(lvStandsOf(project(), main)[0]).toMatchObject({ origin: 'lv-ausgeben', block: main });

  // Nine more by hand, each after a change of a quantity, as over the life of a project.
  const key = project().positions.find((p) => !p.flags.isRemoved && p.contributions.length > 0)
    ?.key as string;
  for (let i = 2; i <= 10; i += 1) {
    s().requestUnlock({ positionKey: key, field: 'quantity' });
    s().applyManualValue(100 + i, `Stand ${i} (fiktiv)`);
    expect(s().lvStandSave(`Stand ${i}`).ok).toBe(true);
  }
  const stands = lvStandsOf(project(), main);
  expect(stands).toHaveLength(10);

  // Save and open: the project file's text, read back as the app opens it.
  const stack = stackWithOpenTrack();
  if (!stack) throw new Error('kein Stapel');
  const text = serialize(stack);
  // What the ten Stände themselves take in the file: the same file without them.
  const without = serialize({
    ...stack,
    tracks: stack.tracks.map((t) =>
      t.content && typeof t.content === 'object'
        ? { ...t, content: { ...(t.content as object), lvStands: undefined } }
        : t,
    ),
  }).length;
  console.info(
    `${example}: ${stands[0]?.positions.length} Positionen; Projektdatei beim Laden ${kb(sizeBefore)}, nach zehn Ständen ${kb(text.length)}, davon die zehn Stände ${kb(text.length - without)} (je Stand etwa ${kb((text.length - without) / 10)})`,
  );
  expect(text.length - without).toBeLessThan(10 * 40 * 1024);
  useStore.getState().newProject();
  expect(useStack.getState().loadStack(text, `${example}.lvstudio`).ok).toBe(true);
  expect(lvStandsOf(project(), main)).toEqual(stands);

  // The browser backup is the project file's text: it reads back whole, Stände included.
  const back = readBackup(backupOf(stack, '2026-12-10T10:00:00.000Z'));
  expect(back.ok).toBe(true);
  if (!back.ok) return;
  expect(back.backup.text).toBe(text);
  useStore.getState().newProject();
  expect(useStack.getState().loadStack(back.backup.text, `${example}.lvstudio`).ok).toBe(true);
  expect(lvStandsOf(project(), main)).toEqual(stands);
}

describe('ten Stände of the examples', () => {
  it('Kita Lerchenbühl', async () => {
    await tenStands('lerchenbuehl', 'kita-lerchenbuehl');
  }, 120_000);

  it('Realschule Am Kiebitzhang', async () => {
    await tenStands('kiebitzhang', 'realschule-kiebitzhang');
  }, 120_000);
});
