// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { type OutputPrepared, useStore } from '@lv-studio/app-state';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { OutputDispatch } from './track-pages.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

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
    st().addBlockToWorkflow('lv-ausgeben');
    const id = st().workflow.blocks.find((b) => b.definition === 'lv-ausgeben')?.id as string;
    st().setBlockConfig(id, { formats: ['x86'] });
    useStore.setState({ runReport: null });
    show();
    const part = document.querySelector(`[data-ausgabe-baustein="${id}"]`) as HTMLElement;
    expect(part.textContent).toContain(t.outputNotRun);
    expect(part.textContent).toContain('Der Exporter kann X86');
    expect(
      (
        screen.getByRole('button', {
          name: t.outputWriteOf('LV ausgeben · X86 Auftrag'),
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    st().removeBlockFromWorkflow(id);
  });

  it('„Schreiben“ calls the store action, and only the click does', async () => {
    const user = userEvent.setup();
    st().addBlockToWorkflow('lv-ausgeben');
    const id = st().workflow.blocks.find((b) => b.definition === 'lv-ausgeben')?.id as string;
    st().setBlockConfig(id, { formats: ['bieter'] });
    const p: OutputPrepared = {
      kind: 'ausgabe',
      block: id,
      outputBlock: 'lv-ausgeben',
      format: 'bieter',
      formatLabel: 'Bieter-PDF (ohne Preise)',
      report: ['3 Positionen — Bieter-PDF (ohne Preise).'],
      lock: null,
    };
    useStore.setState({
      runReport: { ran: [id], skipped: [], outputs: new Map([[id, { list: [p] }]]) } as never,
    });
    const write = vi.fn(async (_: string, __?: { format?: string }) => ({ ok: true as const, text: 'geschrieben' }));
    useStore.setState({ outputWrite: write });
    show();
    expect(document.querySelector(`[data-ausgabe-baustein="${id}"]`)?.textContent).toContain(
      '3 Positionen',
    );
    expect(write).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: t.outputWriteOf('LV ausgeben · Bieter-PDF (ohne Preise)') }));
    expect(write).toHaveBeenCalledWith(id, { format: 'bieter' });
    st().removeBlockFromWorkflow(id);
  });

  it('GAEB with positions without quantity: a warning names them, „Schreiben“ only after the override', async () => {
    const user = userEvent.setup();
    st().addBlockToWorkflow('lv-ausgeben');
    const id = st().workflow.blocks.find((b) => b.definition === 'lv-ausgeben')?.id as string;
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
      outputBlock: 'lv-ausgeben',
      format: 'x83',
      formatLabel: 'X83',
      lv: { name: 'LV', titles: [{ key: '01', name: 'Böden' }], positions: [position('1.01.0010', false), position('1.01.0020', missing)] },
      report: [],
      lock: null,
    });
    const run = (missing: boolean) =>
      useStore.setState({ runReport: { ran: [id], skipped: [], outputs: new Map([[id, { list: [p(missing)] }]]) } as never });
    const write = vi.fn(async (_: string, __?: { allowMissingQuantity?: boolean; format?: string }) => ({ ok: true as const, text: 'geschrieben' }));
    useStore.setState({ outputWrite: write });
    run(true);
    show();
    const part = document.querySelector(`[data-ausgabe-baustein="${id}"]`) as HTMLElement;
    expect(part.querySelector('[data-missing-quantity]')?.textContent).toContain('1 Position ohne Menge: 1.01.0020 Belag 1.01.0020');
    const button = screen.getByRole('button', { name: t.outputWriteOf('LV ausgeben · X83 Angebotsaufforderung') }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    await user.click(screen.getByLabelText(t.outputAllowMissingQuantity));
    expect(button.disabled).toBe(false);
    await user.click(button);
    expect(write).toHaveBeenCalledWith(id, { format: 'x83', allowMissingQuantity: true });
    cleanup();
    // All quantities there: no warning, no override.
    run(false);
    show();
    expect(document.querySelector('[data-missing-quantity]')).toBeNull();
    await user.click(screen.getByRole('button', { name: t.outputWriteOf('LV ausgeben · X83 Angebotsaufforderung') }));
    expect(write).toHaveBeenLastCalledWith(id, { format: 'x83' });
    st().removeBlockFromWorkflow(id);
  });

  it('positions on different levels: one sentence with ▲ (NE1b.3), and „Schreiben“ still writes', async () => {
    const user = userEvent.setup();
    st().addBlockToWorkflow('lv-ausgeben');
    const id = st().workflow.blocks.find((b) => b.definition === 'lv-ausgeben')?.id as string;
    const position = (oz: string, title: string) => ({
      key: oz,
      oz,
      title,
      unit: 'm²',
      source: { shortText: `Belag ${oz}`, longText: '', quantity: 4 },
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
    const titles = [
      { key: '1', name: 'Haus' },
      { key: '1.01', name: 'Boden' },
      { key: '1.01.01', name: 'EG' },
      { key: '1.02', name: 'Wand' },
    ];
    const p = (uneven: boolean): OutputPrepared => ({
      kind: 'ausgabe',
      block: id,
      outputBlock: 'lv-ausgeben',
      format: 'x83',
      formatLabel: 'X83',
      lv: uneven
        ? { name: 'LV', titles, positions: [position('1.01.01.0010', '1.01.01'), position('1.02.0010', '1.02')] }
        : { name: 'LV', titles: titles.filter((t) => t.key !== '1.01.01'), positions: [position('1.01.0010', '1.01'), position('1.02.0010', '1.02')] },
      report: [],
      lock: null,
    });
    const run = (uneven: boolean) =>
      useStore.setState({ runReport: { ran: [id], skipped: [], outputs: new Map([[id, { list: [p(uneven)] }]]) } as never });
    const write = vi.fn(async (_: string, __?: { format?: string }) => ({ ok: true as const, text: 'geschrieben' }));
    useStore.setState({ outputWrite: write });
    run(true);
    show();
    const note = document.querySelector('[data-uneven-outline]');
    expect(note?.textContent).toBe(
      '▲ Die Gliederung ist nicht überall gleich tief: Positionen stehen in Gliederungspunkten der Ebene 3, in Gliederungspunkt 1.02 Wand aber schon auf Ebene 2. Die Gliederungstiefe sollte überall gleich sein.',
    );
    const button = screen.getByRole('button', { name: t.outputWriteOf('LV ausgeben · X83 Angebotsaufforderung') }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    await user.click(button);
    expect(write).toHaveBeenCalledWith(id, { format: 'x83' });
    cleanup();
    run(false);
    show();
    expect(document.querySelector('[data-uneven-outline]')).toBeNull();
    st().removeBlockFromWorkflow(id);
  });

  it('„LV ausgeben“ shows its formats as ticks, X83 ticked at first; a tick changes the config', async () => {
    const user = userEvent.setup();
    st().addBlockToWorkflow('lv-ausgeben');
    const id = st().workflow.blocks.find((b) => b.definition === 'lv-ausgeben')?.id as string;
    useStore.setState({ runReport: null });
    show();
    const box = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
    expect(box('X83 Angebotsaufforderung').checked).toBe(true);
    expect(box('Word-LV').checked).toBe(false);
    expect(box('DA11 Aufmaß (geplant)').checked).toBe(false);
    await user.click(box('Word-LV'));
    expect(st().workflow.blocks.find((b) => b.id === id)?.config.formats).toEqual(['x83', 'word-lv']);
    await user.click(box('X83 Angebotsaufforderung'));
    expect(st().workflow.blocks.find((b) => b.id === id)?.config.formats).toEqual(['word-lv']);
    st().removeBlockFromWorkflow(id);
  });
});
