import { describe, expect, it } from 'vitest';
import { DEMO_IFC, DEMO_IFC_FILE } from './demo-model.js';
import { extractRoomData } from './extract.js';
import { defaultMapping, mapSpacesToRooms, renderOpenings } from './map.js';
import { parseSpf, SpfParseError, str } from './spf.js';
import { parseRoomData, serializeRoomData } from './types.js';

describe('SPF parser', () => {
  const model = parseSpf(DEMO_IFC);

  it('reads the schema from the header', () => {
    expect(model.schema).toBe('IFC4');
  });

  it('indexes entities by id and by type', () => {
    expect(model.byType.get('IFCSPACE')).toHaveLength(4);
    expect(model.entities.get(100)?.type).toBe('IFCSPACE');
  });

  it('does not lose the entity after a block comment', () => {
    const annotated = parseSpf(
      DEMO_IFC.replace('#403=', '/* Brandschutztür, mit dem Prüfer abgestimmt */\n#403='),
    );
    expect(annotated.entities.get(403)?.type).toBe('IFCDOOR');
    expect(annotated.byType.get('IFCDOOR')).toHaveLength(2);
  });

  it('decodes the ISO 10303 string escapes for umlauts', () => {
    // 'B\X2\00FC\X0\ro' is "Büro".
    expect(str(model.entities.get(101)?.attributes[7])).toBe('Büro');
  });

  it('unwraps typed values such as IFCLABEL', () => {
    expect(str(model.entities.get(300)?.attributes[2])).toBe('Fliesen');
  });

  it('refuses a file that is not IFC', () => {
    expect(() => parseSpf('{"not":"ifc"}')).toThrow(SpfParseError);
    expect(() => parseSpf('ISO-10303-21;\nHEADER;\nENDSEC;\n')).toThrow(/DATA/);
  });
});

