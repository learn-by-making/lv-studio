// @vitest-environment jsdom
/** The frame for the standalone tools on screen: its top bar, rails, windows, Einstellungen and the Kürzel. */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FRAME_START, INITIALS_KEY, SKIN_KEY, useFrame } from './frame-state.js';
import { LOGO_KEY } from './logo.js';
import { T } from './strings.js';
import { initialsNow, ToolFrame, type ToolDocuments } from './tool-frame.js';

beforeEach(() => {
  localStorage.clear();
  useFrame.setState({ ...FRAME_START, theme: 'hell', skin: 'standard', density: 'kompakt', logo: null });
});
afterEach(cleanup);

const docs = (over: Partial<ToolDocuments> = {}): ToolDocuments => ({
  list: [
    { id: 'a', label: 'Grundriss_EG_Musterhaus.pdf' },
    { id: 'b', label: 'Schnitt_AA_Musterhaus.pdf' },
  ],
  current: 'a',
  onChoose: () => undefined,
  ...over,
});

describe('the frame for the standalone tools', () => {
  it('has the frame’s top bar with the tool’s name and documents, but no Fahrplan, Baukasten or × for the app', () => {
    render(
      <ToolFrame name="LV-Studio Probe" storageKey="probe" subject="Probe" documents={docs()} status="Grundriss_EG_Musterhaus.pdf · Seite 1 / 4">
        <p>Mitte</p>
      </ToolFrame>,
    );
    const top = document.querySelector('[data-dock-top]') as HTMLElement;
    expect(within(top).getByText('LV-Studio Probe')).toBeTruthy();
    expect(within(top).getByRole('button', { name: 'Menü' })).toBeTruthy();
    expect(within(top).getByRole('button', { name: 'Dunkel' })).toBeTruthy();
    expect(within(top).getByRole('button', { name: 'Vollbild' })).toBeTruthy();
    expect(within(top).queryByText('Fahrplan')).toBeNull();
    expect(within(top).queryByText('Baukasten')).toBeNull();
    expect(within(top).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Grundriss_EG_Musterhaus.pdf', 'Schnitt_AA_Musterhaus.pdf']);
    expect(within(top).getByRole('tab', { name: /Grundriss/ }).getAttribute('aria-selected')).toBe('true');
    // the middle has its head with the word for the view, the status line the tool's text, density and version
    expect(document.querySelector('[data-dock-middle-head] [data-window-subject]')?.textContent).toBe('Probe');
    const status = document.querySelector('[data-status-line]') as HTMLElement;
    expect(status.textContent).toContain('Grundriss_EG_Musterhaus.pdf · Seite 1 / 4');
    expect(status.textContent).toContain('Dichte: Kompakt');
    expect(status.textContent).toMatch(/Beta \d+\.\d+\.\d+/);
  });

  it('chooses, closes and adds documents through the tool', () => {
    const onChoose = vi.fn();
    const onClose = vi.fn();
    const onAdd = vi.fn();
    render(
      <ToolFrame name="LV-Studio Probe" storageKey="probe" subject="Probe" documents={docs({ onChoose, onClose, add: { label: 'Datei öffnen …', onAdd } })}>
        <p>Mitte</p>
      </ToolFrame>,
    );
    fireEvent.click(screen.getByRole('tab', { name: /Schnitt/ }));
    expect(onChoose).toHaveBeenCalledWith('b');
    fireEvent.click(screen.getByRole('button', { name: 'Schnitt_AA_Musterhaus.pdf schließen' }));
    expect(onClose).toHaveBeenCalledWith('b');
    expect(onChoose).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Datei öffnen …' }));
    expect(onAdd).toHaveBeenCalledTimes(1);
  });

  it('adds a tool’s window with its switch in the rail of its side; Einstellungen and Info stand at the right', () => {
    render(
      <ToolFrame
        name="LV-Studio Probe"
        storageKey="probe"
        subject="Probe"
        windows={[{ id: 'seiten', title: 'Seiten', icon: <svg />, side: 'left', content: <p>Seite 1</p> }]}
      >
        <p>Mitte</p>
      </ToolFrame>,
    );
    const left = document.querySelector('[data-rail="left"]') as HTMLElement;
    const right = document.querySelector('[data-rail="right"]') as HTMLElement;
    expect(within(right).getByRole('button', { name: 'Einstellungen' })).toBeTruthy();
    expect(within(right).getByRole('button', { name: 'Info' })).toBeTruthy();
    expect(left.querySelector('[data-frame-logo]')).toBeTruthy();
    expect(screen.queryByText('Seite 1')).toBeNull();
    fireEvent.click(within(left).getByRole('button', { name: 'Seiten' }));
    expect(screen.getByText('Seite 1')).toBeTruthy();
    // a window with the standard head (at jsdom's width the side windows lie over the middle as a panel)
    expect(screen.getByText('Seite 1').closest('[data-window]')?.querySelector('[data-window-name]')?.textContent).toBe('Seiten');
  });

  it('Einstellungen: the skin goes onto <html> and is remembered under the frame’s key; the Kürzel is remembered and read back', () => {
    render(
      <ToolFrame name="LV-Studio Probe" storageKey="probe" subject="Probe">
        <p>Mitte</p>
      </ToolFrame>,
    );
    fireEvent.click(within(document.querySelector('[data-rail="right"]') as HTMLElement).getByRole('button', { name: 'Einstellungen' }));
    const settings = document.querySelector('[data-frame-settings]') as HTMLElement;
    fireEvent.change(within(settings).getByRole('combobox', { name: 'Aussehen' }), { target: { value: 'architekt' } });
    expect(document.documentElement.getAttribute('data-skin')).toBe('architekt');
    expect(localStorage.getItem(SKIN_KEY)).toBe('architekt');
    // What System MS does by night is the choice's tooltip (NF8a), not a sentence under it.
    expect(within(settings).getByRole('combobox', { name: 'Aussehen' }).getAttribute('title')).toMatch(/System MS hat keine dunkle Ansicht/);
    expect(within(settings).queryByText(/System MS hat keine dunkle Ansicht/)).toBeNull();
    expect(initialsNow()).toBe('');
    fireEvent.change(within(settings).getByRole('textbox', { name: 'Kürzel' }), { target: { value: 'MM' } });
    expect(initialsNow()).toBe('MM');
    expect(localStorage.getItem(INITIALS_KEY)).toBe('MM');
  });

  it('Einstellungen: „Eigenes Logo“ as in LV-Studio, one piece; its text goes to the foot of the left rail under the frame’s key', () => {
    render(
      <ToolFrame name="LV-Studio Probe" storageKey="probe" subject="Probe">
        <p>Mitte</p>
      </ToolFrame>,
    );
    fireEvent.click(within(document.querySelector('[data-rail="right"]') as HTMLElement).getByRole('button', { name: 'Einstellungen' }));
    const settings = document.querySelector('[data-frame-settings]') as HTMLElement;
    expect(within(settings).getByText(T.settings.logo)).toBeTruthy();
    expect(settings.querySelector('[data-settings-logo-preview] svg[data-frame-logo-mark]')).not.toBeNull();
    expect(within(settings).getByRole('button', { name: T.settings.logoLoad })).toBeTruthy();
    expect((settings.querySelector('[data-settings-logo-reset]') as HTMLButtonElement).disabled).toBe(true);
    const text = within(settings).getByRole('textbox', { name: T.settings.logoText }) as HTMLInputElement;
    expect(text.value).toBe('learnbymaking');
    fireEvent.change(text, { target: { value: 'Planungsgruppe Muster' } });
    expect(document.querySelector('[data-rail="left"] [data-frame-logo-word]')?.textContent).toBe('Planungsgruppe Muster');
    expect(localStorage.getItem(LOGO_KEY)).toContain('Planungsgruppe Muster');
    fireEvent.click(settings.querySelector('[data-settings-logo-reset]') as HTMLElement);
    expect(document.querySelector('[data-rail="left"] [data-frame-logo-word]')?.textContent).toBe('learnbymaking');
    expect(localStorage.getItem(LOGO_KEY)).toBeNull();
  });
});
