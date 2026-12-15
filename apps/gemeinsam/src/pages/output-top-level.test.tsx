// @vitest-environment jsdom
/**
 * NE16.5 (left open in NE7): „LV ausgeben“ standing directly on the top level of a project (a graph without
 * Workflow nodes), checked once after the endless loop fixed in `DispatchList`. Its page draws without a
 * project and with one; „Schreiben“ writes for real (no stand-in for the store's action), the file stands in
 * the list of „Übergabe an die AVA“, and the page settles (no redraw without end).
 */
import 'fake-indexeddb/auto';
import { type OutputPrepared, useStore } from '@lv-studio/app-state';
import { workflowKindOf } from '@lv-studio/workflow';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';
import { OutputDispatch } from './track-pages.js';

// jsdom has no object URLs; the download of the written file needs one.
Object.defineProperty(URL, 'createObjectURL', {
  value: () => 'blob:datei',
  configurable: true,
  writable: true,
});
Object.defineProperty(URL, 'revokeObjectURL', {
  value: () => undefined,
  configurable: true,
  writable: true,
});

const t = TEXTS.trackPages;
const st = useStore.getState;
afterEach(() => cleanup());

const show = () =>
  render(
    <DesignFrame value={BARE}>
      <OutputDispatch />
    </DesignFrame>,
  );

const position = (oz: string) => ({
  key: oz,
  oz,
  title: '01',
  unit: 'm²',
  source: {
    shortText: `Belag ${oz}`,
    longText: 'Linoleum 2,5 mm – vollflächig verklebt',
    quantity: 4,
  },
  unitPrice: null,
  contributions: [],
  skipped: [],
  formula: '',
  overrides: {},
  unlocked: {},
  conflicts: {},
  changes: {},
  flags: {},
});

describe('„LV ausgeben“ on the top level (NE16.5)', () => {
  it('the page draws without a project and settles', () => {
    useStore.setState({ project: null });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    show();
    expect(document.querySelector('[data-ausgabenversand]')?.textContent).toContain(t.noOutputs);
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(
      /Maximum update depth|getSnapshot should be cached/,
    );
    errors.mockRestore();
  });

  it('„Schreiben“ writes the file for real and it stands in the list', async () => {
    st().newProject();
    expect(st().workflow.blocks.some((b) => workflowKindOf(b) !== null)).toBe(false);
    expect(st().addBlockToWorkflow('lv-ausgeben')).toBeNull();
    const id = st().workflow.blocks.find((b) => b.definition === 'lv-ausgeben')?.id as string;
    expect(id).toBeTruthy();
    st().setBlockConfig(id, { formats: ['x83'] });
    const prepared: OutputPrepared = {
      kind: 'ausgabe',
      block: id,
      outputBlock: 'lv-ausgeben',
      format: 'x83',
      formatLabel: 'X83',
      lv: {
        name: 'LV',
        titles: [{ key: '01', name: 'Böden' }],
        positions: [position('01.0010'), position('01.0020')],
      },
      report: [],
      lock: null,
    };
    useStore.setState({
      runReport: {
        ran: [id],
        skipped: [],
        outputs: new Map([[id, { list: [prepared] }]]),
      } as never,
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const user = userEvent.setup();
    show();
    await user.click(
      screen.getByRole('button', {
        name: t.outputWriteOf('LV ausgeben · X83 Angebotsaufforderung'),
      }),
    );
    await waitFor(() => expect(st().project?.outputs?.length ?? 0).toBeGreaterThan(0), {
      timeout: 30000,
    });
    const file = st().project?.outputs?.[0]?.fileName as string;
    expect(file).toMatch(/\.x83$/i);
    await waitFor(() =>
      expect(document.querySelector('[data-ausgabenversand]')?.textContent).toContain(file),
    );
    expect(errors.mock.calls.flat().join(' ')).not.toMatch(
      /Maximum update depth|getSnapshot should be cached/,
    );
    errors.mockRestore();
  }, 60000);
});
