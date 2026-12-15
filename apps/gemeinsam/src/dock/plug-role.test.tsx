// @vitest-environment jsdom
/**
 * NE14: the Rolle of a plug of IN on screen — in words under the ports of IN in the Baukasten, and chosen in
 * the plug list of IN („Eigenschaften“ of IN). Fictional files only.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { readPlugs, type Workflow } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { KitGraph } from './graph.js';
import { PlugSettings } from './plug-settings.js';

const t = TEXTS.node;

const LEVEL: Workflow = {
  id: 'rollen-test',
  name: 'Angebote vergleichen',
  blocks: [
    {
      id: 'eingang',
      definition: 'eingang',
      config: {
        plugs: [
          { kind: 'lv', source: { file: 'LV_erfunden.X83' }, role: 'ausschreibung' },
          { kind: 'lv', source: { file: 'Angebot_Nord_erfunden.X84' }, role: 'angebot' },
          { kind: 'lv', source: { file: 'Angebot_Sued_erfunden.X84' } },
        ],
      },
    },
    { id: 'preisspiegel', definition: 'preisspiegel', config: {} },
  ],
  connections: [],
};

beforeEach(() => {
  useStore.getState().newProject();
  useStore.setState({ workflow: LEVEL, kitPath: [] });
  useStack.setState({ stack: { tracks: [{ id: 's1', phase: 'vergabe', trade: null }] } as never, activeTrack: 's1' });
});
afterEach(() => {
  cleanup();
  useStack.setState({ stack: null, activeTrack: null });
});

describe('the Rolle of a plug on screen', () => {
  it('stands in words under the ports of IN in the Baukasten, one line per plug that has one', () => {
    render(
      <DesignFrame value={BARE}>
        <KitGraph />
      </DesignFrame>,
    );
    const lines = [...document.querySelectorAll('[data-node="eingang"] [data-kn-rolle]')];
    expect(lines.map((l) => [l.getAttribute('data-kn-rolle'), l.textContent])).toEqual([
      ['ausschreibung', t.plugRoleLine('LV_erfunden.X83', 'Ausschreibungs-LV')],
      ['angebot', t.plugRoleLine('Angebot_Nord_erfunden.X84', 'Angebot')],
    ]);
    expect(document.querySelector('[data-node="preisspiegel"] [data-kn-rollen]')).toBeNull();
  });

  it('is chosen in the plug list of IN from the four words, or none', () => {
    render(
      <DesignFrame value={BARE}>
        <PlugSettings id="eingang" />
      </DesignFrame>,
    );
    const choice = document.querySelector('[data-kp-stecker-rolle="2"] select') as HTMLSelectElement;
    expect([...choice.options].map((o) => o.textContent)).toEqual(['Standard', 'Ausschreibungs-LV', 'Angebot', 'Vorlagen-LV', 'Vergleichs-LV']);
    act(() => void fireEvent.change(choice, { target: { value: 'angebot' } }));
    const plugs = readPlugs(useStore.getState().workflow.blocks[0]?.config ?? {});
    expect(plugs.map((p) => p.role ?? null)).toEqual(['ausschreibung', 'angebot', 'angebot']);
  });
});
