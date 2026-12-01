// @vitest-environment jsdom
import { useStack, useStore } from '@lv-studio/app-state';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './design.js';
import { EditPhases } from './phases.js';
import { editCheckPhases } from './phases-check.js';
import { BARE } from './test-design.js';
import { TEXTS } from './texts.js';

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
    expect(screen.getByLabelText(t.nameOf('LV-Erstellung'))).toBeTruthy();
    const full = screen.getByRole('button', { name: t.removeOf('projektweit') }) as HTMLButtonElement;
    expect(full.disabled).toBe(true);
    expect(document.querySelector('[data-phase-gesperrt="projekt"]')?.textContent).toContain('„projektweit“ enthält 2 Workflows: Grundlagen, Offene Punkte.');
    expect((screen.getByRole('button', { name: t.removeOf('Bau') }) as HTMLButtonElement).disabled).toBe(false);
    expect((screen.getByRole('button', { name: t.upOf('LV-Erstellung') }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: t.create }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('a taken name is refused with the reason shown, and the field keeps the old name', () => {
    useStack.getState().newProject('2d', 'Testprojekt', ['Maler']);
    renderWith();
    const field = screen.getByLabelText(t.nameOf('Bau')) as HTMLInputElement;
    fireEvent.change(field, { target: { value: 'Vergabe' } });
    fireEvent.blur(field);
    expect(document.querySelector('[data-phasen-grund]')?.textContent).toBe('Eine Phase „Vergabe“ gibt es schon.');
    expect(field.value).toBe('Bau');
  });

  it('anlegen, umbenennen, verschieben, entfernen — each in the stack and its log', async () => {
    useStack.getState().newProject('2d', 'Testprojekt', ['Maler']);
    expect(await editCheckPhases({ open: async () => void renderWith() })).toEqual([]);
  });
});
