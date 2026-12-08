/**
 * The top bar and the two rails on one axis. ☰ and the full screen stand each in a corner as wide as
 * a closed rail, centred, so their centre line is the one of the rail's signs below; the program's
 * name starts at the left edge of the work area, light/dark ends at its right edge; every sign of the
 * bar and the rails is one size; an open rail keeps its signs on the closed rail's centre line (left:
 * sign, then name; right: name, then sign at the right edge); the top bar keeps its height. All of it
 * by tokens, so a skin cannot move it.
 *
 * jsdom draws no layout: this test reads the rules and their tokens. The centres themselves were
 * measured in a browser (the frame's report): 22 px from the edge for ☰, the full screen and every
 * rail sign, closed and open.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const css = readFileSync(fileURLToPath(new NodeURL('./frame.css', import.meta.url)), 'utf8')
  .replace(/\r\n/g, '\n')
  .replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of the rule whose selector list is exactly `selector` (one rule, the first). */
function rule(selector: string): Record<string, string> {
  // A rule starts after a blank line; the selector's last line of a list would match too otherwise.
  const at = css.indexOf(`\n\n${selector} {`);
  if (at < 0) throw new Error(`No rule ${selector}`);
  const body = css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  return Object.fromEntries(
    body
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]),
  );
}

const root = rule(':root');
const px = (token: string): number => Number.parseFloat(root[token] ?? 'NaN');

describe('the top bar and the rails share one axis', () => {
  it('the corners are as wide as a closed rail, the signs one size, the bar as high as before', () => {
    expect(root['--fr-ecke']).toBe('var(--fr-leiste)');
    expect(px('--fr-leiste')).toBe(44);
    expect(px('--fr-symbol')).toBe(16);
    // The top bar does not grow: 26 px, and every button in it fits.
    expect(px('--fr-kopf-hoehe')).toBe(26);
    expect(px('--fr-zeichen')).toBeLessThanOrEqual(px('--fr-kopf-hoehe'));
    expect(rule('[data-dock-top]').height).toBe('var(--fr-kopf-hoehe)');
    expect(rule('[data-dock-top]').padding).toBe('0 var(--studio-schalter-breite, 0px) 0 0');
  });

  it('☰ stands centred in the left corner, the name right beside it', () => {
    expect(rule('.fr-menu')).toMatchObject({ width: 'var(--fr-ecke)', 'justify-content': 'center', 'margin-right': 'calc(-1 * var(--fr-kopf-abstand))' });
    expect(rule('.fr-name').margin).toBe('0 10px 0 0');
  });

  it('the full screen stands centred in the right corner, light/dark ends where it begins', () => {
    const full = rule('[data-dock-fullscreen]');
    expect(full.margin).toBe('0 calc((var(--fr-ecke) - var(--fr-zeichen)) / 2)');
    expect(full['margin-left']).toBe('calc((var(--fr-ecke) - var(--fr-zeichen)) / 2 - var(--fr-kopf-abstand))');
    expect(rule('.fr-menu-knopf,\n.fr-zeichen-knopf,\n[data-dock-fullscreen]')).toMatchObject({ width: 'var(--fr-zeichen)', height: 'var(--fr-zeichen)' });
  });

  it('every sign of the bar and the rails has the one size', () => {
    expect(rule('[data-dock-top] button > svg,\n[data-rail] button > svg')).toMatchObject({ width: 'var(--fr-symbol)', height: 'var(--fr-symbol)' });
  });

  it('closed, the rail centres its signs; open, they keep that line: left sign then name, right name then sign', () => {
    expect(rule('[data-rail]')).toMatchObject({ width: 'var(--fr-leiste)', 'align-items': 'center', padding: '4px 0' });
    expect(root['--fr-leiste-rand']).toBe('calc((var(--fr-leiste) - var(--fr-symbol)) / 2)');
    const open = rule('[data-rail][data-rail-open] :is([data-rail-expand], [data-rail-item], [data-rail-slot] [data-notices-button])');
    expect(open).toMatchObject({ width: '100%', padding: '0 var(--fr-leiste-rand)', 'justify-content': 'flex-start' });
    expect(rule("[data-rail='right'][data-rail-open] :is([data-rail-expand], [data-rail-item], [data-rail-slot] [data-notices-button])")['flex-direction']).toBe('row-reverse');
    // The open rail adds no padding at its sides: the sign's padding alone sets its place.
    expect(rule('[data-rail][data-rail-open]').padding).toBeUndefined();
  });

  it('the fold button shows its sign only: its name is a tooltip, closed and open', () => {
    expect(rule('[data-rail]:not([data-rail-open]) :is([data-rail-label], [data-notices-word]),\n[data-rail-expand] [data-rail-label]')).toMatchObject({
      position: 'absolute',
      opacity: '0',
      visibility: 'hidden',
    });
  });
});
