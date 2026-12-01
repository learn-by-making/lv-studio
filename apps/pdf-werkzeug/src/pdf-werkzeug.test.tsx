// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { floorPlanPdf } from '../../../packages/plaene/src/test-data/floor-plan.js';
import { App } from './App.js';

// pdf.js only draws the picture; the vector model the viewer marks on is the real one.
vi.mock('../../gemeinsam/src/pdf-display.js', () => ({
  openPdf: async () => ({
    numPages: 1,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 1190.55 * scale, height: 841.89 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
    }),
  }),
}));

afterEach(cleanup);

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });

/** Drop a PDF on the tool, as a user drags it from the file manager. */
async function dropPdf(name = 'Lindenhof_Grundriss_EG.pdf') {
  const bytes = floorPlanPdf();
  const file = new File([new Uint8Array(bytes)], name, { type: 'application/pdf' });
  Object.defineProperty(file, 'arrayBuffer', { value: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
  fireEvent.drop(document.querySelector('.pw') as HTMLElement, { dataTransfer: { files: [file] } });
  await screen.findByText(name);
  await settle();
}

/** A beforeunload as the browser sends it; true when the page asks before closing. */
const asksBeforeClosing = () => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

describe('eigenständiges PDF-Werkzeug', () => {
  it('startet und bittet um eine PDF-Datei', () => {
    render(<App />);
    expect(screen.getByText('LV-Studio PDF')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'PDF öffnen …' })).toBeTruthy();
    expect(screen.getByText('Eine PDF-Datei hierher ziehen oder öffnen.')).toBeTruthy();
  });

  it('zeigt unter „Über“ Lizenz und den Hinweis nach § 7 AGPL (0065)', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Über' }));
    const ueber = document.querySelector('.pw-ueber') as HTMLElement;
    expect(within(ueber).getByText('Beruht auf LV-Studio von learnbymaking (learnbymaking.com)')).toBeTruthy();
    expect(within(ueber).getByText(/AGPL-3\.0-or-later/)).toBeTruthy();
    expect(within(ueber).getByText('© 2026 die Mitwirkenden von learnbymaking.com')).toBeTruthy();
  });

  it('nimmt keine andere Datei als PDF', async () => {
    render(<App />);
    fireEvent.drop(document.querySelector('.pw') as HTMLElement, { dataTransfer: { files: [new File(['x'], 'Raumliste_Lindenhof.csv')] } });
    expect(await screen.findByText('Raumliste_Lindenhof.csv ist keine PDF-Datei.')).toBeTruthy();
    expect(document.querySelector('[data-planviewer]')).toBeNull();
  });

  it('öffnet ein PDF und sagt, dass Markierungen nur in dieser Sitzung bleiben', async () => {
    render(<App />);
    expect(screen.queryByText('Markierungen bleiben nur in dieser Sitzung.')).toBeNull();
    await dropPdf();
    expect(document.querySelector('[data-planviewer="Lindenhof_Grundriss_EG.pdf"]')).toBeTruthy();
    expect(screen.getByText('Markierungen bleiben nur in dieser Sitzung.')).toBeTruthy();
    // nothing marked yet: closing the tab loses nothing, so it does not ask
    expect(asksBeforeClosing()).toBe(false);
  });

  it('fragt beim Schließen nach, sobald eine Markierung gesetzt ist; ein neues PDF beginnt ohne', async () => {
    render(<App />);
    await dropPdf();
    fireEvent.click(document.querySelector('[data-pv-werkzeug="text"]') as HTMLElement);
    // the page's vector model is read asynchronously; a click before it is there sets nothing
    await waitFor(() => {
      fireEvent.click(document.querySelector('[data-pv-flaeche]') as HTMLElement, { clientX: 100, clientY: 100 });
      expect(document.querySelectorAll('[data-pv-markup]').length).toBeGreaterThan(0);
    });
    expect(document.querySelector('[data-pw-sitzung="markiert"]')).toBeTruthy();
    expect(asksBeforeClosing()).toBe(true);
    await dropPdf('Lindenhof_Grundriss_OG.pdf');
    expect(document.querySelectorAll('[data-pv-markup]')).toHaveLength(0);
    expect(asksBeforeClosing()).toBe(false);
  });
});
