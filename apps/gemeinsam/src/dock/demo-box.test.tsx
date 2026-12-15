// @vitest-environment jsdom
/**
 * The demo's box at the marked spot (the maintainer, 14 Dec 2026): it can be dragged (by its ground or its title
 * line, mouse or touch, the arrow keys on the title line), and then has no arrow, the ring still at the place;
 * Escape gives a drag up. Its ✕ closes it: the demo goes on, the window „Demo“ says the step, „Zeig mir, wo“
 * brings it back. Both hold for the step shown: the next step's box stands at its place, with its arrow.
 */
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import { BARE } from '../controls/test-design.js';
import { DemoPointer, DemoWindow, type DemoWords, demoGo, demoNow, endDemo, startGuidedDemo } from './demo.js';

const IDS = { projekt: 'projekt', workflow: 'stationen', dateien: 'dateien', eigenschaften: 'eigenschaften', baukasten: 'baukasten' };

const WORDS: DemoWords = {
  steps: 'Schritte',
  progress: (d, a) => `${d} von ${a}`,
  done: 'erledigt',
  open: 'offen',
  number: (n) => `${n}.`,
  show: 'Zeig mir, wo',
  showTip: 'zeigen',
  back: 'zurück',
  next: 'weiter',
  end: 'Demo beenden',
  endTip: 'beenden',
  finished: 'fertig',
  none: 'keine',
  nowhere: 'nirgends',
  pointer: (n) => `Demo, Schritt ${n}`,
  move: 'Griff zum Verschieben',
  moveTip: 'verschieben',
  nextTip: 'weiter',
  working: 'läuft',
  refused: { cannot: (r) => r, laeuft: 'l', missing: 'm', eingefroren: 'e', keinEingang: 'k', keinePosition: 'p', keinVorschlag: 'v', nochOffen: 'o' },
};

/** Signs of the left rail, laid out (jsdom lays nothing out), and the demo's window and box. */
function Page() {
  return (
    <DesignFrame value={BARE}>
      {['projekt', 'stationen', 'dateien'].map((id) => (
        <button key={id} type="button" data-rail-item={id}>
          {id}
        </button>
      ))}
      <DemoWindow words={WORDS} ids={IDS} onShowWindow={() => {}} />
      <DemoPointer words={WORDS} ids={IDS} />
    </DesignFrame>
  );
}

const box = () => document.querySelector<HTMLElement>('[data-demo-pointer]');
const one = (s: string) => document.querySelector<HTMLElement>(s);

beforeEach(() => {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1440 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 900 });
  act(() => startGuidedDemo('lerchenbuehl'));
  render(<Page />);
  document.querySelectorAll<HTMLElement>('[data-rail-item]').forEach((el, i) => {
    const top = 100 + i * 40;
    el.getBoundingClientRect = () => ({ x: 8, y: top, left: 8, top, right: 36, bottom: top + 28, width: 28, height: 28, toJSON: () => ({}) });
  });
});

afterEach(() => {
  act(() => endDemo());
  cleanup();
});

