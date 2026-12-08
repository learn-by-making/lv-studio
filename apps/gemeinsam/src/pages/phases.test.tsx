// @vitest-environment jsdom
import { useStack, useStore } from '@lv-studio/app-state';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { EditPhases } from './phases.js';
import { editCheckPhases } from './phases-check.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const t = TEXTS.phases;
const renderWith = () => render(<DesignFrame value={BARE}>{<EditPhases />}</DesignFrame>);

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  useStore.getState().closeProject();
});
afterEach(() => cleanup());

describe('Phasen bearbeiten as a shared part', () => {
  it('without a project it says so', () => {
    renderWith();
    expect(screen.getByText(t.noProject)).toBeTruthy();
  });

  it('lists the phases; a full one cannot be removed and says why, in words', () => {
    useStack.getState().newProject('2d', 'Testprojekt', ['Maler']);
    renderWith();
    expect(screen.getByLabelText(t.nameOf('Ausschreibung'))).toBeTruthy();
    const full = screen.getByRole('button', { name: t.removeOf('projektweit') }) as HTMLButtonElement;
    expect(full.disabled).toBe(true);
    expect(document.querySelector('[data-phase-gesperrt="projekt"]')?.textContent).toContain('„projektweit“ enthält 2 Workflows: Grundlagen, Offene Punkte.');
    expect((screen.getByRole('button', { name: t.removeOf('Abrechnung') }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: t.upOf('Ausschreibung') }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: t.create }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a taken name is refused with the reason shown, and the field keeps the old name', () => {
    useStack.getState().newProject('2d', 'Testprojekt', ['Maler']);
    renderWith();
    const field = screen.getByLabelText(t.nameOf('Abrechnung')) as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'Vergabe' } });
    fireEvent.blur(field);
    expect(document.querySelector('[data-phasen-grund]')?.textContent).toBe('Eine Phase „Vergabe“ gibt es schon.');
    expect(field.value).toBe('Abrechnung');
  });

  it('a Lese-LV of its own, stored under the Vergabe by an older file, stands in the Ausschreibung, locked, with the reason', () => {
    useStack.getState().newProject('2d', 'Testprojekt', ['Maler']);
    const stack = useStack.getState().stack;
    const lv = stack?.tracks.find((x) => x.phase === 'lv-erstellung');
    if (!stack || !lv) throw new Error('no project');
    const own = { ...lv, id: 'maler/leselv', phase: 'leselv' as const, name: 'Lese-LV', phaseId: 'vergabe' };
    useStack.setState({ stack: { ...stack, tracks: [...stack.tracks, own] } });
    renderWith();
    const cell = document.querySelector('[data-workflow-phase="maler/leselv"]');
    expect(cell?.hasAttribute('data-phase-locked')).toBe(true);
    expect(cell?.textContent).toBe(`Ausschreibung · ${t.locked}`);
    expect(cell?.getAttribute('title')).toBe('„Maler · Lese-LV“ ist ein Workflow der LV-Erstellung und gehört immer zur Phase „Ausschreibung“.');
    expect(cell?.querySelector('select')).toBeNull();
  });

  it('anlegen, umbenennen, verschieben, entfernen — each in the stack and its log', async () => {
    useStack.getState().newProject('2d', 'Testprojekt', ['Maler']);
    expect(await editCheckPhases({ open: async () => void renderWith() })).toEqual([]);
  });
});
