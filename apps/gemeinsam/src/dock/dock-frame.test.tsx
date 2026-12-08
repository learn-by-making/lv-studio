// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DesignFrame } from '../controls/design.js';
import type { DockConfig } from './dock.js';
import { DockFrame, type DockWords, useDock } from './dock-frame.js';
import { BARE } from '../controls/test-design.js';
import { TEXTS } from '../texts.js';

const KEY = 'lvs.dock.test';
const CONFIG: DockConfig = {
  windows: [
    { id: 'fahrplan', start: 'left', canBeLarge: true },
    { id: 'baukasten', start: 'closed', back: 'bottom', canBeLarge: true },
    { id: 'eigenschaften', start: 'right' },
  ],
};
const sign = (label: string) => ({ label, sign: label.slice(0, 1) });
const WORDS: DockWords = {
  windows: 'Fenster',
  toggle: (title, open) => `${title} ${open ? 'aus' : 'ein'}`,
  to: { top: sign('oben'), left: sign('links'), bottom: sign('unten'), right: sign('rechts'), float: sign('frei') },
  large: sign('groß'),
  unlarge: sign('klein'),
  lock: { off: 'sperren', on: 'gesperrt', sign: 'S' },
  middleFull: { off: 'Mitte voll', on: 'Mitte normal', signOff: 'M', signOn: 'm' },
  closePanel: 'ausblenden',
  grip: (z) => `Rand ${z}`,
  split: 'Grenze',
  fold: { open: (t) => `${t} auf`, close: (t) => `${t} zu` },
  landing: { left: 'hier links', right: 'hier rechts', top: 'hier oben', bottom: 'hier unten' },
  fullscreen: { label: 'Vollbild', on: 'an', off: 'aus', signOn: 'V', signOff: 'v' },
  repaired: (r) => `repariert: ${r.map((x) => x.kind).join(',')}`,
};

function Probe({ onMessage }: { onMessage?: (t: string) => void }) {
  const dock = useDock({ storageKey: KEY, config: CONFIG, words: WORDS });
  return (
    <DockFrame
      dock={dock}
      windows={[
        { id: 'fahrplan', title: 'Fahrplan', content: <p>Inhalt Fahrplan</p> },
        { id: 'baukasten', title: 'Baukasten', content: <p>Inhalt Baukasten</p> },
        { id: 'eigenschaften', title: 'Eigenschaften', content: <p>Inhalt Eigenschaften</p> },
      ]}
      tabs={<nav>Reiter</nav>}
      middle={<p>Die Mitte</p>}
      {...(onMessage ? { onMessage } : {})}
    />
  );
}

const draw = (onMessage?: (t: string) => void) =>
  render(
    <DesignFrame value={BARE}>
      <Probe {...(onMessage ? { onMessage } : {})} />
    </DesignFrame>,
  );

const win = (id: string) => document.querySelector(`[data-window="${id}"]`) as HTMLElement | null;
const zoneOf = (id: string) => win(id)?.closest('[data-dock-zone]')?.getAttribute('data-dock-zone') ?? null;
const inZone = (zone: string) => [...document.querySelectorAll(`[data-dock-zone="${zone}"] [data-window]`)].map((w) => w.getAttribute('data-window'));
const press = (id: string, sel: string) => fireEvent.click(win(id)?.querySelector(sel) as HTMLElement);
const toggle = (id: string) => fireEvent.click(document.querySelector(`[data-dock-toggle="${id}"]`) as HTMLElement);

function width(px: number) {
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: px });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
}

beforeEach(() => {
  localStorage.clear();
  width(1600);
});
afterEach(() => cleanup());

