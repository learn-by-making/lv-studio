import { describe, expect, it } from 'vitest';
import { makePrism } from './geometry.js';
import { dot, IDENTITY, sub, type Vec3 } from './math.js';
import { sceneFromIfc, sceneStatistics } from './scene.js';
import { Step } from './testing.js';

const sorted = (points: { x: number; y: number }[]) =>
  [...points].map((p) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).sort();

function only(text: string) {
  const scene = sceneFromIfc(text);
  const element = scene.elements.find((e) => e.ifcClass !== 'IFCBUILDINGSTOREY');
  if (!element) throw new Error('kein Element');
  return { scene, element };
}

/** A wall 4 × 0.2 × 3 m, rectangle centred on (2, 0.1), placed by `placement`. */
function wall(step: Step, placement: number, options: { direction?: number } = {}) {
  const position = step.placement2(step.point(2, 0.1));
  const solid = step.extruded(step.rectangle(4, 0.2, position), 3, options);
  return step.product('IFCWALL', 'Wand', placement, step.shape([solid]));
}

describe('placements', () => {
  it('reads a plain extrusion into a prism with bottom, top and four sides', () => {
    const step = new Step();
    wall(step, step.at(1, 2, 0));
    const { element } = only(step.text());
    expect(element.status).toBe('exakt');
    const prism = element.prisms[0]!;
    expect(prism.faces.map((f) => f.side)).toEqual([
      'unten',
      'oben',
      'seite',
      'seite',
      'seite',
      'seite',
    ]);
    const bottom = prism.faces[0]!.outer;
    expect(sorted(bottom)).toEqual(
      sorted([
        { x: 1, y: 2 },
        { x: 5, y: 2 },
        { x: 5, y: 2.2 },
        { x: 1, y: 2.2 },
      ]),
    );
    expect(bottom.every((p) => p.z === 0)).toBe(true);
    expect(prism.faces[1]!.outer.every((p) => p.z === 3)).toBe(true);
    expect([prism.zMin, prism.zMax]).toEqual([0, 3]);
  });

  it('turns a placement rotated by 90° about z exactly', () => {
    const step = new Step();
    const rotated = step.local(
      step.placement(step.point(10, 0, 0), step.dir(0, 0, 1), step.dir(0, 1, 0)),
    );
    wall(step, rotated);
    const { element } = only(step.text());
    // Local x runs along world y: the 4 m wall now runs from (10,0) to (10,4), 0.2 m towards −x.
    expect(sorted(element.prisms[0]!.faces[0]!.outer)).toEqual(
      sorted([
        { x: 10, y: 0 },
        { x: 10, y: 4 },
        { x: 9.8, y: 4 },
        { x: 9.8, y: 0 },
      ]),
    );
  });

  it('folds the chain storey → element, including the storey height', () => {
    const step = new Step();
    const storey = step.at(0, 0, 3.5);
    const turned = step.local(
      step.placement(step.point(5, 5, 0), step.dir(0, 0, 1), step.dir(-1, 0, 0)),
      storey,
    );
    wall(step, turned);
    const { element } = only(step.text());
    const bottom = element.prisms[0]!.faces[0]!.outer;
    expect(sorted(bottom)).toEqual(
      sorted([
        { x: 5, y: 5 },
        { x: 1, y: 5 },
        { x: 1, y: 4.8 },
        { x: 5, y: 4.8 },
      ]),
    );
    expect(element.prisms[0]!.zMin).toBe(3.5);
    expect(element.prisms[0]!.zMax).toBe(6.5);
  });

  it('keeps a tilted placement exact instead of refusing it (a lying wall)', () => {
    const step = new Step();
    // z axis along world x: the extrusion runs horizontally.
    const tilted = step.local(
      step.placement(step.point(0, 0, 0), step.dir(1, 0, 0), step.dir(0, 1, 0)),
    );
    wall(step, tilted);
    const { element } = only(step.text());
    expect(element.status).toBe('exakt');
    const xs = element.prisms[0]!.faces.flatMap((f) => f.outer.map((p) => p.x));
    expect(Math.min(...xs)).toBe(0);
    expect(Math.max(...xs)).toBe(3);
  });

  it('reads a non-vertical extrusion direction as an oblique prism', () => {
    const step = new Step();
    const s = Math.SQRT1_2;
    wall(step, step.at(0, 0, 0), { direction: step.dir(s, 0, s) });
    const { element } = only(step.text());
    const top = element.prisms[0]!.faces[1]!.outer;
    // Depth 3 along (1,0,1)/√2: the top is shifted by 3/√2 in x and in z.
    const shift = 3 * s;
    expect(top.every((p) => Math.abs(p.z - shift) < 1e-6)).toBe(true);
    expect(Math.min(...top.map((p) => p.x))).toBeCloseTo(shift, 6);
  });

  it('refuses an extrusion direction lying in the profile plane', () => {
    const step = new Step();
    wall(step, step.at(0, 0, 0), { direction: step.dir(1, 0, 0) });
    const { element } = only(step.text());
    expect(element.status).toBe('nicht-exakt');
    expect(element.reason).toContain('Profilebene');
  });

  it('refuses a grid placement rather than evaluating grid axes', () => {
    const step = new Step();
    const grid = step.add('IFCGRIDPLACEMENT($,$)');
    const solid = step.extruded(step.rectangle(1, 1), 1);
    step.product('IFCCOLUMN', 'Stütze', grid, step.shape([solid]));
    const { element } = only(step.text());
    expect(element.status).toBe('nicht-exakt');
    expect(element.reason).toContain('IfcGridPlacement');
  });

  it('scales a millimetre model into metres', () => {
    const step = new Step({ unit: 'MILLI' });
    const solid = step.extruded(step.rectangle(1000, 500), 2500);
    step.product('IFCCOLUMN', 'Stütze', step.at(2000, 0, 0), step.shape([solid]));
    const { element } = only(step.text());
    expect(sorted(element.prisms[0]!.faces[0]!.outer)).toEqual(
      sorted([
        { x: 1.5, y: -0.25 },
        { x: 2.5, y: -0.25 },
        { x: 2.5, y: 0.25 },
        { x: 1.5, y: 0.25 },
      ]),
    );
    expect(element.prisms[0]!.zMax).toBe(2.5);
  });
});

