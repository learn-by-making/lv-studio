// @vitest-environment jsdom
import { EXAMPLE_FOLDER, useStack, useStore } from '@lv-studio/app-state';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Studio, oldLayoutAsked } from './studio.js';

// Read through Vite's raw import, so the studio's tsconfig needs no Node types.
import pkgText from '../package.json?raw';
const pkg = JSON.parse(pkgText) as { dependencies: Record<string, string>; scripts: Record<string, string> };

// Renders the whole frame in jsdom; under a full parallel run that can take a while. Generous, not a hang detector.
vi.setConfig({ testTimeout: 180000 });

beforeEach(() => {
  localStorage.clear();
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null });
  useStore.getState().closeProject();
  delete document.documentElement.dataset.layout;
});

afterEach(() => {
  cleanup();
});

describe('the Beta: the studio is the frame, nothing else', () => {
  it('starts in the frame without a question, ignores a remembered layout, and shows no layout switch', () => {
    localStorage.setItem('lvs-studio-layout', 'reiter');
    render(<Studio search="" />);
    expect(document.querySelector('[data-layout-wurzel="frame"]')).toBeTruthy();
    expect(document.documentElement.dataset.layout).toBe('frame');
    expect(document.querySelector('.studio-wahl')).toBeNull();
    expect(document.querySelector('[data-studio-schalter]')).toBeNull();
    expect(document.querySelector('[data-layout-wahl]')).toBeNull();
    expect(document.querySelector('[data-studio-hinweis]')).toBeNull();
  });

  it('an address naming an old layout opens the frame and says politely that the Beta does not have it', async () => {
    const user = userEvent.setup();
    render(<Studio search="?layout=stapel" />);
    expect(document.querySelector('[data-layout-wurzel="frame"]')).toBeTruthy();
    const note = screen.getByRole('status');
    expect(note.textContent).toBe('Das Layout „Stapel“ gibt es in dieser Version nicht. LV-Studio zeigt seine Standardansicht.');
    await user.click(screen.getByRole('button', { name: 'Hinweis schließen' }));
    expect(document.querySelector('[data-studio-hinweis]')).toBeNull();
    expect(document.querySelector('[data-layout-wurzel="frame"]')).toBeTruthy();
  });

  it('names every old layout, and stays quiet for the frame and for words nobody knows', () => {
    expect(oldLayoutAsked('?layout=reiter')).toBe('Reiter');
    expect(oldLayoutAsked('?layout=tabelle&demo=1')).toBe('Tabelle');
    expect(oldLayoutAsked('?layout=klassisch')).toBe('Klassisch');
    expect(oldLayoutAsked('?layout=explorer')).toBe('Explorer');
    expect(oldLayoutAsked('?layout=frame')).toBeNull();
    expect(oldLayoutAsked('?layout=quer')).toBeNull();
    expect(oldLayoutAsked('')).toBeNull();
  });

  it('depends on the frame and on no layout from before the Beta', () => {
    const deps = Object.keys(pkg.dependencies).filter((d) => d.startsWith('@lv-studio/layout-'));
    expect(deps).toEqual(['@lv-studio/layout-frame']);
  });

  it('bundles the example prices of the Preisdatenbank into the single file, so „Beispiel ansehen“ shows prices (NB4.1)', () => {
    const only = /--nur (\S+)/.exec(pkg.scripts['beispiele:beta'] ?? '')?.[1]?.split(',') ?? [];
    expect(only).toContain('kita-lerchenbuehl');
    expect(only).toContain(EXAMPLE_FOLDER);
    // NE4: Realschule Am Kiebitzhang stands beside Kita Lerchenbühl in the Beta's single file.
    expect(only).toContain('realschule-kiebitzhang');
  });
});
