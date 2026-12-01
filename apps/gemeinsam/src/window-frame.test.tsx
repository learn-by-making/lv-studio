// @vitest-environment jsdom
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from './design.js';
import { BARE } from './test-design.js';
import { TEXTS } from './texts.js';
import { ViewToggle } from './view-toggle.js';
import { KIT_WINDOW_ID, minimizeWindow, WindowFrame } from './window-frame.js';

const t = TEXTS.window;

beforeEach(() => {
  try {
    localStorage.clear();
  } catch {
    /* no storage in this environment: the frame starts at its default anyway */
  }
});
afterEach(() => {
  cleanup();
  document.documentElement.style.removeProperty('--window-top');
});

const draw = (onClose: () => void, id = 'probe') =>
  render(
    <DesignFrame value={BARE}>
      <WindowFrame id={id} title="Baukasten" onClose={onClose}>
        <p>Inhalt</p>
      </WindowFrame>
    </DesignFrame>,
  );

const frame = (id = 'probe') => document.querySelector(`[data-window="${id}"]`) as HTMLElement;

describe('WindowFrame', () => {
  it('opens floating with its title and the four buttons — □ ⧉ ✕, no word link to close', () => {
    draw(() => undefined);
    expect(frame().getAttribute('data-window-mode')).toBe('float');
    expect(screen.getByRole('dialog', { name: 'Baukasten' })).toBeTruthy();
    for (const label of [t.minimize, t.maximize, t.popOut, t.close]) expect(screen.getByRole('button', { name: label })).toBeTruthy();
    expect(screen.getByRole('button', { name: t.close }).textContent).toBe(t.closeSign);
    expect(screen.getByText('Inhalt')).toBeTruthy();
  });

  it('✕ closes, □ fills the browser window and back, — makes it small and keeps the content mounted', () => {
    let closed = false;
    draw(() => {
      closed = true;
    });
    fireEvent.click(screen.getByRole('button', { name: t.maximize }));
    expect(frame().getAttribute('data-window-mode')).toBe('max');
    fireEvent.click(screen.getByRole('button', { name: t.unmaximize }));
    expect(frame().getAttribute('data-window-mode')).toBe('float');
    fireEvent.click(screen.getByRole('button', { name: t.minimize }));
    expect(frame().getAttribute('data-window-mode')).toBe('min');
    expect(document.querySelector('[data-window-content]')?.hasAttribute('hidden')).toBe(true);
    expect(screen.getByText('Inhalt', { selector: 'p' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: t.restore }));
    expect(frame().getAttribute('data-window-mode')).toBe('float');
    fireEvent.click(screen.getByRole('button', { name: t.close }));
    expect(closed).toBe(true);
  });

  it('a double click on the bar toggles full size; the last frame pressed lies on top', () => {
    render(
      <DesignFrame value={BARE}>
        <WindowFrame id="a" title="A" onClose={() => undefined}>
          <p>a</p>
        </WindowFrame>
        <WindowFrame id="b" title="B" onClose={() => undefined}>
          <p>b</p>
        </WindowFrame>
      </DesignFrame>,
    );
    const z = (id: string) => Number(frame(id).style.zIndex);
    expect(z('b')).toBeGreaterThan(z('a'));
    fireEvent.pointerDown(frame('a'));
    expect(z('a')).toBeGreaterThan(z('b'));
    fireEvent.doubleClick(frame('a').querySelector('[data-window-bar]') as HTMLElement);
    expect(frame('a').getAttribute('data-window-mode')).toBe('max');
  });
});

describe('no window under the fixed switch top right', () => {
  const apps = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
  const px = (css: string, name: string) => Number(new RegExp(`${name}:\\s*(\\d+(?:\\.\\d+)?)px`).exec(css)?.[1] ?? Number.NaN);

  // Only the layouts before the Beta stand under the studio's fixed switch; they are in the internal
  // repository only, so the check runs where they are.
  const layouts = ['stapel', 'reiter'].filter((l) => existsSync(join(apps, l, 'src', 'styles.css')));
  it.each(layouts)('%s: full size starts below the first bar, which reaches below the switch', (layout) => {
    const css = readFileSync(join(apps, layout, 'src', 'styles.css'), 'utf8');
    const top = px(css, '--window-top');
    expect(top).toBeGreaterThan(0);
    // The switch stands at --ss-oben with --ss-hoehe: the window's ✕ (its bar) must start below it.
    expect(top).toBeGreaterThanOrEqual(px(css, '--ss-oben') + px(css, '--ss-hoehe'));
    expect(css).toMatch(/\[data-window\]\[data-window-mode='max'\] \{ inset: var\(--window-top, 0px\) 0 0 0;/);
    expect(css).not.toMatch(/\[data-window-mode='max'\] \{ inset: 0;/);
  });

  it('a remembered place and dragging never bring the bar above --window-top', () => {
    document.documentElement.style.setProperty('--window-top', '52px');
    localStorage.setItem('lvs.window.probe', JSON.stringify({ mode: 'float', rect: { x: 0, y: 0, w: 600, h: 400 } }));
    draw(() => undefined);
    expect(Number.parseFloat(frame().style.top)).toBe(52);
    const bar = frame().querySelector('[data-window-bar]') as HTMLElement;
    fireEvent.pointerDown(bar, { button: 0, clientX: 300, clientY: 70 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 300, clientY: 0 }));
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 300, clientY: 0 }));
    });
    expect(Number.parseFloat(frame().style.top)).toBe(52);
  });
});

