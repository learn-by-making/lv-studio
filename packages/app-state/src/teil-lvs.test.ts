// @vitest-environment jsdom
/**
 * NE10 · Teil-LVs on Bürohaus Lindenhof (fictional): every LV block is a Hauptbaustein with its own
 * manual layer, by report id; „LV Bodenbelag“ joins „Teil-LV Böden“ and „Teil-LV Türen“, each under a
 * Gliederungspunkt of its own on the top level; a value changed by hand in a Teil-LV reaches the joined
 * LV as its source value, and the same value changed in both is one Conflict the planner decides; a
 * Teil-LV with four levels is reported and not joined; the joined LV's X83 passes the structural check
 * (with GAEB_XSD_DIR the official XSD 3.3).
 */
import 'fake-indexeddb/auto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { parseProject, serializeProject } from '@lv-studio/core';
import { checkGaebStructure } from '@lv-studio/gaeb';
import { type Position, type Project, quantityOf, unevenOutline } from '@lv-studio/lv-model';
import { valuesOf } from '@lv-studio/workflow';
import { beforeAll, describe, expect, it } from 'vitest';
import { LINDENHOF_IDS } from './example-lindenhof.js';
import { loadExample } from './examples.js';
import type { LvWithFills } from './price-fill.js';
import { resultContextNow } from './result-files.js';
import { stationsFile, useStore } from './store.js';
import { lvRoleOf, teilLvForPosition } from './teil-lv-role.js';

const LINDENHOF = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const SCRIPT = fileURLToPath(new NodeURL('../../../scripts/gaeb-xsd-pruefen.py', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(LINDENHOF)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name))
    FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(LINDENHOF, name)));
}

const FLOORS = `wf-part-floors/${LINDENHOF_IDS.floors}`;
const DOORS = `wf-part-doors/${LINDENHOF_IDS.doors}`;
const MAIN = `wf-lv-assembly/${LINDENHOF_IDS.main}`;

const s = () => useStore.getState();
const project = () => s().project as Project;
const live = (positions: readonly Position[] = project().positions) =>
  positions.filter((p) => !p.flags.isRemoved);
const byKey = (key: string) => project().positions.find((p) => p.key === key) as Position;
const outOf = (rid: string) =>
  valuesOf<LvWithFills>(s().runReport?.outputs.get(rid), 'lv').find(
    (x) => (x as { kind?: unknown }).kind === undefined,
  );
/** A manual quantity in the LV that stands in the project's LV fields now. */
const setQuantity = (key: string, quantity: number, reason: string) => {
  s().requestUnlock({ positionKey: key, field: 'quantity' });
  s().applyManualValue(quantity, reason);
};

let linoleum: string;
let before: Map<string, { quantity: number; unitPrice: number | null; oz: string }>;

beforeAll(async () => {
  await loadExample('lindenhof', FILES);
  linoleum = live().find((p) => p.source.shortText.startsWith('Linoleum 2,5 mm'))?.key as string;
  expect(linoleum).toBeTruthy();
  before = new Map(
    live().map((p) => [p.key, { quantity: p.source.quantity, unitPrice: p.unitPrice, oz: p.oz }]),
  );
}, 120_000);