describe('DockFrame', () => {
  it('draws the top bar with one button per window, the tabs, the middle and the start arrangement', () => {
    draw();
    expect([...document.querySelectorAll('[data-dock-toggle]')].map((b) => b.textContent)).toEqual(['Fahrplan', 'Baukasten', 'Eigenschaften']);
    expect(document.querySelector('[data-dock-toggle="fahrplan"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(document.querySelector('[data-dock-toggle="baukasten"]')?.getAttribute('aria-pressed')).toBe('false');
    expect(screen.getByText('Reiter')).toBeTruthy();
    expect(screen.getByText('Die Mitte')).toBeTruthy();
    expect(inZone('left')).toEqual(['fahrplan']);
    expect(inZone('right')).toEqual(['eigenschaften']);
    expect(win('baukasten')).toBeNull();
    // Each title line in one fixed order: (lock), the places, ⧉ second screen, (Vollbild), ✕.
    const buttons = [...(win('fahrplan')?.querySelectorAll('[data-window-buttons] button') ?? [])].map(
      (b) => b.getAttribute('data-dock-to') ?? (b.hasAttribute('data-dock-large') ? 'large' : b.hasAttribute('data-window-popout') ? 'popout' : 'close'),
    );
    // The group in the design's order: the places (left, right, bottom, top, float), ⧉, Vollbild, ×.
    expect(buttons).toEqual(['left', 'right', 'bottom', 'float', 'popout', 'large', 'close']);
    expect(win('eigenschaften')?.querySelector('[data-dock-large]')).toBeNull();
    expect(win('fahrplan')?.querySelector('[data-dock-to="left"]')?.getAttribute('aria-pressed')).toBe('true');
  });

  it('a top button opens a closed window where it opens first, and closes it again', () => {
    draw();
    toggle('baukasten');
    expect(zoneOf('baukasten')).toBe('bottom');
    expect(screen.getByText('Inhalt Baukasten')).toBeTruthy();
    toggle('baukasten');
    expect(win('baukasten')).toBeNull();
  });

  it('docks a window at every side by the buttons of its title line, two windows share a zone', () => {
    draw();
    press('fahrplan', '[data-dock-to="right"]');
    expect(inZone('right')).toEqual(['eigenschaften', 'fahrplan']);
    expect(document.querySelectorAll('[data-dock-zone="right"] [data-dock-split]').length).toBe(1);
    press('fahrplan', '[data-dock-to="bottom"]');
    expect(zoneOf('fahrplan')).toBe('bottom');
    press('fahrplan', '[data-dock-to="left"]');
    expect(zoneOf('fahrplan')).toBe('left');
    press('eigenschaften', '[data-dock-to="left"]');
    expect(inZone('left')).toEqual(['fahrplan', 'eigenschaften']);
    expect(document.querySelector('[data-dock-zone="right"]')).toBeNull();
  });

  it('lets a window float at its own rectangle, and ✕ closes it', () => {
    draw();
    press('eigenschaften', '[data-dock-to="float"]');
    const w = win('eigenschaften') as HTMLElement;
    expect(w.closest('[data-dock-floating]')).toBeTruthy();
    expect(w.getAttribute('data-window-mode')).toBe('float');
    expect(w.style.left).toMatch(/px$/);
    expect(w.querySelectorAll('[data-window-edge]').length).toBe(8);
    press('eigenschaften', '[data-window-close]');
    expect(win('eigenschaften')).toBeNull();
    toggle('eigenschaften');
    expect(win('eigenschaften')?.getAttribute('data-window-mode')).toBe('float');
  });

  it('„groß“ fills the middle; the same button or Escape brings it back', () => {
    draw();
    press('fahrplan', '[data-dock-large]');
    expect(win('fahrplan')?.closest('[data-dock-large-slot]')).toBeTruthy();
    expect(win('fahrplan')?.getAttribute('data-window-mode')).toBe('large');
    press('fahrplan', '[data-dock-large]');
    expect(zoneOf('fahrplan')).toBe('left');
    press('fahrplan', '[data-dock-large]');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(zoneOf('fahrplan')).toBe('left');
  });

  it('remembers the arrangement in this browser, but not „groß“', () => {
    const first = draw();
    press('fahrplan', '[data-dock-to="bottom"]');
    press('fahrplan', '[data-dock-large]');
    first.unmount();
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').windows.fahrplan.place).toBe('bottom');
    draw();
    expect(zoneOf('fahrplan')).toBe('bottom');
    expect(document.querySelector('[data-dock-large-slot]')).toBeNull();
  });

  it('a remembered arrangement that does not fit is repaired and said once', () => {
    localStorage.setItem(KEY, JSON.stringify({ zones: { left: { size: 1400, windows: ['fahrplan'] }, right: { size: 900, windows: ['eigenschaften'] }, bottom: { size: 300, windows: [] } }, windows: { fahrplan: { place: 'left', share: 1, rect: { x: 0, y: 0, w: 400, h: 300 }, back: 'left' }, eigenschaften: { place: 'right', share: 1, rect: { x: 0, y: 0, w: 400, h: 300 }, back: 'right' } } }));
    const said: string[] = [];
    draw((t) => said.push(t));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('zone-size');
    // The Baukasten, missing from it, starts closed: added without a word.
    expect(said[0]).not.toContain('missing-window');
    expect(zoneOf('fahrplan')).toBe('left');
  });

  it('a zone border moves by keyboard and a double-click resets it', () => {
    draw();
    const grip = document.querySelector('[data-dock-grip="left"]') as HTMLElement;
    const before = Number(grip.getAttribute('aria-valuenow'));
    fireEvent.keyDown(grip, { key: 'ArrowRight' });
    expect(Number(grip.getAttribute('aria-valuenow'))).toBe(before + 16);
    fireEvent.doubleClick(grip);
    expect(Number(grip.getAttribute('aria-valuenow'))).toBe(before);
  });

  it('a window carried by its title line lands at the edge it is let go at', () => {
    draw();
    const work = document.querySelector('[data-dock-work]') as HTMLElement;
    work.getBoundingClientRect = () => ({ left: 0, top: 80, width: 1600, height: 900, right: 1600, bottom: 980, x: 0, y: 80, toJSON: () => ({}) });
    const bar = win('fahrplan')?.querySelector('[data-window-bar]') as HTMLElement;
    fireEvent.pointerDown(bar, { button: 0, clientX: 100, clientY: 100 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 1590, clientY: 400 }));
    });
    expect(document.querySelector('[data-dock-landing]')?.getAttribute('data-dock-landing')).toBe('right');
    expect(screen.getByText('hier rechts')).toBeTruthy();
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 1590, clientY: 400 }));
    });
    expect(document.querySelector('[data-dock-landing]')).toBeNull();
    expect(inZone('right')).toEqual(['eigenschaften', 'fahrplan']);
    // Let go in the middle: it floats.
    const bar2 = win('fahrplan')?.querySelector('[data-window-bar]') as HTMLElement;
    fireEvent.pointerDown(bar2, { button: 0, clientX: 1500, clientY: 100 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 800, clientY: 400 }));
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 800, clientY: 400 }));
    });
    expect(win('fahrplan')?.getAttribute('data-window-mode')).toBe('float');
  });

  it('at half width a side window lies over the middle as a panel, closed by × or Escape', () => {
    width(900);
    draw();
    expect(document.querySelector('[data-dock-narrow]')).toBeTruthy();
    expect(win('fahrplan')).toBeNull();
    toggle('fahrplan');
    expect(win('fahrplan')?.closest('[data-dock-panel]')?.getAttribute('data-dock-panel')).toBe('left');
    expect(win('fahrplan')?.getAttribute('data-window-mode')).toBe('panel');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(win('fahrplan')).toBeNull();
    toggle('eigenschaften');
    press('eigenschaften', '[data-window-close]');
    expect(win('eigenschaften')).toBeNull();
    // The panel closed; the window keeps its place for the wide screen.
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').windows.eigenschaften.place).toBe('right');
  });

  it('a window in a side column folds to its head by the arrow before its name, remembered; beside it no border to drag', () => {
    draw();
    // Two windows in the left column.
    act(() => void press('eigenschaften', '[data-dock-to="left"]'));
    expect(inZone('left')).toEqual(['fahrplan', 'eigenschaften']);
    expect(document.querySelector('[data-dock-split="left"]')).not.toBeNull();
    const arrow = () => win('fahrplan')?.querySelector('[data-window-bar] > [data-window-fold]') as HTMLElement;
    expect(arrow().getAttribute('aria-expanded')).toBe('true');
    expect(arrow().getAttribute('aria-label')).toBe('Fahrplan zu');
    act(() => void fireEvent.click(arrow()));
    expect(win('fahrplan')?.hasAttribute('data-window-folded')).toBe(true);
    expect((document.querySelector('[data-window="fahrplan"] [data-window-content]') as HTMLElement).hidden).toBe(true);
    expect(arrow().getAttribute('aria-expanded')).toBe('false');
    expect(arrow().getAttribute('aria-label')).toBe('Fahrplan auf');
    // Its slot takes only its head; the other window the rest; a gap, no border to drag.
    expect((document.querySelector('[data-dock-slot="fahrplan"]') as HTMLElement).style.flex).toBe('0 0 auto');
    expect(document.querySelector('[data-dock-split="left"]')).toBeNull();
    expect(document.querySelector('[data-dock-gap="left"]')).not.toBeNull();
    // Remembered.
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').windows.fahrplan.folded).toBe(true);
    cleanup();
    draw();
    expect(win('fahrplan')?.hasAttribute('data-window-folded')).toBe(true);
    act(() => void fireEvent.click(arrow()));
    expect(win('fahrplan')?.hasAttribute('data-window-folded')).toBe(false);
    expect(document.querySelector('[data-dock-split="left"]')).not.toBeNull();
    // Floating or at the bottom, no arrow: only a side column folds.
    act(() => void press('fahrplan', '[data-dock-to="bottom"]'));
    expect(win('fahrplan')?.querySelector('[data-window-fold]')).toBeNull();
  });

  it('offers „in eigenem Fenster“ (second screen) in every title line', () => {
    draw();
    for (const id of ['fahrplan', 'eigenschaften']) expect(win(id)?.querySelector('[data-window-popout]')?.getAttribute('aria-label')).toBe(TEXTS.window.popOut);
  });
});

