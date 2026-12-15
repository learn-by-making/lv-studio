import { describe, expect, it } from 'vitest';
import {
  closeWindow,
  DOCK_MIN,
  DOCK_SIZE,
  mayStand,
  placesOf,
  type DockConfig,
  type DockView,
  dockLayout,
  fitArrangement,
  fitRowZone,
  isFolded,
  landingZone,
  moveWindow,
  openWindow,
  readArrangement,
  resetSplit,
  resetZone,
  resizeSplit,
  resizeZone,
  rowFitOf,
  setFloatRect,
  startArrangement,
  toggleFold,
  toggleLarge,
  toggleWindow,
  writeArrangement,
  zoneMin,
} from './dock.js';

const CONFIG: DockConfig = {
  windows: [
    { id: 'fahrplan', start: 'left', canBeLarge: true },
    { id: 'baukasten', start: 'closed', back: 'bottom', canBeLarge: true },
    { id: 'eigenschaften', start: 'right' },
  ],
};
const VIEW: DockView = { vw: 1600, vh: 1000, top: 80 };
const start = () => startArrangement(CONFIG, VIEW);

/** Every docked window stands in exactly the zone its place names, once. */
function consistent(a: ReturnType<typeof start>): void {
  for (const [id, w] of Object.entries(a.windows)) {
    const holding = (['left', 'right', 'top', 'bottom'] as const).filter((z) => a.zones[z].windows.includes(id));
    if (w.place === 'left' || w.place === 'right' || w.place === 'top' || w.place === 'bottom') expect(holding).toEqual([w.place]);
    else expect(holding).toEqual([]);
  }
}

describe('the start', () => {
  it('puts every window at its start place and every zone at its start size', () => {
    const a = start();
    expect(a.zones.left.windows).toEqual(['fahrplan']);
    expect(a.zones.right.windows).toEqual(['eigenschaften']);
    expect(a.zones.bottom.windows).toEqual([]);
    expect(a.windows.baukasten?.place).toBe('closed');
    expect(a.zones.left.size).toBe(DOCK_SIZE.left);
    expect(a.large).toBeNull();
    consistent(a);
  });
});

describe('toggle and move', () => {
  it('opens a closed window where it opens first, and closes it again remembering the place', () => {
    let a = toggleWindow(start(), 'baukasten', VIEW);
    expect(a.windows.baukasten?.place).toBe('bottom');
    expect(a.zones.bottom.windows).toEqual(['baukasten']);
    a = moveWindow(a, 'baukasten', 'right', VIEW);
    a = toggleWindow(a, 'baukasten', VIEW);
    expect(a.windows.baukasten?.place).toBe('closed');
    expect(a.zones.right.windows).toEqual(['eigenschaften']);
    a = toggleWindow(a, 'baukasten', VIEW);
    expect(a.windows.baukasten?.place).toBe('right');
    expect(a.zones.right.windows).toEqual(['eigenschaften', 'baukasten']);
    consistent(a);
  });

  it('moves a window to every zone and to floating, never standing in two zones', () => {
    let a = start();
    for (const to of ['right', 'bottom', 'left', 'float', 'bottom'] as const) {
      a = moveWindow(a, 'fahrplan', to, VIEW);
      expect(a.windows.fahrplan?.place).toBe(to);
      consistent(a);
    }
  });

  it('a window joining a zone gets an even share', () => {
    let a = moveWindow(start(), 'fahrplan', 'right', VIEW);
    a = resizeSplit(a, 'right', 0, 100, 800);
    a = toggleWindow(a, 'baukasten', VIEW);
    a = moveWindow(a, 'baukasten', 'right', VIEW);
    const shares = a.zones.right.windows.map((x) => a.windows[x]?.share ?? 0);
    expect(shares[0]).toBeCloseTo(0.625, 5);
    expect(shares[2]).toBeCloseTo(((shares[0] ?? 0) + (shares[1] ?? 0)) / 2, 5);
  });

  it('inserts at a given index', () => {
    let a = moveWindow(start(), 'fahrplan', 'right', VIEW, 0);
    expect(a.zones.right.windows).toEqual(['fahrplan', 'eigenschaften']);
    a = closeWindow(a, 'fahrplan');
    expect(a.zones.right.windows).toEqual(['eigenschaften']);
  });

  it('ignores a window it does not know', () => {
    const a = start();
    expect(moveWindow(a, 'nichts', 'left', VIEW)).toBe(a);
    expect(toggleWindow(a, 'nichts', VIEW)).toBe(a);
  });
});

