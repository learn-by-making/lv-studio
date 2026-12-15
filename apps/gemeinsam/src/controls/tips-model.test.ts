import { describe, expect, it } from 'vitest';
import { FIRST_TIP_STATE, markSeen, placeTip, readTipState, switchTips, TIP_GAP, TIP_MARGIN, type Tip, tipFor, writeTipState } from './tips-model.js';

const TIPS: Tip[] = [
  { id: 'a.modus', when: 'modus:messen', title: 'Messen', text: 'Allgemein.' },
  { id: 'a.flaeche', when: 'werkzeug:flaeche', title: 'Fläche', text: 'Genauer.' },
  { id: 'a.flaeche-2', when: 'werkzeug:flaeche', title: 'Fläche 2', text: 'Noch einer.' },
  { id: 'a.liste', when: 'ansicht:liste', title: 'Liste', text: 'Daneben.' },
];
const CONTEXT = ['werkzeug:flaeche', 'modus:messen', 'ansicht:liste'];

describe('the tips state', () => {
  it('first open: on, nothing seen', () => {
    expect(FIRST_TIP_STATE).toEqual({ on: true, seen: [] });
    expect(readTipState(null)).toEqual(FIRST_TIP_STATE);
  });

  it('„Verstanden“ marks a tip seen once', () => {
    const s = markSeen(FIRST_TIP_STATE, 'a.flaeche');
    expect(s.seen).toEqual(['a.flaeche']);
    expect(markSeen(s, 'a.flaeche')).toBe(s);
  });

  it('off keeps nothing shown; on again shows every tip again', () => {
    const seen = markSeen(markSeen(FIRST_TIP_STATE, 'a.flaeche'), 'a.modus');
    const off = switchTips(seen, false);
    expect(off.on).toBe(false);
    expect(tipFor(TIPS, CONTEXT, off)).toBeNull();
    const on = switchTips(off, true);
    expect(on).toEqual({ on: true, seen: [] });
    expect(tipFor(TIPS, CONTEXT, on)?.id).toBe('a.flaeche');
    expect(switchTips(on, true)).toBe(on);
  });

  it('write and read give the same state back', () => {
    const s = { on: false, seen: ['a.flaeche', 'a.modus'] };
    expect(readTipState(writeTipState(s))).toEqual(s);
    expect(JSON.parse(writeTipState(s))).toEqual({ format: 'lvs-tipps', version: 1, on: false, seen: ['a.flaeche', 'a.modus'] });
  });

  it('reads strictly: another format, another version, a wrong field or garbage is the first open', () => {
    const ok = { format: 'lvs-tipps', version: 1, on: false, seen: ['x'] };
    expect(readTipState(JSON.stringify(ok))).toEqual({ on: false, seen: ['x'] });
    for (const raw of [
      '',
      'nicht json',
      '{',
      'null',
      '[]',
      '42',
      JSON.stringify({ ...ok, format: 'lvs-werkzeugkasten' }),
      JSON.stringify({ ...ok, version: 2 }),
      JSON.stringify({ ...ok, version: '1' }),
      JSON.stringify({ ...ok, on: 'ja' }),
      JSON.stringify({ ...ok, seen: 'x' }),
      JSON.stringify({ ...ok, seen: ['x', 3] }),
      JSON.stringify({ format: 'lvs-tipps', version: 1 }),
    ]) {
      expect(readTipState(raw), raw).toEqual(FIRST_TIP_STATE);
    }
  });
});

describe('tipFor', () => {
  it('the most specific context first, within it the order of the tips', () => {
    expect(tipFor(TIPS, CONTEXT, FIRST_TIP_STATE)?.id).toBe('a.flaeche');
  });

  it('skips the tips seen and goes on to the next context', () => {
    let s = markSeen(FIRST_TIP_STATE, 'a.flaeche');
    expect(tipFor(TIPS, CONTEXT, s)?.id).toBe('a.flaeche-2');
    s = markSeen(s, 'a.flaeche-2');
    expect(tipFor(TIPS, CONTEXT, s)?.id).toBe('a.modus');
    s = markSeen(s, 'a.modus');
    expect(tipFor(TIPS, CONTEXT, s)?.id).toBe('a.liste');
    s = markSeen(s, 'a.liste');
    expect(tipFor(TIPS, CONTEXT, s)).toBeNull();
  });

  it('null when off, or when no tip belongs to the context', () => {
    expect(tipFor(TIPS, CONTEXT, { on: false, seen: [] })).toBeNull();
    expect(tipFor(TIPS, ['leer'], FIRST_TIP_STATE)).toBeNull();
    expect(tipFor(TIPS, [], FIRST_TIP_STATE)).toBeNull();
  });
});

describe('placeTip', () => {
  const viewport = { width: 1000, height: 800 };
  const box = { width: 200, height: 100 };
  const anchor = (left: number, top: number, width = 40, height = 20) => ({ left, top, width, height });

  it('below the anchor, at its left edge', () => {
    expect(placeTip(anchor(100, 100), box, viewport)).toEqual({ left: 100, top: 120 + TIP_GAP, placement: 'unten' });
  });

  it('below, moved left to stay inside at the right edge', () => {
    expect(placeTip(anchor(950, 100), box, viewport)).toEqual({ left: 1000 - 200 - TIP_MARGIN, top: 120 + TIP_GAP, placement: 'unten' });
  });

  it('flips above at the bottom edge', () => {
    expect(placeTip(anchor(100, 740), box, viewport)).toEqual({ left: 100, top: 740 - TIP_GAP - 100, placement: 'oben' });
  });

  it('right of the anchor when asked, flipped to the left at the right edge', () => {
    expect(placeTip(anchor(10, 300), box, viewport, 'rechts')).toEqual({ left: 50 + TIP_GAP, top: 300, placement: 'rechts' });
    expect(placeTip(anchor(900, 300), box, viewport, 'rechts')).toEqual({ left: 900 - TIP_GAP - 200, top: 300, placement: 'links' });
  });

  it('right, moved up to stay inside at the bottom edge', () => {
    expect(placeTip(anchor(10, 760), box, viewport, 'rechts')).toEqual({ left: 50 + TIP_GAP, top: 800 - 100 - TIP_MARGIN, placement: 'rechts' });
  });

  it('without an anchor: the bottom right corner of the container, else of the viewport', () => {
    expect(placeTip(null, box, viewport)).toEqual({ left: 1000 - 200 - TIP_MARGIN, top: 800 - 100 - TIP_MARGIN, placement: 'ecke' });
    expect(placeTip(null, box, viewport, 'unten', { left: 100, top: 50, width: 600, height: 500 })).toEqual({ left: 700 - 200 - TIP_MARGIN, top: 550 - 100 - TIP_MARGIN, placement: 'ecke' });
  });

  it('a box too large for every side goes to the corner, never past the top left', () => {
    expect(placeTip(anchor(400, 300), { width: 1200, height: 900 }, viewport)).toEqual({ left: TIP_MARGIN, top: TIP_MARGIN, placement: 'ecke' });
  });
});