describe('DockFrame: each window says where it may dock; the top zone; a narrow column', () => {
  const KEY_A = 'lvs.dock.test-a';
  const CONFIG_A: DockConfig = {
    windows: [
      { id: 'stationen', start: 'left', places: ['top', 'bottom', 'left', 'right', 'float'], narrowColumn: true },
      { id: 'fahrplan', start: 'bottom', canBeLarge: true },
      { id: 'eigenschaften', start: 'right', places: ['bottom', 'left', 'right', 'float'] },
    ],
  };
  function ProbeA() {
    const dock = useDock({ storageKey: KEY_A, config: CONFIG_A, words: WORDS });
    return (
      <DockFrame
        dock={dock}
        windows={[
          { id: 'stationen', title: 'LV-Erstellung', switchLabel: 'Stationen', content: <p>Inhalt Stationen</p> },
          { id: 'fahrplan', title: 'Fahrplan', content: <p>Inhalt Fahrplan</p> },
          { id: 'eigenschaften', title: 'Eigenschaften', content: <p>Inhalt Eigenschaften</p> },
        ]}
        middle={<p>Die Mitte</p>}
      />
    );
  }
  const drawA = () =>
    render(
      <DesignFrame value={BARE}>
        <ProbeA />
      </DesignFrame>,
    );
  const places = (id: string) => [...(win(id)?.querySelectorAll('[data-dock-to]') ?? [])].map((b) => b.getAttribute('data-dock-to'));

  it('the title line offers only the places the window may have; a window without a list keeps the four of before', () => {
    drawA();
    expect(places('stationen')).toEqual(['left', 'right', 'bottom', 'top', 'float']);
    expect(places('eigenschaften')).toEqual(['left', 'right', 'bottom', 'float']);
    expect(places('fahrplan')).toEqual(['left', 'right', 'bottom', 'float']);
  });

  it('the switch says its own word, the title the window’s', () => {
    drawA();
    expect(document.querySelector('[data-dock-toggle="stationen"]')?.textContent).toBe('Stationen');
    expect(win('stationen')?.querySelector('[data-window-title]')?.textContent).toBe('LV-Erstellung');
  });

  it('docks at the top across the work area; two windows share the left zone', () => {
    drawA();
    press('stationen', '[data-dock-to="top"]');
    expect(zoneOf('stationen')).toBe('top');
    expect((document.querySelector('[data-dock-work]') as HTMLElement).style.getPropertyValue('--dock-top')).toMatch(/^\d+px$/);
    expect(document.querySelector('[data-dock-grip="top"]')).toBeTruthy();
    press('stationen', '[data-dock-to="left"]');
    press('eigenschaften', '[data-dock-to="left"]');
    expect(inZone('left')).toEqual(['stationen', 'eigenschaften']);
    expect(document.querySelectorAll('[data-dock-zone="left"] [data-dock-split]').length).toBe(1);
  });

  it('a window carried to an edge it may not have does not land there', () => {
    drawA();
    const work = document.querySelector('[data-dock-work]') as HTMLElement;
    work.getBoundingClientRect = () => ({ left: 0, top: 80, width: 1600, height: 900, right: 1600, bottom: 980, x: 0, y: 80, toJSON: () => ({}) });
    // „Eigenschaften“ near the top edge: no landing, it floats.
    const bar = win('eigenschaften')?.querySelector('[data-window-bar]') as HTMLElement;
    fireEvent.pointerDown(bar, { button: 0, clientX: 1400, clientY: 100 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 800, clientY: 90 }));
    });
    expect(document.querySelector('[data-dock-landing]')).toBeNull();
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 800, clientY: 90 }));
    });
    expect(win('eigenschaften')?.getAttribute('data-window-mode')).toBe('float');
    // „Stationen“ near the top edge: it lands at the top.
    const bar2 = win('stationen')?.querySelector('[data-window-bar]') as HTMLElement;
    fireEvent.pointerDown(bar2, { button: 0, clientX: 100, clientY: 100 });
    act(() => {
      window.dispatchEvent(new MouseEvent('pointermove', { clientX: 800, clientY: 90 }));
    });
    expect(document.querySelector('[data-dock-landing]')?.getAttribute('data-dock-landing')).toBe('top');
    act(() => {
      window.dispatchEvent(new MouseEvent('pointerup', { clientX: 800, clientY: 90 }));
    });
    expect(zoneOf('stationen')).toBe('top');
  });

  it('at half width the narrow column stays in its zone, narrowed; another side window is a panel', () => {
    width(960);
    drawA();
    expect(zoneOf('stationen')).toBe('left');
    expect((document.querySelector('[data-dock-work]') as HTMLElement).style.getPropertyValue('--dock-left')).toBe('180px');
    expect(document.querySelector('[data-dock-toggle="stationen"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(win('eigenschaften')).toBeNull();
    toggle('eigenschaften');
    expect(win('eigenschaften')?.closest('[data-dock-panel]')).toBeTruthy();
  });
});

