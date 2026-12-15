// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { search } from '@lv-studio/preisdatenbank';
import { blockOf } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { loadExample } from '../examples.js';
import { useStack } from '../stack-store.js';
import { buildRunners, type RunnerContext } from '../runners.js';
import type { PriceAdoptionPayload } from '../module-results.js';
import { useStore } from '../store.js';
import { EXAMPLE_FOLDER, PRICE_DATABASE_KEY, priceDatabaseFromStorage, projectIndexFrom } from './price-database.js';

const ROOT = fileURLToPath(new NodeURL('../../../../beispiele/', import.meta.url));
const s = () => useStore.getState();
const NOW = '2026-10-27T09:00:00.000Z';

function folder(dir: string): Record<string, Uint8Array> {
  const out: Record<string, Uint8Array> = {};
  for (const name of readdirSync(join(ROOT, dir))) {
    if (/^LIESMICH/i.test(name)) continue;
    out[`${dir}/${name}`] = new Uint8Array(readFileSync(join(ROOT, dir, name)));
  }
  return out;
}

beforeEach(async () => {
  localStorage.clear();
  await s().priceDatabaseExampleShow(false);
  s().priceDatabaseClear();
  useStack.setState({ stack: null, activeTrack: null, loaded: null });
  s().closeProject();
});

describe('Preisdatenbank in the store (0051)', () => {
  it('the demo database fills from fictional awards and is never saved', async () => {
    const r = await s().priceDatabaseExampleShow(true, folder(EXAMPLE_FOLDER));
    expect(r.ok).toBe(true);
    expect(s().priceDatabaseExample).toBe(true);
    expect(s().priceDatabase.quellen.length).toBe(30);
    expect(s().priceDatabase.zuschlaege.length).toBe(7);
    expect(JSON.parse(localStorage.getItem(PRICE_DATABASE_KEY) ?? '{"quellen":[]}').quellen).toHaveLength(0);
    // Search over several projects: a T30 door has a statistic and its award.
    const t30 = search(s().priceDatabase, { text: 'Innentür T30' }, { jetzt: NOW });
    expect(t30.gruppen).toHaveLength(1);
    expect(t30.gruppen[0]?.statistik?.anzahl).toBeGreaterThanOrEqual(6);
    expect(t30.gruppen[0]?.beauftragt?.anzahl).toBeGreaterThanOrEqual(2);
    // Back to the own one: empty, as before.
    await s().priceDatabaseExampleShow(false);
    expect(s().priceDatabase.quellen).toHaveLength(0);
  });

  it('leaving the demo while it loads writes nothing into the own database', async () => {
    const load = s().priceDatabaseExampleShow(true, folder(EXAMPLE_FOLDER));
    await s().priceDatabaseExampleShow(false);
    expect((await load).ok).toBe(false);
    expect(s().priceDatabaseExample).toBe(false);
    expect(s().priceDatabase.eintraege).toHaveLength(0);
    expect(priceDatabaseFromStorage().db.eintraege).toHaveLength(0);
  });

  it('an offer goes in with its bidder and is saved; without a bidder it is refused', async () => {
    const files = folder(EXAMPLE_FOLDER);
    const [name, content] = Object.entries(files).find(([n]) => n.endsWith('.X84')) as [string, Uint8Array];
    const file = { name: name.split('/')[1] as string, inhalt: content };
    expect((await s().pricesTake({ datei: file, projekt: 'P', gewerk: 'Türen' })).text).toMatch(/Bieter angeben/);
    const r = await s().pricesTake({ datei: file, projekt: 'P', gewerk: 'Bodenbelag', bieter: 'B' });
    expect(r.ok).toBe(true);
    expect(r.created).toBeGreaterThan(0);
    expect(priceDatabaseFromStorage().db.eintraege).toHaveLength(r.created as number);
    // The price date came from the file name.
    expect(s().priceDatabase.quellen[0]?.preisstand).toBe('2022-04-07');
    // A second time: nothing new.
    expect((await s().pricesTake({ datei: file, projekt: 'P', gewerk: 'Bodenbelag', bieter: 'B' })).created).toBe(0);
  });

  it('a database file travels and merges by checksum', async () => {
    await s().priceDatabaseExampleShow(true, folder(EXAMPLE_FOLDER));
    const file = s().priceDatabaseFile();
    await s().priceDatabaseExampleShow(false);
    const r = s().priceDatabaseRead(file.content);
    expect(r.ok).toBe(true);
    expect(s().priceDatabase.quellen).toHaveLength(30);
    expect(s().priceDatabaseRead(file.content).created).toBe(0);
    expect(file.name).toMatch(/^Preisdatenbank_\d{4}-\d{2}-\d{2}\.lvpreise\.json$/);
  });

  it('the Nordtor demo runs a Preisspiegel and writes nothing into the own database; it prints', async () => {
    const r = await loadExample('nordtor', folder('feuerwache-nordtor'));
    expect(r.ok).toBe(true);
    expect(s().priceDatabase.eintraege).toHaveLength(0);
    // Open the export Spur, where the Preisspiegel lives, and run it again: still nothing.
    const exp = useStack.getState().stack?.tracks.find((x) => x.phase === 'lv-erstellung');
    if (exp) useStack.getState().openTrack(exp.id);
    await s().generateLv();
    expect(s().priceDatabase.eintraege).toHaveLength(0);
    expect(s().moduleResults.preisspiegel.length).toBeGreaterThan(0);
    const pdf = s().bidComparisonFile('ava', 'pdf');
    expect(pdf.ok).toBe(true);
    const csv = s().bidComparisonFile('eigen', 'csv', { statistik: true });
    expect(csv.ok && typeof csv.content === 'string' && csv.content).toMatch(/Median/);
  });

  it('a Preisspiegel block of the planner hands its offers over by itself', async () => {
    await loadExample('nordtor', folder('feuerwache-nordtor'));
    const exp = useStack.getState().stack?.tracks.find((x) => x.phase === 'lv-erstellung');
    if (exp) useStack.getState().openTrack(exp.id);
    // In „Ausgabe“ of the LV-Erstellung since the examples are on Workflow nodes.
    const block = blockOf(s().workflow, 'preisspiegel');
    expect(block).toBeDefined();
    s().setBlockConfig(block?.id as string, { preisdatenbank: true });
    await s().generateLv();
    // The take-over runs after the run; give it its turn.
    await new Promise((r) => setTimeout(r, 50));
    expect(s().priceDatabase.eintraege.length).toBeGreaterThan(0);
    expect(s().priceDatabase.quellen[0]?.projekt).toBe('Feuerwache Nordtor');
  });
});

