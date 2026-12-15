// @vitest-environment jsdom
/**
 * The page of „Vergabeterminplan“ by the rule (NE8.6) on the fictional Bauzeitenplan of the Grundschule Am
 * Weidengrund: the step Termine, what arrived, the Stichtag and the report left, the dates per Los right.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { buildRunners, useStore } from '@lv-studio/app-state';
import { blockAt, runWorkflow, type Workflow } from '@lv-studio/workflow';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { resetBlockSteps } from '../dock/block-steps.js';
import { SharedPage } from '../pages.js';

const NAME = '03_Bauzeitenplan_Weidengrund_Stand-2026-10-01.xlsx';
const FILE = {
  name: NAME,
  inhalt: new Uint8Array(
    readFileSync(
      fileURLToPath(
        new NodeURL(`../../../../beispiele/grundschule-weidengrund/${NAME}`, import.meta.url),
      ),
    ),
  ),
};

async function load(file: boolean): Promise<void> {
  const workflow: Workflow = {
    id: 'w',
    name: 'w',
    blocks: [{ id: 'vtp', definition: 'vergabeterminplan', config: { heute: '2026-10-21' } }],
    connections: [],
  };
  const report = await runWorkflow(
    workflow,
    buildRunners({ fileList: () => (file ? [FILE] : []) } as unknown as Parameters<
      typeof buildRunners
    >[0]),
  );
  useStore.setState({ workflow, blockFiles: file ? { vtp: [FILE] } : {}, runReport: report });
}

function page(): void {
  render(
    <DesignFrame value={BARE}>
      <SharedPage
        id="vergabeterminplan"
        title=""
        table={{} as never}
        toLv={() => undefined}
        block="vtp"
      />
    </DesignFrame>,
  );
}

beforeEach(() => resetBlockSteps());
afterEach(() => cleanup());

describe('the page of „Vergabeterminplan“', () => {
  it('shows the dates per Los right, the Stichtag and the report left', async () => {
    await load(true);
    page();
    expect(
      [...document.querySelectorAll('[data-block-step]')].map((x) =>
        x.getAttribute('data-block-step'),
      ),
    ).toEqual(['Termine']);
    const left = document.querySelector('[data-block-step-half="1"]');
    expect(left?.querySelector('[data-block-arrived="vtp"]')).toBeTruthy();
    expect(left?.querySelector('[data-vtp-heute]')?.getAttribute('data-vtp-heute')).toBe(
      '2026-10-21',
    );
    expect(left?.querySelector('[data-vtp-bericht]')?.textContent).toContain(NAME);
    const plan = document.querySelector('[data-block-step-half="2"] [data-vtp-plan]');
    expect(Number(plan?.getAttribute('data-vtp-plan'))).toBeGreaterThan(0);
    expect(plan?.querySelectorAll('[data-vtp-los] table').length).toBeGreaterThan(0);
    expect(blockAt(useStore.getState().workflow, 'vtp')).toBeTruthy();
  });

  it('without a Bauzeitenplan says why in words; no plan is drawn', async () => {
    await load(false);
    page();
    expect(document.querySelector('[data-vtp-missing]')?.textContent).toContain(
      'Kein Bauzeitenplan',
    );
    expect(document.querySelector('[data-vtp-plan]')).toBeNull();
  });
});
