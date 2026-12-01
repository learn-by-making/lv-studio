import { runChecks } from '@lv-studio/check';
import { generateInto } from '@lv-studio/core';
import { importGaeb, QUANTITY_MISSING_NOTE } from '@lv-studio/gaeb';
import { quantityOf } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import { importRooms, lvFrom, position, textOf } from './demo-helpers.js';

/**
 * The engine gaps the demo-data agent found (0020) and 0023 closed, each run
 * against the demo file that showed it.
 */

const GLASHUETTE = 'atelierhaus-glashuette/';
const LINDENHOF = 'lindenhof/';

describe('02_Buero-Standard-LV_Maler.X81 — a template without quantities', () => {
  const lv = importGaeb(
    textOf(`${GLASHUETTE}02_Buero-Standard-LV_Maler.X81`),
    '02_Buero-Standard-LV_Maler.X81',
  );

  it('keeps every missing quantity missing and names it', () => {
    expect(lv.positions).toHaveLength(12);
    expect(lv.missingQuantity).toEqual(lv.positions.map((p) => p.key));
    for (const p of lv.positions) {
      expect(p.skipped).toEqual([QUANTITY_MISSING_NOTE]);
      expect(p.formula).toContain('Menge fehlt');
    }
    expect(lv.warnings.filter((w) => /: Menge fehlt/.test(w))).toHaveLength(12);
    expect(lv.warnings.some((w) => w.includes('als 0 übernommen'))).toBe(false);
  });

  it('the check calls it missing, not zero', () => {
    const found = runChecks({ positions: lv.positions, titles: lv.titles }).findings.filter(
      (f) => f.check === 'nullmenge',
    );
    expect(found).toHaveLength(12);
    expect(found.every((f) => f.text.startsWith('Menge fehlt:'))).toBe(true);
    expect(found[0]?.evidence[0]).toEqual({ label: 'Menge', value: 'nicht gesetzt' });
  });

  it('a quantity the planner typed is no longer reported as missing', () => {
    const first = lv.positions[0];
    if (!first) throw new Error('keine Position');
    const typed = {
      ...first,
      overrides: {
        quantity: { value: 12, original: 0, date: '2026-10-21T08:00:00.000Z', reason: 'Aufmaß' },
      },
    };
    expect(quantityOf(typed)).toBe(12);
    expect(runChecks({ positions: [typed] }).findings.some((f) => f.check === 'nullmenge')).toBe(
      false,
    );
  });
});

describe('03_Fremd-LV_Bodenbelag_Glashuette.X81 — LV-structure checks', () => {
  const lv = importGaeb(
    textOf(`${GLASHUETTE}03_Fremd-LV_Bodenbelag_Glashuette.X81`),
    '03_Fremd-LV_Bodenbelag_Glashuette.X81',
  );
  const result = runChecks({ positions: lv.positions, titles: lv.titles });
  const of = (check: string) => result.findings.filter((f) => f.check === check);

  it('keeps the duplicate OZ as written, with unique keys', () => {
    const twice = lv.positions.filter((p) => p.oz === '1.01.0070');
    expect(twice).toHaveLength(2);
    expect(new Set(lv.positions.map((p) => p.key)).size).toBe(lv.positions.length);
  });

  it('reports the duplicate OZ 1.01.0070 as a contradiction, with both short texts', () => {
    const [found, ...rest] = of('ozDoppelt');
    expect(rest).toEqual([]);
    expect(found?.severity).toBe('fehler');
    expect(found?.at.oz).toBe('1.01.0070');
    expect(found?.evidence).toEqual([
      { label: 'OZ', value: '1.01.0070' },
      { label: 'Anzahl', value: '2' },
      { label: 'Kurztext 1', value: 'Treppenstufe Kautschuk' },
      { label: 'Kurztext 2', value: 'Sauberlaufzone' },
    ]);
  });

  it('reports the gap 0040/0050 as „auffällig", with the step it inferred', () => {
    const [found, ...rest] = of('ozLuecke');
    expect(rest).toEqual([]);
    expect(found?.severity).toBe('auffaellig');
    expect(found?.evidence).toEqual([
      { label: 'Vorher', value: '1.01.0030' },
      { label: 'Nachher', value: '1.01.0060' },
      { label: 'Fehlt', value: '1.01.0040, 1.01.0050' },
      { label: 'Schrittweite', value: '10 (aus 3 von 4 Schritten im Titel abgelesen)' },
    ]);
  });

  it('ran every structure check', () => {
    for (const check of ['ozDoppelt', 'ozLuecke', 'titelLeer', 'ohneKurztext', 'ohneEinheit']) {
      expect(result.ran).toContain(check);
    }
  });
});