describe('Preisspiegel for the Vergabe (30 Oct 2026)', () => {
  async function nordtor() {
    await loadExample('nordtor', folder('feuerwache-nordtor'));
    const exp = useStack.getState().stack?.tracks.find((x) => x.phase === 'lv-erstellung');
    if (exp) useStack.getState().openTrack(exp.id);
    await s().generateLv();
    return s().moduleResults.preisspiegel.at(-1);
  }

  it('ranks the bids, holds them against a budget file, and the budget is no offer', async () => {
    const before = await nordtor();
    expect(before?.wertung.zeilen.length).toBe(before?.bieter.length);
    // Rows with offers: the issued LV carries its Positionsarten here too, and an Ausführungsbeschreibung has no price.
    const [a, b] = (before?.zeilen ?? []).filter((z) => z.eps.some((ep) => ep !== null));
    // A budget table with OZ and EP, fictional, for two positions.
    const csv = `OZ;Kurztext;EP\n${a?.oz};${a?.kurztext};1,00\n${b?.oz};${b?.kurztext};\n`;
    const r = await s().bidComparisonBudgetLoad({ name: 'Budget.csv', inhalt: new TextEncoder().encode(csv) });
    expect(r.ok).toBe(true);
    await s().generateLv();
    const sp = s().moduleResults.preisspiegel.at(-1);
    expect(sp?.bieter).toEqual(before?.bieter);
    expect(sp?.budgetQuelle).toBe('Budget.csv');
    const row = (oz: string | undefined) => sp?.zeilen.find((z) => z.oz === oz);
    expect(row(a?.oz)?.budgetpreis).toBe(1);
    // An OZ without a budget price has none — not 0.
    expect(row(b?.oz)?.budgetpreis).toBeNull();
    // Every bid of the demo is far above a budget of 1,00 €.
    expect(row(a?.oz)?.bezug.budget.filter(Boolean).length).toBeGreaterThan(0);
    // The budget never goes into the own database.
    s().setBlockConfig(blockOf(s().workflow, 'preisspiegel')?.id as string, { preisdatenbank: true });
    await s().pricesFromBidComparison();
    expect(s().priceDatabase.quellen.some((q) => q.datei === 'Budget.csv')).toBe(false);
    expect(s().bidComparisonBudgetRemove().ok).toBe(true);
  });

  it('prints chosen bidders, only the outliers, and refuses an empty choice', async () => {
    await nordtor();
    const only = s().bidComparisonFile('eigen', 'csv', undefined, { bieter: [0] });
    expect(only.ok && String(only.content)).toMatch(/Rang \(nachgerechnete Summe\)/);
    const from = s().bidComparisonFile('eigen', 'xlsx', undefined, { art: 'ausreisser' });
    expect(from.ok).toBe(true);
    expect(s().bidComparisonFile('eigen', 'pdf', undefined, { bieter: [] }).ok).toBe(false);
  });

  it('takes the office’s earlier prices as reference where the database has matching ones', async () => {
    await nordtor();
    // The office takes this Vergabe's offers into its database; the next run finds them as reference.
    s().setBlockConfig(blockOf(s().workflow, 'preisspiegel')?.id as string, { preisdatenbank: true });
    await s().pricesFromBidComparison();
    expect(s().priceDatabase.eintraege.length).toBeGreaterThan(0);
    await s().generateLv();
    const sp = s().moduleResults.preisspiegel.at(-1);
    const merged = sp?.zeilen.filter((z) => z.referenz !== null) ?? [];
    expect(merged.length).toBeGreaterThan(0);
    expect(merged[0]?.referenz?.quelle).toMatch(/Preisdatenbank/);
    // Switched off in the block: no reference at all.
    s().setBlockConfig(blockOf(s().workflow, 'preisspiegel')?.id as string, { referenz: false });
    await s().generateLv();
    expect(s().moduleResults.preisspiegel.at(-1)?.zeilen.every((z) => z.referenz === null)).toBe(true);
  });
});

