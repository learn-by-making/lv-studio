// @vitest-environment jsdom
/**
 * NF8a: the floating hint. A page shows it by its id at an element when something happens; it points there,
 * is announced politely, never takes the focus, closes on Escape, on a press outside and when its element goes;
 * „ausblenden“ hides this hint in this browser, „alle ausblenden“ switches hints off; switched on again, all
 * come back. Tab from the element leads into its two actions and back.
 */
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { closeHint, FloatingHint, type HintWords, hintsOn, rereadHints, setHintsOn, showHint, useHintsOn } from './hint.js';
import { HINTS_HIDDEN_KEY, HINTS_KEY, OLD_EXPLANATIONS_KEY } from './hints-model.js';

const WORDS: HintWords = { label: 'Hinweis', hide: 'ausblenden', hideTip: 'Diesen nicht mehr', hideAll: 'alle ausblenden', hideAllTip: 'Keine mehr' };

function Page() {
  const on = useHintsOn();
  return (
    <div>
      <button type="button" data-test-anchor="">
        Ordner wählen
      </button>
      <button type="button" data-test-after="">
        danach
      </button>
      <span data-test-on={on ? 'an' : 'aus'} />
      <FloatingHint words={WORDS} />
    </div>
  );
}

const anchor = () => document.querySelector('[data-test-anchor]') as HTMLElement;
const box = () => document.querySelector<HTMLElement>('[data-hint]');
const show = (id = 'ablage.ordner-browser', text = 'Dieser Browser kann keinen Ordner verknüpfen.') => {
  let shown = false;
  act(() => {
    shown = showHint(id, anchor(), text);
  });
  return shown;
};

beforeEach(() => {
  localStorage.clear();
  act(() => setHintsOn(true));
  render(<Page />);
  // A laid-out element: jsdom lays nothing out.
  anchor().getBoundingClientRect = () => ({ x: 100, y: 200, left: 100, top: 200, right: 180, bottom: 222, width: 80, height: 22, toJSON: () => ({}) });
});

afterEach(() => {
  act(() => closeHint());
  cleanup();
});