describe('profiles', () => {
  it('reads an IfcIndexedPolyCurve with line segments', () => {
    const step = new Step();
    const list = step.add('IFCCARTESIANPOINTLIST2D(((0.,0.),(3.,0.),(3.,2.),(0.,2.)))');
    const curve = step.add(`IFCINDEXEDPOLYCURVE(#${list},(IFCLINEINDEX((1,2,3,4,1))),$)`);
    const solid = step.extruded(step.arbitrary(curve), 2.5);
    step.product('IFCSPACE', 'Raum', step.at(0, 0, 0), step.shape([solid]));
    const { element } = only(step.text());
    expect(element.status).toBe('exakt');
    expect(element.kind).toBe('raum');
    expect(element.prisms[0]!.outer).toHaveLength(4);
  });

  it('refuses an IfcIndexedPolyCurve with an arc segment', () => {
    const step = new Step();
    const list = step.add('IFCCARTESIANPOINTLIST2D(((0.,0.),(3.,0.),(3.,2.),(0.,2.)))');
    const curve = step.add(
      `IFCINDEXEDPOLYCURVE(#${list},(IFCLINEINDEX((1,2)),IFCARCINDEX((2,3,4)),IFCLINEINDEX((4,1))),$)`,
    );
    const solid = step.extruded(step.arbitrary(curve), 2.5);
    step.product('IFCSPACE', 'Raum', step.at(0, 0, 0), step.shape([solid]));
    const { element } = only(step.text());
    expect(element.status).toBe('nicht-exakt');
    expect(element.reason).toContain('Bogensegment');
  });

  it('refuses a circle profile', () => {
    const step = new Step();
    const circle = step.add('IFCCIRCLEPROFILEDEF(.AREA.,$,$,0.2)');
    step.product(
      'IFCCOLUMN',
      'Rundstütze',
      step.at(0, 0, 0),
      step.shape([step.extruded(circle, 3)]),
    );
    const { element } = only(step.text());
    expect(element.reason).toBe('Profilart IfcCircleProfileDef wird nicht exakt gelesen');
  });

  it('keeps the voids of an IfcArbitraryProfileDefWithVoids', () => {
    const step = new Step();
    const outer = step.polyline([
      [0, 0],
      [6, 0],
      [6, 4],
      [0, 4],
      [0, 0],
    ]);
    const hole = step.polyline([
      [2, 1],
      [3, 1],
      [3, 2],
      [2, 2],
      [2, 1],
    ]);
    const solid = step.extruded(step.arbitrary(outer, [hole]), 0.3);
    step.product('IFCSLAB', 'Decke', step.at(0, 0, 0), step.shape([solid]));
    const { element } = only(step.text());
    const prism = element.prisms[0]!;
    expect(prism.holes).toHaveLength(1);
    expect(prism.faces[1]!.holes).toHaveLength(1);
    // 4 outer sides + 4 sides of the hole.
    expect(prism.faces.filter((f) => f.side === 'seite')).toHaveLength(8);
  });

  it('refuses a void it cannot read instead of dropping it like the plan does', () => {
    const step = new Step();
    const outer = step.polyline([
      [0, 0],
      [6, 0],
      [6, 4],
      [0, 4],
      [0, 0],
    ]);
    const list = step.add('IFCCARTESIANPOINTLIST2D(((2.,1.),(3.,1.),(3.,2.)))');
    const arc = step.add(`IFCINDEXEDPOLYCURVE(#${list},(IFCARCINDEX((1,2,3))),$)`);
    const solid = step.extruded(step.arbitrary(outer, [arc]), 0.3);
    step.product('IFCSLAB', 'Decke', step.at(0, 0, 0), step.shape([solid]));
    const { element } = only(step.text());
    expect(element.status).toBe('nicht-exakt');
    expect(element.reason).toMatch(/^Aussparung: /);
  });
});

