// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { importGaeb } from '@lv-studio/gaeb';
import type { GenerationResult } from '@lv-studio/core';
import { allBlocks, blockWithId, mainLvBlock, reportId, valuesOf } from '@lv-studio/workflow';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadExample } from './examples.js';
import { adoptEstimatedPrices, confirmEstimatedPrices, estimatedPricesOf } from './estimates.js';
import type { OutputPrepared } from './output.js';
import { resultFilesNow } from './result-files.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/**
 * NB4.5: the walk on the example behind „Beispiel laden“ with the example prices of
 * the Preisdatenbank. A confirmed Schätzpreis goes into the LV as an EP by hand through „Schätzpreise
 * übernehmen“, keeps its source, survives the next run (`carryManual`) and reaches the main LV and the
 * files of „LV ausgeben“; a position without a proposal stays empty, an EP by hand stays.
 */

const read = (folder: string) => {
  const dir = fileURLToPath(new NodeURL(`../../../beispiele/${folder}/`, import.meta.url));
  const out: Record<string, Uint8Array> = {};
  for (const name of readdirSync(dir)) out[`${folder}/${name}`] = new Uint8Array(readFileSync(join(dir, name)));
  return out;
};
const s = () => useStore.getState();
const rid = (definition: string) => {
  const f = allBlocks(s().workflow).find((x) => x.block.definition === definition);
  if (!f) throw new Error(`kein Baustein ${definition}`);
  return reportId(f.path, f.block.id);
};
const position = (key: string) => s().project?.positions.find((p) => p.key === key);

beforeAll(async () => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  await loadExample('lerchenbuehl', read('kita-lerchenbuehl'));
  expect((await s().priceDatabaseExampleShow(true, read('preisdatenbank'))).ok).toBe(true);
}, 60_000);

