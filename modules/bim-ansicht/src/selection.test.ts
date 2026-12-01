import { describe, expect, it } from 'vitest';
import { sceneFromIfc } from './scene.js';
import {
  globalIdsOf,
  highlight,
  keyOfId,
  keysOfClasses,
  selectInScene,
  visibleKeys,
} from './selection.js';
import { Step } from './testing.js';

function model() {
  const step = new Step();
  const solid = step.extruded(step.rectangle(1, 1), 3);
  const a = step.product('IFCWALL', 'Wand A', step.at(0, 0, 0), step.shape([solid]));
  const b = step.product('IFCWALL', 'Wand B', step.at(2, 0, 0), step.shape([solid]));
  const c = step.product('IFCWALL', 'Wand C', step.at(4, 0, 0), step.shape([step.brep(1)]));
  // Not contained anywhere: no storey.
  const d = step.product('IFCWALL', 'Wand D', step.at(6, 0, 0), step.shape([solid]), {
    contained: false,
  });
  const door = step.product('IFCDOOR', 'Tür', null, null);
  const f90 = step.add("IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('F90'),$)");
  const f30 = step.add("IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('F30'),$)");
  const set90 = step.add(`IFCPROPERTYSET('${step.gid()}',$,'Pset_WallCommon',$,(#${f90}))`);
  const set30 = step.add(`IFCPROPERTYSET('${step.gid()}',$,'Pset_WallCommon',$,(#${f30}))`);
  step.add(`IFCRELDEFINESBYPROPERTIES('${step.gid()}',$,$,$,(#${a},#${c}),#${set90})`);
  step.add(`IFCRELDEFINESBYPROPERTIES('${step.gid()}',$,$,$,(#${b}),#${set30})`);
  const scene = sceneFromIfc(step.text());
  const key = (id: number) => scene.elements.find((e) => e.stepId === id)!.key;
  return { scene, a: key(a), b: key(b), c: key(c), d: key(d), door: key(door) };
}

describe('selection', () => {
  it('selects by class and exports GlobalIds', () => {
    const { scene, a, b, c, d } = model();
    const selection = selectInScene(scene, { classes: ['IfcWall'] });
    expect(selection.keys).toEqual([a, b, c, d]);
    expect(selection.globalIds).toEqual([a, b, c, d]);
    expect(selection.sentence).toBe('IfcWall: ohne Auswahl');
  });

  it('selects by storey through selectElements: no storey is „unklar", not „nein"', () => {
    const { scene, a, b, c, d } = model();
    const selection = selectInScene(scene, { classes: ['IFCWALL'], storeys: ['EG'] });
    expect(selection.keys).toEqual([a, b, c]);
    expect(selection.excluded).toBe(0);
    expect(selection.unclear).toBe(1);
    expect(selection.unclearBy).toEqual([{ field: 'ctx:geschoss', count: 1 }]);
    expect(
      selectInScene(scene, { classes: ['IFCWALL'], storeys: ['EG'], includeUnclear: true }).keys,
    ).toEqual([a, b, c, d]);
    expect(selectInScene(scene, { storeys: ['1.OG'] }).excluded).toBe(4);
  });

  it('selects by property with the takeoff’s own filter and names what it cannot draw', () => {
    const { scene, a, c } = model();
    const selection = selectInScene(scene, {
      classes: ['IFCWALL'],
      filters: [{ field: 'pset:Pset_WallCommon.FireRating', operator: 'ist', values: ['F90'] }],
    });
    expect(selection.keys).toEqual([a, c]);
    expect(selection.excluded).toBe(1);
    expect(selection.unclear).toBe(1); // Wand D has no fire rating at all
    expect(selection.sentence).toBe('IfcWall: Pset_WallCommon.FireRating ist F90');
    expect(selection.notDrawable).toEqual([
      expect.objectContaining({ key: c, reason: expect.stringContaining('B-Rep') }),
    ]);
  });

  it('isolates and hides, in that order, after the selection', () => {
    const { scene, a, b, c, door } = model();
    expect(visibleKeys(scene).size).toBe(5);
    expect([...visibleKeys(scene, { isolated: [a, b] })]).toEqual([a, b]);
    expect([...visibleKeys(scene, { isolated: [a, b], hidden: [b] })]).toEqual([a]);
    expect([...visibleKeys(scene, { selected: [a, c, door], hidden: [door] })]).toEqual([a, c]);
    expect(keysOfClasses(scene, ['IFCDOOR'])).toEqual([door]);
  });

  it('highlights GlobalIds and accounts for every one it was given', () => {
    const { scene, a, c, door } = model();
    const lit = highlight(scene, [a, c, door, 'NICHTIMMODELL000000000']);
    expect([...lit.keys]).toEqual([a, c, door]);
    expect(lit.drawn).toEqual([a]);
    expect(lit.notDrawable.map((n) => n.globalId)).toEqual([c, door]);
    expect(lit.notDrawable[1]!.reason).toBe('keine Geometrie am Objekt');
    expect(lit.unknown).toEqual(['NICHTIMMODELL000000000']);
  });

  it('turns hit-test ids back into elements and GlobalIds', () => {
    const { scene, a, b } = model();
    expect(keyOfId(`${a}/0/s0-2`)).toBe(a);
    expect(keyOfId(a)).toBe(a);
    expect(globalIdsOf(scene, [a, b, a, 'unbekannt'])).toEqual([a, b]);
  });
});
