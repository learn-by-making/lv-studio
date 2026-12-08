// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import type { Room } from '@lv-studio/lv-model';
import {
  blockById,
  connectionProblem,
  readConnections,
  type Workflow,
  extraBlocks,
  isBuilt,
} from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { workStateFields, projectWithWorkState } from '../work-state.js';
import { STANDARD_LV_OPTIONS } from '../lv-actions.js';
import { useStore } from '../store.js';
import { OWN_BLOCKS_KEY, ownLibraryForget } from './own-blocks.js';

const file = (path: string) =>
  readFileSync(fileURLToPath(new NodeURL(`../../../../beispiele/${path}`, import.meta.url)));
const DOORS_BLOCK = file(
  'eigene-bausteine/buero-muster.tueren-zu-lv-1.0.0.lvbaustein.json',
).toString('utf-8');
const COVERING_BLOCK = file(
  'eigene-bausteine/buero-muster.raeume-ohne-belag-1.0.0.lvbaustein.json',
).toString('utf-8');
const DOOR_ID = 'eigen:buero-muster.tueren-zu-lv@1.0.0';
const s = () => useStore.getState();

function kette(specs: [string, string, Record<string, unknown>?][], connections: [string, string][]): Workflow {
  const blocks = specs.map(([id, definition, config]) => ({ id, definition, config: config ?? {} }));
  return {
    id: 'workflow',
    name: 'Test',
    blocks: blocks,
    connections: readConnections(blocks, connections.map(([from, to]) => ({ from, to }))),
  };
}

function room(number: string, finishFloor: string): Room {
  return {
    id: number,
    number,
    name: `Raum ${number}`,
    storey: 'EG',
    floorArea: 12,
    perimeter: 14,
    height: 2.75,
    finishFloor,
    finishWall: 'Anstrich',
    finishCeiling: 'Putz',
    finishSkirting: '',
    openingsRaw: '',
    openings: [],
    usage: '',
    note: '',
  };
}

beforeEach(() => {
  ownLibraryForget();
  useStore.setState({ ownBlockLibrary: [], ownBlocksProject: [] });
  s().newProject();
});

