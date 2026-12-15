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

  it('puts the doors under a title of their own and writes their size in metres (NB1.1)', () => {
    const project = s().project;
    const positions = (project?.positions ?? []).filter((p) => !p.flags.isRemoved);
    const doors = positions.filter((p) => p.key.startsWith('list2lv:'));
    const areas = positions.filter((p) => p.key.startsWith('flaechen:'));
    const nameOf = (key: string) => project?.titles.find((t) => t.key === key)?.name;
    expect(doors.length).toBeGreaterThan(0);
    for (const door of doors) expect(nameOf(door.title)).toBe('Türen');
    // The level-1 Gliederungspunkt is named after the Gewerk, the Vergabeeinheit (NE1.4).
    expect(nameOf('1')).toBe('Bodenbelag');
    for (const area of areas) expect(nameOf(area.title)).not.toBe('Türen');
    // The unit from the heading „Breite [m]“, in the short text and in the Positionsvorlage.
    expect(doors.find((p) => p.source.longText.startsWith('Außentür'))?.source).toMatchObject({
      shortText: 'Aluminium, Breite 1,76 m',
      longText: 'Außentür, liefern und einbauen.\nMaterial: Aluminium.\nRohbaumaß 1,76 × 2,26 m.',
    });
    // Quantities and prices as before: ten doors in the positions (the Zulagen count again what
    // their positions hold), no price; the areas untouched.
    const base = doors.filter((p) => p.kind !== 'zulage');
    expect(base.reduce((sum, p) => sum + p.source.quantity, 0)).toBe(10);
    // Quantities and prices as before: ten doors, no price; the areas untouched.
    expect(doors.every((p) => p.unitPrice === null)).toBe(true);
    expect(
      Object.fromEntries(areas.map((p) => [p.key, [p.source.quantity, p.unitPrice]])),
    ).toEqual({
      'flaechen:screed': [258.9, 28.5],
      'flaechen:screedSealed': [6.3, 18],
      'flaechen:plasterWall': [509.4, 24],
      'flaechen:floorTiles': [39.4, 78],
      'flaechen:paintWall': [498.98, 9.8],
      'flaechen:linoleum': [204.8, 46.5],
      'flaechen:transitionProfile': [4.3, null],
    });
  });

  it('runs the door list through the Positionsfächer: material and width separate, one Zulage column, one Positionsvorlage (KA6.6, NE1.4)', () => {
    const all = s().project?.positions ?? [];
    const doors = all.filter((p) => p.key.startsWith('list2lv:') && !p.flags.isRemoved);
    const ozOf = (key: string | undefined) => all.find((p) => p.key === key)?.oz ?? '';
    expect(doors.map((p) => [p.source.shortText, p.source.quantity, p.unit, p.kind ?? 'normal', ozOf(p.addOnTo)])).toEqual([
      ['Aluminium, Breite 1,76 m', 1, 'St', 'normal', ''],
      ['Zulage Türschließer', 1, 'St', 'zulage', doors[0]?.oz],
      ['Holz, Breite 0,885 m', 4, 'St', 'normal', ''],
      ['Holz, Breite 1,01 m', 3, 'St', 'normal', ''],
      ['Zulage Türschließer', 1, 'St', 'zulage', doors[3]?.oz],
      ['Holz, Breite 1,51 m', 1, 'St', 'normal', ''],
      ['Stahl, Breite 0,885 m', 1, 'St', 'normal', ''],
      ['Zulage Türschließer', 1, 'St', 'zulage', doors[6]?.oz],
    ]);
    // Every Zulage traces to its door: T0.01 (Aluminium, 1,76 m), T0.08 (Holz, 1,01 m), T0.09 (Stahl, 0,885 m).
    expect(doors.filter((p) => p.kind === 'zulage').map((p) => p.contributions.map((c) => c.roomId))).toEqual([['T0.01'], ['T0.08'], ['T0.09']]);
    expect(doors[1]?.source.longText).toBe('Türschließer: ja statt nein.');
    // The material separates, so every position names its own (NE1.4); in the wooden 0,885 m position
    // the height differs: that line is left out and said.
    expect(doors[2]?.source.longText).toBe('Innentür, liefern und einbauen.\nMaterial: Holz.');
    expect(doors[6]?.source.longText).toBe('Innentür, liefern und einbauen.\nMaterial: Stahl.\nRohbaumaß 0,885 × 2,01 m.');
    const said = ((s().runReport?.outputs.get(rid('list2lv'))?.positions ?? []) as { warnings: { text: string }[] }[]).flatMap((r) => r.warnings.map((w) => w.text));
    expect(said.filter((w) => w.includes('nicht einheitlich'))).toEqual([
      'Positionsvorlage: „Höhe“ nicht einheitlich (2,135 3×, 2,01 1×) in 1 Position(en); dort nicht im Text: „Rohbaumaß [Breite] × [Höhe] [Einheit Breite].“',
    ]);
  });

  it('keeps the manual layer of the door positions on a second run (carryManual)', async () => {
    const doors = () => (s().project?.positions ?? []).filter((p) => p.key.startsWith('list2lv:') && !p.flags.isRemoved);
    const position = doors().find((p) => p.source.shortText === 'Holz, Breite 1,01 m');
    const addOn = doors()[7];
    if (!position || !addOn) throw new Error('keine Türpositionen');
    s().requestUnlock({ positionKey: position.key, field: 'quantity' });
    s().applyManualValue(4, 'eine Tür mehr laut Ortstermin');
    // The planner moves the Zulage of the steel door to the wooden position of 1,01 m by hand.
    expect(s().setAddOnTo([addOn.key], position.key).ok).toBe(true);
    // Everything runs again: the door list is read, the Positionsfächer makes its proposals anew.
    await s().generateLv({ force: true });
    expect(s().runReport?.ran).toEqual(expect.arrayContaining([rid('liste'), rid('list2lv'), rid('lv')]));
    expect(s().runReport?.reused ?? []).not.toContain(rid('list2lv'));
    const after = doors();
    expect(after.find((p) => p.key === position.key)?.overrides.quantity?.value).toBe(4);
    expect(after.find((p) => p.key === position.key)?.source.quantity).toBe(3);
    expect(after.find((p) => p.key === addOn.key)?.addOnTo).toBe(position.key);
    expect(after.map((p) => p.key)).toEqual(doors().map((p) => p.key));
  });
});

