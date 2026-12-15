// @vitest-environment jsdom
/**
 * The page of „Übernehmen“ by the rule (NE8.3) on the fictional reference LV of Bürohaus Lindenhof at IN:
 * the step Markieren, what arrived and the template left, what goes out right; a decision writes the mark.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { adoptDecisionOf, useStore } from '@lv-studio/app-state';
import { blockAt, type Workflow } from '@lv-studio/workflow';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { resetBlockSteps } from '../dock/block-steps.js';
import { SharedPage } from '../pages.js';

const NAME = '09_Referenz-LV_Bodenbelag_Lindenhof.X82';
const TEXT = readFileSync(
  fileURLToPath(new NodeURL(`../../../../beispiele/lindenhof/${NAME}`, import.meta.url)),
  'utf8',
);
const RID = 'wf/ueb';

function load(file: boolean): void {
  const inside: Workflow = {
    id: 'wf',
    name: 'wf',
    blocks: [
      {
        id: 'eingang',
        definition: 'eingang',
        config: { plugs: [file ? { kind: 'lv', source: { file: NAME } } : { kind: 'lv' }] },
      },
      { id: 'ueb', definition: 'uebernehmen-bewerten', config: {} },
    ],
    connections: [{ from: 'eingang', fromPort: 'lv', to: 'ueb', toPort: 'lv', plug: 0 }],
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
  });
}

function page(): void {
  render(
    <DesignFrame value={BARE}>
      <SharedPage
        id="uebernehmen"
        title=""
        table={{} as never}
        toLv={() => undefined}
        block={RID}
      />
    </DesignFrame>,
  );
}

const config = () => blockAt(useStore.getState().workflow, RID)?.config ?? {};

beforeEach(() => resetBlockSteps());
afterEach(() => cleanup());

describe('the page of „Übernehmen“', () => {
  it('has the step Markieren, what arrived and the template left, what goes out right', () => {
    load(true);
    page();
    expect(
      [...document.querySelectorAll('[data-block-step]')].map((x) =>
        x.getAttribute('data-block-step'),
      ),
    ).toEqual(['Markieren']);
    const left = document.querySelector('[data-block-step-half="1"]');
    expect(left?.querySelector(`[data-block-arrived="${RID}"]`)).toBeTruthy();
    expect(left?.querySelector(`[data-adopt-template="${NAME}"]`)).toBeTruthy();
    expect(
      document.querySelector(`[data-block-step-half="2"] [data-block-out="${RID}"]`),
    ).toBeTruthy();
    // Nothing chosen yet: every position is open.
    const open = document.querySelectorAll('[data-adopt-now="offen"]').length;
    expect(open).toBeGreaterThan(5);
    expect(document.querySelector('[data-adopt-counts]')?.getAttribute('data-adopt-counts')).toBe(
      `0/0/0/${open}`,
    );
  });

  it('a decision marks the position; a second click on it takes it back', () => {
    load(true);
    page();
    const row = document.querySelector('[data-adopt-decision]') as HTMLElement;
    const key = row.getAttribute('data-adopt-decision') as string;
    fireEvent.click(row.querySelector('[data-adopt-choice="uebernehmen"]') as Element);
    expect(adoptDecisionOf(config(), NAME, key)).toBe('uebernehmen');
    const again = document.querySelector(`[data-adopt-decision="${key}"]`) as HTMLElement;
    expect(again.getAttribute('data-adopt-now')).toBe('uebernehmen');
    expect(
      again.querySelector('[data-adopt-choice="uebernehmen"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
    fireEvent.click(again.querySelector('[data-adopt-choice="uebernehmen"]') as Element);
    expect(adoptDecisionOf(config(), NAME, key)).toBeNull();
  });

  it('without a template says so in a word; what to do is its tooltip (NF8b)', () => {
    load(false);
    page();
    const missing = document.querySelector('[data-adopt-missing]');
    expect(missing?.textContent).toBe('Keine Vorlage');
    expect(missing?.getAttribute('title')).toMatch(/an IN ein LV als GAEB-Datei laden/i);
    expect(document.querySelector('[data-adopt-template]')).toBeNull();
  });
});
