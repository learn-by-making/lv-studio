import { describe, expect, it } from 'vitest';
import { DEMO_IFC } from './demo-model.js';
import {
  centroid,
  contains,
  planLayout,
  planSvg,
  polygonArea,
  polygonPerimeter,
  readFootprints,
  readPlan,
  storeysWithPlan,
} from './plan.js';
import { parseSpf } from './spf.js';

const model = parseSpf(DEMO_IFC);
const plan = readPlan(model, { storey: 'EG' });
const room = (number: string) => plan.rooms.find((entry) => entry.number === number);

describe('reading a footprint', () => {
  it('walks the placement chain, so a local outline lands in the right place', () => {
    // The Büro's polyline is written from (0,0); only its IfcLocalPlacement
    // puts it at y = 4,50. Reading the outline without the chain would stack
    // every room on the origin.
    expect(room('0.02')?.outline).toEqual([
      { x: 0, y: 4.5 },
      { x: 4.6, y: 4.5 },
      { x: 4.6, y: 8.5 },
      { x: 0, y: 8.5 },
    ]);
  });

  it('measures a non-rectangular room by the shoelace formula', () => {
    // The Foyer is an L with a recessed entrance. 48,60 m² — the same number
    // the author declared as NetFloorArea, which is the reassuring case.
    expect(room('0.01')?.area).toBe(48.6);
    expect(room('0.01')?.perimeter).toBe(33);
    expect(room('0.01')?.outline).toHaveLength(6);
  });

  it('reads a rectangle profile as centred on its position, not cornered at it', () => {
    // IfcRectangleProfileDef is centred: 3,00 × 4,00 around (1,50 | 2,00) in
    // the room's own frame, placed at (4,60 | 4,50).
    expect(room('0.03')?.outline).toEqual([
      { x: 4.6, y: 4.5 },
      { x: 7.6, y: 4.5 },
      { x: 7.6, y: 8.5 },
      { x: 4.6, y: 8.5 },
    ]);
    expect(room('0.03')?.area).toBe(12);
  });

  it('takes the room height from the extrusion depth', () => {
    expect(room('0.01')?.height).toBe(3);
    expect(room('0.02')?.height).toBe(2.75);
  });

  it('converts out of the model unit like everything else', () => {
    // Millimetre model: 4600 mm is 4,60 m, not 4600.
    expect(room('0.02')?.perimeter).toBe(17.2);
  });
});

describe('what it refuses to draw', () => {
  it('names the room when the model carries no geometry for it', () => {
    const entry = readFootprints(model).skipped.find((item) => item.number === '0.04');
    expect(entry?.reason).toBe('keine Geometrie am Objekt');
  });

  it('refuses a placement that is not a plan view rather than flattening it', () => {
    // A room whose z axis points sideways is not a floor plan of that room.
    // Projecting it anyway would draw a different shape as if it were real.
    const tilted = DEMO_IFC.replace(
      '#61=IFCAXIS2PLACEMENT3D(#60,$,$);',
      '#599=IFCDIRECTION((1.,0.,0.));\n#61=IFCAXIS2PLACEMENT3D(#60,#599,$);',
    );
    const skipped = readFootprints(parseSpf(tilted)).skipped;
    expect(skipped.find((item) => item.number === '0.01')?.reason).toBe(
      'Platzierung nicht lesbar oder nicht waagerecht',
    );
  });

  it('refuses a profile it cannot turn into a polygon', () => {
    const round = DEMO_IFC.replace(
      "#525=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,'Buero',#524);",
      "#525=IFCCIRCLEPROFILEDEF(.AREA.,'Buero',$,2000.);",
    );
    const skipped = readFootprints(parseSpf(round)).skipped;
    expect(skipped.find((item) => item.number === '0.02')?.reason).toBe(
      'Profil ist keine Polylinie und kein Rechteck',
    );
  });

  it('leaves a refused room out of the drawing instead of approximating it', () => {
    expect(plan.rooms.map((entry) => entry.number)).toEqual(['0.01', '0.02', '0.03']);
    expect(plan.skipped.map((entry) => entry.number)).toEqual(['0.04']);
  });
});

describe('the openings on the plan', () => {
  it('places each one and keeps its real width', () => {
    const door = plan.marks.find((mark) => mark.label === 'T-01');
    expect(door).toMatchObject({ kind: 'door', width: 1.1 });
    expect(door?.at).toEqual({ x: 2.3, y: 4.5 });
  });

  it('reads the rotation, so a door in a side wall is drawn along that wall', () => {
    const turned = plan.marks.find((mark) => mark.label === 'T-02');
    expect(Math.round(((turned?.angle ?? 0) * 180) / Math.PI)).toBe(90);
  });

  it('has a mark for every door and window', () => {
    expect(plan.marks.map((mark) => mark.label).sort()).toEqual(['F-01', 'F-02', 'T-01', 'T-02']);
  });
});

