import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import type { Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import {
  IFC_GROUPS,
  ifcAxoOf,
  ifcColouring,
  ifcElementFacts,
  ifcPlanOf,
  ifcViewModelOf,
  ifcViewSceneOf,
  type IfcViewSources,
} from './ifc-view-page.js';

/** The fictional Kita Sonnenhof, a cut-out: five rooms (one drawn exactly), five doors, two windows. */
const NAME = 'Modell_Sonnenhof_Ausschnitt.ifc';
const TEXT = readFileSync(
  fileURLToPath(new NodeURL(`../../../../beispiele/${NAME}`, import.meta.url)),
  'utf8',
);

/** A Workflow node whose IN holds the model in the Ablage and hands it into the IFC-Ansicht. */
function sonnenhof(file = true): IfcViewSources {
  const inside: Workflow = {
    id: 'wf',
    name: 'wf',
    blocks: [
      {
        id: 'eingang',
        definition: 'eingang',
        config: { plugs: file ? [{ kind: 'model', source: { file: NAME } }] : [{ kind: 'model' }] },
      },
      { id: 'ifa', definition: 'ifc-ansicht', config: {} },
    ],
    connections: [{ from: 'eingang', fromPort: 'model', to: 'ifa', toPort: 'model', plug: 0 }],
  };
  return {
    workflow: {
      id: 'w',
      name: 'w',
      blocks: [{ id: 'wf', definition: 'workflow', config: { workflow: inside } }],
      connections: [],
    },
    blockFiles: file ? { eingang: [{ name: NAME, inhalt: TEXT }] } : {},
    runReport: null,
    ifcSource: null,
  };
}

describe('IFC-Ansicht page (Kita Sonnenhof)', () => {
  it('shows the model IN hands into its model port, before any run', () => {
    expect(ifcViewModelOf(sonnenhof(), 'wf/ifa')?.name).toBe(NAME);
    const seen = ifcViewSceneOf(sonnenhof(), 'wf/ifa');
    expect('scene' in seen && seen.scene.storeys.map((s) => s.name)).toEqual(['EG', '1. OG']);
  });

  it('says when no model arrives, and when a file is no model', () => {
    expect(ifcViewSceneOf(sonnenhof(false), 'wf/ifa')).toEqual({ file: null, why: 'kein-modell' });
    const bad = sonnenhof();
    const broken = { ...bad, blockFiles: { eingang: [{ name: NAME, inhalt: 'keine IFC-Datei' }] } };
    const seen = ifcViewSceneOf(broken, 'wf/ifa');
    expect(seen).toMatchObject({ file: NAME, why: 'nicht-lesbar' });
  });

  it('draws the storey EG with its one exact room and names what it cannot draw', () => {
    const seen = ifcViewSceneOf(sonnenhof(), 'wf/ifa');
    if (!('scene' in seen)) throw new Error('no scene');
    const plan = ifcPlanOf(seen.scene, 'EG');
    expect(plan.polygons.map((p) => p.globalId)).toEqual(['1Kita000000000000000023']);
    // Doors, windows and four rooms have no exact shape: named with their reason, never approximated.
    expect(plan.notDrawn.length).toBeGreaterThan(0);
    expect(plan.notDrawn.every((n) => n.reason !== '')).toBe(true);
    const axo = ifcAxoOf(seen.scene);
    expect(axo.faces.length).toBeGreaterThan(0);
    expect(new Set(axo.faces.map((f) => f.globalId))).toEqual(new Set(['1Kita000000000000000023']));
  });

  it('colours by class: one group per class, with its count', () => {
    const seen = ifcViewSceneOf(sonnenhof(), 'wf/ifa');
    if (!('scene' in seen)) throw new Error('no scene');
    const c = ifcColouring(seen.scene, { by: 'klasse' });
    expect(c.groups.map((g) => [g.label, g.count])).toEqual([
      ['IfcDoor', 5],
      ['IfcSpace', 5],
      ['IfcWindow', 2],
    ]);
  });

  it('colours by a column of a Liste: a missing value is no group, an element the Liste lacks is counted', () => {
    const seen = ifcViewSceneOf(sonnenhof(), 'wf/ifa');
    if (!('scene' in seen)) throw new Error('no scene');
    const table = {
      header: ['Raum', 'GlobalId', 'Belag'],
      rows: [
        ['0.21', '1Kita000000000000000021', 'Linoleum'],
        ['0.23', '1Kita000000000000000023', 'Linoleum'],
        ['0.24', '1Kita000000000000000024', 'Fliesen'],
        ['0.25', '1Kita000000000000000025', ''],
      ],
    };
    const c = ifcColouring(seen.scene, { by: 'spalte', table, column: 'Belag' });
    expect(c.groups.map((g) => [g.label, g.count])).toEqual([
      ['Linoleum', 2],
      ['Fliesen', 1],
    ]);
    expect(c.withoutValue).toBe(1);
    // 1.21, five doors and two windows are not in the Liste.
    expect(c.notInList).toBe(8);
    const none = ifcColouring(seen.scene, {
      by: 'spalte',
      table: { header: ['Raum'], rows: [] },
      column: 'Raum',
    });
    expect(none.noGlobalId).toBe(true);
    expect(none.groups).toEqual([]);
  });

  it('puts what is beyond the last colour into „weitere“', () => {
    const seen = ifcViewSceneOf(sonnenhof(), 'wf/ifa');
    if (!('scene' in seen)) throw new Error('no scene');
    const table = {
      header: ['GlobalId', 'Nummer'],
      rows: seen.scene.elements.map((e, i) => [e.globalId, `N${i}`]),
    };
    const c = ifcColouring(seen.scene, { by: 'spalte', table, column: 'Nummer' });
    expect(c.groups).toHaveLength(IFC_GROUPS);
    expect(c.groups.at(-1)?.label).toBeNull();
    expect(c.groups.reduce((n, g) => n + g.count, 0)).toBe(seen.scene.elements.length);
  });

  it('gives the facts of one element for „Eigenschaften“', () => {
    const seen = ifcViewSceneOf(sonnenhof(), 'wf/ifa');
    if (!('scene' in seen)) throw new Error('no scene');
    const room = seen.scene.elements.find((e) => e.globalId === '1Kita000000000000000023');
    const facts = room ? ifcElementFacts(seen.scene, room.key) : null;
    expect(facts).toMatchObject({
      classLabel: 'IfcSpace',
      storey: 'EG',
      status: 'exakt',
      reason: '',
    });
    expect(facts?.fields.find((f) => f.label === 'Name')?.value).toBe('0.23');
    const door = seen.scene.elements.find((e) => e.ifcClass === 'IFCDOOR');
    const doorFacts = door ? ifcElementFacts(seen.scene, door.key) : null;
    expect(doorFacts?.status).toBe('ohne-geometrie');
    expect(doorFacts?.reason).not.toBe('');
    expect(ifcElementFacts(seen.scene, 'gibt-es-nicht')).toBeNull();
  });
});