describe('DockFrame: a top or bottom zone that holds only „Stationen“ is as high as its content (fitsRow)', () => {
  const KEY_F = 'lvs.dock.test-fit';
  const CONFIG_F: DockConfig = {
    windows: [
      { id: 'stationen', start: 'left', places: ['top', 'bottom', 'left', 'right', 'float'], narrowColumn: true, fitsRow: true },
      { id: 'fahrplan', start: 'bottom', canBeLarge: true },
    ],
  };
  // jsdom lays nothing out: the two rows are 90 px high, the zone gives its window its size less 10 px (the gap).
  const NATURAL = 90;
  const GAP = 10;
  const sizeOf = (z: string) => Number.parseInt((document.querySelector('[data-dock-work]') as HTMLElement).style.getPropertyValue(`--dock-${z}`), 10);
  const own = {
    offsetHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight'),
    clientHeight: Object.getOwnPropertyDescriptor(Element.prototype, 'clientHeight'),
  };
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute('data-window-body') && this.closest("[data-dock-in='top'], [data-dock-in='bottom']") ? NATURAL : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get(this: HTMLElement) {
        // The content, and the title line that stands beside it at the top or bottom: both as high as the window.
        const slot = this.hasAttribute('data-window-content') || this.hasAttribute('data-window-bar') ? this.closest('[data-dock-in]') : null;
        const z = slot?.getAttribute('data-dock-in');
        if (!slot || (z !== 'top' && z !== 'bottom')) return 0;
        return (sizeOf(z) - GAP) / (slot.parentElement?.querySelectorAll(':scope > [data-dock-slot]').length ?? 1);
      },
    });
  });
  afterEach(() => {
    if (own.offsetHeight) Object.defineProperty(HTMLElement.prototype, 'offsetHeight', own.offsetHeight);
    else Reflect.deleteProperty(HTMLElement.prototype, 'offsetHeight');
    Reflect.deleteProperty(HTMLElement.prototype, 'clientHeight');
    if (own.clientHeight) Object.defineProperty(Element.prototype, 'clientHeight', own.clientHeight);
  });
  function ProbeF() {
    const dock = useDock({ storageKey: KEY_F, config: CONFIG_F, words: WORDS });
    return (
      <DockFrame
        dock={dock}
        windows={[
          { id: 'stationen', title: 'LV-Erstellung', switchLabel: 'Stationen', content: <p>Inhalt Stationen</p> },
          { id: 'fahrplan', title: 'Fahrplan', content: <p>Inhalt Fahrplan</p> },
        ]}
        middle={<p>Die Mitte</p>}
      />
    );
  }
  const drawF = () =>
    render(
      <DesignFrame value={BARE}>
        <ProbeF />
      </DesignFrame>,
    );
  const r = { x: 400, y: 120, w: 600, h: 400 };

  it('docked at the top, the zone takes the height of the two rows, not its start size', () => {
    drawF();
    press('stationen', '[data-dock-to="top"]');
    expect(zoneOf('stationen')).toBe('top');
    expect(sizeOf('top')).toBe(NATURAL + GAP);
  });

  it('a remembered zone too low for the two rows grows on opening; a higher one stays', () => {
    const stored = (top: number) =>
      JSON.stringify({
        zones: { left: { size: 320, windows: [] }, right: { size: 380, windows: [] }, top: { size: top, windows: ['stationen'] }, bottom: { size: 300, windows: ['fahrplan'] } },
        windows: { stationen: { place: 'top', share: 1, rect: r, back: 'top' }, fahrplan: { place: 'bottom', share: 1, rect: r, back: 'bottom' } },
      });
    localStorage.setItem(KEY_F, stored(64));
    const first = drawF();
    expect(sizeOf('top')).toBe(NATURAL + GAP);
    first.unmount();
    localStorage.setItem(KEY_F, stored(160));
    drawF();
    expect(sizeOf('top')).toBe(160);
  });

  it('the border goes higher and stays, never lower than the rows; a double-click brings it to the rows', () => {
    drawF();
    press('stationen', '[data-dock-to="top"]');
    const grip = document.querySelector('[data-dock-grip="top"]') as HTMLElement;
    fireEvent.keyDown(grip, { key: 'ArrowDown' });
    expect(sizeOf('top')).toBe(NATURAL + GAP + 16);
    fireEvent.keyDown(grip, { key: 'ArrowUp' });
    fireEvent.keyDown(grip, { key: 'ArrowUp' });
    expect(sizeOf('top')).toBe(NATURAL + GAP);
    fireEvent.keyDown(grip, { key: 'ArrowDown' });
    fireEvent.keyDown(grip, { key: 'ArrowDown' });
    fireEvent.doubleClick(grip);
    expect(sizeOf('top')).toBe(NATURAL + GAP);
  });

  it('alone at the bottom it follows its rows; beside the Fahrplan the zone keeps the Fahrplan’s height', () => {
    drawF();
    press('stationen', '[data-dock-to="bottom"]');
    expect(inZone('bottom')).toEqual(['fahrplan', 'stationen']);
    expect(sizeOf('bottom')).toBe(300);
    toggle('fahrplan');
    expect(inZone('bottom')).toEqual(['stationen']);
    expect(sizeOf('bottom')).toBe(NATURAL + GAP);
    toggle('fahrplan');
    expect(inZone('bottom')).toEqual(['stationen', 'fahrplan']);
    expect(sizeOf('bottom')).toBe(300);
  });
});

