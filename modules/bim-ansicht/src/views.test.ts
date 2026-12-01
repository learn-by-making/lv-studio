import { describe, expect, it } from 'vitest';
import { axoView, hitTestAxo, ISOMETRIC, projector } from './axo.js';
import { makePrism } from './geometry.js';
import { hitTestPlan, planView, sectionOfPrism } from './floor-plan.js';
import { dot, IDENTITY, signedArea2, sub, type Vec3 } from './math.js';
import { sceneFromIfc } from './scene.js';
import { keyOfId } from './selection.js';
import { Step } from './testing.js';

const area = (ring: { x: number; y: number }[]) => Math.abs(signedArea2(ring)) / 2;

/** A storey at 3 m with a room (6 × 4 × 2.8) and a column (0.4 × 0.4 × 2.8) inside it. */
function storeyModel() {
  const step = new Step({ storeyZ: 3 });
  const storey = step.at(0, 0, 3);
  const roomCurve = step.polyline([
    [0, 0],
    [6, 0],
    [6, 4],
    [0, 4],
    [0, 0],
  ]);
  const room = step.product(
    'IFCSPACE',
    'Raum',
    step.local(step.placement(step.point(0, 0, 0)), storey),
    step.shape([step.extruded(step.arbitrary(roomCurve), 2.8)]),
  );
  const column = step.product(
    'IFCCOLUMN',
    'Stütze',
    step.local(step.placement(step.point(3, 2, 0)), storey),
    step.shape([step.extruded(step.rectangle(0.4, 0.4), 2.8)]),
  );
  // A beam lying along x at 2.5 m above the floor, profile 0.3 × 0.5, length 6.
  const lying = step.local(
    step.placement(step.point(0, 1, 2.5), step.dir(1, 0, 0), step.dir(0, 1, 0)),
    storey,
  );
  const beam = step.product(
    'IFCBEAM',
    'Träger',
    lying,
    step.shape([step.extruded(step.rectangle(0.3, 0.5), 6)]),
  );
  return { scene: sceneFromIfc(step.text()), room, column, beam };
}

describe('plan', () => {
  it('cuts each prism that spans the cut height, at the storey elevation plus the height', () => {
    const { scene } = storeyModel();
    const plan = planView(scene, 'EG');
    expect(plan.elevation).toBe(3);
    expect(plan.elevationSource).toBe('platzierung');
    expect(plan.cutZ).toBe(4);
    expect(plan.polygons.map((p) => p.classLabel)).toEqual(['IfcSpace', 'IfcColumn']);
    expect(area(plan.polygons[0]!.outer)).toBeCloseTo(24, 9);
    expect(area(plan.polygons[1]!.outer)).toBeCloseTo(0.16, 9);
    expect(plan.polygons[1]!.id).toMatch(/\/0\/schnitt$/);
  });

  it('takes the cut height as an option', () => {
    const { scene } = storeyModel();
    // At 2.6 m the plane passes through the lying beam: 6 m × its 0.3 m width.
    const plan = planView(scene, 'EG', { cutHeight: 2.6 });
    const beam = plan.polygons.find((p) => p.classLabel === 'IfcBeam');
    expect(beam).toBeDefined();
    expect(area(beam!.outer)).toBeCloseTo(6 * 0.3, 9);
    expect(planView(scene, 'EG', { cutHeight: 3 }).polygons).toEqual([]);
  });

  it('sections an oblique prism where it actually is at that height', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ];
    const read = makePrism('k/0', 'koerper', IDENTITY, square, [], { x: 2, y: 0, z: 2 });
    if (!read.ok) throw new Error(read.reason);
    const [piece] = sectionOfPrism(read.value, 1);
    expect(Math.min(...piece!.outer.map((p) => p.x))).toBeCloseTo(1, 9);
    expect(area(piece!.outer)).toBeCloseTo(1, 9);
  });

  it('keeps a profile void as a hole in the section', () => {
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
    step.product(
      'IFCWALL',
      'Ring',
      step.at(0, 0, 0),
      step.shape([step.extruded(step.arbitrary(outer, [hole]), 3)]),
    );
    const plan = planView(sceneFromIfc(step.text()), 'EG');
    expect(plan.polygons[0]!.holes).toHaveLength(1);
    expect(hitTestPlan(plan, { x: 2.5, y: 1.5 })).toBeNull();
    expect(hitTestPlan(plan, { x: 1, y: 1 })?.classLabel).toBe('IfcWall');
  });

  it('hit-tests the element over the room it stands in', () => {
    const { scene, column } = storeyModel();
    const plan = planView(scene, 'EG');
    const hit = hitTestPlan(plan, { x: 3, y: 2 });
    expect(hit?.classLabel).toBe('IfcColumn');
    expect(scene.byKey.get(keyOfId(hit!.id))?.stepId).toBe(column);
    expect(hitTestPlan(plan, { x: 0.5, y: 0.5 })?.kind).toBe('raum');
    expect(hitTestPlan(plan, { x: 50, y: 50 })).toBeNull();
  });

  it('says why there is no plan and lists what is not drawn', () => {
    const step = new Step();
    step.product('IFCWALL', 'Brep', step.at(0, 0, 0), step.shape([step.brep(1)]));
    const scene = sceneFromIfc(step.text());
    const plan = planView(scene, 'EG');
    expect(plan.notDrawn).toEqual([
      expect.objectContaining({ classLabel: 'IfcWall', reason: expect.stringContaining('B-Rep') }),
    ]);
    expect(planView(scene, 'DG').reason).toBe('Geschoss nicht im Modell');
  });

  it('respects visibility and highlight', () => {
    const { scene, column } = storeyModel();
    const columnKey = scene.elements.find((e) => e.stepId === column)!.key;
    const plan = planView(scene, 'EG', {
      visible: new Set([columnKey]),
      highlight: new Set([columnKey]),
    });
    expect(plan.polygons).toHaveLength(1);
    expect(plan.polygons[0]!.highlighted).toBe(true);
  });
});