describe('what is refused', () => {
  it('refuses a B-rep with its class and reason', () => {
    const step = new Step();
    step.product(
      'IFCFURNISHINGELEMENT',
      'Tresen',
      step.at(0, 0, 0),
      step.shape([step.brep(1)], 'Body', 'Brep'),
    );
    const { element, scene } = only(step.text());
    expect(element.status).toBe('nicht-exakt');
    expect(element.classLabel).toBe('IfcFurnishingElement');
    expect(element.reason).toBe('B-Rep (IfcFacetedBrep) wird nicht exakt dargestellt');
    expect(element.prisms).toEqual([]);
    expect(element.box).toBeNull();
    expect(sceneStatistics(scene).total.notExact).toBe(1);
  });

  it('shows a refused element only as the file’s own bounding box, labelled', () => {
    const step = new Step();
    const box = step.add(`IFCBOUNDINGBOX(#${step.point(0, 0, 0)},2.,1.,0.9)`);
    const shape = step.shapeOf([
      { identifier: 'Box', items: [box] },
      { identifier: 'Body', items: [step.brep(1)] },
    ]);
    step.product('IFCFURNISHINGELEMENT', 'Tresen', step.at(4, 0, 0), shape);
    const { element, scene } = only(step.text());
    expect(element.status).toBe('nicht-exakt');
    expect(element.box?.source).toBe('huellquader');
    expect(element.box?.id).toBe(`${element.key}/huelle`);
    expect(element.box?.zMax).toBe(0.9);
    expect(Math.min(...element.box!.faces[0]!.outer.map((p) => p.x))).toBe(4);
    expect(sceneStatistics(scene).total.withBoundingBox).toBe(1);
  });

  it('refuses CSG, and one bad item refuses the whole element', () => {
    const step = new Step();
    const good = step.extruded(step.rectangle(1, 1), 1);
    const clip = step.add(`IFCBOOLEANCLIPPINGRESULT(.DIFFERENCE.,#${good},#${good})`);
    step.product('IFCWALL', 'Wand', step.at(0, 0, 0), step.shape([good, clip]));
    const { element } = only(step.text());
    expect(element.status).toBe('nicht-exakt');
    expect(element.reason).toContain('CSG');
    expect(element.prisms).toEqual([]);
  });

  it('refuses a body with openings, since the cut is not computed', () => {
    const step = new Step();
    const w = wall(step, step.at(0, 0, 0));
    const opening = step.product('IFCOPENINGELEMENT', 'Öffnung', step.at(1, 0, 0), null, {
      contained: false,
    });
    step.add(`IFCRELVOIDSELEMENT('${step.gid()}',$,$,$,#${w},#${opening})`);
    const scene = sceneFromIfc(step.text());
    expect(scene.elements.map((e) => e.ifcClass)).toEqual(['IFCWALL']);
    expect(scene.elements[0]!.status).toBe('nicht-exakt');
    expect(scene.elements[0]!.reason).toMatch(/^1 Öffnung\(en\) \(IfcRelVoidsElement\)/);
  });

  it('separates „ohne Geometrie" from „nicht exakt", and names parts that carry it', () => {
    const step = new Step();
    const stair = step.product('IFCSTAIR', 'Treppe', step.at(0, 0, 0), null);
    const flight = step.product('IFCSTAIRFLIGHT', 'Lauf', step.at(0, 0, 0), null, {
      contained: false,
    });
    step.add(`IFCRELAGGREGATES('${step.gid()}',$,$,$,#${stair},(#${flight}))`);
    step.product('IFCDOOR', 'Tür', null, null);
    const scene = sceneFromIfc(step.text());
    const byClass = (c: string) => scene.elements.find((e) => e.ifcClass === c)!;
    expect(byClass('IFCSTAIR').status).toBe('ohne-geometrie');
    expect(byClass('IFCSTAIR').reason).toContain('1 Teil(en)');
    expect(byClass('IFCDOOR').reason).toBe('keine Geometrie am Objekt');
  });

  it('refuses geometry without a placement', () => {
    const step = new Step();
    step.product('IFCSLAB', 'Platte', null, step.shape([step.extruded(step.rectangle(1, 1), 0.2)]));
    const { element } = only(step.text());
    expect(element.reason).toBe('Geometrie ohne Platzierung');
  });

  it('reads only the Body representation; an axis line alone is no shape', () => {
    const step = new Step();
    const axis = step.polyline([
      [0, 0],
      [4, 0],
    ]);
    step.product(
      'IFCWALL',
      'Achse',
      step.at(0, 0, 0),
      step.shapeOf([{ identifier: 'Axis', items: [axis] }]),
    );
    const { element } = only(step.text());
    expect(element.status).toBe('ohne-geometrie');
    expect(element.reason).toBe('keine Körperdarstellung (Body)');
  });
});

