import { describe, expect, it } from 'vitest';
import { cablePath } from './graph.js';

/** How a wire of the Baukasten runs: round as a curve, square at right angles. */
describe('cablePath', () => {
  it('draws a curve for „rund“', () => {
    expect(cablePath('rund', 0, 10, 200, 50)).toBe('M0,10 C100,10 100,50 200,50');
  });

  it('runs out of the port, turns, and goes into the input for „eckig“', () => {
    expect(cablePath('eckig', 0, 10, 200, 50)).toBe('M0,10 H20 V50 H200');
  });

  it('turns in the middle when the ports are close', () => {
    expect(cablePath('eckig', 0, 10, 30, 50)).toBe('M0,10 H15 V50 H30');
  });

  it('goes around the middle when the input lies left of the output', () => {
    expect(cablePath('eckig', 100, 10, 0, 50)).toBe('M100,10 H120 V30 H-20 V50 H0');
  });
});