describe('the floating hint', () => {
  it('appears at its element with its words and two actions, announced politely, without taking the focus', () => {
    anchor().focus();
    expect(document.querySelector('[data-hint-layer]')?.getAttribute('aria-live')).toBe('polite');
    expect(box()).toBeNull();
    expect(show()).toBe(true);
    const b = box() as HTMLElement;
    expect(b.getAttribute('data-hint')).toBe('ablage.ordner-browser');
    expect(b.getAttribute('aria-label')).toBe('Hinweis');
    expect(b.querySelector('[data-hint-text]')?.textContent).toBe('Dieser Browser kann keinen Ordner verknüpfen.');
    expect(b.querySelector('[data-hint-hide]')?.textContent).toBe('ausblenden');
    expect(b.querySelector('[data-hint-hide]')?.getAttribute('title')).toBe('Diesen nicht mehr');
    expect(b.querySelector('[data-hint-hide-all]')?.textContent).toBe('alle ausblenden');
    // Right of the element, its arrow towards it.
    expect(b.getAttribute('data-hint-side')).toBe('rechts');
    expect(b.style.left).toBe('194px');
    expect(b.querySelector('[data-hint-arrow]')).toBeTruthy();
    expect(document.activeElement).toBe(anchor());
  });

  it('shows nothing without an element, without words or for an id that is a text', () => {
    let r = true;
    act(() => {
      r = showHint('x', null, 'Text');
    });
    expect(r).toBe(false);
    expect(show('x', '')).toBe(false);
    expect(show('Ein Satz', 'Text')).toBe(false);
    expect(box()).toBeNull();
  });

  it('closes on Escape, which does nothing else', () => {
    show();
    let reached = false;
    const later = () => {
      reached = true;
    };
    document.addEventListener('keydown', later);
    act(() => void fireEvent.keyDown(anchor(), { key: 'Escape' }));
    document.removeEventListener('keydown', later);
    expect(box()).toBeNull();
    expect(reached).toBe(false);
  });

  it('closes on a press outside it, not on a press inside it', () => {
    show();
    act(() => void fireEvent.pointerDown(box()?.querySelector('[data-hint-text]') as HTMLElement));
    expect(box()).toBeTruthy();
    act(() => void fireEvent.pointerDown(document.querySelector('[data-test-after]') as HTMLElement));
    expect(box()).toBeNull();
  });

  it('closes when its element goes away', async () => {
    show();
    act(() => anchor().remove());
    await waitFor(() => expect(box()).toBeNull());
  });

  it('a newer hint replaces the one shown', () => {
    show('a', 'Erster');
    show('b', 'Zweiter');
    expect(document.querySelectorAll('[data-hint]').length).toBe(1);
    expect(box()?.getAttribute('data-hint')).toBe('b');
  });

  it('„ausblenden“ hides this hint in this browser; the others still come', () => {
    show();
    act(() => void fireEvent.click(box()?.querySelector('[data-hint-hide]') as HTMLElement));
    expect(box()).toBeNull();
    expect(JSON.parse(localStorage.getItem(HINTS_HIDDEN_KEY) ?? '[]')).toEqual(['ablage.ordner-browser']);
    expect(show()).toBe(false);
    expect(show('liste.format', 'Eine Zahl mit Komma')).toBe(true);
    // Read again from this browser (a new visit): still hidden.
    act(() => rereadHints());
    expect(show()).toBe(false);
  });

  it('„alle ausblenden“ switches hints off; on again, every hint comes back, the hidden ones too', () => {
    show('erst', 'eins');
    act(() => void fireEvent.click(box()?.querySelector('[data-hint-hide]') as HTMLElement));
    show();
    act(() => void fireEvent.click(box()?.querySelector('[data-hint-hide-all]') as HTMLElement));
    expect(box()).toBeNull();
    expect(hintsOn()).toBe(false);
    expect(localStorage.getItem(HINTS_KEY)).toBe('aus');
    expect(document.querySelector('[data-test-on]')?.getAttribute('data-test-on')).toBe('aus');
    expect(show()).toBe(false);
    act(() => setHintsOn(true));
    expect(document.querySelector('[data-test-on]')?.getAttribute('data-test-on')).toBe('an');
    expect(show('erst', 'eins')).toBe(true);
    expect(show()).toBe(true);
  });

  it('keyboard: Tab from the element leads into the two actions, and Tab from the last back to the element; then on as usual', () => {
    anchor().focus();
    show();
    const hide = box()?.querySelector('[data-hint-hide]') as HTMLElement;
    const all = box()?.querySelector('[data-hint-hide-all]') as HTMLElement;
    act(() => void fireEvent.keyDown(anchor(), { key: 'Tab' }));
    expect(document.activeElement).toBe(hide);
    // Shift+Tab from the first: back to the element.
    act(() => void fireEvent.keyDown(hide, { key: 'Tab', shiftKey: true }));
    expect(document.activeElement).toBe(anchor());
    act(() => void fireEvent.keyDown(anchor(), { key: 'Tab' }));
    expect(document.activeElement).toBe(hide);
    all.focus();
    act(() => void fireEvent.keyDown(all, { key: 'Tab' }));
    expect(document.activeElement).toBe(anchor());
    // Passed through once: the next Tab from the element is the browser's again (not held back).
    const next = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    act(() => void anchor().dispatchEvent(next));
    expect(next.defaultPrevented).toBe(false);
    expect(box()).toBeTruthy();
  });
});

describe('the switch read from this browser', () => {
  it('a browser that switched „Erklärungen zu den Bausteinen“ off has hints off, until the new switch is set', () => {
    localStorage.clear();
    localStorage.setItem(OLD_EXPLANATIONS_KEY, 'folded');
    act(() => rereadHints());
    expect(hintsOn()).toBe(false);
    expect(show()).toBe(false);
    act(() => setHintsOn(true));
    act(() => rereadHints());
    expect(hintsOn()).toBe(true);
  });
});
