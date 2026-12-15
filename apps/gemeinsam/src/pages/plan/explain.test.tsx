// @vitest-environment jsdom
/**
 * The ⓘ of the PDF tool (`Explain`, the maintainer, 14 Dec 2026): its sentence comes at once on pointing and on focus,
 * stays while the pointer goes from the sign to the box, closes on leaving, Escape, blur and a press elsewhere; it is
 * the sign's description (`aria-describedby` to the tooltip, `aria-description` while closed). And „fest eingebrannt“
 * says what it means beside the option, by the same sign.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { TEXTS_PLANVIEWER } from '../texts-planviewer.js';
import { EXPLAIN_GRACE_MS, Explain } from './explain.js';
import { PlanPdfOut } from './pdf-out.js';
import { PlanDesk } from './session.js';

// the session is never opened here; pdf.js stays out of the test as in the other tests of the tool
vi.mock('../../pdf-display.js', () => ({ openPdf: async () => null }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const SENTENCE = 'Die Höhe in Metern, mit Komma; jede folgende Markierung bekommt sie.';
const sign = () => document.querySelector('[data-plan-explain]') as HTMLElement;
const box = () => document.querySelector<HTMLElement>('[data-plan-explain-box]');

function show() {
  return render(
    <DesignFrame value={BARE}>
      <p>
        Höhe
        <Explain text={SENTENCE} />
      </p>
      <button type="button" data-test-elsewhere="">
        anderswo
      </button>
    </DesignFrame>,
  );
}

describe('Explain: der Tooltip am ⓘ', () => {
  it('ist zu Beginn zu, das Zeichen heißt „Erklärung“ und trägt den Satz als Beschreibung, ohne ihn in den Text zu stellen', () => {
    show();
    expect(box()).toBeNull();
    expect(sign().getAttribute('aria-label')).toBe(TEXTS_PLANVIEWER.explainSign);
    expect(sign().getAttribute('aria-description')).toBe(SENTENCE);
    expect(sign().hasAttribute('title')).toBe(false);
    expect(sign().tabIndex).toBe(0);
    expect(document.querySelector('p')?.textContent).toBe('Höhe');
  });

  it('kommt sofort beim Zeigen, als role="tooltip", auf den aria-describedby zeigt, und steht neben dem Zeichen', () => {
    show();
    fireEvent.mouseEnter(sign());
    const b = box();
    expect(b?.textContent).toBe(SENTENCE);
    expect(b?.getAttribute('role')).toBe('tooltip');
    expect(sign().getAttribute('aria-describedby')).toBe(b?.id);
    expect(sign().hasAttribute('aria-description')).toBe(false);
    // placed (hidden by the stylesheet until it has a side), inside the window
    expect(b?.getAttribute('data-plan-explain-side')).toBeTruthy();
    expect(Number.parseFloat(b?.style.left ?? '')).toBeGreaterThanOrEqual(0);
    expect(Number.parseFloat(b?.style.top ?? '')).toBeGreaterThanOrEqual(0);
  });

  it('bleibt auf dem Weg vom Zeichen in den Kasten und geht, wenn der Zeiger beide verlässt', () => {
    vi.useFakeTimers();
    show();
    fireEvent.mouseEnter(sign());
    fireEvent.mouseLeave(sign());
    act(() => vi.advanceTimersByTime(EXPLAIN_GRACE_MS / 2));
    fireEvent.mouseEnter(box() as HTMLElement);
    act(() => vi.advanceTimersByTime(EXPLAIN_GRACE_MS * 3));
    expect(box()?.textContent).toBe(SENTENCE);
    fireEvent.mouseLeave(box() as HTMLElement);
    act(() => vi.advanceTimersByTime(EXPLAIN_GRACE_MS + 1));
    expect(box()).toBeNull();
    expect(sign().getAttribute('aria-description')).toBe(SENTENCE);
  });

  it('kommt mit dem Fokus der Tastatur und geht mit Escape und beim Verlassen des Fokus', () => {
    show();
    act(() => sign().focus());
    expect(box()?.textContent).toBe(SENTENCE);
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Escape' });
    expect(box()).toBeNull();
    fireEvent.keyDown(sign(), { key: 'Enter' });
    expect(box()).not.toBeNull();
    act(() => sign().blur());
    expect(box()).toBeNull();
  });

  it('ein Druck anderswo schließt ihn; ein Tippen auf das Zeichen öffnet ihn (Touch)', () => {
    show();
    fireEvent.click(sign());
    expect(box()).not.toBeNull();
    fireEvent.pointerDown(document.querySelector('[data-test-elsewhere]') as HTMLElement);
    expect(box()).toBeNull();
  });
});

describe('„fest eingebrannt“ erklärt sich am ⓘ neben der Option', () => {
  it('der Satz sagt: Zeichnung in der Seite, keine Anmerkung mehr, ein Editor kann sie entfernen, kein Schutz', () => {
    const desk = new PlanDesk();
    const s = desk.open('Grundriss.pdf', new Uint8Array([37, 80, 68, 70]));
    render(
      <DesignFrame value={BARE}>
        <PlanPdfOut session={s} />
      </DesignFrame>,
    );
    const at = document.querySelector('[data-plan-burn-in-explain]') as HTMLElement;
    expect(at.matches('[data-plan-explain]')).toBe(true);
    // beside the option, not inside its label (a click on the sign does not tick the box)
    expect(at.closest('label')).toBeNull();
    const sentence = at.getAttribute('aria-description') ?? '';
    expect(sentence).toBe(TEXTS_PLANVIEWER.pdfOut.burnInTip);
    expect(sentence).toContain('als Zeichnung in die Seiten');
    expect(sentence).toContain('keine Anmerkungen mehr');
    expect(sentence).toContain('Ein PDF-Editor kann sie trotzdem entfernen');
    expect(sentence).toContain('ein Schutz ist das nicht');
    fireEvent.mouseEnter(at);
    expect(box()?.textContent).toBe(TEXTS_PLANVIEWER.pdfOut.burnInTip);
    // the old tooltip on the label went: one explanation, one way
    expect(document.querySelector('label[data-plan-input]')?.hasAttribute('title')).toBe(false);
  });
});
