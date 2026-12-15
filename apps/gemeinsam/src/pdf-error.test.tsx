// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from './controls/design.js';
import { PdfPreview } from './dock/file-preview.js';
import { PlanDesk } from './pages/plan/session.js';
import { PlanWorkspace } from './pages/plan/workspace.js';
import { BARE } from './controls/test-design.js';

// A PDF that does not open shows a sentence and „Erneut versuchen“, never an endless „Lädt …“.
const opens = vi.hoisted(() => ({ results: [] as (() => Promise<unknown>)[] }));
const good = () =>
  Promise.resolve({
    numPages: 1,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 100 * scale, height: 100 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
    }),
  });
vi.mock('./pdf-display.js', () => ({
  openPdf: () => (opens.results.shift() ?? good)(),
  drawPage: async () => ({ width: 100, height: 100 }),
}));

afterEach(() => {
  cleanup();
  opens.results.length = 0;
});

const broken = () => Promise.reject(new Error('Invalid PDF structure.'));
const late = () => Promise.reject(Object.assign(new Error('no answer'), { name: 'PdfTimeout', seconds: 30 }));
const text = () => document.body.textContent ?? '';
const retry = () => document.querySelector('[data-pdf-retry]') as HTMLButtonElement | null;
const bytes = new TextEncoder().encode('%PDF-kaputt');

describe('PDF, das nicht öffnet', () => {
  it('Plan-Ansicht: Meldung statt „Lädt …“, „Erneut versuchen“ öffnet wirklich neu', async () => {
    opens.results.push(broken);
    render(
      <DesignFrame value={BARE}>
        <PlanWorkspace session={new PlanDesk().open('kaputt.pdf', bytes)} />
      </DesignFrame>,
    );
    await waitFor(() => expect(text()).toContain('Das PDF ließ sich nicht öffnen: Invalid PDF structure.'));
    expect(text()).not.toContain('Lädt');
    await act(async () => fireEvent.click(retry() as HTMLButtonElement));
    await waitFor(() => expect(document.querySelector('[data-plan-bar]')?.textContent).toContain('/ 1'));
    expect(retry()).toBeNull();
  });

  it('Dateivorschau: Zeitgrenze sagt es in Worten, der zweite Versuch geht', async () => {
    opens.results.push(late);
    render(
      <DesignFrame value={BARE}>
        <PdfPreview bytes={bytes} />
      </DesignFrame>,
    );
    await waitFor(() => expect(text()).toContain('Das PDF ließ sich nicht öffnen: nach 30 Sekunden keine Antwort'));
    expect(text()).not.toContain('Lädt');
    await act(async () => fireEvent.click(retry() as HTMLButtonElement));
    await waitFor(() => expect(document.querySelector('[data-preview-page]')?.textContent).toBe('Seite 1 von 1'));
    expect(text()).not.toContain('ließ sich nicht öffnen');
  });
});
