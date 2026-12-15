import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Lv,
  rememberStep,
  undo,
  setPositionKind,
} from '@lv-studio/core';
import { readZipStored } from '@lv-studio/datei';
import { importGaeb } from '@lv-studio/gaeb';
import { kindOf } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  type MorphPlan,
  newOzFor,
  planMorph,
  preview,
  applyMorph,
  assignmentAsCsv,
  assignmentAsJson,
  assignmentAsXlsx,
  readAssignment,
} from './index.js';

const AT = join(import.meta.dirname, '..', '..', '..', 'beispiele');
function lv(folder: string, file: string): Lv {
  const imp = importGaeb(readFileSync(join(AT, folder, file), 'utf8'), file);
  return { titles: imp.titles, positions: imp.positions };
}
const floor = () => lv('atelierhaus-glashuette', '03_Fremd-LV_Bodenbelag_Glashuette.X81');
const painter = () => lv('atelierhaus-glashuette', '02_Eigenes-Standard-LV_Maler.X81');
const nordtor = () => lv('feuerwache-nordtor', '01_LV_Trockenbau_Nordtor.X83');

/** Fremd-LV Bodenbelag (titles 01 and 03, gap, duplicate 01.0070) into the office structure. */
const floorPlan: MorphPlan = {
  quellMaske: '01.0010',
  zielMaske: '2.01.0010',
  titel: [
    { von: '01', nach: '1', name: 'Bodenbeläge Ateliers' },
    { von: '03', nach: '2' },
  ],
  nummerierung: { art: 'schritt' },
};