describe('sizes', () => {
  it('keeps a zone between its smallest size and what leaves the middle its own', () => {
    const a = start();
    expect(resizeZone(a, 'left', 10, VIEW).zones.left.size).toBe(DOCK_MIN.side);
    const max = VIEW.vw - a.zones.right.size - DOCK_MIN.middleW;
    expect(resizeZone(a, 'left', 5000, VIEW).zones.left.size).toBe(max);
    const b = toggleWindow(a, 'baukasten', VIEW);
    expect(resizeZone(b, 'bottom', 5000, VIEW).zones.bottom.size).toBe(VIEW.vh - VIEW.top - DOCK_MIN.middleH);
    expect(resizeZone(b, 'bottom', 20, VIEW).zones.bottom.size).toBe(DOCK_MIN.bottom);
  });

  it('a double-click resets a zone and a split', () => {
    let a = resizeZone(start(), 'left', 500, VIEW);
    a = resetZone(a, 'left', VIEW);
    expect(a.zones.left.size).toBe(DOCK_SIZE.left);
    a = moveWindow(a, 'eigenschaften', 'left', VIEW);
    a = resizeSplit(a, 'left', 0, 150, 900);
    expect(a.windows.fahrplan?.share).not.toBeCloseTo(a.windows.eigenschaften?.share ?? 0);
    a = resetSplit(a, 'left');
    expect(a.windows.fahrplan?.share).toBe(a.windows.eigenschaften?.share);
  });

  it('a split moves its border and keeps both windows at their smallest size', () => {
    let a = moveWindow(start(), 'eigenschaften', 'left', VIEW);
    a = resizeSplit(a, 'left', 0, 100, 800);
    const [one, two] = a.zones.left.windows.map((x) => a.windows[x]?.share ?? 0);
    expect((one as number) * 800).toBeCloseTo(500, 5);
    expect((two as number) * 800).toBeCloseTo(300, 5);
    a = resizeSplit(a, 'left', 0, 5000, 800);
    const second = (a.windows.eigenschaften?.share ?? 0) * 800;
    expect(second).toBeCloseTo(DOCK_MIN.window, 5);
    expect(resizeSplit(a, 'left', 1, 10, 800)).toBe(a);
  });

  it('a floating window stays on the screen and below the top bar', () => {
    let a = moveWindow(start(), 'fahrplan', 'float', VIEW);
    a = setFloatRect(a, 'fahrplan', { x: -2000, y: -50, w: 10, h: 10 }, VIEW);
    const r = a.windows.fahrplan?.rect;
    expect(r?.w).toBe(DOCK_MIN.floatW);
    expect(r?.h).toBe(DOCK_MIN.floatH);
    expect(r?.y).toBe(VIEW.top);
    expect((r?.x ?? 0) + (r?.w ?? 0)).toBeGreaterThanOrEqual(120);
  });
});

describe('folding a window of a side column', () => {
  it('folds and opens only at the left or right; remembered; it counts only while there', () => {
    const a = toggleFold(start(), 'fahrplan');
    expect(isFolded(a, 'fahrplan')).toBe(true);
    expect(isFolded(toggleFold(a, 'fahrplan'), 'fahrplan')).toBe(false);
    expect(toggleFold(a, 'fahrplan').windows.fahrplan?.folded).toBeUndefined();
    // A closed window does not fold.
    expect(toggleFold(start(), 'baukasten')).toEqual(start());
    // Read back as stored.
    const back = readArrangement(writeArrangement(a), CONFIG, VIEW).arrangement;
    expect(isFolded(back, 'fahrplan')).toBe(true);
    // Moved to the bottom it shows its content again (the flag waits for a side).
    const below = moveWindow(a, 'fahrplan', 'bottom', VIEW, undefined, CONFIG);
    expect(isFolded(below, 'fahrplan')).toBe(false);
    expect(toggleFold(below, 'fahrplan')).toBe(below);
  });
});

