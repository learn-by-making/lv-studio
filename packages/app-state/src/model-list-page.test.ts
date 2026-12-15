import { readFileSync } from 'node:fs';
import { runWorkflow, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { listeTable } from './liste-read.js';
import {
  GLOBAL_ID_FIELD,
  modelListAllColumns,
  modelListChoiceOf,
  modelListClass,
  modelListColumn,
  modelListRows,
} from './model-list-page.js';
import { buildRunners, type RunnerContext } from './runners.js';

/** The fictional Kita Sonnenhof, a cut-out: five rooms, five doors, two windows (23-character GlobalIds). */
const SONNENHOF = readFileSync(
  new URL('../../../beispiele/Modell_Sonnenhof_Ausschnitt.ifc', import.meta.url),
  'utf8',
);

/** „Modell → Liste“ reading the model. */
async function run(config: Record<string, unknown>) {
  const w: Workflow = {
    id: 'w',
    name: 't',
    blocks: [{ id: 'mli', definition: 'modell-liste', config }],
    connections: [],
  };
  return runWorkflow(
    w,
    buildRunners({
      bimRooms: [],
      ifcModelle: [{ name: 'S.ifc', model: SONNENHOF }],
    } as unknown as RunnerContext),
  );
}

describe('the page of „Modell → Liste“ (Kita Sonnenhof)', () => {
  it('Räume: no class, no fields to tick; the classes of the model with their counts', () => {
    const c = modelListChoiceOf(SONNENHOF, {});
    expect(c?.rows).toBe('raeume');
    expect(c?.klasse).toBeNull();
    expect(c?.fields).toEqual([]);
    expect(c?.types.map((t) => [t.label, t.count])).toEqual(
      expect.arrayContaining([
        ['IfcDoor', 5],
        ['IfcSpace', 5],
        ['IfcWindow', 2],
      ]),
    );
  });

  it('Türen read IfcDoor, every field of it until the planner ticks', () => {
    const c = modelListChoiceOf(SONNENHOF, { rows: 'tueren' });
    expect(c?.klasse).toBe('IFCDOOR');
    expect(c?.ticked).toBe(false);
    expect(c?.fields.length).toBeGreaterThan(3);
    expect(c?.columns).toEqual(c?.fields.map((f) => f.key));
  });

  it('ticking a column starts from the proposed ones, keeps the GlobalId first, and unticking takes it out', () => {
    const config = { rows: 'tueren' };
    const c = modelListChoiceOf(SONNENHOF, config);
    if (!c) throw new Error('no model');
    const field =
      c.fields.find((f) => f.key !== GLOBAL_ID_FIELD && f.present < f.total) ?? c.fields.at(-1);
    if (!field) throw new Error('no field');
    const ticked = modelListColumn(config, c, field.key, true);
    const after = modelListChoiceOf(SONNENHOF, ticked);
    expect(after?.ticked).toBe(true);
    expect(after?.columns[0]).toBe(GLOBAL_ID_FIELD);
    expect(after?.columns).toContain(field.key);
    const off = modelListColumn(ticked, after as NonNullable<typeof after>, field.key, false);
    expect(modelListChoiceOf(SONNENHOF, off)?.columns).not.toContain(field.key);
    expect(modelListChoiceOf(SONNENHOF, modelListAllColumns(off))?.ticked).toBe(false);
  });

  it('another class or kind of rows drops the ticks', () => {
    const c = modelListChoiceOf(SONNENHOF, { rows: 'bauteile' });
    expect(c?.klasse).toBeNull();
    const windows = modelListClass({ rows: 'bauteile' }, 'IFCWINDOW');
    expect(windows.klasse).toBe('IfcWindow');
    expect(modelListChoiceOf(SONNENHOF, windows)?.klasse).toBe('IFCWINDOW');
    const back = modelListRows(
      { ...windows, definition: { klasse: 'IFCWINDOW', spalten: [] } },
      'tueren',
    );
    expect(back).toEqual({ rows: 'tueren' });
  });

  it('the ticked columns are the Liste the block hands on, GlobalId first', async () => {
    const config = { rows: 'tueren' };
    const c = modelListChoiceOf(SONNENHOF, config);
    if (!c) throw new Error('no model');
    const name = c.fields.find((f) => f.key === 'attr:Name');
    if (!name) throw new Error('no Name');
    const report = await run(modelListColumn(config, c, 'attr:Name', true));
    const [liste] = (report.outputs.get('mli')?.list ?? []) as Parameters<typeof listeTable>[0][];
    if (!liste) throw new Error(report.skipped.map((s) => s.reason).join(' · '));
    const table = listeTable(liste);
    expect(table.header[0]).toBe('GlobalId');
    expect(table.rows).toHaveLength(5);
  });

  it('a text that is no model gives no choice', () => {
    expect(modelListChoiceOf('keine IFC-Datei', {})).toBeNull();
  });
});
