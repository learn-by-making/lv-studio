// @vitest-environment jsdom
import { useStore } from '@lv-studio/app-state';
import type { SourceValueChange } from '@lv-studio/core';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { sourceValueDifference, SourceValueComparison } from './source-values.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.sourceValues;
const before = useStore.getState();
afterEach(() => {
  cleanup();
  useStore.setState({ sourceValues: before.sourceValues, confirmSourceValues: before.confirmSourceValues });
});

const OPEN: SourceValueChange[] = [
  { key: 'p1', oz: '01.0010', title: '01', shortText: 'Bodenbelag Linoleum', field: 'quantity', before: 80, next: 100, difference: 20, kind: 'geaendert' },
  { key: 'p1', oz: '01.0010', title: '01', shortText: 'Bodenbelag Linoleum', field: 'shortText', before: 'Linoleum', next: 'Bodenbelag Linoleum', difference: null, kind: 'geaendert' },
  { key: 'p9', oz: '02.0030', title: '02', shortText: 'Sockelleiste', field: 'position', before: null, next: null, difference: null, kind: 'neu' },
];

describe('Neue Quellwerte as a shared part (0025, 0055)', () => {
  it('the difference names its share; a text change has none', () => {
    expect(sourceValueDifference(OPEN[0] as SourceValueChange)).toBe('+20,00 (+25 %)');
    expect(sourceValueDifference(OPEN[1] as SourceValueChange)).toBe('');
  });

  it('per title, filtered by field, confirmed through the store; nothing left shows the empty text only when asked', async () => {
    const user = userEvent.setup();
    const confirm = vi.fn(() => ({ ok: true as const, text: 'bestätigt' }));
    useStore.setState({ sourceValues: { file: 'raumliste-rev2.xlsx', before: null, open: OPEN }, confirmSourceValues: confirm as never });
    const jump = vi.fn();
    render(
      <DesignFrame value={BARE}>
        <SourceValueComparison onOz={jump} />
      </DesignFrame>,
    );
    expect(screen.getByText(`${t.title(3)} · ${t.from('raumliste-rev2.xlsx')}`)).toBeTruthy();
    expect(document.querySelectorAll('[data-quellwerte-titel]')).toHaveLength(2);
    // A new position says so instead of a value.
    const two = document.querySelector('[data-quellwerte-titel="02"]') as HTMLElement;
    expect(within(two).getAllByText(t.newPosition).length).toBeGreaterThan(0);
    await user.selectOptions(screen.getByRole('combobox', { name: t.fieldChoice }), 'quantity');
    expect(document.querySelectorAll('[data-quellwerte-titel]')).toHaveLength(1);
    expect(screen.getByText('+20,00 (+25 %)')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '01.0010' }));
    expect(jump).toHaveBeenCalledWith('p1');
    await user.click(screen.getByRole('button', { name: t.confirmTitle }));
    expect(confirm).toHaveBeenCalledWith({ title: '01' });
    await user.click(screen.getByRole('button', { name: t.confirm }));
    expect(confirm).toHaveBeenLastCalledWith({ key: 'p1', feld: 'quantity' });

    act(() => useStore.setState({ sourceValues: { file: '', before: null, open: [] } }));
    expect(document.querySelector('[data-quellwerte]')).toBeNull();
  });
});