describe('plain geometry', () => {
  const square = [
    { x: 0, y: 0 },
    { x: 2, y: 0 },
    { x: 2, y: 2 },
    { x: 0, y: 2 },
  ];

  it('measures a square', () => {
    expect(polygonArea(square)).toBe(4);
    expect(polygonPerimeter(square)).toBe(8);
  });

  it('measures the same whichever way round the ring runs', () => {
    expect(polygonArea([...square].reverse())).toBe(4);
  });

  it('knows what is inside', () => {
    expect(contains(square, { x: 1, y: 1 })).toBe(true);
    expect(contains(square, { x: 3, y: 1 })).toBe(false);
  });

  it('puts a label inside a U, where the centroid is not', () => {
    // The classic case: the centroid of a U falls in the gap between its arms,
    // which is the neighbouring room or nothing at all.
    const u = [
      { x: 0, y: 0 },
      { x: 6, y: 0 },
      { x: 6, y: 6 },
      { x: 4, y: 6 },
      { x: 4, y: 2 },
      { x: 2, y: 2 },
      { x: 2, y: 6 },
      { x: 0, y: 6 },
    ];
    expect(contains(u, centroid(u))).toBe(false);
    const laidOut = planLayout({
      storey: '',
      rooms: [
        {
          spaceId: 1,
          number: 'U',
          name: 'U-Raum',
          storey: '',
          outline: u,
          holes: [],
          area: polygonArea(u),
          perimeter: polygonPerimeter(u),
          height: null,
        },
      ],
      marks: [],
      bounds: { minX: 0, minY: 0, maxX: 6, maxY: 6 },
      skipped: [],
    });
    const label = laidOut.rooms[0]?.label;
    // Back out of drawing coordinates: the label must sit in the U's base.
    expect(label).toBeDefined();
    expect((label?.y ?? 0) > laidOut.height / 2).toBe(true);
  });
});

describe('laying the plan out', () => {
  const layout = planLayout(plan, { width: 600, padding: 20 });

  it('flips the y axis once, because a plan grows upwards and SVG does not', () => {
    const foyer = layout.rooms.find((entry) => entry.number === '0.01');
    const office = layout.rooms.find((entry) => entry.number === '0.02');
    // The Büro is to the north of the Foyer, so it is drawn above it.
    expect((office?.label.y ?? 0) < (foyer?.label.y ?? 0)).toBe(true);
  });

  it('keeps the plan proportional', () => {
    const wide = plan.bounds.maxX - plan.bounds.minX;
    const tall = plan.bounds.maxY - plan.bounds.minY;
    expect(Math.round(layout.perMetre * wide)).toBe(600 - 2 * 20);
    expect(layout.height).toBeGreaterThan(tall * layout.perMetre);
  });

  it('picks a round number for the scale bar', () => {
    expect(layout.scaleBar.label).toBe('5,00 m');
  });

  it('carries the measured numbers along for the labels', () => {
    expect(layout.rooms.find((entry) => entry.number === '0.03')).toMatchObject({
      area: 12,
      perimeter: 14,
    });
  });
});

describe('the exported drawing', () => {
  const svg = planSvg(plan, { title: 'EG' });

  it('is a standalone file with no outside reference', () => {
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"')).toBe(true);
    expect(svg.trimEnd().endsWith('</svg>')).toBe(true);
    // The namespace is the only URL that may appear: the single-file build
    // refuses to ship anything that reaches for the network, and that has to
    // hold for what the app writes as well.
    const urls = svg.match(/https?:\/\/[^"']*/g) ?? [];
    expect(urls).toEqual(['http://www.w3.org/2000/svg']);
    expect(svg).not.toContain('<script');
  });

  it('draws one polygon per room and one line per opening', () => {
    expect((svg.match(/<polygon/g) ?? []).length).toBe(3);
    expect((svg.match(/<line/g) ?? []).length).toBe(5); // four openings and the scale bar
  });

  it('labels each room with its number, name and measured area', () => {
    expect(svg).toContain('>0.03<');
    expect(svg).toContain('>Lager<');
    expect(svg).toContain('>12,00 m²<');
  });

  it('escapes what goes into the text, so a room name cannot break the file', () => {
    const odd = planSvg({ ...plan, rooms: [] }, { title: 'A & B <x>' });
    expect(odd).toContain('<title>A &amp; B &lt;x&gt;</title>');
  });
});

describe('storeys', () => {
  it('offers only the ones that actually have a plan', () => {
    expect(storeysWithPlan(model)).toEqual(['EG']);
  });

  it('draws everything when no storey is named', () => {
    expect(readPlan(model).rooms).toHaveLength(3);
  });
});