describe('Kita Lerchenbühl with the example prices: „Schätzpreise übernehmen“ (NB4.5)', () => {
  it('a confirmed Schätzpreis reaches the main LV and „LV ausgeben“ with its source; missing stays empty, an EP by hand stays', async () => {
    // The planner puts „Schätzpreise“ behind the LV in „LV zusammenstellen“; no new wire between Workflows.
    const main = mainLvBlock(s().workflow);
    if (!main) throw new Error('kein Haupt-LV');
    for (const id of main.path) s().kitIn(id);
    expect(s().addBlockToWorkflow('schaetzpreise', { level: true })).toBeNull();
    const sch = allBlocks(s().workflow).find((f) => f.block.definition === 'schaetzpreise');
    if (!sch) throw new Error('kein Schätzpreise');
    expect(sch.path).toEqual(main.path);
    // The example prices fit the example (NE1.4): every position without a price gets a proposal — each
    // door from doors of its own material and width in metres, the Übergangsprofil from Übergangsprofile.
    await s().generateLv();
    const at = rid('schaetzpreise');
    const empties = estimatedPricesOf(s(), at);
    expect(empties?.bericht.map((m) => m.text)).toContain('Preisdatenbank: 170 Preis(e) als Preisbasis.');
    const emptyKeys = (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved && p.unitPrice === null).map((p) => p.key);
    expect(emptyKeys).toContain('flaechen:transitionProfile');
    expect(emptyKeys.filter((k) => k.startsWith('list2lv:'))).toHaveLength(8);
    for (const key of emptyKeys) expect(empties?.vorschlaege.find((v) => v.positionKey === key)?.vorschlag ?? null, key).not.toBeNull();
    const steel = empties?.vorschlaege.find((v) => v.kurztext === 'Stahl, Breite 0,885 m');
    const wood = empties?.vorschlaege.find((v) => v.kurztext === 'Holz, Breite 0,885 m');
    // A steel door is never priced from wooden ones of the same width, and the other way round.
    expect(steel?.vorschlag).not.toBe(wood?.vorschlag);
    // The priced areas have proposals too once the block proposes for positions with a price.
    s().setBlockConfig(sch.block.id, { auchMitPreis: true });
    await s().generateLv();
    const payload = estimatedPricesOf(s(), at);
    const proposal = (key: string) => payload?.vorschlaege.find((v) => v.positionKey === key);
    const linoleum = proposal('flaechen:linoleum');
    const paint = proposal('flaechen:paintWall');
    if (!linoleum?.vorschlag || !paint?.vorschlag) throw new Error('kein Vorschlag für Linoleum und Anstrich');
    const priced = payload?.vorschlaege.filter((v) => v.vorschlag !== null) ?? [];

    // Nothing confirmed: nothing goes in.
    const refused = adoptEstimatedPrices(at);
    expect(refused.ok ? '' : refused.grund).toBe(`Kein Schätzpreis übernommen; ${priced.length} Vorschläge sind noch nicht bestätigt.`);
    expect(position('flaechen:linoleum')?.manualPrice).toBeUndefined();

    // The planner typed her own EP for the paint; she confirms both proposals herself.
    expect(s().setManualPrice('flaechen:paintWall', 11.11, 'eigener Preis').ok).toBe(true);
    expect(confirmEstimatedPrices(at, ['flaechen:linoleum', 'flaechen:paintWall'])).toBe(2);
    useStore.setState({ dirty: false, saved: true });
    const r = adoptEstimatedPrices(at);
    expect(r.ok).toBe(true);
    const open = priced.length - 2;
    expect(r.ok ? r.text : '').toBe(
      `1 Schätzpreis als EP in 1 Position übernommen; 1 davon ersetzt einen EP aus der Quelle, der als Ursprung vermerkt bleibt; 1 Position hat schon einen EP von Hand und bleibt, wie sie ist (1.04.0010)${open > 0 ? `; ${open} ${open === 1 ? 'Vorschlag ist' : 'Vorschläge sind'} noch nicht bestätigt` : ''}.`,
    );
    expect(s().dirty).toBe(true);
    expect(s().saved).toBe(false);

    // In the open LV: the price, by hand, with its source; the one it replaced kept as the original.
    const lin = position('flaechen:linoleum');
    expect(lin?.unitPrice).toBe(linoleum.vorschlag);
    expect(lin?.manualPrice).toMatchObject({ value: linoleum.vorschlag, original: 46.5, reason: linoleum.grund });
    expect(lin?.manualPrice?.reason).toMatch(/^Schätzpreis (Median )?aus /);
    expect(s().priceDetermination['flaechen:linoleum']?.at(-1)?.art).toBe('schaetzpreis');
    expect(position('flaechen:paintWall')?.unitPrice).toBe(11.11);
    expect(position('flaechen:paintWall')?.manualPrice?.reason).toBe('eigener Preis');
    // Missing is never zero: a proposal not confirmed stays out of the LV.
    expect(position('flaechen:transitionProfile')?.unitPrice).toBeNull();
    expect(s().project?.positions.filter((p) => p.key.startsWith('list2lv:')).every((p) => p.unitPrice === null)).toBe(true);

    // „LV ausgeben“ writes the priced formats; the next run keeps the manual layer (`carryManual`).
    const out = allBlocks(s().workflow).find((f) => f.block.definition === 'lv-ausgeben');
    if (!out) throw new Error('kein LV ausgeben');
    s().setBlockConfig(out.block.id, { formats: ['x82', 'bepreist'] });
    await s().generateLv();
    expect(position('flaechen:linoleum')?.manualPrice?.value).toBe(linoleum.vorschlag);
    const mainLv = valuesOf<GenerationResult>(s().runReport?.outputs.get(reportId(main.path, main.block.id)), 'lv')[0];
    expect(mainLv?.positions.find((p) => p.key === 'flaechen:linoleum')?.unitPrice).toBe(linoleum.vorschlag);
    expect(mainLv?.positions.find((p) => p.key === 'flaechen:transitionProfile')?.unitPrice).toBeNull();
    const prepared = valuesOf<OutputPrepared>(s().runReport?.outputs.get(rid('lv-ausgeben')), 'list');
    expect(prepared.map((p) => p.format)).toEqual(['x82', 'bepreist']);
    for (const p of prepared) {
      expect(p.lv?.positions.find((x) => x.key === 'flaechen:linoleum')?.unitPrice).toBe(linoleum.vorschlag);
    }
    const files = resultFilesNow(rid('lv-ausgeben'));
    const x82 = files.find((f) => f.kind === 'x82');
    if (!x82) throw new Error('keine X82');
    const back = importGaeb(new TextDecoder().decode(x82.bytes), x82.name);
    expect(back.positions.find((p) => p.oz === lin?.oz)?.unitPrice).toBe(linoleum.vorschlag);
    expect(back.positions.find((p) => p.oz === position('flaechen:transitionProfile')?.oz)?.unitPrice ?? null).toBeNull();
    expect(files.some((f) => f.kind === 'pdf')).toBe(true);
    // The confirmation stays on the block, outside its config.
    expect(blockWithId(s().workflow, sch.block.id)?.block.priceConfirmations?.['flaechen:linoleum']?.unitPrice).toBe(linoleum.vorschlag);
  }, 120_000);
});