describe('large', () => {
  it('only a window that may be large and is open; the same button brings it back', () => {
    let a = start();
    expect(toggleLarge(a, 'eigenschaften', CONFIG).large).toBeNull();
    expect(toggleLarge(a, 'baukasten', CONFIG).large).toBeNull();
    a = toggleLarge(a, 'fahrplan', CONFIG);
    expect(a.large).toBe('fahrplan');
    expect(dockLayout(a, false, null).zones.left).toEqual([]);
    expect(dockLayout(a, false, null).large).toBe('fahrplan');
    expect(toggleLarge(a, 'fahrplan', CONFIG).large).toBeNull();
    expect(closeWindow(a, 'fahrplan').large).toBeNull();
  });

  it('is never remembered', () => {
    const a = toggleLarge(start(), 'fahrplan', CONFIG);
    const back = readArrangement(writeArrangement(a), CONFIG, VIEW);
    expect(back.arrangement.large).toBeNull();
    expect(back.repairs).toEqual([]);
  });

  it('a window closed large opens large again; closed at its place it opens there (NF2: the Baukasten)', () => {
    let a = toggleWindow(start(), 'baukasten', VIEW, CONFIG);
    a = toggleLarge(a, 'baukasten', CONFIG);
    a = closeWindow(a, 'baukasten', CONFIG);
    expect(a.large).toBeNull();
    expect(a.windows.baukasten?.backLarge).toBe(true);
    // Remembered with the arrangement, as the place is.
    a = readArrangement(writeArrangement(a), CONFIG, VIEW).arrangement;
    a = openWindow(a, 'baukasten', VIEW, CONFIG);
    expect(a.large).toBe('baukasten');
    expect(a.windows.baukasten?.place).toBe('bottom');
    expect(a.windows.baukasten?.backLarge).toBeUndefined();
    consistent(a);
    // Back from large by its own button, then closed: it opens at its place, not large.
    a = closeWindow(toggleLarge(a, 'baukasten', CONFIG), 'baukasten', CONFIG);
    expect(a.windows.baukasten?.backLarge).toBeUndefined();
    expect(openWindow(a, 'baukasten', VIEW, CONFIG).large).toBeNull();
  });

  it('`startLarge`: a window that starts closed opens large the first time; only one that may be large', () => {
    const config: DockConfig = {
      windows: [
        { id: 'baukasten', start: 'closed', back: 'top', canBeLarge: true, startLarge: true, places: ['top', 'bottom', 'float'] },
        { id: 'eigenschaften', start: 'closed', back: 'right', startLarge: true },
      ],
    };
    let a = startArrangement(config, VIEW);
    expect(a.windows.baukasten?.backLarge).toBe(true);
    expect(a.windows.eigenschaften?.backLarge).toBeUndefined();
    a = toggleWindow(a, 'baukasten', VIEW, config);
    expect(a.large).toBe('baukasten');
    expect(a.zones.top.windows).toEqual(['baukasten']);
    expect(dockLayout(a, false, null, config).zones.top).toEqual([]);
    expect(toggleWindow(a, 'eigenschaften', VIEW, config).large).toBe('baukasten');
  });
});

describe('landing', () => {
  const area = { x: 0, y: 80, w: 1600, h: 920 };
  it('lands near an edge, floats in the middle and outside', () => {
    expect(landingZone({ x: 10, y: 400 }, area)).toBe('left');
    expect(landingZone({ x: 1590, y: 400 }, area)).toBe('right');
    expect(landingZone({ x: 800, y: 990 }, area)).toBe('bottom');
    expect(landingZone({ x: 800, y: 400 }, area)).toBeNull();
    expect(landingZone({ x: 800, y: 20 }, area)).toBeNull();
    // A corner: the nearer edge wins.
    expect(landingZone({ x: 5, y: 980 }, area)).toBe('left');
  });
});

describe('half width', () => {
  it('the side zones take no room; a side window lies over the middle as a panel', () => {
    const a = start();
    const wide = dockLayout(a, false, 'fahrplan');
    expect(wide.zones.left).toEqual(['fahrplan']);
    expect(wide.panel).toBeNull();
    const narrow = dockLayout(a, true, 'fahrplan');
    expect(narrow.zones.left).toEqual([]);
    expect(narrow.zones.right).toEqual([]);
    expect(narrow.panel).toBe('fahrplan');
    expect(dockLayout(a, true, null).panel).toBeNull();
    // A floating or bottom window is no panel.
    const b = moveWindow(a, 'fahrplan', 'bottom', VIEW);
    expect(dockLayout(b, true, 'fahrplan').panel).toBeNull();
    expect(dockLayout(b, true, 'fahrplan').zones.bottom).toEqual(['fahrplan']);
  });
});

