/**
 * NF4: the place to click is marked. Which spot a step marks (`demoMarkSelector`, by the attributes the parts
 * write) and where the box stands beside it (`pointerPlace`): right, left, below or above, the first that fits,
 * its arrow at the spot's centre; inside a spot too large for any.
 */
import { type DemoStep, demoSteps } from '@lv-studio/app-state';
import { describe, expect, it } from 'vitest';
import { boxOnScreen, demoMarkSelector, pointerPlace } from './demo.js';

const IDS = { projekt: 'projekt', workflow: 'stationen', dateien: 'dateien', eigenschaften: 'eigenschaften', baukasten: 'baukasten' };
const step = (id: string): DemoStep => {
  const s = demoSteps('lerchenbuehl').find((x) => x.id === id);
  if (!s) throw new Error(id);
  return s;
};

describe('the spot a step marks', () => {
  it('a window’s sign in a rail or the top bar; opening nothing', () => {
    expect(demoMarkSelector(step('workflow'), { kind: 'schalter', window: 'workflow' }, IDS)).toBe('[data-rail-item="stationen"], [data-dock-toggle="stationen"]');
    expect(demoMarkSelector(step('schaetzpreise'), { kind: 'schalter', window: 'baukasten' }, IDS)).toBe('[data-rail-item="baukasten"], [data-dock-toggle="baukasten"]');
  });

  it('↻ of the step’s Baustein, „LV erzeugen“, the Prüfpunkt’s settings, the middle', () => {
    const block = { kind: 'baustein' as const, path: ['wf-planning'], id: 'liste-raeume', settings: false };
    expect(demoMarkSelector(step('raumliste'), block, IDS)).toBe('[data-node-refresh-now-button="liste-raeume"]');
    expect(demoMarkSelector(step('lv'), block, IDS)).toBe('[data-lv-create-button]');
    expect(demoMarkSelector(step('pruefpunkt'), block, IDS)).toBe('[data-node-checkpoint-settings]');
    expect(demoMarkSelector(step('von-hand'), block, IDS)).toBe('[data-dock-middle-body]');
  });

  it('nothing without a place', () => {
    expect(demoMarkSelector(step('raumliste'), null, IDS)).toBeNull();
  });
});

describe('where the box stands', () => {
  const vw = 1440;
  const vh = 900;
  it('right of a sign in the left rail, the arrow at its centre', () => {
    const p = pointerPlace({ x: 8, y: 100, w: 28, h: 28 }, 280, 120, vw, vh);
    expect(p.side).toBe('rechts');
    expect(p.x).toBe(8 + 28 + 14);
    expect(p.y + p.arrow).toBe(114);
  });

  it('left of a button in the right column when the right has no room', () => {
    const p = pointerPlace({ x: 1340, y: 500, w: 40, h: 24 }, 280, 120, vw, vh);
    expect(p.side).toBe('links');
    expect(p.x + 280 + 14).toBe(1340);
  });

  it('below a wide bar, and inside the middle that no side can take', () => {
    expect(pointerPlace({ x: 300, y: 30, w: 450, h: 30 }, 280, 120, 1000, vh).side).toBe('unten');
    const inside = pointerPlace({ x: 360, y: 60, w: 1000, h: 700 }, 280, 120, vw, vh);
    expect(inside.side).toBe('innen');
    expect(inside.x).toBeGreaterThanOrEqual(360);
    expect(inside.x + 280).toBeLessThanOrEqual(1360);
  });

  it('kept on the screen', () => {
    const p = pointerPlace({ x: 8, y: 880, w: 28, h: 18 }, 280, 120, vw, vh);
    expect(p.y + 120).toBeLessThanOrEqual(vh - 8);
  });

  it('beside a tall, narrow window of a side, never over its head; beside a short one stacked below others', () => {
    const tall = { x: 44, y: 30, w: 300, h: 840 };
    const p = pointerPlace(tall, 280, 120, vw, vh);
    expect(p.side).toBe('rechts');
    expect(p.x).toBeGreaterThanOrEqual(tall.x + tall.w);
    const short = { x: 44, y: 600, w: 300, h: 160 };
    const q = pointerPlace(short, 280, 120, vw, vh);
    expect(q.side).toBe('rechts');
    expect(q.y + q.arrow).toBe(680);
  });
});

describe('a box moved by the planner (14 Dec 2026)', () => {
  it('stays wholly on the screen', () => {
    expect(boxOnScreen({ x: -50, y: -20 }, 120, 1000, 800)).toEqual({ x: 8, y: 8 });
    expect(boxOnScreen({ x: 900, y: 790 }, 120, 1000, 800)).toEqual({ x: 1000 - 280 - 8, y: 800 - 120 - 8 });
    expect(boxOnScreen({ x: 300.4, y: 200.6 }, 120, 1000, 800)).toEqual({ x: 300, y: 201 });
  });
});
