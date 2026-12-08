// @vitest-environment jsdom
import { lvStale, refreshAll, useStore } from '@lv-studio/app-state';
import { cleanup, render } from '@testing-library/react';
import { defaultWorkflow, setPosition, collapse } from '@lv-studio/workflow';
import { afterEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './controls/design.js';
import { importFile, loadIntoBlock, loadWorkflowFile, type MotorServices, setMotor, setRoomMapping, workflowFile } from './motor.js';
import { BARE } from './controls/test-design.js';

afterEach(() => cleanup());

function services(name: string, said: string[]): MotorServices {
  return {
    reportMessage: (t) => said.push(`${name}: ${t}`),
    recalculate: async () => undefined,
    projectEnsure: () => {
      if (!useStore.getState().project) useStore.getState().newProject();
    },
    openProjectFile: async () => undefined,
    lvChanged: () => undefined,
    fileQuestions: (f) => {
      if (f) said.push(`${name} fragt: ${f.name}`);
    },
  };
}

describe('shared actions', () => {
  it('the layout on screen answers, not the one loaded last', async () => {
    const said: string[] = [];
    setMotor(services('geladen', said));
    render(<DesignFrame value={{ ...BARE, motor: services('sichtbar', said) }}>{null}</DesignFrame>);
    await importFile(new File(['x'], 'plan.dwg'));
    expect(said).toHaveLength(1);
    expect(said[0]).toMatch(/^sichtbar: plan\.dwg: diese Dateiart/);
  });
});

describe('the workflow file (0058)', () => {
  it('carries where the nodes sit and the workflow inside a Workflow node, and reads back the same', async () => {
    setMotor(services('x', []));
    const r = collapse(setPosition(defaultWorkflow(), 'lv', { x: 500, y: 60 }), ['flaechengewerke'], 'Flächen');
    if (!r.ok) throw new Error(r.reason);
    useStore.setState({ workflow: r.workflow });
    const file = workflowFile();
    expect(JSON.parse(file).version).toBe(2);
    useStore.setState({ workflow: defaultWorkflow() });
    expect(await loadWorkflowFile(file)).toBeNull();
    const w = useStore.getState().workflow;
    expect(w.positions).toEqual({ lv: { x: 500, y: 60 } });
    expect(w.blocks.map((b) => b.id)).toEqual(['liste', 'workflow', 'lv']);
    expect(w.connections).toEqual(r.workflow.connections);
    expect(w.blocks[1]?.config).toEqual(r.workflow.blocks[1]?.config);
  });
});

describe('loading does not recalculate', () => {
  const st = () => useStore.getState();
  const ROOMS = ['Nr;Bezeichnung;Geschoss;Fläche m²;Umfang m;Höhe m', 'E.01;Büro;EG;20,00;18,00;2,75', 'E.02;Flur;EG;12,00;16,00;2,75', ''].join(String.fromCharCode(10));

  it('a room list, its mapping and a block file: the source block runs, the LV stays until the update', async () => {
    let recalculated = 0;
    setMotor({ ...services('x', []), recalculate: async () => {
        recalculated++;
      },
    });
    st().newProject();
    await importFile(new File([ROOMS], 'Raumliste.csv'), 'raumliste');
    // The first room list of an empty project makes no LV; the „Liste“ of Räume that reads it runs.
    expect(st().project?.positions).toEqual([]);
    expect(st().runReport?.ran).toEqual(['liste']);
    await refreshAll();
    const lv = structuredClone(st().project?.positions);
    expect(lv?.length).toBeGreaterThan(0);
    expect(lvStale().stale).toBe(false);

    await setRoomMapping('Umfang m', '');
    expect(st().project?.positions).toEqual(lv);
    expect(lvStale().stale).toBe(true);
    await refreshAll();
    const lv2 = structuredClone(st().project?.positions);

    const id = await loadIntoBlock('herstellertexte-neutralisieren', { name: 'Text.txt', inhalt: 'Fassung A' });
    expect(st().runReport?.ran.filter((rid) => !st().runReport?.reused?.includes(rid))).toEqual([id]);
    expect(st().project?.positions).toEqual(lv2);
    expect(recalculated).toBe(0);
  });

  it('the message after a load says what the line above the LV says', async () => {
    const said: string[] = [];
    setMotor(services('x', said));
    st().newProject();
    // No LV yet: the line offers „LV erzeugen“, and so does the message.
    await importFile(new File([ROOMS], 'Raumliste.csv'), 'raumliste');
    expect(said.at(-1)).toBe('x: Raumliste.csv: als Raumliste gelesen. Noch kein LV: „LV erzeugen“ rechnet es.');
    await refreshAll();
    expect(lvStale().stale).toBe(false);
    // A new room list behind a current LV: the line says „nicht aktuell“, the message never „aktuell“.
    await importFile(new File([ROOMS.replace('20,00', '22,00')], 'Raumliste-B.csv'), 'raumliste');
    expect(lvStale().stale).toBe(true);
    expect(said.at(-1)).toBe('x: Raumliste-B.csv: als Raumliste gelesen. Das LV muss neu gerechnet werden.');
    expect(said.join(' ')).not.toContain('Das LV ist aktuell');
  });
});