describe('reading a stored arrangement', () => {
  it('comes back as it was written', () => {
    let a = moveWindow(start(), 'eigenschaften', 'bottom', VIEW);
    a = toggleWindow(a, 'baukasten', VIEW);
    a = resizeZone(a, 'bottom', 360, VIEW);
    const back = readArrangement(writeArrangement(a), CONFIG, VIEW);
    expect(back.repairs).toEqual([]);
    expect(back.arrangement).toEqual(a);
  });

  it('nothing stored: the start, no repairs', () => {
    expect(readArrangement(null, CONFIG, VIEW)).toEqual({ arrangement: start(), repairs: [] });
  });

  it('unreadable text gives the start and says so', () => {
    const r = readArrangement('{kaputt', CONFIG, VIEW);
    expect(r.arrangement).toEqual(start());
    expect(r.repairs).toEqual([{ kind: 'unreadable' }]);
  });

  it('a window the frame no longer has is dropped and named; a new one gets its start place', () => {
    const stored = JSON.parse(writeArrangement(start()));
    stored.windows.alt = { place: 'left', share: 1, rect: { x: 0, y: 0, w: 400, h: 300 }, back: 'left' };
    stored.zones.left.windows.push('alt');
    delete stored.windows.eigenschaften;
    const r = readArrangement(JSON.stringify(stored), CONFIG, VIEW);
    expect(r.arrangement.windows.alt).toBeUndefined();
    expect(r.arrangement.zones.left.windows).toEqual(['fahrplan']);
    expect(r.arrangement.windows.eigenschaften?.place).toBe('right');
    expect(r.repairs).toContainEqual({ kind: 'unknown-window', window: 'alt' });
    expect(r.repairs).toContainEqual({ kind: 'missing-window', window: 'eigenschaften' });
    expect(r.repairs).toContainEqual({ kind: 'zone-list', zone: 'left' });
    consistent(r.arrangement);
  });

  it('an arrangement for a larger screen is fitted, not thrown away', () => {
    const big: DockView = { vw: 2560, vh: 1440, top: 80 };
    let a = startArrangement(CONFIG, big);
    a = resizeZone(a, 'left', 1000, big);
    a = resizeZone(a, 'right', 900, big);
    a = toggleWindow(a, 'baukasten', big);
    a = resizeZone(a, 'bottom', 1000, big);
    a = moveWindow(a, 'baukasten', 'float', big);
    a = setFloatRect(a, 'baukasten', { x: 2000, y: 1200, w: 500, h: 200 }, big);
    a = moveWindow(a, 'baukasten', 'bottom', big);
    a = moveWindow(a, 'baukasten', 'float', big);
    const small: DockView = { vw: 1280, vh: 720, top: 80 };
    const r = readArrangement(writeArrangement(a), CONFIG, small);
    const z = r.arrangement.zones;
    expect(z.left.size + z.right.size).toBeLessThanOrEqual(small.vw - DOCK_MIN.middleW);
    expect(z.left.size).toBeGreaterThanOrEqual(DOCK_MIN.side);
    expect(z.bottom.size).toBeLessThanOrEqual(small.vh - small.top - DOCK_MIN.middleH);
    const rect = r.arrangement.windows.baukasten?.rect;
    expect((rect?.x ?? 0) + 120).toBeLessThanOrEqual(small.vw);
    expect((rect?.y ?? 0) + 40).toBeLessThanOrEqual(small.vh);
    expect(r.repairs.map((x) => x.kind)).toContain('zone-size');
    expect(r.repairs).toContainEqual({ kind: 'float-rect', window: 'baukasten' });
    // The windows stay where they were.
    expect(r.arrangement.windows.fahrplan?.place).toBe('left');
    expect(r.arrangement.windows.baukasten?.place).toBe('float');
  });

  it('a value of the wrong type falls back for that value only', () => {
    const stored = JSON.parse(writeArrangement(start()));
    stored.windows.fahrplan.share = -3;
    stored.windows.fahrplan.place = 'irgendwo';
    stored.zones.right.size = 'breit';
    const r = readArrangement(JSON.stringify(stored), CONFIG, VIEW);
    expect(r.arrangement.windows.fahrplan?.share).toBe(1);
    expect(r.arrangement.windows.fahrplan?.place).toBe('left');
    expect(r.arrangement.zones.right.size).toBe(DOCK_SIZE.right);
    consistent(r.arrangement);
  });

  it('fitting an arrangement that fits changes nothing', () => {
    const a = start();
    expect(fitArrangement(a, VIEW)).toEqual({ arrangement: a, repairs: [] });
  });
});

