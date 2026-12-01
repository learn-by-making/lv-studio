// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from './error-boundary.js';

function Broken(): never {
  throw new Error('Kaputt beim Zeichnen');
}

describe('Fehlergrenze', () => {
  beforeEach(() => {
    // React and the boundary report the error on the console; the test does not need to see it.
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('zeigt nach einem Renderfehler die Meldung mit beiden Knöpfen statt einer leeren Seite', async () => {
    const u = userEvent.setup();
    const onSave = vi.fn(() => 'Das Projekt ist als Datei „Lindenhof.lvstudio“ heruntergeladen.');
    const onReload = vi.fn();
    render(
      <ErrorBoundary onSave={onSave} onReload={onReload}>
        <Broken />
      </ErrorBoundary>,
    );
    const box = screen.getByRole('alert');
    expect(within(box).getByRole('heading', { name: 'Diese Ansicht ist abgestürzt' })).toBeTruthy();
    const save = within(box).getByRole('button', { name: 'Projekt als Datei sichern' });
    const reload = within(box).getByRole('button', { name: 'Neu laden' });

    // The error text is there, folded away.
    const details = box.querySelector('details') as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(within(details).getByText('Fehlertext')).toBeTruthy();
    expect(box.querySelector('[data-fehlergrenze-text]')?.textContent).toContain(
      'Error: Kaputt beim Zeichnen',
    );

    await u.click(save);
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(
      await within(box).findByText(
        'Das Projekt ist als Datei „Lindenhof.lvstudio“ heruntergeladen.',
      ),
    ).toBeTruthy();

    await u.click(reload);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('sagt, wenn das Sichern nicht ging', async () => {
    const u = userEvent.setup();
    render(
      <ErrorBoundary
        onSave={() => {
          throw new Error('kein Speicher');
        }}
      >
        <Broken />
      </ErrorBoundary>,
    );
    await u.click(screen.getByRole('button', { name: 'Projekt als Datei sichern' }));
    expect(await screen.findByText('Sichern ging nicht: kein Speicher')).toBeTruthy();
  });

  it('ohne Sichern (Wandler, PDF-Werkzeug) nur „Neu laden“', () => {
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    const box = screen.getByRole('alert');
    expect(
      within(box)
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Neu laden']);
  });

  it('zeigt die App, solange nichts wirft', () => {
    render(
      <ErrorBoundary>
        <p>App läuft</p>
      </ErrorBoundary>,
    );
    expect(screen.getByText('App läuft')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