describe('mapped items', () => {
  function mapped(step: Step, operator: string) {
    const solid = step.extruded(step.rectangle(1, 2), 1);
    const rep = step.add(`IFCSHAPEREPRESENTATION($,'Body','SweptSolid',(#${solid}))`);
    const map = step.add(`IFCREPRESENTATIONMAP(#${step.placement(step.point(0, 0, 0))},#${rep})`);
    const target = step.add(operator);
    const item = step.add(`IFCMAPPEDITEM(#${map},#${target})`);
    step.product(
      'IFCFURNISHINGELEMENT',
      'Möbel',
      step.at(0, 0, 0),
      step.shape([item], 'Body', 'MappedRepresentation'),
    );
    return only(step.text()).element;
  }

  it('applies a Cartesian transformation operator with rotation and translation', () => {
    const step = new Step();
    const op = `IFCCARTESIANTRANSFORMATIONOPERATOR3D(#${step.dir(0, 1, 0)},$,#${step.point(10, 0, 0)},$,$)`;
    const element = mapped(step, op);
    expect(element.status).toBe('exakt');
    // 1 × 2 rectangle turned by 90°: 2 wide in x, 1 deep in y, around (10, 0).
    expect(sorted(element.prisms[0]!.faces[0]!.outer)).toEqual(
      sorted([
        { x: 9, y: -0.5 },
        { x: 11, y: -0.5 },
        { x: 11, y: 0.5 },
        { x: 9, y: 0.5 },
      ]),
    );
  });

  it('applies a scale, uniform and non-uniform', () => {
    const first = new Step();
    const uniform = mapped(
      first,
      `IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#${first.point(0, 0, 0)},2.,$)`,
    );
    const ys = uniform.prisms[0]!.faces[0]!.outer.map((p) => p.y);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(4, 9);
    expect(uniform.prisms[0]!.zMax).toBe(2);

    const step = new Step();
    const element = mapped(
      step,
      `IFCCARTESIANTRANSFORMATIONOPERATOR3DNONUNIFORM($,$,#${step.point(0, 0, 0)},2.,$,1.,3.)`,
    );
    expect(element.status).toBe('exakt');
    const xs = element.prisms[0]!.faces[0]!.outer.map((p) => p.x);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(2, 9);
    expect(element.prisms[0]!.zMax).toBe(3);
  });

  it('refuses a mapped B-rep and says where it was', () => {
    const step = new Step();
    const rep = step.add(`IFCSHAPEREPRESENTATION($,'Body','Brep',(#${step.brep(1)}))`);
    const map = step.add(`IFCREPRESENTATIONMAP(#${step.placement(step.point(0, 0, 0))},#${rep})`);
    const target = step.add(
      `IFCCARTESIANTRANSFORMATIONOPERATOR3D($,$,#${step.point(0, 0, 0)},$,$)`,
    );
    const item = step.add(`IFCMAPPEDITEM(#${map},#${target})`);
    step.product('IFCFURNISHINGELEMENT', 'Möbel', step.at(0, 0, 0), step.shape([item]));
    const { element } = only(step.text());
    expect(element.reason).toBe(
      'im IfcMappedItem: B-Rep (IfcFacetedBrep) wird nicht exakt dargestellt',
    );
  });
});