describe('LV-Morph — OZ-Maske und Titel', () => {
  it('converts the two-level foreign LV into lot 2 with new title numbers and step 10', () => {
    const p = planMorph(floor(), floorPlan);
    expect(p.ok).toBe(true);
    // The target's lot is its level-1 Gliederungspunkt (gbn/23); the source had none, so it gets the placeholder name.
    expect(p.ziel!.titles).toEqual([
      { key: '2', name: 'Ausbau – Flächengewerke' },
      // As lvedit does for a renumbered title that is not a hand-inserted one.
      { key: '2.01', name: 'Bodenbeläge Ateliers', origin: '01' },
      { key: '2.02', name: 'Bodenbelagsarbeiten Werkstatt', origin: '03' },
    ]);
    expect(p.zuordnung.map((z) => `${z.ozAlt}→${z.ozNeu}`)).toEqual([
      '01.0010→2.01.0010',
      '01.0020→2.01.0020',
      '01.0030→2.01.0030',
      '01.0060→2.01.0040',
      '01.0070→2.01.0050',
      '01.0070→2.01.0060',
      '03.0010→2.02.0010',
      '03.0020→2.02.0020',
    ]);
  });

  it('reports the duplicate old OZ as not followable, without blocking', () => {
    const p = planMorph(floor(), floorPlan);
    const b = p.befunde.find((x) => x.art === 'alteOzDoppelt')!;
    expect(b.blockiert).toBe(false);
    expect(b.text).toMatch(/Alte OZ 01\.0070 kommt 2-mal vor/);
    expect(p.zuordnung.filter((z) => z.mehrdeutig).map((z) => z.ozNeu)).toEqual([
      '2.01.0050',
      '2.01.0060',
    ]);
    expect(newOzFor(p.zuordnung, '01.0070')).toEqual({
      neu: ['2.01.0050', '2.01.0060'],
      mehrdeutig: true,
    });
    expect(newOzFor(p.zuordnung, '03.0020')).toEqual({ neu: ['2.02.0020'], mehrdeutig: false });
    expect(newOzFor(p.zuordnung, '02.0010')).toEqual({ neu: [], mehrdeutig: false });
  });

  it('a title without a rule blocks, and apply refuses with the reason', () => {
    const plan: MorphPlan = { ...floorPlan, titel: [{ von: '01', nach: '1' }] };
    const p = planMorph(floor(), plan);
    expect(p.ok).toBe(false);
    expect(p.ziel).toBeNull();
    expect(p.befunde.find((b) => b.art === 'ohneRegel')?.text).toBe(
      'Gliederungspunkt 03 Bodenbelagsarbeiten Werkstatt hat keine Regel (2 Position(en)).',
    );
    const r = applyMorph(floor(), plan, '2026-10-22T10:00:00');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.grund).toMatch(/^LV nicht umgebaut — 1 Punkt\(e\) im Plan offen/);
  });

  it('merging titles while keeping numbers reports the collision instead of choosing', () => {
    const p = planMorph(floor(), {
      ...floorPlan,
      titel: [
        { von: '01', nach: '1', name: 'Bodenbeläge' },
        { von: '03', nach: '1' },
      ],
      nummerierung: { art: 'behalten' },
    });
    expect(p.ok).toBe(false);
    const collisions = p.befunde.filter((b) => b.art === 'ozKollision').map((b) => b.text);
    expect(collisions).toContain(
      '01.0010 und 03.0010 bekämen beide 2.01.0010 — anders nummerieren oder die Gliederungspunkte nicht zusammenlegen.',
    );
    // The duplicate 01.0070 collides with itself when numbers are kept.
    expect(collisions.some((t) => t.startsWith('01.0070 und 01.0070'))).toBe(true);
  });

  it('merging with renumbering works: rule order first, then old OZ', () => {
    const p = planMorph(floor(), {
      ...floorPlan,
      titel: [
        { von: '03', nach: '1', name: 'Bodenbeläge' },
        { von: '01', nach: '1' },
      ],
    });
    expect(p.ok).toBe(true);
    expect(p.ziel!.titles.map((t) => [t.key, t.name])).toEqual([
      ['2', 'Ausbau – Flächengewerke'],
      ['2.01', 'Bodenbeläge'],
    ]);
    expect(p.zuordnung.find((z) => z.ozAlt === '03.0010')?.ozNeu).toBe('2.01.0010');
    expect(p.zuordnung.find((z) => z.ozAlt === '01.0010')?.ozNeu).toBe('2.01.0030');
  });

  it('two names for one target title block', () => {
    const p = planMorph(floor(), {
      ...floorPlan,
      titel: [
        { von: '01', nach: '1' },
        { von: '03', nach: '1' },
      ],
    });
    expect(p.befunde.find((b) => b.art === 'titelName')?.text).toBe(
      'Zieltitel 1 bekäme 2 Namen („Bodenbelagsarbeiten Ateliers", „Bodenbelagsarbeiten Werkstatt") — in einer Regel einen Namen festlegen.',
    );
  });

  it('splits a title by short text and names the positions no rule took', () => {
    const p = planMorph(painter(), {
      quellMaske: '1.01.0010',
      zielMaske: '1.01.0010',
      titel: [
        { von: '01', nach: '1' },
        { von: '02', nach: '2', name: 'Wandanstriche', nur: { kurztextEnthaelt: 'anstrich' } },
        { von: '02', nach: '3', name: 'Grundierungen', nur: { ozs: ['1.02.0010'] } },
        { von: '03', nach: '4' },
        { von: '04', nach: '5' },
      ],
      nummerierung: { art: 'schritt' },
    });
    expect(p.ok).toBe(false);
    expect(p.befunde.filter((b) => b.blockiert).map((b) => b.text)).toEqual([
      'Gliederungspunkt 02 Wandflächen: 1 Position(en) von keiner Regel erfasst (1.02.0050).',
    ]);
  });

  it('a position two filtered rules claim blocks', () => {
    const p = planMorph(painter(), {
      quellMaske: '1.01.0010',
      zielMaske: '1.01.0010',
      titel: [
        { von: '01', nach: '1' },
        { von: '02', nach: '2', name: 'A', nur: { kurztextEnthaelt: 'wand' } },
        { von: '02', nach: '3', name: 'B', nur: { kurztextEnthaelt: 'anstrich' } },
        { von: '03', nach: '4' },
        { von: '04', nach: '5' },
      ],
      nummerierung: { art: 'schritt' },
    });
    const b = p.befunde.filter((x) => x.art === 'mehrereRegeln');
    expect(b.length).toBeGreaterThan(0);
    expect(b[0]!.text).toMatch(
      /1\.02\.0020 Dispersionsanstrich Wand: 2 Regeln treffen zu \(nach 2, 3\)/,
    );
  });

  it('refuses a two-level target mask and a title number that does not fit', () => {
    const p = planMorph(floor(), { ...floorPlan, zielMaske: '01.0010' });
    expect(p.befunde[0]!.text).toMatch(/hat 2 Stufen; das LV-Modell kennt genau drei/);
    const q = planMorph(floor(), {
      ...floorPlan,
      titel: [
        { von: '01', nach: '100' },
        { von: '03', nach: '2' },
      ],
    });
    expect(q.befunde.find((b) => b.art === 'titelNummer')?.text).toMatch(
      /„100" passt nicht in die Zielmaske \(2 Stellen\)/,
    );
  });

  it('notes rules that point at no title', () => {
    const p = planMorph(floor(), {
      ...floorPlan,
      titel: [...floorPlan.titel, { von: '02', nach: '9' }],
    });
    expect(p.ok).toBe(true);
    expect(p.befunde.find((b) => b.art === 'regelOhneTitel')?.blockiert).toBe(false);
  });
});