describe('the joined LV of Lindenhof', () => {
  it('stands each Teil-LV under a Gliederungspunkt of its own on the top level, named after it', () => {
    const tops = project().titles.filter((t) => !t.key.includes('.'));
    expect(tops).toEqual([
      { key: '1', name: 'Teil-LV Böden' },
      { key: '2', name: 'Teil-LV Türen' },
    ]);
    expect(project().titles.map((t) => t.key)).toEqual([
      '1',
      '1.1',
      '1.1.01',
      '1.1.02',
      '1.1.03',
      '1.1.04',
      '2',
      '2.1',
      '2.1.01',
    ]);
    // Even depth: no hint about the outline.
    expect(unevenOutline(project())).toBeNull();
    // The OZ mask grew a level on top.
    expect(s().lvOptions.mask.headings).toEqual([1, 1, 2]);
  });

  it('keeps every position’s key, quantity and price; only the OZ gains the new top-level part', () => {
    const floors = live(outOf(FLOORS)?.positions ?? []);
    const doors = live(outOf(DOORS)?.positions ?? []);
    expect(floors).toHaveLength(11);
    expect(doors).toHaveLength(6);
    expect(live()).toHaveLength(17);
    for (const p of floors) expect(byKey(p.key).oz).toBe(`1.${p.oz}`);
    for (const p of doors) expect(byKey(p.key).oz).toBe(`2.${p.oz}`);
    for (const p of live()) {
      const b = before.get(p.key);
      expect(b, p.key).toBeTruthy();
      expect(p.source.quantity, p.oz).toBe(b?.quantity);
      expect(p.unitPrice, p.oz).toBe(b?.unitPrice);
    }
  });

  it('says in the joined LV which Teil-LV a position came from', () => {
    const joined = outOf(MAIN)?.teilLvs ?? [];
    expect(joined.map((j) => [j.key, j.name, j.block])).toEqual([
      ['1', 'Teil-LV Böden', FLOORS],
      ['2', 'Teil-LV Türen', DOORS],
    ]);
    expect(joined[0]?.positions).toContain(linoleum);
  });

  it('says in words which LV a block is and where a position came from (lvRoleOf, teilLvForPosition)', () => {
    expect(lvRoleOf(s(), MAIN)).toMatchObject({ kind: 'haupt', name: 'LV Bodenbelag' });
    expect(lvRoleOf(s(), FLOORS)).toEqual({
      kind: 'teil',
      name: 'Teil-LV Böden',
      main: { block: MAIN, name: 'LV Bodenbelag' },
      joinedAs: '1',
    });
    expect(lvRoleOf(s(), `wf-positions/${LINDENHOF_IDS.positionList}`)).toMatchObject({ kind: 'teil', joinedAs: null });
    expect(teilLvForPosition(s(), linoleum)?.name).toBe('Teil-LV Böden');
    s().holdLv(FLOORS);
    // In the Teil-LV itself the position is its own.
    expect(teilLvForPosition(s(), linoleum)).toBeNull();
    s().holdLv(null);
  });

  it('keeps the layer of each LV block by its report id', () => {
    const blocks = (project().lvLayers ?? []).map((l) => l.block).sort();
    expect(blocks).toEqual([DOORS, FLOORS, `wf-positions/${LINDENHOF_IDS.positionList}`].sort());
  });

  it('passes the structural check; with GAEB_XSD_DIR also the official XSD 3.3', () => {
    const p = project();
    const ctx = resultContextNow(new Date(2026, 11, 10));
    const f = stationsFile(p, p, {
      format: 'x83',
      version: '3.3',
      sourceRefs: false,
      pdfPrices: false,
      pdfVat: 19,
      stamp: ctx.date,
      summenRegel: ctx.summenRegel,
      // Lindenhof keeps positions without a quantity on purpose (Messstellen, Stundenlohn).
      allowMissingQuantity: true,
      mask: s().lvOptions.mask,
    });
    if ('blocked' in f) throw new Error('kein GAEB');
    const xml = typeof f.content === 'string' ? f.content : new TextDecoder().decode(f.content);
    expect(checkGaebStructure(xml).errors).toEqual([]);
    expect(xml).toContain('Teil-LV Böden');
    expect(xml.split('<Item ').length - 1).toBe(17);
    const xsd = process.env.GAEB_XSD_DIR;
    if (!xsd) return;
    const dir = mkdtempSync(join(tmpdir(), 'lv-studio-teil-lv-'));
    const file = join(dir, 'Lindenhof_Teil-LVs.X83');
    writeFileSync(file, xml, 'utf8');
    const run = spawnSync('python', [SCRIPT, xsd, file], { encoding: 'utf8' });
    expect(run.stdout + run.stderr).not.toMatch(/UNGUELTIG|KEIN XML/);
    expect(run.status, run.stdout).toBe(0);
  });
});

describe('a manual change in a Teil-LV', () => {
  it('is made in the Teil-LV held, survives a second run and reaches the joined LV as its source value', async () => {
    s().holdLv(FLOORS);
    expect(project().lvHeld).toEqual({ block: FLOORS, main: MAIN });
    expect(live()).toHaveLength(11);
    expect(byKey(linoleum).oz).toBe('1.02.0010');
    setQuantity(linoleum, 500, 'Aufmaß vor Ort (fiktiv)');
    expect(s().canUndoLv()).toBe(true);
    s().holdLv(null);
    expect(project().lvHeld).toBeUndefined();
    // The main LV is back, untouched; its undo stack is its own.
    expect(byKey(linoleum).source.quantity).toBe(468);
    await s().generateLv();
    await s().generateLv();
    const layer = project().lvLayers?.find((l) => l.block === FLOORS);
    expect(layer?.positions.find((p) => p.key === linoleum)?.overrides.quantity?.value).toBe(500);
    const joined = byKey(linoleum);
    expect(joined.source.quantity).toBe(500);
    expect(joined.overrides.quantity).toBeUndefined();
    expect(joined.conflicts).toEqual({});
  });

  it('is written with the main LV in place, also while a Teil-LV is held', () => {
    s().holdLv(FLOORS);
    const read = parseProject(serializeProject(project()));
    expect(read.lvHeld).toBeUndefined();
    expect(live(read.positions)).toHaveLength(17);
    expect(
      read.lvLayers?.find((l) => l.block === FLOORS)?.positions.find((p) => p.key === linoleum)
        ?.overrides.quantity?.value,
    ).toBe(500);
    s().holdLv(null);
  });

  it('runs while a Teil-LV is held and holds it again after', async () => {
    s().holdLv(FLOORS);
    await s().generateLv();
    expect(project().lvHeld?.block).toBe(FLOORS);
    expect(live()).toHaveLength(11);
    s().holdLv(null);
    expect(live()).toHaveLength(17);
  });
});