describe('extractRoomData', () => {
  const data = extractRoomData(DEMO_IFC, DEMO_IFC_FILE);

  it('converts a millimetre model to metres', () => {
    expect(data.source.lengthScale).toBe(0.001);
    const foyer = data.spaces.find((space) => space.number === '0.01');
    // 48 600 000 mm² → 48,60 m²; areas scale with the square of the factor.
    expect(foyer?.quantities.find((q) => q.name === 'NetFloorArea')?.value).toBeCloseTo(48.6, 2);
    expect(foyer?.quantities.find((q) => q.name === 'GrossPerimeter')?.value).toBeCloseTo(29.8, 2);
  });

  it('reads number, name and storey', () => {
    expect(data.spaces.map((space) => [space.number, space.name, space.storey])).toEqual([
      ['0.01', 'Foyer', 'EG'],
      ['0.02', 'Büro', 'EG'],
      ['0.03', 'Lager', 'EG'],
      ['0.04', 'Technik', 'EG'],
    ]);
  });

  it('flattens property sets with their set name', () => {
    const foyer = data.spaces[0];
    expect(foyer?.properties['Pset_SpaceCoveringRequirements.FloorCovering']).toBe('Fliesen');
    expect(foyer?.properties['Pset_SpaceCommon.Category']).toBe('Verkehrsfläche');
  });

  it('measures openings from space boundaries without touching geometry', () => {
    const foyer = data.spaces[0];
    // Door 2100 × 1100 mm = 2,31 m²; windows 2000 × 1700 mm = 3,40 m².
    expect(foyer?.openings).toEqual([
      { kind: 'door', label: 'T-01', width: 1.1, height: 2.1, area: 2.31 },
      { kind: 'window', label: 'F-01', width: 1.7, height: 2, area: 3.4 },
      { kind: 'window', label: 'F-02', width: 1.7, height: 2, area: 3.4 },
    ]);
  });

  it('reads one opening per element, with both of the rooms it connects', () => {
    const door = data.openings.find((opening) => opening.label === 'T-01');
    // Two boundaries, #410 and #414, are one door. That it bounds 0.01 and
    // 0.02 is the relation — and it was in the file all along.
    expect(door?.rooms).toEqual(['0.01', '0.02']);
    expect(door?.kind).toBe('door');
    expect(door?.objectType).toBe('Holztür T30');
    expect(door?.width).toBe(1.1);
    expect(door?.area).toBe(2.31);
    expect(door?.external).toBe(false);
    expect(door?.virtual).toBe(false);

    const second = data.openings.find((opening) => opening.label === 'T-02');
    expect(second?.rooms).toEqual(['0.02', '0.03']);
    expect(second?.width).toBe(1.01);
  });

  it('treats a window with one boundary and .EXTERNAL. as complete, not short', () => {
    const window = data.openings.find((opening) => opening.label === 'F-01');
    expect(window?.rooms).toEqual(['0.01']);
    expect(window?.external).toBe(true);
    expect(data.warnings.some((w) => w.kind === 'oneSidedBoundary')).toBe(false);
  });

  it('says so when a model recorded only one side of an internal opening', () => {
    const half = DEMO_IFC.replace(/#414=IFCRELSPACEBOUNDARY[^;]*;/, '');
    const read = extractRoomData(half, 'halb.ifc');
    const door = read.openings.find((opening) => opening.label === 'T-01');
    expect(door?.rooms).toEqual(['0.01']);
    const warning = read.warnings.find((w) => w.kind === 'oneSidedBoundary');
    expect(warning?.text).toBe('1 von 4 Öffnungen mit nur einer Raumbegrenzung');
    expect(warning?.hint).toContain('T-01');
  });

  it('marks an opening that only has virtual boundaries', () => {
    const virtual = DEMO_IFC.split('.PHYSICAL.,.EXTERNAL.').join('.VIRTUAL.,.EXTERNAL.');
    const read = extractRoomData(virtual, 'virtuell.ifc');
    expect(read.openings.filter((opening) => opening.virtual).map((o) => o.label)).toEqual([
      'F-01',
      'F-02',
    ]);
    expect(read.warnings.find((w) => w.kind === 'virtualBoundary')?.text).toBe(
      '2 Öffnung(en) nur über virtuelle Raumbegrenzungen',
    );
  });

  it('measures a room from its own outline when nobody declared quantities', () => {
    // 0.03 has no Qto_SpaceBaseQuantities, but it does have a profile. The
    // shoelace area of that profile is a real number — and it is a different
    // claim from a declared NetFloorArea, which is why it carries its own set
    // name and sits last in the priority list.
    const storeroom = data.spaces.find((space) => space.number === '0.03');
    expect(storeroom?.quantities).toEqual([
      { name: 'Fläche', value: 12, kind: 'area', set: 'Geometrie' },
      { name: 'Umfang', value: 14, kind: 'length', set: 'Geometrie' },
      { name: 'Höhe', value: 2.75, kind: 'length', set: 'Geometrie' },
    ]);
  });

  it('still says which rooms the author declared no base quantities for', () => {
    // A footprint filling the gap does not make the gap go away: „ohne
    // Basismengen" is about what the model declared, and the hint says what
    // was used instead.
    const warning = data.warnings.find((w) => w.kind === 'quantities');
    expect(warning?.text).toBe('2 von 4 Räumen ohne Basismengen');
    expect(warning?.hint).toContain('Geometrie.Fläche');
  });

  it('reports the room that has no outline either', () => {
    const plantRoom = data.spaces.find((space) => space.number === '0.04');
    expect(plantRoom?.quantities).toEqual([]);
    const warning = data.warnings.find((w) => w.kind === 'footprint');
    expect(warning?.text).toBe('1 von 4 Räumen ohne lesbaren Umriss');
    expect(warning?.hint).toContain('0.04');
  });

  it('round-trips through the room data JSON', () => {
    expect(parseRoomData(serializeRoomData(data))).toEqual(data);
  });

  it('refuses room data of an unknown version', () => {
    const bad = serializeRoomData(data).replace('gbn-rooms/1', 'gbn-rooms/9');
    expect(() => parseRoomData(bad)).toThrow(/Raumdaten ungültig/);
  });

  it('warns when a model has no rooms at all', () => {
    const empty = DEMO_IFC.replace(/#10\d=IFCSPACE[^;]*;/g, '');
    const result = extractRoomData(empty, 'leer.ifc');
    expect(result.spaces).toEqual([]);
    expect(result.warnings.some((w) => w.kind === 'spaces')).toBe(true);
  });
});

describe('mapSpacesToRooms', () => {
  const data = extractRoomData(DEMO_IFC, DEMO_IFC_FILE);
  const { rooms, provenance, warnings } = mapSpacesToRooms(data);

  it('produces the same room shape the spreadsheet path produces', () => {
    expect(rooms[0]).toMatchObject({
      id: '0.01',
      number: '0.01',
      name: 'Foyer',
      storey: 'EG',
      floorArea: 48.6,
      perimeter: 29.8,
      height: 3,
      finishFloor: 'Fliesen',
      finishWall: 'Anstrich',
      finishCeiling: 'Abhangdecke',
      finishSkirting: 'Fliesensockel',
      usage: 'Verkehrsfläche',
    });
  });

  it('carries the GlobalId into the note, so a position stays traceable to the element', () => {
    expect(rooms[0]?.note).toContain('IFC 3Yv4pMq1n9mQFGXx3bYsA1');
  });

  it('records where each value came from', () => {
    expect(provenance['0.01']).toEqual([
      { field: 'floorArea', from: 'Qto_SpaceBaseQuantities.NetFloorArea' },
      { field: 'perimeter', from: 'Qto_SpaceBaseQuantities.GrossPerimeter' },
      { field: 'height', from: 'Qto_SpaceBaseQuantities.FinishCeilingHeight' },
      { field: 'finishFloor', from: 'Pset_SpaceCoveringRequirements.FloorCovering' },
      { field: 'finishWall', from: 'Pset_SpaceCoveringRequirements.WallCovering' },
      { field: 'finishCeiling', from: 'Pset_SpaceCoveringRequirements.CeilingCovering' },
      { field: 'finishSkirting', from: 'Pset_SpaceCoveringRequirements.SkirtingBoard' },
      { field: 'openings', from: 'IfcRelSpaceBoundary' },
    ]);
  });

  it('leaves a room with nothing at all empty and warns per field', () => {
    const plantRoom = rooms.find((room) => room.id === '0.04');
    expect(plantRoom).toMatchObject({ floorArea: null, perimeter: null, height: null });
    expect(warnings.some((w) => w.text === 'Bodenfläche fehlt: 0.04 Technik')).toBe(true);
    expect(warnings.some((w) => w.text === 'Lichte Höhe fehlt: 0.04 Technik')).toBe(true);
    expect(provenance['0.04']?.every((entry) => entry.from === null)).toBe(true);
  });

  it('says in the provenance that a measurement came from the geometry', () => {
    // The whole point of the fallback: the column does not read
    // „Qto_SpaceBaseQuantities.NetFloorArea" for a number that is nothing of
    // the sort.
    expect(provenance['0.03']?.slice(0, 3)).toEqual([
      { field: 'floorArea', from: 'Geometrie.Fläche' },
      { field: 'perimeter', from: 'Geometrie.Umfang' },
      { field: 'height', from: 'Geometrie.Höhe' },
    ]);
    // A declared quantity still wins over the outline.
    expect(provenance['0.01']?.[0]).toEqual({
      field: 'floorArea',
      from: 'Qto_SpaceBaseQuantities.NetFloorArea',
    });
  });

  it('finds a property even when the office used a different property set', () => {
    const renamed = {
      ...data,
      spaces: data.spaces.map((space) => ({
        ...space,
        properties: Object.fromEntries(
          Object.entries(space.properties).map(([key, value]) => [
            key.replace('Pset_SpaceCoveringRequirements', 'Raumbuch_Buero'),
            value,
          ]),
        ),
      })),
    };
    const result = mapSpacesToRooms(renamed);
    expect(result.rooms[0]?.finishFloor).toBe('Fliesen');
    expect(result.provenance['0.01']?.[3]?.from).toBe('Raumbuch_Buero.FloorCovering');
  });

  it('falls back to a hand-kept openings property when the model has no boundaries', () => {
    const withoutBoundaries = {
      ...data,
      spaces: data.spaces.map((space) => ({
        ...space,
        openings: [],
        properties: { ...space.properties, 'Raumbuch.Öffnungen': 'T 2,15; F 3,41 ×2' },
      })),
    };
    const result = mapSpacesToRooms(withoutBoundaries);
    expect(result.rooms[0]?.openings).toEqual([
      { kind: 'door', area: 2.15 },
      { kind: 'window', area: 3.41 },
      { kind: 'window', area: 3.41 },
    ]);
    expect(result.provenance['0.01']?.[7]?.from).toBe('Raumbuch.Öffnungen');
  });

  it('hands the openings to the building model with the room ids it assigned', () => {
    const { openings } = mapSpacesToRooms(data);
    expect(openings.map((opening) => opening.id)).toEqual(['T-01', 'F-01', 'F-02', 'T-02']);
    expect(openings[0]).toEqual({
      id: 'T-01',
      kind: 'door',
      width: 1.1,
      height: 2.1,
      area: 2.31,
      rooms: ['0.01', '0.02'],
      source: 'ifc',
      type: 'Holztür T30',
    });
    // The outside is not a room, and nothing invents one for it.
    expect(openings[1]?.rooms).toEqual(['0.01']);
  });

  it('follows the room list when a duplicate room number was renamed', () => {
    const twice = {
      ...data,
      spaces: data.spaces.map((space) =>
        space.number === '0.02' ? { ...space, number: '0.01' } : space,
      ),
      openings: data.openings.map((opening) => ({
        ...opening,
        rooms: opening.rooms.map((room) => (room === '0.02' ? '0.01' : room)),
      })),
    };
    const { rooms, openings } = mapSpacesToRooms(twice);
    // Two rooms called 0.01: the second one gets a suffixed id, and the door
    // must point at the ids that exist, not at the number it was written with.
    expect(rooms.map((room) => room.id)).toEqual(['0.01', '0.01-3Yv4', '0.03', '0.04']);
    expect(openings[0]?.rooms).toEqual(['0.01']);
  });

  it('renders openings back into the room-list notation', () => {
    expect(rooms[0]?.openingsRaw).toBe('T 2,31; F 3,40 ×2');
    expect(renderOpenings([])).toBe('');
  });

  it('keeps the mapping configurable', () => {
    const mapping = { ...defaultMapping(), floorArea: ['GrossFloorArea'] };
    const result = mapSpacesToRooms(data, mapping);
    // The sample model has no GrossFloorArea, so nothing is found — and said so.
    expect(result.rooms[0]?.floorArea).toBeNull();
    expect(result.warnings.some((w) => w.text.startsWith('Bodenfläche fehlt: 0.01'))).toBe(true);
  });
});