describe('LV-Morph — Nummerierung, Positionsart', () => {
  it('renumbers with step 5 and moves the Stundenlohn title to the front (Nordtor)', () => {
    const p = planMorph(nordtor(), {
      quellMaske: '01.0010',
      zielMaske: '1.01.0010',
      titel: [
        { von: '04', nach: '1' },
        { von: '01', nach: '2' },
        { von: '02', nach: '3' },
        { von: '03', nach: '4' },
      ],
      nummerierung: { art: 'schritt', schritt: 5 },
    });
    expect(p.ok).toBe(true);
    expect(p.ziel!.titles.map((t) => `${t.key} ${t.name}`)).toEqual([
      '1 Trockenbauarbeiten',
      '1.01 Stundenlohnarbeiten',
      '1.02 Metallständerwände',
      '1.03 Unterdecken',
      '1.04 Bekleidungen',
    ]);
    expect(p.zuordnung.find((z) => z.ozAlt === '01.0010')?.ozNeu).toBe('1.02.0005');
    expect(p.zuordnung.find((z) => z.ozAlt === '01.0020')?.ozNeu).toBe('1.02.0010');
    expect(
      p.ziel!.positions.filter((x) => x.title === '1.01').every((x) => x.oz.startsWith('1.01.')),
    ).toBe(true);
  });

  it('keeps the Positionsart and every text, quantity and key', () => {
    const start = nordtor();
    const addOn = start.positions.find((x) => x.source.shortText === 'Zulage Feuchtraumplatte')!;
    const withKind = setPositionKind(start, [addOn.key], 'zulage');
    if (!withKind.ok) throw new Error(withKind.grund);
    const p = planMorph(withKind.lv, {
      quellMaske: '01.0010',
      zielMaske: '1.01.0010',
      titel: ['01', '02', '03', '04'].map((t) => ({ von: t, nach: String(5 - Number(t)) })),
      nummerierung: { art: 'schritt' },
    });
    expect(p.ok).toBe(true);
    const afterwards = p.ziel!.positions.find((x) => x.key === addOn.key)!;
    expect(kindOf(afterwards)).toBe('zulage');
    expect(p.zuordnung.find((z) => z.key === addOn.key)?.positionsart).toBe('Zulage');
    for (const before of withKind.lv.positions) {
      const later = p.ziel!.positions.find((x) => x.key === before.key)!;
      expect(later.source).toEqual(before.source);
      expect(later.unit).toBe(before.unit);
    }
  });

  it('keeping numbers keeps the gap 01.0040/0050 that renumbering closes', () => {
    const p = planMorph(floor(), { ...floorPlan, nummerierung: { art: 'behalten' } });
    expect(p.befunde.filter((b) => b.blockiert).map((b) => b.text)).toEqual([
      '01.0070 und 01.0070 bekämen beide 2.01.0070 — anders nummerieren oder die Gliederungspunkte nicht zusammenlegen.',
    ]);
  });
});