describe('resizing at every edge and corner', () => {
  it('a floating frame has eight handles, hidden from the screen reader; pulling the left edge moves x and keeps the right edge', () => {
    localStorage.setItem('lvs.window.probe', JSON.stringify({ mode: 'float', rect: { x: 200, y: 100, w: 600, h: 400 } }));
    draw(() => undefined);
    const edges = [...frame().querySelectorAll('[data-window-edge]')];
    expect(edges.map((e) => e.getAttribute('data-window-edge')).sort()).toEqual(['e', 'n', 'ne', 'nw', 's', 'se', 'sw', 'w']);
    expect(edges.every((e) => e.getAttribute('aria-hidden') === 'true' && !e.hasAttribute('tabindex'))).toBe(true);
    const west = frame().querySelector('[data-window-edge="w"]') as HTMLElement;
    fireEvent.pointerDown(west, { button: 0, clientX: 200, clientY: 300 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 150, clientY: 300 }));
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 150, clientY: 300 }));
    });
    expect([frame().style.left, frame().style.width, frame().style.top, frame().style.height]).toEqual(['150px', '650px', '100px', '400px']);
  });

  it('full size has no handles', () => {
    draw(() => undefined);
    fireEvent.click(screen.getByRole('button', { name: t.maximize }));
    expect(frame().querySelector('[data-window-edge]')).toBeNull();
  });
});

describe('ViewToggle „Ansicht | Baukasten“', () => {
  const tt = TEXTS.window;
  function Probe({ start = false }: { start?: boolean }) {
    const [open, setOpen] = useState(start);
    return (
      <DesignFrame value={BARE}>
        <ViewToggle kitOpen={open} openKit={() => setOpen(true)} toView={() => undefined} />
        {open ? (
          <WindowFrame id={KIT_WINDOW_ID} title="Baukasten" onClose={() => setOpen(false)}>
            <p>Graph</p>
          </WindowFrame>
        ) : null}
      </DesignFrame>
    );
  }
  const kit = () => document.querySelector(`[data-window="${KIT_WINDOW_ID}"]`) as HTMLElement | null;
  const pressed = (name: string) => screen.getByRole('button', { name }).getAttribute('aria-pressed');

  it('closed: „Ansicht“ is current; „Baukasten“ opens the window and becomes current', () => {
    render(<Probe />);
    expect(screen.getByRole('group', { name: tt.toggleLabel })).toBeTruthy();
    expect(pressed(tt.toggleView)).toBe('true');
    expect(pressed(tt.toggleKit)).toBe('false');
    fireEvent.click(screen.getByRole('button', { name: tt.toggleKit }));
    expect(kit()?.getAttribute('data-window-mode')).toBe('float');
    expect(pressed(tt.toggleKit)).toBe('true');
    expect(pressed(tt.toggleView)).toBe('false');
  });

  it('from full size „Ansicht“ makes it small, „Baukasten“ brings it back to full size', () => {
    render(<Probe start />);
    fireEvent.click(screen.getByRole('button', { name: tt.maximize }));
    expect(kit()?.getAttribute('data-window-mode')).toBe('max');
    fireEvent.click(screen.getByRole('button', { name: tt.toggleView }));
    expect(kit()?.getAttribute('data-window-mode')).toBe('min');
    expect(pressed(tt.toggleView)).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: tt.toggleKit }));
    expect(kit()?.getAttribute('data-window-mode')).toBe('max');
    expect(pressed(tt.toggleKit)).toBe('true');
  });

  it('made small from outside (a page opened): „Baukasten“ brings it back even though nothing else changes', () => {
    render(<Probe start />);
    act(() => void minimizeWindow(KIT_WINDOW_ID));
    expect(kit()?.getAttribute('data-window-mode')).toBe('min');
    expect(pressed(tt.toggleView)).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: tt.toggleKit }));
    expect(kit()?.getAttribute('data-window-mode')).toBe('float');
    // Clicking the current one again changes nothing.
    fireEvent.click(screen.getByRole('button', { name: tt.toggleKit }));
    expect(kit()?.getAttribute('data-window-mode')).toBe('float');
  });

  it('„Ansicht“ also makes small another window that fills the browser window; a floating one stays', () => {
    render(
      <>
        <Probe start />
        <DesignFrame value={BARE}>
          <WindowFrame id="other-max" title="Fahrplan" onClose={() => undefined}>
            <p>a</p>
          </WindowFrame>
          <WindowFrame id="other-float" title="Seite" onClose={() => undefined}>
            <p>b</p>
          </WindowFrame>
        </DesignFrame>
      </>,
    );
    fireEvent.doubleClick(frame('other-max').querySelector('[data-window-bar]') as HTMLElement);
    expect(frame('other-max').getAttribute('data-window-mode')).toBe('max');
    fireEvent.click(screen.getByRole('button', { name: tt.toggleView }));
    expect(kit()?.getAttribute('data-window-mode')).toBe('min');
    expect(frame('other-max').getAttribute('data-window-mode')).toBe('min');
    expect(frame('other-float').getAttribute('data-window-mode')).toBe('float');
  });
});
