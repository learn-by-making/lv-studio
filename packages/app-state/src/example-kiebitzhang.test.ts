// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { checkGaebStructure } from '@lv-studio/gaeb';
import { unevenOutline } from '@lv-studio/lv-model';
import { allBlocks } from '@lv-studio/workflow';
import { beforeAll, describe, expect, it } from 'vitest';
import { ablageOf } from './ablage.js';
import { KIEBITZHANG_FANS, KIEBITZHANG_STAIR_LEGEND } from './example-kiebitzhang.js';
import { listeOfBlock } from './legends.js';
import { examplesOffered, loadExample, type ExampleReport } from './examples.js';
import { resultContextNow } from './result-files.js';
import { useStack } from './stack-store.js';
import { stationsFile, useStore } from './store.js';

/**
 * Realschule Am Kiebitzhang (NE4): the larger example of one Vergabeeinheit „Bodenbelagsarbeiten“.
 * It runs through `runWorkflow()` to its LV; the Gliederung and three quantities are fixed here, the
 * quantities worked out by hand from the generator's rooms (`beispiele/_kiebitzhang_erzeugen.ts`).
 */
const FOLDER = fileURLToPath(
  new NodeURL('../../../beispiele/realschule-kiebitzhang/', import.meta.url),
);
const SCRIPT = fileURLToPath(new NodeURL('../../../scripts/gaeb-xsd-pruefen.py', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(FOLDER))
  FILES[`realschule-kiebitzhang/${name}`] = new Uint8Array(readFileSync(join(FOLDER, name)));
const LERCHENBUEHL = { 'kita-lerchenbuehl/01_Raumliste.csv': 'AA==' };

const s = () => useStore.getState();
const live = () => (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
let report: ExampleReport;

beforeAll(async () => {
  useStack.setState({
    stack: null,
    activeTrack: null,
    activeTrade: null,
    loaded: null,
    message: null,
  });
  report = await loadExample('kiebitzhang', FILES);
}, 60_000);

/** The report id of a block. */
function rid(id: string): string {
  const f = allBlocks(s().workflow).find((x) => x.block.id === id);
  return f ? [...f.path, f.block.id].join('/') : id;
}

describe('Realschule Am Kiebitzhang (NE4): one Vergabeeinheit, a larger LV', () => {
  it('is offered in the Beta beside Kita Lerchenbühl', () => {
    expect(examplesOffered({ ...FILES, ...LERCHENBUEHL }, true).map((e) => e.id)).toEqual([
      'lerchenbuehl',
      'kiebitzhang',
    ]);
  });

  it('loads the room list, the door list and the stair flights at IN, none missing', () => {
    expect(report.ok).toBe(true);
    expect(report.missingFiles).toEqual([]);
    expect(report.trades.map((t) => t.trade)).toEqual(['Bodenbelagsarbeiten']);
    expect(report.trades[0]?.notLoaded).toEqual([]);
    expect(ablageOf(s().workflow, s().blockFiles).map((e) => e.name)).toEqual([
      '01_Raumliste_Kiebitzhang.csv',
      '02_Tuerliste_Kiebitzhang.csv',
      '03_Treppenlaeufe_Kiebitzhang.csv',
    ]);
  });

  it('runs through runWorkflow to its LV and „LV ausgeben“, no block reporting that it cannot run', () => {
    const r = s().runReport;
    expect(r?.skipped ?? []).toEqual([]);
    const blocks = allBlocks(s().workflow);
    // B5.24: the Leistungsfächer is postponed; the example does not hold it.
    expect(blocks.some((f) => f.block.definition === 'leistungsfaecher')).toBe(false);
    const fans = blocks.filter((f) => f.block.definition === 'list2lv');
    expect(fans.map((f) => f.block.config.title)).toEqual(KIEBITZHANG_FANS.map((f) => f.title));
    for (const f of blocks.filter((x) =>
      ['list2lv', 'flaechengewerke', 'lv', 'lv-ausgeben'].includes(
        x.block.definition,
      ),
    )) {
      expect(r?.ran, f.block.id).toContain(rid(f.block.id));
    }
    // „Flächengewerke“ calculates for the Gewerk „Bodenbeläge“ only: no screed, plaster, tiles or paint.
    expect(blocks.find((f) => f.block.definition === 'flaechengewerke')?.block.config.gewerk).toBe(
      'Bodenbeläge',
    );
    expect(
      live()
        .filter((p) => p.key.startsWith('flaechen:'))
        .map((p) => p.key),
    ).toEqual([
      'flaechen:carpet',
      'flaechen:linoleum',
      'flaechen:rubber',
      'flaechen:frameWork',
      'flaechen:transitionProfile',
    ]);
    expect(report.trades[0]?.positions).toBe(live().length);
  });

  it('has the Gliederung of the research as far as the blocks give it: positions per Gliederungspunkt, all on one level', () => {
    const project = s().project;
    if (!project) throw new Error('kein LV');
    const count = new Map<string, number>();
    for (const p of live()) count.set(p.title, (count.get(p.title) ?? 0) + 1);
    expect(project.titles.map((t) => [t.key, t.name, count.get(t.key) ?? 0])).toEqual([
      ['1', 'Bodenbelagsarbeiten', 0],
      ['1.01', 'Untergrund vorbereiten', 3],
      ['1.02', 'Spachtelarbeiten', 2],
      ['1.03', 'Bodenbelagsarbeiten', 5],
      ['1.04', 'Sockel und Randstreifen', 4],
      ['1.05', 'Anschlussfugen an Türzargen', 4],
      ['1.06', 'Treppen', 3],
      ['1.07', 'Reinigung, Pflege und Schutz', 3],
    ]);
    expect(live()).toHaveLength(24);
    expect(unevenOutline(project)).toBeNull();
  });

  it('three quantities as worked out by hand from the rooms', () => {
    const by = (short: string) => live().find((p) => p.source.shortText === short);
    // Linoleum, 27 rooms: Mensa 14,50 × 9,80 = 142,10; Kopierraum 17,28; Sanitätsraum 14,28; Hausmeister
    // 15,96; Mehrzweckraum 60,48; 16 Klassen- and Informatikräume 8,40 × 7,60 = 63,84 each, 1.021,44;
    // 2 Differenzierungsräume 31,92; Lehrmittelraum 13,44; Kunst and Musik 77,52 each, 155,04;
    // Instrumentenraum 15,12: together 1.487,06 m².
    expect(by('Linoleum 2,5 mm, Bahnenware, verschweißt')?.source.quantity).toBe(1487.06);
    expect(by('Linoleum 2,5 mm, Bahnenware, verschweißt')?.contributions).toHaveLength(27);
    // The Zulage for 7 instead of 2 mm: Foyer 12,00 × 9,50 = 114,00; Flur EG and Flur 1. OG 36,00 × 2,80
    // = 100,80 each; Mensa 142,10: together 457,70 m², a Zulage to „Untergrund spachteln“.
    const addOn = by('Zulage Spachteldicke 7 mm statt 2 mm');
    expect(addOn?.source.quantity).toBe(457.7);
    expect(addOn?.kind).toBe('zulage');
    expect(live().find((p) => p.key === addOn?.addOnTo)?.source.shortText).toBe(
      'Untergrund spachteln',
    );
    // The Hohlkehlsockel from the perimeter of the 27 Linoleum rooms: 16 Klassen- and Informatikräume
    // 2 × (8,40 + 7,60) = 32,00 each, 512,00; Mensa 48,60; Kunst and Musik 35,60 each; Mehrzweckraum 31,20;
    // Kopierraum 16,80; Sanitätsraum 15,20; Hausmeister 16,00; Differenzierungsräume 16,00 each;
    // Lehrmittelraum 14,80; Instrumentenraum 15,60: together 773,40 m.
    const skirting = by('Hohlkehlsockel aus Linoleum, Höhe 100 mm');
    expect([skirting?.source.quantity, skirting?.unit]).toEqual([773.4, 'm']);
  });

  it('a door position with its Zulage from the door list, traced door by door', () => {
    const doors = live().filter((p) => p.title === '1.05');
    expect(
      doors.map((p) => [p.source.shortText, p.source.quantity, p.unit, p.kind ?? 'normal']),
    ).toEqual([
      ['Holzumfassungszarge', 37, 'St', 'normal'],
      ['Zulage Leibung 16 bis 20 cm statt 10 bis 15 cm', 1, 'St', 'zulage'],
      ['Stahlumfassungszarge', 15, 'St', 'normal'],
      ['Zulage Leibung 16 bis 20 cm statt 10 bis 15 cm', 15, 'St', 'zulage'],
    ]);
    expect(doors[1]?.addOnTo).toBe(doors[0]?.key);
    expect(doors[1]?.contributions.map((c) => c.roomId)).toEqual(['T0.01-0.02']);
  });

  it('sets no ATV source and confirms nothing for the planner; every quantity says where it came from', () => {
    const settings = s().settings;
    expect(
      Object.values(settings.rules).every((r) => r.source !== 'atv' && r.confirmed === false),
    ).toBe(true);
    for (const p of live()) expect(p.formula, p.oz).not.toBe('');
    // Missing is never zero: no position stands with a quantity of 0.
    expect(live().filter((p) => p.source.quantity === 0)).toEqual([]);
  });

  it('writes an X83 that passes the structural check; with GAEB_XSD_DIR also the official XSD 3.3', () => {
    const project = s().project;
    if (!project) throw new Error('kein LV');
    const ctx = resultContextNow(new Date(2026, 11, 10));
    const f = stationsFile(project, project, {
      format: 'x83',
      version: '3.3',
      sourceRefs: false,
      pdfPrices: false,
      pdfVat: 19,
      stamp: ctx.date,
      summenRegel: ctx.summenRegel,
    });
    if ('blocked' in f) throw new Error('kein GAEB: Positionen ohne Menge');
    const xml = typeof f.content === 'string' ? f.content : new TextDecoder().decode(f.content);
    expect(checkGaebStructure(xml).errors).toEqual([]);
    expect(xml.split('<Item ').length - 1).toBe(24);
    const xsd = process.env.GAEB_XSD_DIR;
    const keep = process.env.GAEB_PROBE_OUT;
    if (!xsd && !keep) return;
    const dir = keep ?? mkdtempSync(join(tmpdir(), 'lv-studio-kiebitzhang-'));
    const file = join(dir, 'Realschule_Am_Kiebitzhang.X83');
    writeFileSync(file, xml, 'utf8');
    if (!xsd) return;
    const run = spawnSync('python', [SCRIPT, xsd, file], { encoding: 'utf8' });
    expect(run.stdout + run.stderr).not.toMatch(/UNGUELTIG|KEIN XML/);
    expect(run.status, run.stdout).toBe(0);
  });

  it('writes the stairs\' covering out by the Legende of the stair list; the Liste keeps „KAU“ (NE13.5)', () => {
    const stairList = allBlocks(s().workflow).find(
      (f) => f.block.definition === 'liste' && f.block.config.legenden !== undefined,
    );
    if (!stairList) throw new Error('keine Liste mit Legende');
    const liste = listeOfBlock(s().runReport?.outputs, rid(stairList.block.id));
    expect(liste?.zeilen.map((z) => z.belag)).toEqual(Array(8).fill('KAU'));
    expect(liste?.spalten.find((c) => c.key === 'belag')?.legende).toEqual(KIEBITZHANG_STAIR_LEGEND.belag);
    const stairs = live().filter((p) => p.source.shortText.includes('Laufbreite'));
    expect(stairs.map((p) => [p.source.shortText, p.source.quantity])).toEqual([
      ['Kautschuk, Laufbreite 1,25 m', 40],
      ['Kautschuk, Laufbreite 1,50 m', 40],
    ]);
    for (const p of stairs) expect(p.source.longText.startsWith('Belag aus Kautschuk auf Tritt- und Setzstufen')).toBe(true);
    expect(live().some((p) => `${p.source.shortText}\n${p.source.longText}`.includes('KAU'))).toBe(false);
    // Every value of the stair list is in the Legende: nothing reported as unknown.
    const fan = allBlocks(s().workflow).find((f) => f.block.definition === 'list2lv' && f.block.config.title === 'Treppen');
    const notes = (s().runReport?.outputs.get(rid(fan?.block.id ?? ''))?.positions ?? []) as { warnings?: { kind: string }[] }[];
    expect(notes.flatMap((r) => r.warnings ?? []).filter((w) => w.kind === 'legendeUnbekannt')).toEqual([]);
  });

  it('keeps a manual change on a second run (carryManual)', async () => {
    const linoleum = live().find((p) => p.key === 'flaechen:linoleum');
    const stairs = live().find((p) => p.source.shortText === 'Kautschuk, Laufbreite 1,50 m');
    if (!linoleum || !stairs) throw new Error('Positionen fehlen');
    s().requestUnlock({ positionKey: stairs.key, field: 'quantity' });
    s().applyManualValue(42, 'zwei Stufen mehr laut Ortstermin');
    await s().generateLv({ force: true });
    expect(s().runReport?.skipped ?? []).toEqual([]);
    const after = live().find((p) => p.key === stairs.key);
    expect(after?.overrides.quantity?.value).toBe(42);
    expect(after?.source.quantity).toBe(40);
    expect(live().find((p) => p.key === linoleum.key)?.source.quantity).toBe(1487.06);
    expect(live()).toHaveLength(24);
    // NE13: the Legende stays with its Liste over the run, and the stairs stay written out.
    const stairList = allBlocks(s().workflow).find((f) => f.block.definition === 'liste' && f.block.config.legenden !== undefined);
    expect(stairList?.block.config.legenden).toEqual(KIEBITZHANG_STAIR_LEGEND);
    expect(live().find((p) => p.key === stairs.key)?.source.longText.startsWith('Belag aus Kautschuk')).toBe(true);
  });
});