describe('axonometry', () => {
  const cube = () => {
    const step = new Step();
    step.product(
      'IFCCOLUMN',
      'Würfel',
      step.at(0, 0, 0),
      step.shape([step.extruded(step.rectangle(1, 1), 1)]),
    );
    return sceneFromIfc(step.text());
  };

  it('shows three faces of a cube in the isometric view, the top among them', () => {
    const view = axoView(cube(), ISOMETRIC);
    expect(view.faces).toHaveLength(3);
    expect(view.culled).toBe(3);
    expect(view.faces.map((f) => f.side).sort()).toEqual(['oben', 'seite', 'seite']);
    // Isometric: all three visible faces are foreshortened alike.
    for (const face of view.faces) expect(face.facing).toBeCloseTo(1 / Math.sqrt(3), 9);
  });

  it('projects straight down as a plan, y downwards on screen', () => {
    const { project } = projector(0, 90);
    const p = project({ x: 2, y: 3, z: 7 });
    expect([p.x, p.y]).toEqual([2, -3]);
    const view = axoView(cube(), { yaw: 0, pitch: 90 });
    expect(view.faces.map((f) => f.side)).toEqual(['oben']);
  });

  it('sorts far to near and hit-tests the nearest face', () => {
    const { scene } = storeyModel();
    const view = axoView(scene, { yaw: 30, pitch: 40 });
    for (let i = 1; i < view.faces.length; i += 1) {
      expect(view.faces[i - 1]!.depth).toBeGreaterThanOrEqual(view.faces[i]!.depth);
    }
    const nearest = view.faces[view.faces.length - 1]!;
    const middle = {
      x: nearest.outer.reduce((s, p) => s + p.x, 0) / nearest.outer.length,
      y: nearest.outer.reduce((s, p) => s + p.y, 0) / nearest.outer.length,
    };
    expect(hitTestAxo(view, middle)?.id).toBe(nearest.id);
  });

  it('gives every face of the view a direction towards the viewer when culled', () => {
    const { scene } = storeyModel();
    const { toViewer } = projector(120, 25);
    const view = axoView(scene, { yaw: 120, pitch: 25 });
    expect(view.faces.every((f) => dot(f.normal, toViewer) > 0)).toBe(true);
    const all = axoView(scene, { yaw: 120, pitch: 25, cull: false });
    expect(all.faces.length).toBe(view.faces.length + view.culled);
  });

  it('draws a labelled bounding box, flagged, and lists the element as not exact', () => {
    const step = new Step();
    const box = step.add(`IFCBOUNDINGBOX(#${step.point(0, 0, 0)},1.,1.,1.)`);
    step.product(
      'IFCFURNISHINGELEMENT',
      'Tresen',
      step.at(0, 0, 0),
      step.shapeOf([
        { identifier: 'Box', items: [box] },
        { identifier: 'Body', items: [step.brep(1)] },
      ]),
    );
    const view = axoView(sceneFromIfc(step.text()));
    expect(view.faces.length).toBe(3);
    expect(view.faces.every((f) => f.source === 'huellquader')).toBe(true);
    expect(view.notDrawn).toHaveLength(1);
  });

  it('keeps a mirroring transformation closed and outward', () => {
    const step = new Step();
    const solid = step.extruded(step.rectangle(1, 2), 1);
    const rep = step.add(`IFCSHAPEREPRESENTATION($,'Body','SweptSolid',(#${solid}))`);
    const map = step.add(`IFCREPRESENTATIONMAP(#${step.placement(step.point(0, 0, 0))},#${rep})`);
    const op = step.add(
      `IFCCARTESIANTRANSFORMATIONOPERATOR3D($,#${step.dir(0, -1, 0)},#${step.point(0, 0, 0)},$,$)`,
    );
    const item = step.add(`IFCMAPPEDITEM(#${map},#${op})`);
    step.product('IFCFURNISHINGELEMENT', 'Spiegel', step.at(0, 0, 0), step.shape([item]));
    const element = sceneFromIfc(step.text()).elements[0]!;
    expect(element.status).toBe('exakt');
    const faces = element.prisms[0]!.faces;
    const all = faces.flatMap((f) => f.outer);
    const centre = (ps: Vec3[]) => ({
      x: ps.reduce((s, p) => s + p.x, 0) / ps.length,
      y: ps.reduce((s, p) => s + p.y, 0) / ps.length,
      z: ps.reduce((s, p) => s + p.z, 0) / ps.length,
    });
    for (const face of faces) {
      expect(dot(face.normal, sub(centre(face.outer), centre(all)))).toBeGreaterThan(0);
    }
  });
});