describe('DockFrame: the top bar, a window’s own control, the status line', () => {
  function Full() {
    const dock = useDock({ storageKey: KEY, config: CONFIG, words: WORDS });
    return (
      <DockFrame
        dock={dock}
        windows={[
          { id: 'fahrplan', title: 'Fahrplan', content: <p>Inhalt Fahrplan</p>, bar: <button type="button">Legende</button> },
          { id: 'baukasten', title: 'Baukasten', content: <p>Inhalt Baukasten</p> },
          { id: 'eigenschaften', title: 'Eigenschaften', content: <p>Inhalt Eigenschaften</p> },
        ]}
        brand={<button type="button">Menü</button>}
        end={<button type="button">Suchen</button>}
        tail={<span data-probe-tail="" hidden />}
        middle={<p>Die Mitte</p>}
        status={<p>Statuszeile</p>}
      />
    );
  }
  const drawFull = () =>
    render(
      <DesignFrame value={BARE}>
        <Full />
      </DesignFrame>,
    );

  it('the top bar: brand left; then end, the window buttons, tail and the full-screen sign; the word „Fenster“ only as the group’s name', () => {
    drawFull();
    const top = document.querySelector('[data-dock-top]') as HTMLElement;
    const order = [...top.children].map((c) => [...c.attributes].map((a) => a.name).find((n) => n.startsWith('data-dock-')));
    expect(order).toEqual(['data-dock-brand', 'data-dock-space', 'data-dock-end', 'data-dock-toggles', 'data-dock-tail', 'data-dock-fullscreen']);
    expect(top.querySelector('[data-dock-toggles]')?.getAttribute('aria-label')).toBe('Fenster');
    expect(top.textContent).not.toContain('Fenster');
    // Full screen is always there; jsdom allows none, so it stands disabled, a sign with its name.
    const fs = top.querySelector('[data-dock-fullscreen]') as HTMLButtonElement;
    expect(fs.getAttribute('aria-label')).toBe('Vollbild');
    expect(fs.querySelector('svg')).not.toBeNull();
    expect(fs.textContent).toBe('');
  });

  it('a window’s own control stands in its title line right after the title, left of the group of buttons', () => {
    drawFull();
    const title = win('fahrplan')?.querySelector('[data-window-title]') as HTMLElement;
    const tools = title.nextElementSibling as HTMLElement;
    expect(tools.hasAttribute('data-window-tools')).toBe(true);
    const own = tools.firstElementChild as HTMLElement;
    expect(own.getAttribute('data-dock-window-bar')).toBe('fahrplan');
    expect(own.textContent).toBe('Legende');
    expect(tools.nextElementSibling?.hasAttribute('data-window-buttons')).toBe(true);
    expect(win('fahrplan')?.querySelector('[data-window-buttons] [data-dock-window-bar]')).toBeNull();
    // Without tools of its own, a space stands there.
    expect(win('eigenschaften')?.querySelector('[data-dock-window-bar]')).toBeNull();
    expect(win('eigenschaften')?.querySelector('[data-window-space]')).toBeTruthy();
  });

  it('a window opens and docks without an entrance: no place it is mounted at asks for motion', () => {
    drawFull();
    const button = document.querySelector('[data-dock-toggle="baukasten"]') as HTMLElement;
    fireEvent.pointerDown(button);
    fireEvent.click(button);
    expect(win('baukasten')).toBeTruthy();
    expect(document.querySelector('[data-dock-enter], [data-dock-ready], [data-dock-input]')).toBeNull();
  });

  it('the status line stands under the work area', () => {
    drawFull();
    const status = document.querySelector('[data-dock-status]') as HTMLElement;
    expect(status.textContent).toBe('Statuszeile');
    expect(status.previousElementSibling?.hasAttribute('data-dock-floating')).toBe(true);
    expect(document.querySelector('[data-dock-work] [data-dock-status]')).toBeNull();
  });
});