describe('the same value changed in the Teil-LV and in the joined LV', () => {
  let snapshot: Project;

  beforeAll(async () => {
    // The joined LV: 600 by hand (against the source 500).
    setQuantity(linoleum, 600, 'Planerin im Haupt-LV');
    // The Teil-LV: 550 by hand.
    s().holdLv(FLOORS);
    setQuantity(linoleum, 550, 'Planerin im Teil-LV');
    s().holdLv(null);
    await s().generateLv();
    snapshot = project();
  }, 60_000);

  it('is exactly one Conflict, nothing overwritten either way', () => {
    const withConflicts = live().filter(
      (p) => Object.keys(p.conflicts).length > 0 || p.priceConflict,
    );
    expect(withConflicts.map((p) => p.key)).toEqual([linoleum]);
    expect(byKey(linoleum).conflicts).toEqual({ quantity: { source: 550, manual: 600 } });
    expect(quantityOf(byKey(linoleum))).toBe(600);
    // The Teil-LV keeps its own value.
    expect(
      project()
        .lvLayers?.find((l) => l.block === FLOORS)
        ?.positions.find((p) => p.key === linoleum)?.overrides.quantity?.value,
    ).toBe(550);
  });

  it('resolved for the source gives the value of the Teil-LV', () => {
    expect(s().resolveConflict(linoleum, 'quantity', 'source').ok).toBe(true);
    expect(quantityOf(byKey(linoleum))).toBe(550);
    expect(byKey(linoleum).conflicts).toEqual({});
  });

  it('resolved for the manual value keeps the one of the joined LV, and a new run brings no conflict back', async () => {
    useStore.setState({ project: snapshot });
    expect(s().resolveConflict(linoleum, 'quantity', 'manual').ok).toBe(true);
    expect(quantityOf(byKey(linoleum))).toBe(600);
    await s().generateLv();
    expect(quantityOf(byKey(linoleum))).toBe(600);
    expect(byKey(linoleum).conflicts).toEqual({});
  });
});

describe('a Teil-LV with four levels', () => {
  it('is reported with a German sentence and not joined, never cut', async () => {
    s().holdLv(DOORS);
    // Two Gliederungspunkte below the one that holds the profiles: four levels in the Teil-LV.
    expect(s().insertTitle(0, 'Edelstahl', '1.01').ok).toBe(true);
    const third = project().titles.find((t) => t.name === 'Edelstahl')?.key as string;
    expect(s().insertTitle(0, 'Eingänge', third).ok).toBe(true);
    s().holdLv(null);
    await s().generateLv();
    const doorsOut = outOf(DOORS);
    expect(Math.max(...(doorsOut?.titles ?? []).map((t) => t.key.split('.').length))).toBe(4);
    const warning = (outOf(MAIN)?.warnings ?? []).find((w) => w.kind === 'teil-lv-vier-ebenen');
    expect(warning?.text).toMatch(
      /„Teil-LV Türen“ ist nicht in „LV Bodenbelag“ übernommen: es hat 4 Gliederungsebenen/,
    );
    expect(project().titles.some((t) => t.name === 'Teil-LV Türen')).toBe(false);
    // Its positions are not in the joined LV; the Teil-LV keeps them all.
    for (const p of live(doorsOut?.positions ?? []))
      expect(live().some((q) => q.key === p.key)).toBe(false);
    expect(live(doorsOut?.positions ?? [])).toHaveLength(6);
    expect(
      project()
        .titles.filter((t) => !t.key.includes('.'))
        .map((t) => t.name),
    ).toEqual(['Teil-LV Böden']);
  });
});
