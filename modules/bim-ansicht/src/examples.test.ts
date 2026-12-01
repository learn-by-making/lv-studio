import { readFileSync } from 'node:fs';
import { parseSpf, readFootprints } from '@lv-studio/bim';
import { describe, expect, it } from 'vitest';
import { axoView } from './axo.js';
import { planView } from './floor-plan.js';
import { signedArea2 } from './math.js';
import { buildScene, sceneStatistics } from './scene.js';
import { highlight, selectInScene } from './selection.js';

const read = (path: string) =>
  readFileSync(new URL(`../../../beispiele/${path}`, import.meta.url), 'utf8');

const KRANHAFEN_01 = read('kulturspeicher-kranhafen/01_Kranhafen_Modell_Stand-2026-10-05.ifc');
const KRANHAFEN_02 = read('kulturspeicher-kranhafen/02_Kranhafen_Modell_Stand-2026-10-19.ifc');
const LINDENHOF = read('lindenhof/04_Lindenhof_Stand-2026-10-01.ifc');
const SONNENHOF = read('Modell_Sonnenhof_Ausschnitt.ifc');

const counts = (text: string) => {
  const stats = sceneStatistics(buildScene(parseSpf(text)));
  return Object.fromEntries(
    stats.rows.map((r) => [r.label, [r.exact, r.notExact, r.noGeometry]]),
  );
};

describe('demo models', () => {
  it('Kranhafen 01: every body is exact; doors and windows carry no geometry', () => {
    expect(counts(KRANHAFEN_01)).toEqual({
      IfcWindow: [0, 0, 74],
      IfcDoor: [0, 0, 57],
      IfcSpace: [44, 0, 1],
      IfcWall: [25, 0, 0],
      IfcSlab: [4, 0, 0],
      IfcBuildingElementProxy: [1, 0, 0],
    });
    const scene = buildScene(parseSpf(KRANHAFEN_01));
    expect(sceneStatistics(scene).sentence).toBe(
      '74 von 206 Objekten exakt dargestellt · 132 ohne Geometrie',
    );
    // The one space without a shape is 1.09 Magazin.
    expect(scene.elements.find((e) => e.kind === 'raum' && e.status !== 'exakt')?.name).toBe(
      '1.09',
    );
  });

  it('Kranhafen 02: the beam that replaced the proxy is exact too', () => {
    expect(counts(KRANHAFEN_02)).toEqual({
      IfcWindow: [0, 0, 75],
      IfcDoor: [0, 0, 58],
      IfcSpace: [46, 0, 0],
      IfcWall: [25, 0, 0],
      IfcSlab: [4, 0, 0],
      IfcBeam: [1, 0, 0],
    });
  });

  it('Lindenhof 04: all 163 products exact, doors and windows included', () => {
    const scene = buildScene(parseSpf(LINDENHOF));
    expect(sceneStatistics(scene).total).toMatchObject({ total: 163, exact: 163 });
    expect(scene.storeys.map((s) => [s.name, s.elevation, s.source])).toEqual([
      ['EG', 0, 'platzierung'],
      ['1.OG', 3.4, 'platzierung'],
      ['2.OG', 6.8, 'platzierung'],
    ]);
    const plan = planView(scene, 'EG');
    const byClass = (c: string) => plan.polygons.filter((p) => p.classLabel === c).length;
    expect([
      byClass('IfcSpace'),
      byClass('IfcWall'),
      byClass('IfcDoor'),
      byClass('IfcWindow'),
    ]).toEqual([13, 4, 15, 14]);
  });

  it('agrees with the room plan of modules/bim, room by room', () => {
    for (const text of [LINDENHOF, KRANHAFEN_01]) {
      const model = parseSpf(text);
      const scene = buildScene(model);
      const { rooms } = readFootprints(model);
      expect(rooms.length).toBeGreaterThan(30);
      for (const room of rooms) {
        const element = scene.elements.find((e) => e.stepId === room.spaceId)!;
        const bottom = element.prisms[0]!.faces[0]!.outer.map((p) => `${p.x},${p.y}`).sort();
        expect(bottom).toEqual(room.outline.map((p) => `${p.x},${p.y}`).sort());
        const storey = scene.storeys.find((s) => s.name === element.storey)!;
        const cut = planView(scene, storey.name, { visible: new Set([element.key]) });
        expect(Math.abs(signedArea2(cut.polygons[0]!.outer)) / 2).toBeCloseTo(room.area, 2);
      }
    }
  });

  it('Sonnenhof: storey height from the attribute, 23-character GlobalIds accepted', () => {
    const scene = buildScene(parseSpf(SONNENHOF));
    expect(counts(SONNENHOF)).toEqual({
      IfcDoor: [0, 0, 5],
      IfcSpace: [1, 0, 4],
      IfcWindow: [0, 0, 2],
    });
    expect(scene.storeys.map((s) => [s.name, s.elevation, s.source])).toEqual([
      ['EG', 0, 'attribut'],
      ['1. OG', 3.5, 'attribut'],
    ]);
    const plan = planView(scene, 'EG');
    expect(plan.polygons.map((p) => p.globalId)).toEqual(['1Kita000000000000000023']);
    expect(plan.notDrawn.length).toBeGreaterThan(0);
  });

  it('highlights a BIM-Prüfung finding and says when its element has no shape', () => {
    const scene = buildScene(parseSpf(KRANHAFEN_01));
    const doors = selectInScene(scene, { classes: ['IFCDOOR'], storeys: ['EG'] });
    expect(doors.keys.length).toBeGreaterThan(0);
    expect(doors.notDrawable).toHaveLength(doors.keys.length);
    const walls = selectInScene(scene, {
      classes: ['IFCWALL'],
      filters: [{ field: 'pset:Pset_WallCommon.FireRating', operator: 'ist', values: ['F90'] }],
    });
    const lit = highlight(scene, [...walls.globalIds, doors.globalIds[0]!]);
    expect(lit.drawn).toEqual(walls.globalIds);
    expect(lit.notDrawable).toEqual([
      expect.objectContaining({ classLabel: 'IfcDoor', reason: 'keine Geometrie am Objekt' }),
    ]);
    const axo = axoView(scene, { highlight: lit.keys });
    expect(axo.faces.some((f) => f.highlighted)).toBe(true);
    expect(axo.faces.filter((f) => f.highlighted).every((f) => f.ifcClass === 'IFCWALL')).toBe(
      true,
    );
  });
});