describe('each window says where it may dock; the top zone', () => {
  const FRAME: DockConfig = {
    windows: [
      { id: 'stationen', start: 'left', places: ['top', 'bottom', 'left', 'right', 'float'], narrowColumn: true },
      { id: 'fahrplan', start: 'bottom', canBeLarge: true, places: ['left', 'right', 'bottom', 'float'] },
      { id: 'baukasten', start: 'closed', back: 'bottom', canBeLarge: true, places: ['left', 'right', 'bottom', 'float'] },
      { id: 'eigenschaften', start: 'right', places: ['bottom', 'left', 'right', 'float'] },
    ],
  };
  const fresh = () => startArrangement(FRAME, VIEW);

  it('the allowed places per window, as the frame names them', () => {
    expect(placesOf(FRAME, 'stationen')).toEqual(['top', 'bottom', 'left', 'right', 'float']);
    expect(placesOf(FRAME, 'eigenschaften')).toEqual(['bottom', 'left', 'right', 'float']);
    expect(placesOf(FRAME, 'fahrplan')).toEqual(['left', 'right', 'bottom', 'float']);
    // Without a list: the four default places, not the top.
    expect(placesOf(CONFIG, 'fahrplan')).toEqual(['left', 'bottom', 'right', 'float']);
    expect(placesOf(FRAME, 'nichts')).toEqual([]);
    expect(mayStand(FRAME, 'eigenschaften', 'top')).toBe(false);
    expect(mayStand(FRAME, 'eigenschaften', 'closed')).toBe(true);
  });

  it('the start: Stationen left, Fahrplan bottom, Eigenschaften right, Baukasten closed', () => {
    const a = fresh();
    expect(a.zones.left.windows).toEqual(['stationen']);
    expect(a.zones.bottom.windows).toEqual(['fahrplan']);
    expect(a.zones.right.windows).toEqual(['eigenschaften']);
    expect(a.zones.top).toEqual({ size: DOCK_SIZE.top, windows: [] });
    consistent(a);
  });

  it('a move to a place the window may not have changes nothing; an allowed one docks at the top', () => {
    const a = fresh();
    expect(moveWindow(a, 'eigenschaften', 'top', VIEW, undefined, FRAME)).toBe(a);
    expect(moveWindow(a, 'fahrplan', 'top', VIEW, undefined, FRAME)).toBe(a);
    const b = moveWindow(a, 'stationen', 'top', VIEW, undefined, FRAME);
    expect(b.windows.stationen?.place).toBe('top');
    expect(b.zones.top.windows).toEqual(['stationen']);
    expect(b.zones.left.windows).toEqual([]);
    consistent(b);
  });

  it('two windows in the left zone share it', () => {
    const a = moveWindow(fresh(), 'eigenschaften', 'left', VIEW, undefined, FRAME);
    expect(a.zones.left.windows).toEqual(['stationen', 'eigenschaften']);
    consistent(a);
  });

  it('the top zone keeps the middle its smallest height together with the bottom', () => {
    const a = moveWindow(fresh(), 'stationen', 'top', VIEW, undefined, FRAME);
    expect(resizeZone(a, 'top', 10, VIEW).zones.top.size).toBe(DOCK_MIN.top);
    expect(resizeZone(a, 'top', 5000, VIEW).zones.top.size).toBe(VIEW.vh - VIEW.top - a.zones.bottom.size - DOCK_MIN.middleH);
    expect(resizeZone(a, 'bottom', 5000, VIEW).zones.bottom.size).toBe(VIEW.vh - VIEW.top - a.zones.top.size - DOCK_MIN.middleH);
    expect(resetZone(resizeZone(a, 'top', 200, VIEW), 'top', VIEW).zones.top.size).toBe(DOCK_SIZE.top);
  });

  it('a carried window lands only at an edge it may have', () => {
    const area = { x: 0, y: 80, w: 1600, h: 920 };
    expect(landingZone({ x: 800, y: 90 }, area)).toBe('top');
    expect(landingZone({ x: 800, y: 90 }, area, undefined, placesOf(FRAME, 'stationen'))).toBe('top');
    expect(landingZone({ x: 800, y: 90 }, area, undefined, placesOf(FRAME, 'eigenschaften'))).toBeNull();
    // A corner where top is not allowed: the other edge.
    expect(landingZone({ x: 20, y: 85 }, area, undefined, placesOf(FRAME, 'eigenschaften'))).toBe('left');
  });

  it('at half width the narrow column stays in its zone; another side window is a panel', () => {
    const a = moveWindow(fresh(), 'eigenschaften', 'left', VIEW, undefined, FRAME);
    const narrow = dockLayout(a, true, 'eigenschaften', FRAME);
    expect(narrow.zones.left).toEqual(['stationen']);
    expect(narrow.panel).toBe('eigenschaften');
    // Never a panel itself.
    expect(dockLayout(a, true, 'stationen', FRAME).panel).toBeNull();
    // Without the config: no column.
    expect(dockLayout(a, true, null).zones.left).toEqual([]);
  });

  it('an arrangement stored by an older version opens without a fault: Stationen gets its start place, the rest stays', () => {
    // As an older frame stored it (three zones, three windows, no top).
    const before = JSON.stringify({
      zones: { left: { size: 320, windows: ['fahrplan'] }, right: { size: 380, windows: ['eigenschaften'] }, bottom: { size: 300, windows: ['baukasten'] } },
      windows: {
        fahrplan: { place: 'left', share: 1, rect: { x: 100, y: 100, w: 600, h: 400 }, back: 'left' },
        baukasten: { place: 'bottom', share: 1, rect: { x: 100, y: 100, w: 600, h: 400 }, back: 'bottom' },
        eigenschaften: { place: 'right', share: 1, rect: { x: 100, y: 100, w: 600, h: 400 }, back: 'right' },
      },
    });
    const r = readArrangement(before, FRAME, VIEW);
    expect(r.arrangement.windows.stationen?.place).toBe('left');
    expect(r.arrangement.zones.left.windows).toEqual(['fahrplan', 'stationen']);
    expect(r.arrangement.windows.fahrplan?.place).toBe('left');
    expect(r.arrangement.windows.baukasten?.place).toBe('bottom');
    expect(r.arrangement.windows.eigenschaften?.place).toBe('right');
    expect(r.arrangement.zones.top).toEqual({ size: DOCK_SIZE.top, windows: [] });
    expect(r.repairs).toContainEqual({ kind: 'missing-window', window: 'stationen' });
    consistent(r.arrangement);
  });

  it('a new window that starts closed is added without a word: nothing on the screen changes', () => {
    const stored = writeArrangement(startArrangement(CONFIG, VIEW));
    const more: DockConfig = { windows: [...CONFIG.windows, { id: 'verlauf', start: 'closed', back: 'right' }] };
    const r = readArrangement(stored, more, VIEW);
    expect(r.arrangement.windows.verlauf?.place).toBe('closed');
    expect(r.repairs).toEqual([]);
  });

  it('a stored place the window may not have goes back to its start, and is said', () => {
    const stored = JSON.parse(writeArrangement(fresh()));
    stored.windows.eigenschaften.place = 'top';
    stored.windows.eigenschaften.back = 'top';
    stored.zones.top.windows = ['eigenschaften'];
    stored.zones.right.windows = [];
    const r = readArrangement(JSON.stringify(stored), FRAME, VIEW);
    expect(r.arrangement.windows.eigenschaften?.place).toBe('right');
    expect(r.arrangement.windows.eigenschaften?.back).toBe('right');
    expect(r.arrangement.zones.top.windows).toEqual([]);
    expect(r.repairs).toContainEqual({ kind: 'place-not-allowed', window: 'eigenschaften' });
    consistent(r.arrangement);
  });
});

