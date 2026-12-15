// @vitest-environment jsdom
/**
 * The page of „Modell → Liste“ by the rule (NE8.2) on the fictional Kita Sonnenhof: Zeilen and Spalten on top,
 * what arrived and the choice left, the Liste right; a choice writes the block's config.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { useStore } from '@lv-studio/app-state';
import { blockAt, type Workflow } from '@lv-studio/workflow';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { placeSteps, resetBlockSteps } from '../dock/block-steps.js';
import { SharedPage } from '../pages.js';

const NAME = 'Modell_Sonnenhof_Ausschnitt.ifc';
const TEXT = readFileSync(
  fileURLToPath(new NodeURL(`../../../../beispiele/${NAME}`, import.meta.url)),
  'utf8',
);
const RID = 'wf/mli';

function load(file: boolean, config: Record<string, unknown> = {}): void {
  const inside: Workflow = {
    id: 'wf',
    name: 'wf',
    blocks: [
      {
        id: 'eingang',
        definition: 'eingang',
        config: { plugs: [file ? { kind: 'model', source: { file: NAME } } : { kind: 'model' }] },
      },
      { id: 'mli', definition: 'modell-liste', config },
    ],
    connections: [{ from: 'eingang', fromPort: 'model', to: 'mli', toPort: 'model', plug: 0 }],
  };
  useStore.setState({
    workflow: {
      id: 'w',
      name: 'w',
      blocks: [{ id: 'wf', definition: 'workflow', config: { workflow: inside } }],
      connections: [],
    },
    blockFiles: file ? { eingang: [{ name: NAME, inhalt: TEXT }] } : {},
    runReport: null,
    ifcSource: null,
  });
}

function page(): void {
  render(
    <DesignFrame value={BARE}>
      <SharedPage
        id="modell-liste"
        title=""
        table={{} as never}
        toLv={() => undefined}
        block={RID}
      />
    </DesignFrame>,
  );
}

const config = () => blockAt(useStore.getState().workflow, RID)?.config ?? {};

beforeEach(() => {
  resetBlockSteps();
  // Both steps side by side, so both choices are on the page.
  placeSteps({ art: 'neben' });
});
afterEach(() => cleanup());

describe('the page of „Modell → Liste“', () => {
  it('has the steps Zeilen and Spalten, what arrived left and the Liste right', () => {
    load(true);
    page();
    const tabs = [...document.querySelectorAll('[data-block-step-tab]')].map((t) =>
      t.getAttribute('data-block-step-tab'),
    );
    expect(tabs).toEqual(['Zeilen', 'Spalten']);
    const halves = document.querySelectorAll('[data-block-step-half="1"]');
    expect(halves[0]?.querySelector(`[data-block-arrived="${RID}"]`)).toBeTruthy();
    expect(halves[0]?.textContent).toContain(NAME);
    expect(
      document.querySelector(`[data-block-step-half="2"] [data-block-out="${RID}"]`),
    ).toBeTruthy();
    expect(
      document.querySelector('[data-model-list-rows]')?.getAttribute('data-model-list-rows'),
    ).toBe('raeume');
  });

  it('choosing Türen writes the rows; their fields are offered with their coverage, a tick chooses the columns', () => {
    load(true);
    page();
    const select = document.querySelector('[data-model-list-rows] select') as HTMLSelectElement;
    fireEvent.change(select, { target: { value: 'tueren' } });
    expect(config().rows).toBe('tueren');
    expect(
      document.querySelector('[data-model-list-columns]')?.getAttribute('data-model-list-columns'),
    ).toBe('alle');
    const field = document.querySelector(
      '[data-model-list-field="attr:Name"] input',
    ) as HTMLInputElement;
    expect(field.checked).toBe(true);
    fireEvent.click(field);
    const definition = config().definition as { klasse: string; spalten: string[] };
    expect(definition.klasse).toBe('IFCDOOR');
    expect(definition.spalten[0]).toBe('attr:GlobalId');
    expect(definition.spalten).not.toContain('attr:Name');
    expect(
      document.querySelector('[data-model-list-columns]')?.getAttribute('data-model-list-columns'),
    ).toBe('gewaehlt');
    fireEvent.click(document.querySelector('[data-model-list-all]') as Element);
    expect(config().definition).toBeUndefined();
  });

  it('without a model says so in words and lets nothing be chosen', () => {
    load(false);
    page();
    expect(document.querySelector('[data-model-list-missing]')?.getAttribute('title')).toBe(TEXTS.modelList.noModelTip);
    expect(document.querySelector('[data-model-list-missing]')?.textContent).toBe(
      TEXTS.modelList.noModel,
    );
    expect(document.querySelector('[data-model-list-rows]')).toBeNull();
    expect(
      document.querySelector('[data-block-out-state]')?.getAttribute('data-block-out-state'),
    ).toBe('kein-lauf');
  });
});