describe('LV-Morph — Vorschau, Anwenden, Rückgängig, Zuordnungstabelle', () => {
  it('previews through lv-vergleich: only OZ changes, no text changes', () => {
    const v = preview(floor(), floorPlan, 'Fremd-LV Bodenbelag');
    expect(v.vergleich).not.toBeNull();
    expect(v.vergleich!.counts.textChanged).toBe(0);
    expect(v.vergleich!.counts.nurLinks + v.vergleich!.counts.nurRechts).toBe(0);
    expect(v.vergleich!.pairs.every((p) => p.differences.every((u) => u === 'oz'))).toBe(true);
    expect(v.ozGeaendert).toBe(8);
    // Since gbn/23 the target's keys are whole paths (2.01): a title whose name changed has no partner by name or key.
    expect(v.titel.map((t) => `${t.kind} ${t.left?.key ?? '-'}>${t.right?.key ?? '-'}`)).toEqual([
      'nurLinks 01>-',
      'umnummeriert 03>2.02',
      'nurRechts ->2',
      'nurRechts ->2.01',
    ]);
  });

  it('applies as one LV action with a log sentence and one undo step', () => {
    const start = floor();
    const r = applyMorph(start, floorPlan, '2026-10-22T10:00:00');
    if (!r.ok) throw new Error(r.grund);
    expect(r.text).toBe(
      'LV umgebaut (Maske 01.0010 → 2.01.0010, neu nummeriert, Schritt 10): 8 OZ geändert; Titel 01→01, 03→02',
    );
    expect(r.lv.positions.map((p) => p.key).sort()).toEqual(
      start.positions.map((p) => p.key).sort(),
    );
    const history = rememberStep({ undo: [], redo: [] }, r.schritt);
    const back = undo(r.lv, history);
    expect(back?.label).toBe('LV umbauen');
    expect(back!.lv.positions.map((p) => p.oz)).toEqual(start.positions.map((p) => p.oz));
    expect(back!.lv.titles).toEqual(start.titles);
  });

  it('exports the OZ map as CSV, XLSX and JSON with its marker, and reads JSON back', () => {
    const p = planMorph(floor(), floorPlan);
    const csv = assignmentAsCsv(p.zuordnung);
    const lines = csv.replace('﻿', '').split('\r\n');
    expect(lines[0]).toBe('# lvstudio-oz-zuordnung/1');
    expect(lines[1]).toBe('OZ alt;OZ neu;Titel alt;Titel neu;Kurztext;Positionsart;Hinweis');
    expect(lines).toContain(
      '01.0070;2.01.0050;01 Bodenbelagsarbeiten Ateliers;01 Bodenbeläge Ateliers;Treppenstufe Kautschuk;Normal;alte OZ mehrdeutig',
    );
    const xlsx = readZipStored(assignmentAsXlsx(p.zuordnung));
    expect(new TextDecoder().decode(xlsx['xl/sharedStrings.xml']!)).toContain('2.02.0020');
    const readResult = readAssignment(assignmentAsJson(p.zuordnung));
    if (!readResult.ok) throw new Error(readResult.fehler);
    expect(readResult.zuordnung).toEqual(p.zuordnung);
    expect(readAssignment('{"format":"lvstudio-oz-zuordnung/2","zuordnung":[]}')).toMatchObject({
      ok: false,
      fehler: expect.stringMatching(/Neueres Format/),
    });
  });
});
