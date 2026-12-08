// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { allBlocks } from '@lv-studio/workflow';
import { beforeAll, describe, expect, it } from 'vitest';
import { ablageOf, inFilesInto } from './ablage.js';
import { examplesOffered, loadExample, type ExampleReport } from './examples.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const FOLDER = fileURLToPath(new NodeURL('../../../beispiele/kita-lerchenbuehl/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(FOLDER)) FILES[`kita-lerchenbuehl/${name}`] = new Uint8Array(readFileSync(join(FOLDER, name)));

const s = () => useStore.getState();
let report: ExampleReport;

beforeAll(async () => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  report = await loadExample('lerchenbuehl', FILES);
}, 60_000);

/** The report id of the first block of a definition. */
function rid(definition: string): string {
  const f = allBlocks(s().workflow).find((x) => x.block.definition === definition);
  return f ? [...f.path, f.block.id].join('/') : definition;
}

describe('Kita Lerchenbühl (KA3): the example behind „Beispiel laden“', () => {
  it('is the one example the Beta offers', () => {
    expect(examplesOffered(FILES, true).map((e) => e.id)).toEqual(['lerchenbuehl']);
  });

  it('loads every file at IN into the Ablage, none missing, none held by a block', () => {
    expect(report.ok).toBe(true);
    expect(report.missingFiles).toEqual([]);
    expect(report.trades.map((t) => t.trade)).toEqual(['Bodenbelag']);
    expect(report.trades[0]?.notLoaded).toEqual([]);
    expect(ablageOf(s().workflow, s().blockFiles).map((e) => e.name)).toEqual([
      '01_Raumliste_Lerchenbuehl_EG.csv',
      '02_Tuerliste_Lerchenbuehl_EG.csv',
      '03_Grundriss_EG_Lerchenbuehl.pdf',
      '04_LV_Kita_Lerchenbuehl_gedruckt.pdf',
    ]);
    for (const f of allBlocks(s().workflow)) {
      if (f.block.definition !== 'eingang') expect(s().blockFiles[f.block.id] ?? [], f.block.id).toEqual([]);
    }
    expect(inFilesInto(s().workflow, 'liste-raeume')).toEqual(['01_Raumliste_Lerchenbuehl_EG.csv']);
    expect(inFilesInto(s().workflow, 'liste-tueren')).toEqual(['02_Tuerliste_Lerchenbuehl_EG.csv']);
  });

  it('runs through runWorkflow to an LV and „LV ausgeben“, no block reporting that it cannot run', () => {
    const r = s().runReport;
    expect(r?.skipped ?? []).toEqual([]);
    for (const id of ['liste', 'flaechengewerke', 'list2lv', 'plan-ansicht-pdf', 'lv', 'lv-ausgeben']) {
      expect(r?.ran, id).toContain(rid(id));
    }
    const positions = (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
    expect(positions.length).toBeGreaterThan(5);
    expect(report.trades[0]?.positions).toBe(positions.length);
  });
});
