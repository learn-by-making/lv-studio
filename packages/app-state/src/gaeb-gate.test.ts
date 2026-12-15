// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import type { Position, Title } from '@lv-studio/lv-model';
import { type RunReport, readWorkflow } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { gaebQuantityGate, missingQuantities, missingQuantityList, missingQuantityNote, missingQuantityReason } from './gaeb-gate.js';
import type { OutputPrepared } from './output.js';
import { type ResultContext, resultContextNow, resultFilesOf } from './result-files.js';
import { useStack } from './stack-store.js';
import { stationsFile, useStore } from './store.js';

/**
 * The GAEB gate: positions without quantity block every GAEB file the UI
 * writes, with a warning naming them, unless overridden; with the override the file goes out
 * without `<Qty>`, never 0. Without missing quantities nothing changes.
 */

/** Every file the app hands to the browser, instead of a download. */
const loaded: { name: string; inhalt: string | Uint8Array }[] = [];
vi.mock('./download.js', () => ({
  download: (name: string, content: string) => loaded.push({ name, inhalt: content }),
  downloadBytes: (name: string, content: string | Uint8Array) => loaded.push({ name, inhalt: content }),
}));

const position = (oz: string, quantity: number | null): Position => ({
  key: `k:${oz}`,
  oz,
  title: '1.01',
  unit: 'm²',
  source: { shortText: `Belag ${oz}`, longText: '', quantity: quantity ?? 0 },
  unitPrice: null,
  contributions: [],
  skipped: [],
  formula: '',
  overrides: {},
  unlocked: {},
  conflicts: {},
  changes: {},
  flags: {},
  ...(quantity === null ? { quantityMissing: true } : {}),
});

const TITLES: Title[] = [{ key: '1', name: 'Ausbau' }, { key: '1.01', name: 'Böden' }];
const lv = (q: number | null) => ({ name: 'Böden', titles: TITLES, positions: [position('1.01.0010', 5), position('1.01.0020', q)] });
const text = (b: string | Uint8Array | undefined) => (typeof b === 'string' ? b : new TextDecoder().decode(b ?? new Uint8Array()));
const STATION = { version: '3.3', sourceRefs: false, pdfPrices: false, pdfVat: 19, stamp: new Date(2026, 10, 8), summenRegel: resultContextNow().summenRegel } as const;
const s = () => useStore.getState();

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  s().newProject();
  loaded.length = 0;
});

describe('the gate itself', () => {
  it('names the positions without quantity with OZ and short text, and counts', () => {
    const missing = missingQuantities(lv(null).positions);
    expect(missing).toEqual([{ oz: '1.01.0020', shortText: 'Belag 1.01.0020' }]);
    expect(missingQuantityList(missing)).toBe('1 Position ohne Menge: 1.01.0020 Belag 1.01.0020');
    const many = Array.from({ length: 11 }, (_, i) => ({ oz: `1.01.${String(i + 1).padStart(4, '0')}`, shortText: 'X' }));
    expect(missingQuantityList(many)).toMatch(/^11 Positionen ohne Menge: 1\.01\.0001 X · .* 1\.01\.0008 X und 3 weitere$/);
    expect(missingQuantityReason(missing, 'xy')).toBe(
      'GAEB nicht geschrieben – 1 Position ohne Menge: 1.01.0020 Belag 1.01.0020. Mengen eintragen oder xy; dann ohne <Qty>.',
    );
    // The note beside the file in a ZIP names every one, not only the first eight.
    const note = missingQuantityNote('LV.x82', many);
    expect(note.split('\n')[0]).toBe('LV.x82: 11 Positionen ohne Menge.');
    expect(note).toContain('1.01.0011\tX');
  });

  it('blocks only GAEB formats, only with missing quantities, and never with the override', () => {
    expect(gaebQuantityGate(lv(null).positions, 'x83', false)).toHaveLength(1);
    expect(gaebQuantityGate(lv(null).positions, 'x81', undefined)).toHaveLength(1);
    expect(gaebQuantityGate(lv(null).positions, 'x82', false)).toHaveLength(1);
    expect(gaebQuantityGate(lv(null).positions, 'x83', true)).toBeNull();
    expect(gaebQuantityGate(lv(null).positions, 'pdf', false)).toBeNull();
    expect(gaebQuantityGate(lv(12).positions, 'x83', false)).toBeNull();
    // A removed position or one with a manual quantity is no missing quantity.
    const [a, b] = lv(null).positions as [Position, Position];
    expect(gaebQuantityGate([a, { ...b, flags: { isRemoved: true } }], 'x83', false)).toBeNull();
    expect(gaebQuantityGate([a, { ...b, overrides: { quantity: { value: 3, original: 0, reason: 'r', date: 'x' } } }], 'x83', false)).toBeNull();
  });

  it('stationsFile: blocked without the override, without <Qty> (never 0) with it, unchanged without missing quantities', () => {
    const project = { info: {}, name: 'Test' };
    const blocked = stationsFile(lv(null), project, { ...STATION, format: 'x83' });
    expect(blocked).toEqual({ blocked: [{ oz: '1.01.0020', shortText: 'Belag 1.01.0020' }] });
    const allowed = stationsFile(lv(null), project, { ...STATION, format: 'x83', allowMissingQuantity: true });
    if ('blocked' in allowed) throw new Error('blocked');
    expect(text(allowed.content).match(/<Qty>/g)).toHaveLength(1);
    expect(text(allowed.content)).not.toContain('<Qty>0.000</Qty>');
    expect(allowed.note).toMatch(/ohne Menge/);
    const full = stationsFile(lv(12), project, { ...STATION, format: 'x83' });
    if ('blocked' in full) throw new Error('blocked');
    expect(text(full.content).match(/<Qty>/g)).toHaveLength(2);
    expect(full.note).not.toMatch(/ohne Menge/);
    // PDF is no GAEB: never blocked.
    expect('blocked' in stationsFile(lv(null), project, { ...STATION, format: 'pdf' })).toBe(false);
  });
});

