// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { defaultCheckRules } from '@lv-studio/check';
import { runWorkflow, readConnections, type Workflow } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { workStateFields, projectWithWorkState } from '../work-state.js';
import { STANDARD_LV_OPTIONS } from '../lv-actions.js';
import { buildRunners, type RunnerContext } from '../runners.js';
import { moduleResultsOf } from '../runners-module.js';
import { useStore } from '../store.js';
import { globalIdsFromTable } from './ifc-view.js';

const NAME = '01_Kranhafen_Modell_Stand-2026-10-05.ifc';
const TEXT = readFileSync(
  fileURLToPath(
    new NodeURL(`../../../../beispiele/kulturspeicher-kranhafen/${NAME}`, import.meta.url),
  ),
  'utf8',
);

function chain(
  defs: string[],
  wires: [string, string][],
  config: Record<string, Record<string, unknown>> = {},
): Workflow {
  const blocks = defs.map((d) => ({ id: d, definition: d, config: config[d] ?? {} }));
  // Every kind both blocks share, as a connection without ports always carried (0058).
  const connections = readConnections(blocks, wires.map(([from, to]) => ({ from, to })));
  return { id: 'w', name: 't', blocks, connections };
}

const s = () => useStore.getState();

beforeEach(() => {
  s().newProject();
});

describe('IFC-Ansicht runner', () => {
  it('draws the held model and accounts for every GlobalId a BIM-Prüfung names', async () => {
    const report = await runWorkflow(
      chain(['bim-pruefung', 'ifc-ansicht'], [['bim-pruefung', 'ifc-ansicht']], {
        'bim-pruefung': { beispiel: 'Modellqualität Grundprüfung' },
      }),
      buildRunners({
        existing: [],
        ifcModelle: [{ name: NAME, model: TEXT }],
        fileList: (id: string) => (id === 'ifc-ansicht' ? [{ name: NAME, inhalt: TEXT }] : []),
      } as unknown as RunnerContext),
    );
    expect(report.skipped).toEqual([]);
    const e = moduleResultsOf(report.outputs, report.ran);
    const a = e.ifcAnsichten[0];
    expect(a?.datei).toBe(NAME);
    expect(a?.statistik.total.total).toBeGreaterThan(0);
    expect(a?.statistik.total.exact).toBeGreaterThan(0);
    expect(a?.statistik.sentence).not.toBe('');
    expect(a?.geschosse.length).toBeGreaterThan(0);
    // Every GlobalId lands in exactly one of drawn / not drawable / unknown.
    const h = a?.hervorhebungen[0];
    expect(h?.source).toContain('BIM-Prüfung');
    expect(
      h && h.drawn.length + new Set(h.notDrawable.map((n) => n.globalId)).size + h.unknown.length,
    ).toBe(h?.globalIds);
  });

  it('says so when no model is held, and when a list has no GlobalId column', async () => {
    const empty = await runWorkflow(
      chain(['ifc-ansicht'], []),
      buildRunners({ existing: [], fileList: () => [] } as unknown as RunnerContext),
    );
    expect(empty.skipped[0]?.reason).toBe('Kein IFC-Modell im Baustein geladen.');
    expect(globalIdsFromTable({ header: ['Name'], rows: [['x']] })).toBeNull();
    expect(
      globalIdsFromTable({
        header: ['GlobalId', 'Name'],
        rows: [
          ['a', 'x'],
          ['a', 'y'],
          ['', 'z'],
        ],
      }),
    ).toEqual(['a']);
  });
});

describe('IFC-Ansicht in the store', () => {
  it('selects through selectInScene, highlights by GlobalId, keeps the selection per Spur', async () => {
    await s().blockFileLoad('ifc-ansicht', { name: NAME, inhalt: TEXT });
    const scene = s().ifcScene();
    expect(scene?.file).toBe(NAME);
    // Memoised: the same scene object for the same file.
    expect(s().ifcScene()?.scene).toBe(scene?.scene);

    s().ifcSelectionSet({ classes: ['IFCWALL'] });
    const selection = s().ifcSelectionResult();
    expect(selection?.keys.length).toBeGreaterThan(0);
    expect(selection?.keys.every((k) => scene?.scene.byKey.get(k)?.ifcClass === 'IFCWALL')).toBe(
      true,
    );

    const storey = scene?.scene.storeys[0]?.name as string;
    const plan = s().ifcGrundriss(storey);
    expect(plan?.storey).toBe(storey);
    expect(s().ifcAxo()?.faces.length).toBeGreaterThan(0);

    const wall = scene?.scene.elements.find((e) => e.ifcClass === 'IFCWALL')?.globalId as string;
    const h = s().ifcHighlightIds([wall, 'gibt-es-nicht-1234567890'], 'Test');
    expect(h?.drawn).toEqual([wall]);
    expect(h?.unknown).toEqual(['gibt-es-nicht-1234567890']);
    expect(s().ifcHighlight?.source).toBe('Test');

    // The selection travels with the Spur; the highlight does not.
    const p = projectWithWorkState(s());
    s().newProject();
    expect(s().ifcSelection.classes).toEqual([]);
    useStore.setState(
      workStateFields(p as NonNullable<typeof p>, {
        checkRules: defaultCheckRules(),
        lvOptions: STANDARD_LV_OPTIONS,
      }),
    );
    expect(s().ifcSelection.classes).toEqual(['IFCWALL']);
    expect(s().ifcHighlight).toBeNull();
  });

  it('refuses a highlight from findings when no BIM-Prüfung ran', () => {
    const r = s().ifcHighlightFromFinding();
    expect(r.ok).toBe(false);
    expect(s().ifcHighlightFromIto().ok).toBe(false);
  });
});
