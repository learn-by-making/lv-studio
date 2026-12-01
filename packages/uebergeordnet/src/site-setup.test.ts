import { describe, expect, it } from 'vitest';
import {
  SITE_SETUP_POSITIONS,
  proposeSiteSetup,
  constructionTimePerTrade,
  STANDARD_TITLE,
  TEXT_FROM_OFFICE,
} from './index.js';
import { demoProcesses, KRANHAFEN_BZP, WEIDENGRUND_BZP_1 } from './test-helpers.js';

const kranhafen = constructionTimePerTrade(demoProcesses(KRANHAFEN_BZP), ['Rohbau', 'Fassade', 'Maler']);
const shellConstruction = kranhafen.bauzeiten.find((b) => b.gewerk === 'Rohbau') ?? null;

describe('Baustelleneinrichtung', () => {
  it('Kranhafen Rohbau: all positions from given values, in title 00 of the Gewerk', () => {
    const r = proposeSiteSetup({
      gewerk: 'Rohbau',
      bauzeit: shellConstruction,
      beFlaeche: 450,
      container: 3,
      bauzaunLaenge: 180,
      baustrom: true,
      bauwasser: true,
    });
    expect(r.titles).toEqual([{ key: '00', name: 'Übergeordnete Positionen' }]);
    expect(r.proposals).toHaveLength(SITE_SETUP_POSITIONS.length);
    expect(r.proposals.every((p) => p.titleKey === '00' && !p.mengeFehlt)).toBe(true);
    const after = Object.fromEntries(r.proposals.map((p) => [p.key.split(':').pop(), p]));
    expect(after.einrichten).toMatchObject({ unit: 'psch', quantity: 1 });
    expect(after.raeumen).toMatchObject({ unit: 'psch', quantity: 1 });
    expect(after.vorhalten?.unit).toBe('Mon');
    expect(after.vorhalten?.quantity).toBe(shellConstruction?.monate);
    expect(after.vorhalten?.formula).toContain('07.06.2027–12.11.2027');
    expect(after.flaeche).toMatchObject({ unit: 'm²', quantity: 450 });
    expect(after.bauzaun).toMatchObject({ unit: 'm', quantity: 180 });
    expect(after.container?.unit).toBe('StMo');
    expect(after.container?.quantity).toBeCloseTo(3 * (shellConstruction?.monate ?? 0), 2);
    expect(after.container?.formula).toContain('3 Container (Planer)');
    expect(r.fehlend).toEqual([]);
    expect(r.proposals.map((p) => p.positionNumber)).toEqual(
      SITE_SETUP_POSITIONS.map((_, i) => String((i + 1) * 10).padStart(4, '0')),
    );
  });

  it('a missing value gives „Menge fehlt“ and a line in fehlend — never a number', () => {
    const r = proposeSiteSetup({ gewerk: 'Maler' });
    const without = r.proposals.filter((p) => p.mengeFehlt);
    expect(without.map((p) => p.key.split(':').pop()).sort()).toEqual(
      ['bauwasser', 'bauzaun', 'baustrom', 'container', 'flaeche', 'vorhalten'].sort(),
    );
    expect(without.every((p) => p.quantity === 0 && p.skipped.length === 1)).toBe(true);
    expect(r.fehlend.map((f) => f.feld).sort()).toEqual(
      ['bauwasser', 'bauzaunLaenge', 'baustrom', 'bauzeit', 'beFlaeche', 'container'].sort(),
    );
    expect(r.warnings.filter((w) => w.kind === 'uebergeordnet-angabe-fehlt')).toHaveLength(6);
  });

  it('„nein“ to Baustrom is an answer: no position, and not reported as missing', () => {
    const r = proposeSiteSetup({
      gewerk: 'Rohbau',
      bauzeit: shellConstruction,
      baustrom: false,
      bauwasser: null,
      positionen: ['baustrom', 'bauwasser'],
    });
    expect(r.proposals.map((p) => p.key)).toEqual(['uebergeordnet:rohbau:be:bauwasser']);
    expect(r.proposals[0]?.mengeFehlt).toBe(true);
    expect(r.warnings.some((w) => w.kind === 'uebergeordnet-nicht-vorgesehen')).toBe(true);
    expect(r.fehlend.map((f) => f.feld)).toEqual(['bauwasser']);
  });

  it('Container with a count but no Bauzeit has no quantity — the count alone is not StMo', () => {
    const r = proposeSiteSetup({
      gewerk: 'Bodenbeläge',
      container: 2,
      positionen: ['container'],
    });
    expect(r.proposals[0]).toMatchObject({ mengeFehlt: true, quantity: 0 });
    expect(r.fehlend[0]?.grund).toContain('Bauzeit für „Bodenbeläge“ fehlt');
  });

  it('the planner’s Vorhaltung beats the Bauzeit; another unit is not converted', () => {
    const same = proposeSiteSetup({
      gewerk: 'Rohbau',
      bauzeit: shellConstruction,
      vorhaltung: { wert: 6, einheit: 'Mon' },
      positionen: ['vorhalten'],
    });
    expect(same.proposals[0]).toMatchObject({ quantity: 6, unit: 'Mon' });
    const different = proposeSiteSetup({
      gewerk: 'Rohbau',
      bauzeit: shellConstruction,
      vorhaltung: { wert: 26, einheit: 'Wo' },
      positionen: ['vorhalten'],
    });
    expect(different.proposals[0]?.mengeFehlt).toBe(true);
    expect(different.fehlend[0]?.grund).toContain('nicht umgerechnet');
  });

  it('billing in weeks uses Kalendertage ÷ 7', () => {
    const r = proposeSiteSetup({
      gewerk: 'Rohbau',
      bauzeit: shellConstruction,
      container: 2,
      vorhalteEinheit: 'Wo',
      positionen: ['vorhalten', 'container'],
    });
    expect(r.proposals[0]).toMatchObject({ unit: 'Wo', quantity: 22.71 });
    expect(r.proposals[1]).toMatchObject({ unit: 'StWo', quantity: 45.42 });
  });

  it('texts are neutral placeholders marked „Text vom Büro“; prices only when given', () => {
    const r = proposeSiteSetup({
      gewerk: 'Rohbau',
      bauzeit: shellConstruction,
      preise: { einrichten: 12500 },
    });
    for (const p of r.proposals) {
      expect(p.longText).toBe(`[${TEXT_FROM_OFFICE}]`);
      expect(p.shortText.length).toBeLessThan(40);
    }
    expect(r.proposals.find((p) => p.key.endsWith(':einrichten'))?.unitPrice).toBe(12500);
    expect(r.proposals.filter((p) => p.unitPrice === null)).toHaveLength(SITE_SETUP_POSITIONS.length - 1);
  });

  it('the title is configurable', () => {
    const title = { key: '01', name: 'Allgemeine Positionen' };
    const r = proposeSiteSetup({ gewerk: 'Rohbau' }, { titel: title });
    expect(r.titles).toEqual([title]);
    expect(r.proposals.every((p) => p.titleKey === '01' && p.titleName === title.name)).toBe(true);
    expect(STANDARD_TITLE.key).toBe('00');
  });

  it('Weidengrund: one BE title per Lot/Gewerk, keys unique across all LVs', () => {
    const processes = demoProcesses(WEIDENGRUND_BZP_1);
    const trades = processes.map((v) => v.gewerk);
    const bz = constructionTimePerTrade(processes, trades);
    expect(bz.bauzeiten).toHaveLength(15);
    const all = bz.bauzeiten.map((b) =>
      proposeSiteSetup({ gewerk: b.gewerk, bauzeit: b, positionen: ['vorhalten'] }),
    );
    const keys = all.flatMap((r) => r.proposals.map((p) => p.key));
    expect(new Set(keys).size).toBe(15);
    const hls = all.find((r) => r.gewerk === 'Heizung, Lüftung, Sanitär');
    expect(hls?.proposals[0]?.key).toBe('uebergeordnet:heizung-lueftung-sanitaer:be:vorhalten');
    expect(hls?.proposals[0]?.quantity).toBeGreaterThan(9);
  });
});
