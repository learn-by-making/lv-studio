import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import type { BidComparison } from '@lv-studio/rueckimport';
import { readX84X86AsLv } from '@lv-studio/rueckimport';
import { INPUT_NODE_ID, innerWorkflow, offeredDefaultWorkflows, readPlugs, workflowInputTake } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadExample } from './examples.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/**
 * NE14.5: the fertige Workflow „Angebote vergleichen“ — IN with the tendered LV and the offers by their Rolle →
 * „Preise lesen“ → Preisspiegel — added from the plus and run on the fictional offers of Lindenhof (13–15).
 */

const LINDENHOF = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const offers = readdirSync(LINDENHOF)
  .filter((f) => /^1[345]_Angebot.*\.X84$/.test(f))
  .sort()
  .map((name) => ({ name, inhalt: readFileSync(join(LINDENHOF, name), 'utf8') }));

const s = () => useStore.getState();

beforeEach(async () => {
  // Lindenhof: its main LV is the LV the three fictional offers (13–15) answer.
  const files: Record<string, Uint8Array> = {};
  for (const name of readdirSync(LINDENHOF)) {
    if (/\.(xlsx|x8[1-6]|ifc|csv)$/i.test(name)) files[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(LINDENHOF, name)));
  }
  await loadExample('lindenhof', files);
});

describe('the fertige Workflow „Angebote vergleichen“', () => {
  it('is offered by the plus; the LV of „LV zusammenstellen“ as Ausschreibung and three offers give the Preisspiegel', async () => {
    expect(offeredDefaultWorkflows().map((d) => d.id)).toContain('angebote-vergleichen');
    const added = useStack.getState().workflowAddDefault('angebote-vergleichen');
    if (!added.ok) throw new Error(added.reason);
    // Plug 0 (Rolle Ausschreibung) takes the LV of „LV zusammenstellen“: the wire one level up.
    const taken = workflowInputTake(s().workflow, added.id, 0, 'wf-lv-assembly', 'lv');
    if (!taken.ok) throw new Error(taken.reason);
    useStore.setState({ workflow: taken.workflow });
    // The offers go into the Ablage (here at the IN of „Planung auswerten“), then onto plugs 1–3 (Rolle Angebot).
    for (const f of offers) expect(await s().nodeFileAdd(['wf-planning'], f)).toBeNull();
    const inside = () => innerWorkflow(s().workflow.blocks.find((b) => b.id === added.id) ?? { id: '', definition: '', config: {} });
    const inId = inside()?.blocks.find((b) => b.definition === INPUT_NODE_ID)?.id ?? '';
    for (const [i, f] of offers.entries()) expect(s().kitPlugFile(inId, i + 1, f.name, [added.id])).toBeNull();
    const plugs = readPlugs(inside()?.blocks.find((b) => b.id === inId)?.config ?? {});
    expect(plugs.map((p) => [p.kind, p.source?.file.slice(0, 2) ?? null, p.role])).toEqual([
      ['lv', null, 'ausschreibung'],
      ['lv', '13', 'angebot'],
      ['lv', '14', 'angebot'],
      ['lv', '15', 'angebot'],
    ]);

    await s().generateLv({ force: true });
    const report = s().runReport;
    expect(report?.skipped.filter((x) => x.id.startsWith(`${added.id}/`))).toEqual([]);
    const spiegel = (report?.outputs.get(`${added.id}/preisspiegel`)?.prices?.[0] as { spiegel: BidComparison } | undefined)?.spiegel;
    if (!spiegel) throw new Error('kein Preisspiegel');
    expect(spiegel.bieter).toEqual(['Bodenbau Nord (fiktiv)', 'Belag & Boden Süd (fiktiv)', 'Estrich West (fiktiv)']);
    expect(spiegel.dateien).toEqual(offers.map((o) => o.name));
    // Every position of the main LV, each bidder's price in its own column.
    const main = (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
    expect(spiegel.zeilen.map((z) => z.oz).sort()).toEqual(main.map((p) => p.oz).sort());
    const nord = readX84X86AsLv(offers[0]?.inhalt ?? '', offers[0]?.name ?? '')?.lv.positions ?? [];
    for (const z of spiegel.zeilen) expect(z.eps[0], z.oz).toBe(nord.find((p) => p.oz === z.oz)?.unitPrice ?? null);
    // The Schätzpreis is the tendered LV's own price (missing stays missing), never an offer's.
    for (const z of spiegel.zeilen) expect(z.schaetzpreis, z.oz).toBe(main.find((p) => p.oz === z.oz)?.unitPrice ?? null);
  }, 60_000);
});