describe('DockFrame: the lock, a side that replaces, the middle’s head and Vollbild, the left over the middle', () => {
  const RULES: DockConfig = {
    replaceIn: ['left'],
    windows: [
      { id: 'workflow', start: 'left', places: ['left', 'float'], lockable: true },
      { id: 'dateien', start: 'closed', back: 'left', places: ['left', 'float'], lockable: true },
      { id: 'projekte', start: 'closed', back: 'left', places: ['left', 'float'], lockable: true },
      { id: 'fahrplan', start: 'bottom', places: ['bottom', 'float'], canBeLarge: true },
    ],
  };
  function Rules({ overlay = false }: { overlay?: boolean }) {
    const dock = useDock({ storageKey: KEY, config: RULES, words: WORDS });
    return (
      <DockFrame
        dock={dock}
        windows={[
          { id: 'workflow', title: 'Workflow', content: <p>W</p> },
          { id: 'dateien', title: 'Dateien', content: <p>D</p> },
          { id: 'projekte', title: 'Projekte', content: <p>P</p> },
          { id: 'fahrplan', title: 'Fahrplan', content: <p>F</p> },
        ]}
        middleHead={<span>Werkzeuge</span>}
        leftOverlay={overlay}
        middle={<p>Die Mitte</p>}
      />
    );
  }
  const drawRules = (overlay = false) =>
    render(
      <DesignFrame value={BARE}>
        <Rules overlay={overlay} />
      </DesignFrame>,
    );

  it('the group in the design’s order: lock · andocken · schwebend · ⧉ · Vollbild · ×; the lock only where the window may be locked', () => {
    drawRules();
    const kinds = (id: string) =>
      [...(win(id)?.querySelectorAll('[data-window-buttons] button') ?? [])].map(
        (b) => (b.hasAttribute('data-dock-lock') ? 'lock' : null) ?? b.getAttribute('data-dock-to') ?? (b.hasAttribute('data-dock-large') ? 'large' : b.hasAttribute('data-window-popout') ? 'popout' : 'close'),
      );
    expect(kinds('workflow')).toEqual(['lock', 'left', 'float', 'popout', 'close']);
    expect(kinds('fahrplan')).toEqual(['bottom', 'float', 'popout', 'large', 'close']);
    const lock = win('workflow')?.querySelector('[data-dock-lock]') as HTMLElement;
    expect(lock.getAttribute('aria-pressed')).toBe('false');
    expect(lock.getAttribute('aria-label')).toBe('sperren');
    fireEvent.click(lock);
    expect(win('workflow')?.querySelector('[data-dock-lock]')?.getAttribute('aria-pressed')).toBe('true');
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').windows.workflow.locked).toBe(true);
  });

  it('opening a window at a side that replaces: the unlocked one goes; a locked one stays and the new one stacks below it', () => {
    drawRules();
    toggle('dateien');
    expect(inZone('left')).toEqual(['dateien']);
    expect(win('workflow')).toBeNull();
    fireEvent.click(win('dateien')?.querySelector('[data-dock-lock]') as HTMLElement);
    toggle('projekte');
    expect(inZone('left')).toEqual(['dateien', 'projekte']);
    toggle('workflow');
    // „Projekte“ was not locked: it gives way; „Dateien“ stays.
    expect(inZone('left')).toEqual(['dateien', 'workflow']);
    // The bottom does not replace: the Fahrplan was never touched.
    expect(inZone('bottom')).toEqual(['fahrplan']);
  });

  it('the middle’s head carries the work window’s tools and its Vollbild: the zones go and come back (also by Escape)', () => {
    drawRules();
    const head = document.querySelector('[data-dock-middle-head]') as HTMLElement;
    expect(head.querySelector('[data-dock-middle-tools]')?.textContent).toBe('Werkzeuge');
    const full = head.querySelector('[data-dock-middle-full]') as HTMLElement;
    expect(full.getAttribute('aria-label')).toBe('Mitte voll');
    fireEvent.click(full);
    expect(document.querySelector('[data-dock-work]')?.hasAttribute('data-dock-full')).toBe(true);
    expect(inZone('left')).toEqual([]);
    expect(inZone('bottom')).toEqual([]);
    expect(full.getAttribute('aria-pressed')).toBe('true');
    act(() => void fireEvent.keyDown(document, { key: 'Escape' }));
    expect(inZone('left')).toEqual(['workflow']);
    expect(inZone('bottom')).toEqual(['fahrplan']);
    // Asking for a docked window while the middle is full gives the zones back.
    fireEvent.click(full);
    toggle('fahrplan');
    expect(inZone('bottom')).toEqual(['fahrplan']);
  });

  it('the left over the middle: the middle keeps its width, the left zone is marked to lie over it', () => {
    drawRules(true);
    const work = document.querySelector('[data-dock-work]') as HTMLElement;
    expect(work.hasAttribute('data-dock-left-overlay')).toBe(true);
    expect(work.style.getPropertyValue('--dock-left')).toBe('0px');
    expect(inZone('left')).toEqual(['workflow']);
  });
});
