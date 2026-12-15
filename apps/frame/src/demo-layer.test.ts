/**
 * The guided demo's ring and box lie under ☰, the other menus, the sheets and the floating windows, and take no
 * click from them (the maintainer, 14 Dec 2026: the box caught the clicks on the open ☰). Two things make it so:
 * the order of layers in `frame.css`, and the place the layout draws the mark: inside the frame (DockFrame's
 * `over`), because the frame is `position: fixed` and so a stacking context of its own; drawn beside it, the box
 * would lie over everything in the frame, whatever its number. A browser alone shows the clicks themselves.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = (path: string): string => readFileSync(fileURLToPath(new NodeURL(path, import.meta.url)), 'utf8');
const css = source('./frame.css').replace(/\r\n/g, '\n');

/** The declarations of the rule whose selector is exactly `selector` (the first such rule). */
function rule(selector: string): string {
  const at = css.indexOf(`\n${selector} {\n`);
  expect(at, `no rule ${selector}`).toBeGreaterThanOrEqual(0);
  const open = css.indexOf('{', at);
  return css.slice(open + 1, css.indexOf('}', open));
}

const demoLayer = Number(/--fr-ebene-demo:\s*(\d+);/.exec(css)?.[1]);

/** A rule's z-index as a number, the demo's token read as its value. */
function layer(selector: string): number {
  const value = /z-index:\s*([^;]+);/.exec(rule(selector))?.[1]?.trim() ?? '';
  if (value === 'var(--fr-ebene-demo)') return demoLayer;
  if (value === 'calc(var(--fr-ebene-demo) + 1)') return demoLayer + 1;
  return Number(value);
}

describe('the demo’s layer', () => {
  it('the ring takes no click', () => {
    expect(rule('[data-demo-ring]')).toMatch(/pointer-events:\s*none;/);
  });

  it('ring and box lie over the side windows and rails, under the floating windows, menus and sheets', () => {
    expect(Number.isFinite(demoLayer)).toBe(true);
    const box = layer('[data-demo-pointer]');
    const ring = layer('[data-demo-ring]');
    expect(ring).toBe(demoLayer);
    expect(box).toBe(demoLayer + 1);
    for (const below of ['[data-rail]', '[data-dock-panel]', '[data-dock-large-slot]']) expect(layer(below), below).toBeLessThan(ring);
    for (const above of ['[data-dock-floating]', '.fr-menu-liste', '[data-frame-leave]', '[data-frame-remove-workflow]', '[data-notices-list]', '[data-frame-messages]']) {
      expect(layer(above), above).toBeGreaterThan(box);
    }
  });

  it('the layout draws the mark inside the frame, not beside it', () => {
    const layout = source('./layout.tsx');
    expect(layout).toMatch(/over=\{<DemoMark /);
    expect(layout.match(/<DemoMark /g)?.length).toBe(1);
  });
});