describe('a top or bottom zone that holds only a window following its content (fitsRow, „Stationen“ in two rows)', () => {
  const FIT: DockConfig = {
    windows: [
      { id: 'stationen', start: 'left', places: ['top', 'bottom', 'left', 'right', 'float'], narrowColumn: true, fitsRow: true },
      { id: 'fahrplan', start: 'bottom', canBeLarge: true },
      { id: 'eigenschaften', start: 'right', places: ['bottom', 'left', 'right', 'float'] },
    ],
  };
  const fresh = () => startArrangement(FIT, VIEW);

  it('the zone follows the window only where it is alone at the top or the bottom', () => {
    const top = moveWindow(fresh(), 'stationen', 'top', VIEW, undefined, FIT);
    expect(rowFitOf(top, 'top', FIT)).toBe('stationen');
    expect(rowFitOf(top, 'bottom', FIT)).toBeNull();
    const beside = moveWindow(fresh(), 'stationen', 'bottom', VIEW, undefined, FIT);
    expect(rowFitOf(beside, 'bottom', FIT)).toBeNull();
    expect(rowFitOf(closeWindow(beside, 'fahrplan', FIT), 'bottom', FIT)).toBe('stationen');
    expect(rowFitOf(moveWindow(fresh(), 'stationen', 'left', VIEW, undefined, FIT), 'left', FIT)).toBeNull();
    expect(rowFitOf(top, 'top')).toBeNull();
  });

  it('such a zone may be as low as the smallest top zone, also at the bottom', () => {
    const alone = closeWindow(moveWindow(fresh(), 'stationen', 'bottom', VIEW, undefined, FIT), 'fahrplan', FIT);
    expect(zoneMin('bottom', alone, FIT)).toBe(DOCK_MIN.top);
    expect(zoneMin('bottom', fresh(), FIT)).toBe(DOCK_MIN.bottom);
    const low = { ...alone, zones: { ...alone.zones, bottom: { ...alone.zones.bottom, size: 90 } } };
    expect(fitArrangement(low, VIEW, FIT).arrangement.zones.bottom.size).toBe(90);
    expect(fitArrangement(low, VIEW).arrangement.zones.bottom.size).toBe(DOCK_MIN.bottom);
  });

  it('fitted on docking to the height the content asks for; otherwise only higher', () => {
    const top = moveWindow(fresh(), 'stationen', 'top', VIEW, undefined, FIT);
    expect(top.zones.top.size).toBe(DOCK_SIZE.top);
    expect(fitRowZone(top, 'top', 100, VIEW, true).zones.top.size).toBe(100);
    expect(fitRowZone(top, 'top', 76, VIEW, true).zones.top.size).toBe(76);
    expect(fitRowZone(top, 'top', 100, VIEW, false).zones.top.size).toBe(100);
    expect(fitRowZone(top, 'top', 76, VIEW, false)).toBe(top);
    // never below the smallest top zone, never beyond what leaves the middle its smallest height
    expect(fitRowZone(top, 'top', 20, VIEW, true).zones.top.size).toBe(DOCK_MIN.top);
    const tall = fitRowZone(top, 'top', 5000, VIEW, true);
    expect(tall.zones.top.size).toBe(VIEW.vh - VIEW.top - tall.zones.bottom.size - DOCK_MIN.middleH);
  });

  it('a drag goes higher freely and lower only to the content (the frame hands it in as the smallest size)', () => {
    const top = fitRowZone(moveWindow(fresh(), 'stationen', 'top', VIEW, undefined, FIT), 'top', 100, VIEW, true);
    expect(resizeZone(top, 'top', 180, VIEW, 100).zones.top.size).toBe(180);
    expect(resizeZone(top, 'top', 70, VIEW, 100).zones.top.size).toBe(100);
  });

  it('a remembered zone below the smallest size is lifted to it on reading', () => {
    const stored = moveWindow(fresh(), 'stationen', 'top', VIEW, undefined, FIT);
    const raw = writeArrangement({ ...stored, zones: { ...stored.zones, top: { ...stored.zones.top, size: 40 } } });
    const r = readArrangement(raw, FIT, VIEW);
    expect(r.arrangement.zones.top.size).toBe(DOCK_MIN.top);
    expect(r.repairs).toContainEqual({ kind: 'zone-size', zone: 'top', from: 40, to: DOCK_MIN.top });
  });

  it('when a second window joins, or the window leaves, the zone takes its start size again', () => {
    const beside = moveWindow(fresh(), 'stationen', 'bottom', VIEW, undefined, FIT);
    const alone = fitRowZone(closeWindow(beside, 'fahrplan', FIT), 'bottom', 90, VIEW, true);
    expect(alone.zones.bottom.size).toBe(90);
    // the Fahrplan comes back by its switch: not squeezed to two rows
    expect(toggleWindow(alone, 'fahrplan', VIEW, FIT).zones.bottom.size).toBe(DOCK_SIZE.bottom);
    expect(moveWindow(alone, 'eigenschaften', 'bottom', VIEW, undefined, FIT).zones.bottom.size).toBe(DOCK_SIZE.bottom);
    // „Workflow“ leaves: whoever comes next finds the start size
    expect(moveWindow(alone, 'stationen', 'left', VIEW, undefined, FIT).zones.bottom.size).toBe(DOCK_SIZE.bottom);
    expect(closeWindow(alone, 'stationen', FIT).zones.bottom.size).toBe(DOCK_SIZE.bottom);
    // a zone the planner made higher keeps its height
    const high = resizeZone(alone, 'bottom', 420, VIEW, 90);
    expect(toggleWindow(high, 'fahrplan', VIEW, FIT).zones.bottom.size).toBe(420);
  });
});