describe('the demo’s box at the place', () => {
  it('stands beside the sign with its arrow, a ✕ and a title line to move it by', async () => {
    await waitFor(() => expect(box()?.getAttribute('data-demo-pointer')).toBe('projekt'));
    expect(box()?.getAttribute('data-demo-pointer-side')).toBe('rechts');
    expect(box()?.style.left).toBe(`${8 + 28 + 14}px`);
    expect(box()?.querySelector('[data-demo-pointer-arrow]')).toBeTruthy();
    expect(one('[data-demo-ring]')).toBeTruthy();
    const close = box()?.querySelector('button[data-demo-pointer-close]');
    // The ✕ of a window: its sign and its word.
    expect(close?.textContent).toBe(BARE.texts.window.closeSign);
    expect(close?.getAttribute('title')).toBe(BARE.texts.window.close);
    expect(close?.getAttribute('aria-label')).toBe(BARE.texts.window.close);
    expect(box()?.querySelector('[data-demo-pointer-handle]')?.getAttribute('tabindex')).toBe('0');
    // The box says the step: the window does not repeat it.
    expect(one('[data-demo] [data-demo-text]')).toBeNull();
  });

  it('a drag moves it, kept on screen, and hides its arrow; the ring stays; Escape gives a drag up', async () => {
    await waitFor(() => expect(box()).toBeTruthy());
    const x0 = Number.parseFloat(box()?.style.left ?? '0');
    const y0 = Number.parseFloat(box()?.style.top ?? '0');
    fireEvent.pointerDown(box()?.querySelector('[data-demo-pointer-handle]') as HTMLElement, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 250 });
    fireEvent.pointerUp(window, { clientX: 300, clientY: 250 });
    await waitFor(() => expect(box()?.hasAttribute('data-demo-pointer-moved')).toBe(true));
    expect(box()?.style.left).toBe(`${x0 + 200}px`);
    expect(box()?.style.top).toBe(`${y0 + 150}px`);
    expect(box()?.querySelector('[data-demo-pointer-arrow]')).toBeNull();
    expect(one('[data-demo-ring]')).toBeTruthy();
    expect(demoNow().box.at).toEqual({ x: x0 + 200, y: y0 + 150 });
    // Far off: kept on the screen.
    fireEvent.pointerDown(box() as HTMLElement, { button: 0, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(window, { clientX: 5000, clientY: 5000 });
    fireEvent.pointerUp(window);
    await waitFor(() => expect(box()?.style.left).toBe(`${1440 - 280 - 8}px`));
    // A drag given up by Escape: back where it stood.
    const before = demoNow().box.at;
    fireEvent.pointerDown(box() as HTMLElement, { button: 0, clientX: 500, clientY: 500 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300 });
    await waitFor(() => expect(demoNow().box.at).not.toEqual(before));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(demoNow().box.at).toEqual(before);
    // A press on its buttons is no drag.
    fireEvent.pointerDown(box()?.querySelector('[data-demo-pointer-next]') as HTMLElement, { button: 0, clientX: 10, clientY: 10 });
    fireEvent.pointerMove(window, { clientX: 300, clientY: 300 });
    expect(demoNow().box.at).toEqual(before);
  });

  it('the arrow keys move it from its title line, Enter puts it back at its place with its arrow', async () => {
    await waitFor(() => expect(box()).toBeTruthy());
    const handle = () => box()?.querySelector('[data-demo-pointer-handle]') as HTMLElement;
    const x0 = Number.parseFloat(box()?.style.left ?? '0');
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    await waitFor(() => expect(box()?.style.left).toBe(`${x0 + 16}px`));
    expect(box()?.querySelector('[data-demo-pointer-arrow]')).toBeNull();
    fireEvent.keyDown(handle(), { key: 'Enter' });
    await waitFor(() => expect(box()?.querySelector('[data-demo-pointer-arrow]')).toBeTruthy());
    expect(box()?.style.left).toBe(`${x0}px`);
    // The title line is a button: Space and a double-click put the box back too.
    fireEvent.keyDown(handle(), { key: 'ArrowDown' });
    await waitFor(() => expect(demoNow().box.at).not.toBeNull());
    fireEvent.keyDown(handle(), { key: ' ' });
    expect(demoNow().box.at).toBeNull();
    fireEvent.keyDown(handle(), { key: 'ArrowUp' });
    await waitFor(() => expect(demoNow().box.at).not.toBeNull());
    fireEvent.doubleClick(handle());
    expect(demoNow().box.at).toBeNull();
    expect(handle().getAttribute('role')).toBe('button');
    expect(handle().getAttribute('aria-roledescription')).toBe('Griff zum Verschieben');
  });

  it('Escape during a drag gives only the drag up: no other listener hears it', async () => {
    await waitFor(() => expect(box()).toBeTruthy());
    let heard = 0;
    const listen = (e: KeyboardEvent) => {
      if (e.key === 'Escape') heard += 1;
    };
    document.addEventListener('keydown', listen);
    try {
      fireEvent.pointerDown(box() as HTMLElement, { button: 0, clientX: 500, clientY: 500 });
      fireEvent.pointerMove(window, { clientX: 300, clientY: 300 });
      await waitFor(() => expect(demoNow().box.at).not.toBeNull());
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(demoNow().box.at).toBeNull();
      expect(heard).toBe(0);
      // After the drag Escape is everyone's again.
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(heard).toBe(1);
    } finally {
      document.removeEventListener('keydown', listen);
    }
  });

  it('its ✕ closes it and the demo goes on; „Zeig mir, wo“ brings it back', async () => {
    await waitFor(() => expect(box()).toBeTruthy());
    act(() => void fireEvent.click(box()?.querySelector('[data-demo-pointer-close]') as HTMLElement));
    expect(box()).toBeNull();
    expect(demoNow().example).toBe('lerchenbuehl');
    expect(demoNow().at).toBe(0);
    // The ring still marks the place, the window says the step and its buttons work.
    expect(one('[data-demo-ring]')).toBeTruthy();
    await waitFor(() => expect(one('[data-demo] [data-demo-text]')).toBeTruthy());
    expect(one('[data-demo-show]')?.hasAttribute('disabled')).toBe(false);
    act(() => void fireEvent.click(one('[data-demo-show]') as HTMLElement));
    await waitFor(() => expect(box()?.getAttribute('data-demo-pointer')).toBe('projekt'));
    expect(box()?.querySelector('[data-demo-pointer-arrow]')).toBeTruthy();
  });

  it('the next step’s box stands at its place again, shown, with its arrow', async () => {
    await waitFor(() => expect(box()).toBeTruthy());
    fireEvent.keyDown(box()?.querySelector('[data-demo-pointer-handle]') as HTMLElement, { key: 'ArrowDown' });
    await waitFor(() => expect(box()?.hasAttribute('data-demo-pointer-moved')).toBe(true));
    act(() => demoGo(1));
    await waitFor(() => expect(box()?.getAttribute('data-demo-pointer')).toBe('workflow'));
    expect(box()?.hasAttribute('data-demo-pointer-moved')).toBe(false);
    expect(box()?.querySelector('[data-demo-pointer-arrow]')).toBeTruthy();
    // Closed at one step: the next shows its box again.
    act(() => void fireEvent.click(box()?.querySelector('[data-demo-pointer-close]') as HTMLElement));
    expect(box()).toBeNull();
    act(() => demoGo(2));
    await waitFor(() => expect(box()?.getAttribute('data-demo-pointer')).toBe('ablage'));
    expect(demoNow().box).toEqual({ closed: false, at: null });
  });
});