describe('07_Fremd-LV_Bodenbelag_Lindenhof.X81 — the second foreign LV', () => {
  const lv = importGaeb(
    textOf(`${LINDENHOF}07_Fremd-LV_Bodenbelag_Lindenhof.X81`),
    '07_Fremd-LV_Bodenbelag_Lindenhof.X81',
  );
  const result = runChecks({ positions: lv.positions, titles: lv.titles });

  it('finds the duplicate OZ 0040 and calls the missing quantity (0060) missing', () => {
    const doubled = result.findings.filter((f) => f.check === 'ozDoppelt');
    expect(doubled.map((f) => f.at.oz.endsWith('.0040'))).toEqual([true]);
    const missing = result.findings.filter(
      (f) => f.check === 'nullmenge' && f.text.startsWith('Menge fehlt'),
    );
    expect(missing.map((f) => f.at.oz.endsWith('.0060'))).toEqual([true]);
  });
});

describe('01_Raumliste_Glashuette.xlsx — a finish without a template is reported', () => {
  const imported = importRooms(`${GLASHUETTE}01_Raumliste_Glashuette.xlsx`);
  const { result } = lvFrom(imported.rooms);
  const texts = result.warnings.map((w) => w.text);

  it('names Parkett and Holzbalkendecke with their room count, and the rooms in the hint', () => {
    const parkett = result.warnings.find((w) => w.text.startsWith('Belag „Parkett"'));
    expect(parkett?.text).toMatch(
      /^Belag „Parkett" in \d+ Räumen: keine Positionsvorlage — nicht ausgeschrieben$/,
    );
    expect(parkett?.hint).toContain('0.01');
    expect(texts.some((t) => t.startsWith('Decke „Holzbalkendecke" in'))).toBe(true);
  });

  it('still produces the nine positions it can', () => {
    expect(result.proposals).toHaveLength(9);
  });
});

describe('01_Raumliste_Lindenhof (planning set) — NGF and descriptive finishes', () => {
  const imported = importRooms(`${LINDENHOF}01_Raumliste_Lindenhof_Stand-2026-10-01.xlsx`);
  const { result } = lvFrom(imported.rooms);
  const lv = generateInto(result, { moduleKey: 'flaechen' });

  it('maps „NGF [m²]" to the floor area, with full confidence', () => {
    const entry = imported.mapping.find((m) => m.column === 'NGF [m²]');
    expect(entry).toMatchObject({ field: 'floorArea', confidence: 'high' });
    expect(imported.warnings.some((w) => w.text.includes('Bodenfläche'))).toBe(false);
    expect(imported.rooms.find((r) => r.id === '0.01')?.floorArea).toBe(54);
  });

  it('reads „Linoleum 2,5 mm" as Linoleum and says so in the formula', () => {
    const linoleum = position(lv.positions, 'linoleum');
    expect(linoleum.contributions.length).toBeGreaterThan(0);
    expect(linoleum.formula).toContain('„Linoleum 2,5 mm" als Linoleum erkannt');
    expect(result.warnings.some((w) => w.text.startsWith('Belag „Linoleum 2,5 mm" in'))).toBe(true);
  });

  it('recognises Teppich, Estrich, Wandfliesen and Holz inside descriptions', () => {
    const keys = result.proposals.map((p) => p.key);
    for (const key of ['carpet', 'screedSealed', 'wallTiles', 'woodSkirting', 'linoleum']) {
      expect(keys).toContain(`flaechen:${key}`);
    }
    expect(result.proposals.length).toBeGreaterThan(5);
  });

  it('reports what it cannot read instead of dropping it — no synonyms invented', () => {
    const unknown = result.warnings.filter((w) => w.kind === 'finishUnknown').map((w) => w.text);
    expect(unknown.some((t) => t.startsWith('Belag „Feinsteinzeug 60x60" in'))).toBe(true);
    // „Dispersion" is a paint, but whether it means the „Anstrich" position is
    // the office's decision, not a synonym table's.
    expect(unknown.some((t) => t.startsWith('Wandoberfläche „Innenputz Q2, Dispersion'))).toBe(
      true,
    );
  });
});