describe('no window replaces another (14 Dec 2026), retired windows, the middle in full', () => {
  const V: DockView = { vw: 1600, vh: 1000, top: 60 };
  const RULES: DockConfig = {
    retired: ['baukasten'],
    windows: [
      { id: 'workflow', start: 'left', places: ['left', 'float'] },
      { id: 'projekte', start: 'closed', back: 'left', places: ['left', 'float'] },
      { id: 'dateien', start: 'closed', back: 'left', places: ['left', 'float'] },
      { id: 'eigenschaften', start: 'right', places: ['right', 'bottom', 'float'], stacksWith: ['gliederung'] },
      { id: 'gliederung', start: 'closed', back: 'right', places: ['right', 'bottom', 'float'], stacksWith: ['eigenschaften'] },
      { id: 'verlauf', start: 'closed', back: 'right', places: ['right', 'bottom', 'float'] },
      { id: 'fahrplan', start: 'bottom', places: ['top', 'bottom', 'float'] },
    ],
  };

  it('opening a window stacks it below the open windows of its side; none is closed, the side is shared evenly', () => {
    let a = startArrangement(RULES, V);
    a = openWindow(a, 'dateien', V, RULES);
    expect(a.zones.left.windows).toEqual(['workflow', 'dateien']);
    expect(a.windows.workflow?.place).toBe('left');
    a = toggleWindow(a, 'projekte', V, RULES);
    expect(a.zones.left.windows).toEqual(['workflow', 'dateien', 'projekte']);
    const shares = a.zones.left.windows.map((x) => a.windows[x]?.share);
    expect(new Set(shares).size).toBe(1);
    // closed and opened again it comes back at the end of the stack
    a = toggleWindow(closeWindow(a, 'workflow', RULES), 'workflow', V, RULES);
    expect(a.zones.left.windows).toEqual(['dateien', 'projekte', 'workflow']);
  });

  it('at the right as well: Verlauf stacks below Eigenschaften and Gliederung', () => {
    let a = startArrangement(RULES, V);
    a = openWindow(a, 'gliederung', V, RULES);
    a = openWindow(a, 'verlauf', V, RULES);
    expect(a.zones.right.windows).toEqual(['eigenschaften', 'gliederung', 'verlauf']);
    expect(openWindow(a, 'workflow', V, RULES)).toBe(a);
  });

  it('a stored arrangement with the old lock reads without a word; the lock is dropped; a retired window goes silently', () => {
    const stored = JSON.parse(writeArrangement(startArrangement(RULES, V)));
    stored.windows.workflow.locked = true;
    stored.windows.baukasten = { place: 'bottom', share: 1, rect: { x: 0, y: 80, w: 400, h: 300 }, back: 'bottom' };
    stored.zones.bottom.windows = ['fahrplan', 'baukasten'];
    const { arrangement, repairs } = readArrangement(JSON.stringify(stored), RULES, V);
    expect(arrangement.windows.workflow?.place).toBe('left');
    expect(arrangement.windows.workflow).not.toHaveProperty('locked');
    expect(arrangement.windows.baukasten).toBeUndefined();
    expect(arrangement.zones.bottom.windows).toEqual(['fahrplan']);
    expect(repairs).toEqual([]);
    expect(writeArrangement(arrangement)).not.toContain('locked');
  });

  it('the side goes before the middle: docking at the top or the bottom never changes a side, nor a side the rows', () => {
    let a = openWindow(startArrangement(RULES, V), 'dateien', V, RULES);
    const left = a.zones.left;
    const right = a.zones.right;
    a = moveWindow(a, 'fahrplan', 'top', V, undefined, RULES);
    expect(a.zones.left).toEqual(left);
    expect(a.zones.right).toEqual(right);
    // a side's room asks only the other side and the middle's width; a row's only the other row and the middle's height
    const wide = resizeZone(a, 'left', 5000, V);
    expect(wide.zones.left.size).toBe(V.vw - right.size - DOCK_MIN.middleW);
    const high = resizeZone(a, 'top', 5000, V);
    expect(high.zones.top.size).toBe(V.vh - V.top - DOCK_MIN.middleH);
  });

  it('the middle in full: no zone is drawn, floating windows stay, nothing is changed in the arrangement', () => {
    let a = startArrangement(RULES, V);
    a = moveWindow(a, 'fahrplan', 'float', V, undefined, RULES);
    const l = dockLayout(a, false, null, RULES, true);
    expect(l.zones).toEqual({ left: [], right: [], top: [], bottom: [] });
    expect(l.floating).toEqual(['fahrplan']);
    expect(l.full).toBe(true);
    expect(a.zones.left.windows).toEqual(['workflow']);
  });
});
