import { describe, expect, it } from 'vitest';
import { distance, gaussArea } from '../view/geometry.js';
import type { Matrix } from '../view/types.js';
import { rectangleCorners, COUNT_SYMBOLS } from './input.js';
import { type Markup, markupRow } from './markup.js';

describe('Rechteck aus zwei Ecken', () => {
  it('liefert vier Ecken, die Fläche ist Breite mal Höhe, egal welche Ecken gegenüberliegen', () => {
    const e = rectangleCorners({ x: 10, y: 20 }, { x: 40, y: 60 });
    expect(e).toHaveLength(4);
    expect(Math.abs(gaussArea(e))).toBe(30 * 40);
    const reversed = rectangleCorners({ x: 40, y: 20 }, { x: 10, y: 60 });
    expect(Math.abs(gaussArea(reversed))).toBe(30 * 40);
    expect(distance(e[0] as never, e[2] as never)).toBe(50);
  });

  it('bleibt auf dem Bildschirm ein Rechteck, wenn die Seite gedreht ist', () => {
    const rotation90: Matrix = [0, 1, -1, 0, 0, 0];
    const e = rectangleCorners({ x: 0, y: 0 }, { x: 10, y: 20 }, rotation90);
    // Bildschirmkoordinaten: (x', y') = (-y, x); dort sind die Seiten achsparallel
    const image = e.map((p) => ({ x: -p.y, y: p.x }));
    expect(image[0]?.y).toBeCloseTo(image[1]?.y ?? 0, 9);
    expect(image[1]?.x).toBeCloseTo(image[2]?.x ?? 0, 9);
    expect(image[2]?.y).toBeCloseTo(image[3]?.y ?? 0, 9);
    expect(image[3]?.x).toBeCloseTo(image[0]?.x ?? 0, 9);
    expect(Math.abs(gaussArea(e))).toBeCloseTo(200, 9);
  });
});

describe('Zählsymbole', () => {
  it('das erste ist der Haken', () => {
    expect(COUNT_SYMBOLS[0]).toBe('✓');
  });
});

describe('Fläche eines Rechtecks als Markup', () => {
  const cal = { seite: 1, bestaetigt: true, meterJeEinheit: 0.1, satz: 'Maßstab 1:100' } as never;
  const area = (points: Markup['punkte']): Markup => ({ id: 'm1', seite: 1, art: 'flaeche', punkte: points, fang: points.map(() => null), bezeichnung: 'Fläche 1', notiz: '' });

  it('ist positiv, gleich in welcher Richtung die Ecken gesetzt wurden', () => {
    const e = rectangleCorners({ x: 0, y: 0 }, { x: 100, y: 50 });
    expect(markupRow(area(e), cal).wert).toBeCloseTo(50, 9);
    expect(markupRow(area([...e].reverse()), cal).wert).toBeCloseTo(50, 9);
  });
});