describe('Eigene Bausteine im Store', () => {
  it('Import über die Prüfseite: Bibliothek im eigenen Speicherschlüssel, Katalog findet den Block', () => {
    const p = s().ownBlockCheck(DOORS_BLOCK);
    expect(p.ok && p.keinCode).toContain('Enthält keinen Programmcode');
    expect(s().ownBlockLibrary).toHaveLength(0);
    expect(s().ownBlockImport(DOORS_BLOCK).ok).toBe(true);
    expect(localStorage.getItem(OWN_BLOCKS_KEY)).toContain(
      'lvstudio-bausteinbibliothek/1',
    );
    const d = blockById(DOOR_ID);
    expect([d?.name, d && isBuilt(d), d?.inputs, d?.outputs]).toEqual([
      'Türliste → LV (Büro-Variante)',
      true,
      ['list'],
      ['positions'],
    ]);
    expect(extraBlocks().map((b) => b.id)).toEqual([DOOR_ID]);
    // connectionProblem works unchanged: positions fit the LV, not the room-list input.
    const wf = kette(
      [
        ['t', DOOR_ID],
        ['lv', 'lv'],
        ['fg', 'flaechengewerke'],
      ],
      [],
    );
    expect(connectionProblem(wf, 't', 'lv')).toBeNull();
    expect(connectionProblem(wf, 't', 'fg')).toContain('liefert Positionen');
  });

  it('läuft über den einen Ausführungsweg: Datei im Baustein → Positionen → LV-Baustein', async () => {
    s().ownBlockImport(DOORS_BLOCK);
    useStore.setState({
      workflow: kette(
        [
          ['t', DOOR_ID],
          ['lv', 'lv'],
        ],
        [['t', 'lv']],
      ),
    });
    await s().blockFileLoad(
      DOOR_ID,
      {
        name: 'Tuerliste_Sonnenhof_EG.csv',
        inhalt: new Uint8Array(file('Tuerliste_Sonnenhof_EG.csv')),
      },
      { instanceId: 't' },
    );
    await s().generateLv();
    const pos = s().project?.positions ?? [];
    const own = pos.filter((p) => p.key.startsWith('eigen:buero-muster.tueren-zu-lv:'));
    expect(own.length).toBeGreaterThan(0);
    expect(
      own.every((p) =>
        p.formula.includes('aus eigenem Baustein Türliste → LV (Büro-Variante) v1.0.0'),
      ),
    ).toBe(true);
    const run = s().ownBlockRuns[0]?.run;
    expect(run?.rowsIn).toBe(52);
    // Fenstertüren have no rule: reported, not invented.
    expect(run?.discarded.filter((v) => v.reason.startsWith('keine Regel trifft zu'))).toHaveLength(
      6,
    );
    // The Fabrikat column is never ticked: no product name in any text.
    expect(own.some((p) => p.source.longText.includes('Musterwerk'))).toBe(false);
  });

  it('die Projektkopie reist im Arbeitsstand mit; ohne Definition „Baustein fehlt"', () => {
    s().ownBlockImport(DOORS_BLOCK);
    const r = s().ownBlockInsert('buero-muster.tueren-zu-lv');
    expect(r.ok).toBe(true);
    const project = projectWithWorkState(s());
    expect(JSON.stringify(project?.workState)).toContain('"ownBlocks"');
    // Another machine: empty library, the project brings the definition.
    s().ownBlockRemove('buero-muster.tueren-zu-lv');
    useStore.setState({ ownBlocksProject: [] });
    expect(blockById(DOOR_ID)?.name).toBe('Baustein fehlt: buero-muster.tueren-zu-lv v1.0.0');
    const missing = blockById(DOOR_ID);
    expect(missing && isBuilt(missing)).toBe(false);
    useStore.setState(
      workStateFields(project as NonNullable<typeof project>, {
        checkRules: s().checkRules,
        lvOptions: STANDARD_LV_OPTIONS,
      }),
    );
    const found = blockById(DOOR_ID);
    expect(found && isBuilt(found)).toBe(true);
    expect(s().ownBlocksMissing()).toEqual([]);
  });

  it('ein Update wird angeboten und erst auf Wunsch übernommen', () => {
    s().ownBlockImport(DOORS_BLOCK);
    const r = s().ownBlockInsert('buero-muster.tueren-zu-lv');
    const created = DOORS_BLOCK.replace('"version": "1.0.0"', '"version": "1.1.0"');
    expect(s().ownBlockImport(created).ok).toBe(false);
    expect(s().ownBlockCheck(created)).toMatchObject({ status: 'update', uebernehmbar: true });
    expect(s().ownBlockImport(created, true).ok).toBe(true);
    const a = s().ownBlockUpdates();
    expect(a).toEqual([
      {
        instance: r.instanceId,
        id: 'buero-muster.tueren-zu-lv',
        name: 'Türliste → LV (Büro-Variante)',
        from: '1.0.0',
        to: '1.1.0',
      },
    ]);
    // Still the old version until the planner switches.
    expect(s().workflow.blocks.find((b) => b.id === r.instanceId)?.definition).toBe(DOOR_ID);
    expect(s().ownBlockUpdate(r.instanceId as string).ok).toBe(true);
    expect(s().workflow.blocks.find((b) => b.id === r.instanceId)?.definition).toBe(
      'eigen:buero-muster.tueren-zu-lv@1.1.0',
    );
    // The project carries both nothing more and nothing less than it uses.
    const copy = projectWithWorkState(s())?.workState as {
      ownBlocks?: { version: string }[];
    };
    expect(copy.ownBlocks?.map((b) => b.version)).toEqual(['1.1.0']);
  });

  it('ein eigener Prüfbaustein liefert Befunde und ändert nichts', async () => {
    s().ownBlockImport(COVERING_BLOCK);
    const id = 'eigen:buero-muster.raeume-ohne-belag@1.0.0';
    useStore.setState({
      rooms: [room('0.01', 'Fliesen'), room('0.02', ''), room('0.03', 'Linoleum')],
      workflow: kette(
        [
          ['liste', 'liste', { listType: 'raeume' }],
          ['p', id],
        ],
        [['liste', 'p']],
      ),
    });
    const before = s().project?.positions.length;
    await s().generateLv();
    const run = s().ownBlockRuns[0]?.run;
    expect(run?.findings?.map((b) => b.text)).toEqual([
      'Raum 0.02 Raum 0.02: kein Bodenbelag angegeben',
    ]);
    expect(run?.findings?.[0]?.evidence.length).toBeGreaterThan(1);
    expect(s().project?.positions.length).toBe(before);
  });
});