describe('every path of the UI goes through it', () => {
  const ctx: ResultContext = {
    pattern: '{baustein}_{art}',
    date: new Date(2026, 10, 8),
    project: { info: {}, name: 'Test' } as unknown as ResultContext['project'],
    projectName: 'Test',
    track: '',
    summenRegel: resultContextNow().summenRegel,
  };
  const report = (value: unknown): RunReport => ({ ran: ['a'], skipped: [], outputs: new Map([['a', { lv: [value] }]]), cyclic: false });

  it('result files (⤓ and ZIP): always the GAEB file, without <Qty>, with the positions for the warning', () => {
    const full = resultFilesOf(report(lv(12)), 'a', ctx).find((f) => f.port === 'lv');
    expect(full?.kind).toBe('x81');
    expect(full?.missingQuantity).toBeUndefined();
    const r = report(lv(null));
    for (const format of ['x81', 'x82', 'x83'] as const) {
      const file = resultFilesOf(r, 'a', ctx, { id: 'a', definition: 'lv', config: {}, resultFormats: { lv: format } }).find((f) => f.port === 'lv');
      expect(file?.kind).toBe(format);
      expect(text(file?.bytes).match(/<Qty>/g)).toHaveLength(1);
      expect(text(file?.bytes)).not.toContain('<Qty>0.000</Qty>');
      expect(file?.missingQuantity).toEqual([{ oz: '1.01.0020', shortText: 'Belag 1.01.0020' }]);
      expect(file?.note).toContain('1 Position ohne Menge: 1.01.0020 Belag 1.01.0020 – ohne <Qty> geschrieben');
    }
    const pdf = resultFilesOf(r, 'a', ctx, { id: 'a', definition: 'lv', config: {}, resultFormats: { lv: 'pdf' } }).find((f) => f.port === 'lv');
    expect(pdf?.kind).toBe('pdf');
    expect(pdf?.missingQuantity).toBeUndefined();
  });

  it('a file of 08.11. with „GAEB auch ohne Mengen“ at a block is read without it', () => {
    const stored = { blocks: [{ id: 'a', definition: 'lv', config: {}, allowMissingQuantity: true }], connections: [] };
    const read = readWorkflow(stored as unknown as Parameters<typeof readWorkflow>[0]);
    expect(read.blocks[0]).toEqual({ id: 'a', definition: 'lv', config: {} });
  });

  it('„Schreiben“ of an Ausgabe-Baustein refuses and names them; the override for this write goes through', async () => {
    const prepared = (q: number | null): OutputPrepared => ({
      kind: 'ausgabe',
      block: 'g',
      outputBlock: 'lv-ausgeben',
      format: 'x83',
      formatLabel: 'X83',
      lv: lv(q),
      report: [],
      lock: null,
    });
    const set = (q: number | null) =>
      useStore.setState({
        workflow: { ...s().workflow, blocks: [{ id: 'g', definition: 'lv-ausgeben', config: { formats: ['x83'] } }] },
        runReport: { ran: ['g'], skipped: [], outputs: new Map([['g', { list: [prepared(q)] }]]), cyclic: false },
      });
    set(null);
    const r = await s().outputWrite('g');
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toContain('1 Position ohne Menge: 1.01.0020 Belag 1.01.0020');
    expect(!r.ok && r.missing).toHaveLength(1);
    expect(loaded).toEqual([]);
    const ok = await s().outputWrite('g', { allowMissingQuantity: true });
    expect(ok.ok).toBe(true);
    expect(text(loaded[0]?.inhalt).match(/<Qty>/g)).toHaveLength(1);
    // Not kept: the next write is refused again.
    expect((await s().outputWrite('g')).ok).toBe(false);
    set(12);
    loaded.length = 0;
    expect((await s().outputWrite('g')).ok).toBe(true);
    expect(text(loaded[0]?.inhalt).match(/<Qty>/g)).toHaveLength(2);
  });

  it('the Export-Station refuses and keeps the dialog; the override writes without <Qty>', async () => {
    const project = s().project;
    if (!project) throw new Error('kein Projekt');
    useStore.setState({ project: { ...project, titles: TITLES, positions: lv(null).positions } });
    s().openExport();
    s().setExport({ format: 'x83' });
    const r = await s().runExport();
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toContain('1 Position ohne Menge: 1.01.0020');
    expect(loaded).toEqual([]);
    expect(s().exportState).not.toBeNull();
    s().setExport({ allowMissingQuantity: true });
    expect((await s().runExport()).ok).toBe(true);
    expect(text(loaded[0]?.inhalt).match(/<Qty>/g)).toHaveLength(1);
    expect(text(loaded[0]?.inhalt)).not.toContain('<Qty>0.000</Qty>');
    // No missing quantity, no warning.
    useStore.setState({ project: { ...(s().project as typeof project), positions: lv(12).positions } });
    s().openExport();
    s().setExport({ format: 'x83' });
    expect((await s().runExport()).ok).toBe(true);
  });
});
