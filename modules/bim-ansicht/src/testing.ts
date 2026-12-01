/**
 * A tiny STEP writer for the tests: inline IFC snippets without a fixture file
 * per case. Not exported from the module's index.
 */
export class Step {
  private readonly lines: string[] = [];
  private next = 100;
  private gidCount = 0;
  /** The storey every product built with `product()` is contained in. */
  readonly storey: number;
  readonly origin: number;
  readonly up: number;
  private readonly contained: number[] = [];

  constructor(options: { unit?: 'METRE' | 'MILLI'; storeyZ?: number } = {}) {
    this.lines.push(
      options.unit === 'MILLI'
        ? '#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);'
        : '#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);',
    );
    this.origin = this.placement(this.point(0, 0, options.storeyZ ?? 0));
    this.up = this.dir(0, 0, 1);
    const local = this.local(this.origin);
    this.storey = this.add(
      `IFCBUILDINGSTOREY('${this.gid()}',$,'EG',$,$,#${local},$,$,.ELEMENT.,${(options.storeyZ ?? 0).toFixed(3)})`,
    );
  }

  gid(): string {
    this.gidCount += 1;
    return `G${String(this.gidCount).padStart(21, '0')}`;
  }

  add(text: string): number {
    this.next += 1;
    this.lines.push(`#${this.next}=${text};`);
    return this.next;
  }

  point(x: number, y: number, z?: number): number {
    const coords =
      z === undefined
        ? `${x.toFixed(6)},${y.toFixed(6)}`
        : `${x.toFixed(6)},${y.toFixed(6)},${z.toFixed(6)}`;
    return this.add(`IFCCARTESIANPOINT((${coords}))`);
  }

  dir(x: number, y: number, z?: number): number {
    const coords = (z === undefined ? [x, y] : [x, y, z]).map((v) => v.toFixed(6)).join(',');
    return this.add(`IFCDIRECTION((${coords}))`);
  }

  placement(location: number, axis?: number, ref?: number): number {
    return this.add(
      `IFCAXIS2PLACEMENT3D(#${location},${axis ? `#${axis}` : '$'},${ref ? `#${ref}` : '$'})`,
    );
  }

  placement2(location: number, ref?: number): number {
    return this.add(`IFCAXIS2PLACEMENT2D(#${location},${ref ? `#${ref}` : '$'})`);
  }

  local(relative: number, relTo?: number): number {
    return this.add(`IFCLOCALPLACEMENT(${relTo ? `#${relTo}` : '$'},#${relative})`);
  }

  /** A local placement at (x,y,z), relative to `relTo` if given. */
  at(x: number, y: number, z: number, relTo?: number): number {
    return this.local(this.placement(this.point(x, y, z)), relTo);
  }

  rectangle(x: number, y: number, position?: number): number {
    return this.add(
      `IFCRECTANGLEPROFILEDEF(.AREA.,$,${position ? `#${position}` : '$'},${x.toFixed(6)},${y.toFixed(6)})`,
    );
  }

  polyline(points: [number, number][]): number {
    const ids = points.map(([x, y]) => `#${this.point(x, y)}`);
    return this.add(`IFCPOLYLINE((${ids.join(',')}))`);
  }

  arbitrary(curve: number, holes?: number[]): number {
    if (holes) {
      return this.add(
        `IFCARBITRARYPROFILEDEFWITHVOIDS(.AREA.,$,#${curve},(${holes.map((h) => `#${h}`).join(',')}))`,
      );
    }
    return this.add(`IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#${curve})`);
  }

  extruded(
    profile: number,
    depth: number,
    options: { position?: number; direction?: number } = {},
  ): number {
    return this.add(
      `IFCEXTRUDEDAREASOLID(#${profile},${options.position ? `#${options.position}` : '$'},#${options.direction ?? this.up},${depth.toFixed(6)})`,
    );
  }

  shape(items: number[], identifier = 'Body', type = 'SweptSolid'): number {
    const rep = this.add(
      `IFCSHAPEREPRESENTATION($,'${identifier}','${type}',(${items.map((i) => `#${i}`).join(',')}))`,
    );
    return this.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(#${rep}))`);
  }

  shapeOf(representations: { items: number[]; identifier: string }[]): number {
    const reps = representations.map((r) =>
      this.add(
        `IFCSHAPEREPRESENTATION($,'${r.identifier}','X',(${r.items.map((i) => `#${i}`).join(',')}))`,
      ),
    );
    return this.add(`IFCPRODUCTDEFINITIONSHAPE($,$,(${reps.map((r) => `#${r}`).join(',')}))`);
  }

  /** A product contained in the storey; returns the STEP id. */
  product(
    type: string,
    name: string,
    placement: number | null,
    shape: number | null,
    options: { gid?: string; contained?: boolean } = {},
  ): number {
    const id = this.add(
      `${type}('${options.gid ?? this.gid()}',$,'${name}',$,$,${placement ? `#${placement}` : '$'},${shape ? `#${shape}` : '$'},$,$)`,
    );
    if (options.contained !== false) this.contained.push(id);
    return id;
  }

  /** A FacetedBrep cube of edge `size` — a B-rep to be refused. */
  brep(size: number): number {
    const p = [
      [0, 0, 0],
      [size, 0, 0],
      [size, size, 0],
      [0, size, 0],
    ].map(([x, y, z]) => this.point(x as number, y as number, z as number));
    const loop = this.add(`IFCPOLYLOOP((${p.map((i) => `#${i}`).join(',')}))`);
    const bound = this.add(`IFCFACEOUTERBOUND(#${loop},.T.)`);
    const face = this.add(`IFCFACE((#${bound}))`);
    const shell = this.add(`IFCCLOSEDSHELL((#${face}))`);
    return this.add(`IFCFACETEDBREP(#${shell})`);
  }

  text(): string {
    const rel =
      this.contained.length > 0
        ? [
            `#99=IFCRELCONTAINEDINSPATIALSTRUCTURE('${'R'.padEnd(22, '0')}',$,$,$,(${this.contained
              .map((i) => `#${i}`)
              .join(',')}),#${this.storey});`,
          ]
        : [];
    return [
      'ISO-10303-21;',
      'HEADER;',
      "FILE_SCHEMA(('IFC4'));",
      'ENDSEC;',
      'DATA;',
      ...this.lines,
      ...rel,
      'ENDSEC;',
      'END-ISO-10303-21;',
    ].join('\n');
  }
}