describe('In Preisdatenbank übernehmen and the project part of the index chain', () => {
  /** The Nordtor Preisspiegel, handed on as PRS the way the Preisspiegel's `prices` output carries it. */
  async function mirrorAsPrs() {
    await loadExample('nordtor', folder('feuerwache-nordtor'));
    const exp = useStack.getState().stack?.tracks.find((x) => x.phase === 'lv-erstellung');
    if (exp) useStack.getState().openTrack(exp.id);
    await s().generateLv();
    const mirror = s().moduleResults.preisspiegel.at(-1);
    if (!mirror) throw new Error('kein Preisspiegel');
    // The Preisspiegel's automatic take-over after a run stays out of this test: the block is the path under test.
    s().setBlockConfig(s().workflow.blocks.find((x) => x.definition === 'preisspiegel')?.id as string, { preisdatenbank: false });
    s().priceDatabaseClear();
    return { spiegel: mirror, prices: [{ kind: 'preisspiegel', spiegel: mirror, findings: [] }] };
  }

  function run(inputs: Record<string, unknown[]>, config: Record<string, unknown> = {}) {
    const ctx = {
      existing: s().project?.positions ?? [],
      state: () => s(),
      stack: () => useStack.getState().stack,
      trade: 'Trockenbau',
      now: () => NOW,
    } as unknown as RunnerContext;
    const runner = buildRunners(ctx)['preisdatenbank-uebernehmen'];
    if (!runner) throw new Error('kein Runner');
    return runner({ instance: { id: 'pu', definition: 'preisdatenbank-uebernehmen', config }, inputs });
  }

  it('a run only prepares; „Übernehmen“ writes every bidder with date and Vergabe, once, and logs it in the project', async () => {
    const { spiegel: mirror, prices } = await mirrorAsPrs();
    const [first] = mirror.bieter;
    const out = (await run({ prices }, { los: '3', angebotsdatum: { [first as string]: '2026-02-17' } })) as { list: PriceAdoptionPayload[] };
    const p = out.list[0] as PriceAdoptionPayload;
    expect(p.kind).toBe('preisuebernahme');
    expect(p.vergabe).toEqual({ projekt: 'Feuerwache Nordtor', los: '3', gewerk: 'Trockenbau' });
    expect(p.aufnahmen).toHaveLength(mirror.bieter.length);
    // Nothing written by the run.
    expect(s().priceDatabase.eintraege).toHaveLength(0);
    useStore.setState({ moduleResults: { ...s().moduleResults, preisuebernahmen: [p] } });
    const r = s().pricesInDatabaseAdopt('pu');
    expect(r.ok).toBe(true);
    expect(r.created).toBe(p.vorschau.preise);
    const q = s().priceDatabase.quellen.find((x) => x.bieter[0] === first);
    expect(q).toMatchObject({ art: 'preisspiegel', projekt: 'Feuerwache Nordtor', los: '3', gewerk: 'Trockenbau', preisstand: '2026-02-17' });
    // Prices as offered: the EP of the first row of the Preisspiegel, not indexed.
    const row = mirror.zeilen.find((z) => z.eps[0] !== null && z.einheit.trim() !== '');
    expect(s().priceDatabase.eintraege.find((e) => e.quelle === q?.id && e.oz === row?.oz)?.ep).toBe(row?.eps[0]);
    // The log is newest first.
    expect(s().project?.log[0]?.text).toMatch(/^In Preisdatenbank übernommen: \d+ Preis\(e\)/);
    // Saved like every change of the own database.
    expect(priceDatabaseFromStorage().db.eintraege.length).toBe(r.created);
    // The same click again: reported, not doubled.
    const second = s().pricesInDatabaseAdopt('pu');
    expect(second.created).toBe(0);
    expect(second.text).toMatch(/nicht doppelt übernommen/);
    expect(s().priceDatabase.eintraege.length).toBe(r.created);
  });

  it('without prices on the wire (an LV or a Preisspiegel) the block says what is missing', async () => {
    await expect(Promise.resolve().then(() => run({}))).rejects.toThrow(/Keine Preise angekommen/);
    expect(s().pricesInDatabaseAdopt('nie-gelaufen').ok).toBe(false);
  });

  it('Projekteinstellungen of the chain live in the stack, with a log line; without a project they are refused', async () => {
    expect(s().projectIndexSet({ bauwerksart: 'hand:x' }).ok).toBe(false);
    await loadExample('nordtor', folder('feuerwache-nordtor'));
    s().priceIndexRowsSet([{ schluessel: 'hand:Schule', name: 'Schule', quelle: 'Test', werte: { 2024: 100 } }]);
    expect(s().projectIndexSet({ bauwerksart: 'hand:Schule' }).text).toBe('Preisindex Projekteinstellung · Bauwerksart: Schule.');
    expect(s().projectIndexSet({ trade: { name: 'Trockenbau', key: 'hand:Schule' } }).ok).toBe(true);
    const stack = useStack.getState().stack;
    expect(projectIndexFrom(stack)).toEqual({ bauwerksart: 'hand:Schule', gewerke: { Trockenbau: 'hand:Schule' } });
    expect(stack?.log.at(-1)?.what).toBe('Preisindex Projekteinstellung · Gewerk Trockenbau: Schule');
  });

  it('a saved database of the old format (one index) comes back as one series, the Standard', () => {
    localStorage.setItem(
      PRICE_DATABASE_KEY,
      JSON.stringify({ format: 'lvstudio-preisdatenbank/1', quellen: [], eintraege: [], zuschlaege: [], synonyme: [], index: { name: 'Alt', quelle: 'Hand', werte: { 2020: 100 } } }),
    );
    const { db, meldung: message } = priceDatabaseFromStorage();
    expect(message).toBeNull();
    expect(db.indizes.standard).toBe('hand:Alt');
    expect(db.indizes.reihen[0]?.werte).toEqual({ 2020: 100 });
  });
});
