// @vitest-environment jsdom
/**
 * The page of „LV-Vergleich“ by the rule (NE8.4) on two fictional LVs of the Atelierhaus Alte Glashütte: the step
 * Vergleich, links and rechts left with the counts, the Befunde right, one per difference with its OZ.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { buildRunners, useStore } from '@lv-studio/app-state';
import { blockAt, runWorkflow, type Workflow } from '@lv-studio/workflow';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { closeHint, FloatingHint, setHintsOn } from '../controls/hint.js';
import { BARE } from '../controls/test-design.js';
import { resetBlockSteps } from '../dock/block-steps.js';
import { SharedPage } from '../pages.js';

const read = (name: string) =>
  readFileSync(
    fileURLToPath(
      new NodeURL(`../../../../beispiele/atelierhaus-glashuette/${name}`, import.meta.url),
    ),
    'utf8',
  );
const LEFT = '02_Eigenes-Standard-LV_Maler.X81';
const RIGHT = '03_Fremd-LV_Bodenbelag_Glashuette.X81';
const FILES = [
  { name: LEFT, inhalt: read(LEFT) },
  { name: RIGHT, inhalt: read(RIGHT) },
];

async function load(files: typeof FILES, run: boolean): Promise<void> {
  const workflow: Workflow = {
    id: 'w',
    name: 'w',
    blocks: [{ id: 'lvv', definition: 'lv-vergleich', config: {} }],
    connections: [],
  };
  const report = run
    ? await runWorkflow(
        workflow,
        buildRunners({ fileList: () => files } as unknown as Parameters<typeof buildRunners>[0]),
      )
    : null;
  useStore.setState({ workflow, blockFiles: { lvv: files }, runReport: report });
}

function page(): void {
  render(
    <DesignFrame value={BARE}>
      <SharedPage
        id="lv-vergleich"
        title=""
        table={{} as never}
        toLv={() => undefined}
        block="lvv"
      />
    </DesignFrame>,
  );
}

beforeEach(() => resetBlockSteps());
afterEach(() => cleanup());

describe('the page of „LV-Vergleich“', () => {
  it('compares the two LVs by itself and gives every difference as a Befund with its OZ', async () => {
    await load(FILES, true);
    page();
    expect(
      [...document.querySelectorAll('[data-block-step]')].map((x) =>
        x.getAttribute('data-block-step'),
      ),
    ).toEqual(['Vergleich']);
    const counts = document
      .querySelector('[data-lv-comparison-counts]')
      ?.getAttribute('data-lv-comparison-counts');
    expect(counts).toMatch(/^\d+\/\d+\/\d+\/\d+$/);
    const out = document.querySelector(
      '[data-block-step-half="2"] [data-block-out-port="findings"]',
    );
    expect(out?.getAttribute('data-block-out-state')).toBe('werte');
    const items = out?.querySelectorAll('[data-block-out-findings] li') ?? [];
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]?.getAttribute('data-severity')).toBe('hinweis');
  });

  it('links and rechts are chosen among the LVs it has; the choice is the config', async () => {
    await load(FILES, false);
    page();
    const selects = document.querySelectorAll('[data-lv-comparison-choice] select');
    expect(selects).toHaveLength(2);
    fireEvent.change(selects[0] as Element, { target: { value: RIGHT } });
    fireEvent.change(selects[1] as Element, { target: { value: LEFT } });
    const config = blockAt(useStore.getState().workflow, 'lvv')?.config;
    expect(config).toMatchObject({ links: RIGHT, rechts: LEFT });
  });

  it('with one LV it says that a second is needed; nothing goes out but in words', async () => {
    await load(FILES.slice(0, 1), false);
    page();
    const missing = document.querySelector('[data-lv-comparison-missing]');
    expect(missing?.textContent).toBe('Nur ein LV');
    expect(missing?.getAttribute('title')).toContain('zwei');
    expect(
      document.querySelector('[data-block-out-port]')?.getAttribute('data-block-out-state'),
    ).toBe('kein-lauf');
  });

  it('the same LV on both sides stays a state word; the hint comes at the choice, silent with hints off (NF8b)', async () => {
    await load(FILES, false);
    act(() => setHintsOn(true));
    render(<FloatingHint words={{ label: 'Hinweis', hide: 'ausblenden', hideTip: '', hideAll: 'alle ausblenden', hideAllTip: '' }} />);
    page();
    const choose = (i: number, value: string) => {
      const selects = document.querySelectorAll('[data-lv-comparison-choice] select');
      act(() => void fireEvent.change(selects[i] as Element, { target: { value } }));
    };
    choose(0, LEFT);
    expect(document.querySelector('[data-hint]')).toBeNull();
    choose(1, LEFT);
    expect(document.querySelector('[data-lv-comparison-choice]')?.textContent).toContain('Links und rechts dasselbe LV');
    const hint = document.querySelector('[data-hint="lv-vergleich.dasselbe-lv"]');
    expect(hint?.querySelector('[data-hint-text]')?.textContent).toMatch(/Eine Seite anders wählen/);
    act(() => closeHint());
    act(() => setHintsOn(false));
    choose(1, RIGHT);
    choose(1, LEFT);
    expect(document.querySelector('[data-hint]')).toBeNull();
    act(() => setHintsOn(true));
  });
});
