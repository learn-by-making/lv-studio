// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { type OutputPrepared, useStore } from '@lv-studio/app-state';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from './design.js';
import { OutputDispatch } from './track-pages.js';
import { BARE } from './test-design.js';
import { TEXTS } from './texts.js';

const t = TEXTS.trackPages;
const st = useStore.getState;

beforeEach(() => {
  st().newProject();
});
afterEach(() => cleanup());

function show() {
  render(
    <DesignFrame value={BARE}>
      <OutputDispatch />
    </DesignFrame>,
  );
}

describe('Ausgabe-Bausteine on the export page', () => {
  it('without one in the workflow the page is as before', () => {
    show();
    expect(document.querySelector('[data-ausgabe-bausteine]')).toBeNull();
    expect(document.querySelector('[data-ausgabenversand]')).not.toBeNull();
  });

  it('a block that has not run says so and cannot write; a planned format is named', async () => {
    st().addBlockToWorkflow('tabelle-gaeb');
    const id = st().workflow.blocks.find((b) => b.definition === 'tabelle-gaeb')?.id as string;
    st().setBlockConfig(id, { format: 'x86' });
    useStore.setState({ runReport: null });
    show();
    const part = document.querySelector(`[data-ausgabe-baustein="${id}"]`) as HTMLElement;
    expect(part.textContent).toContain(t.outputNotRun);
    expect(part.textContent).toContain('Der Exporter kann X86');
    expect(
      (
        screen.getByRole('button', {
          name: t.outputWriteOf('GAEB schreiben'),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    st().removeBlockFromWorkflow(id);
  });

  it('„Schreiben“ calls the store action, and only the click does', async () => {
    const user = userEvent.setup();
    st().addBlockToWorkflow('pdf-schreiben');
    const id = st().workflow.blocks.find((b) => b.definition === 'pdf-schreiben')?.id as string;
    const p: OutputPrepared = {
      kind: 'ausgabe',
      block: id,
      outputBlock: 'pdf-schreiben',
      format: 'bieter',
      formatLabel: 'Bieter-PDF (ohne Preise)',
      report: ['3 Positionen — Bieter-PDF (ohne Preise).'],
      lock: null,
    };
    useStore.setState({
      runReport: { ran: [id], skipped: [], outputs: new Map([[id, { list: [p] }]]) } as never,
    });
    const write = vi.fn(async (_: string) => ({ ok: true as const, text: 'geschrieben' }));
    useStore.setState({ outputWrite: write });
    show();
    expect(document.querySelector(`[data-ausgabe-baustein="${id}"]`)?.textContent).toContain(
      '3 Positionen',
    );
    expect(write).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: t.outputWriteOf('PDF schreiben') }));
    expect(write).toHaveBeenCalledWith(id);
    st().removeBlockFromWorkflow(id);
  });

  it('GAEB with positions without quantity: a warning names them, „Schreiben“ only after the override', async () => {
    const user = userEvent.setup();
    st().addBlockToWorkflow('tabelle-gaeb');
    const id = st().workflow.blocks.find((b) => b.definition === 'tabelle-gaeb')?.id as string;
    const position = (oz: string, missing: boolean) => ({
      key: oz,
      oz,
      title: '01',
      unit: 'm²',
      source: { shortText: `Belag ${oz}`, longText: '', quantity: missing ? 0 : 4 },
      unitPrice: null,
      contributions: [],
      skipped: [],
      formula: '',
      overrides: {},
      unlocked: {},
      conflicts: {},
      changes: {},
      flags: {},
      ...(missing ? { quantityMissing: true } : {}),
    });
    const p = (missing: boolean): OutputPrepared => ({
      kind: 'ausgabe',
      block: id,
      outputBlock: 'tabelle-gaeb',
      format: 'x83',
      formatLabel: 'X83',
      lv: { name: 'LV', titles: [{ key: '01', name: 'Böden' }], positions: [position('1.01.0010', false), position('1.01.0020', missing)] },
      report: [],
      lock: null,
    });
    const run = (missing: boolean) =>
      useStore.setState({ runReport: { ran: [id], skipped: [], outputs: new Map([[id, { list: [p(missing)] }]]) } as never });
    const write = vi.fn(async (_: string, __?: { allowMissingQuantity?: boolean }) => ({ ok: true as const, text: 'geschrieben' }));
    useStore.setState({ outputWrite: write });
    run(true);
    show();
    const part = document.querySelector(`[data-ausgabe-baustein="${id}"]`) as HTMLElement;
    expect(part.querySelector('[data-missing-quantity]')?.textContent).toContain('1 Position ohne Menge: 1.01.0020 Belag 1.01.0020');
    const button = screen.getByRole('button', { name: t.outputWriteOf('GAEB schreiben') }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await user.click(screen.getByLabelText(t.outputAllowMissingQuantity));
    expect(button.disabled).toBe(false);
    await user.click(button);
    expect(write).toHaveBeenCalledWith(id, { allowMissingQuantity: true });
    cleanup();
    // All quantities there: no warning, no override.
    run(false);
    show();
    expect(document.querySelector('[data-missing-quantity]')).toBeNull();
    await user.click(screen.getByRole('button', { name: t.outputWriteOf('GAEB schreiben') }));
    expect(write).toHaveBeenLastCalledWith(id);
    st().removeBlockFromWorkflow(id);
  });
});