describe('prism faces', () => {
  const centre = (points: Vec3[]) => ({
    x: points.reduce((s, p) => s + p.x, 0) / points.length,
    y: points.reduce((s, p) => s + p.y, 0) / points.length,
    z: points.reduce((s, p) => s + p.z, 0) / points.length,
  });

  it('points every normal outwards, also for a downward extrusion and a mirror', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 0 },
    ]; // clockwise on purpose
    const mirror = { a: [-1, 0, 0, 0, 1, 0, 0, 0, 1] as const, t: { x: 0, y: 0, z: 0 } };
    for (const [frame, extrusion] of [
      [IDENTITY, { x: 0, y: 0, z: 2 }],
      [IDENTITY, { x: 0, y: 0, z: -2 }],
      [mirror, { x: 0, y: 0, z: 2 }],
    ] as const) {
      const read = makePrism('k/0', 'koerper', frame, square, [], extrusion);
      if (!read.ok) throw new Error(read.reason);
      const middle = centre(read.value.faces.flatMap((f) => f.outer));
      for (const face of read.value.faces) {
        expect(dot(face.normal, sub(centre(face.outer), middle))).toBeGreaterThan(0);
      }
    }
  });
});

describe('keys and statistics', () => {
  it('keys by GlobalId, and apart when a GlobalId is reused', () => {
    const step = new Step();
    const solid = step.extruded(step.rectangle(1, 1), 1);
    step.product('IFCCOLUMN', 'A', step.at(0, 0, 0), step.shape([solid]), {
      gid: 'DUPLICATEGLOBALID00001',
    });
    step.product('IFCCOLUMN', 'B', step.at(2, 0, 0), step.shape([solid]), {
      gid: 'DUPLICATEGLOBALID00001',
    });
    const scene = sceneFromIfc(step.text());
    const keys = scene.elements.map((e) => e.key);
    expect(keys.every((k) => k.startsWith('DUPLICATEGLOBALID00001@#'))).toBe(true);
    expect(new Set(keys).size).toBe(2);
    expect(scene.byGlobalId.get('DUPLICATEGLOBALID00001')).toEqual(keys);
    expect(scene.elements[0]!.prisms[0]!.faces[0]!.id).toBe(`${keys[0]}/0/u`);
  });

  it('counts per class and says it in one sentence', () => {
    const step = new Step();
    wall(step, step.at(0, 0, 0));
    wall(step, step.at(0, 5, 0));
    step.product('IFCWALL', 'Brep-Wand', step.at(0, 0, 0), step.shape([step.brep(1)]));
    step.product('IFCDOOR', 'Tür', null, null);
    const stats = sceneStatistics(sceneFromIfc(step.text()));
    expect(
      stats.rows.map((r) => [r.label, r.total, r.exact, r.notExact, r.noGeometry]),
    ).toEqual([
      ['IfcWall', 3, 2, 1, 0],
      ['IfcDoor', 1, 0, 0, 1],
    ]);
    expect(stats.sentence).toBe(
      '2 von 4 Objekten exakt dargestellt · 1 nicht exakt darstellbar · 1 ohne Geometrie',
    );
  });
});
