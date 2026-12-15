/**
 * The middle's head: the word for what it shows („LV-Ansicht“, „Baukasten“ …) stands top left and is
 * always seen whole; the view's tools in the slot beside it give way. When they do not fit, they
 * scroll sideways inside the slot, on the head's one row, and the head keeps its height. The table's
 * „+“ menu, which would be cut by the scrolling slot, stands on the screen under its button.
 *
 * jsdom draws no layout: this test reads the rules. Measured in a browser (the fix's report): before,
 * the table's tools pushed the word down to 0 px in Standard and to its first letter in Architekt at
 * 1440 px; with these rules it keeps its whole width at 1440, 1100 and 1024 px, in both skins.
 * Where the word and the tools stand in the head is checked in window-head.test.tsx.
 *
 * NF5i: in a narrow middle a title of two parts („LV zusammenstellen“ „LV-Ansicht“) drops its second part
 * whole, never cut, and keeps the whole title as its tooltip (`middle-title.ts`, decided with a margin).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TITLE_MARGIN, titleShort } from './middle-title.js';

const sheet = (name: string): string =>
  readFileSync(fileURLToPath(new NodeURL(`./${name}`, import.meta.url)), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');

/** Every rule of a sheet as its selector (whitespace collapsed) and its declarations, in order. */
function rules(css: string): { selector: string; body: Record<string, string> }[] {
  return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: (m[1] ?? '').trim().replace(/\s+/g, ' '),
    body: Object.fromEntries(
      (m[2] ?? '')
        .split(';')
        .map((d) => d.trim())
        .filter(Boolean)
        .map((d) => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()]),
    ),
  }));
}

const frame = rules(sheet('frame.css'));
const grid = rules(sheet('lv-grid.css'));

/** The declarations of the one rule whose selector is exactly `selector`. */
function rule(all: typeof frame, selector: string): Record<string, string> {
  const found = all.filter((r) => r.selector === selector);
  expect(found, selector).toHaveLength(1);
  return found[0]?.body ?? {};
}

/** Every declaration of `property` in rules whose selector mentions all of `parts`. */
function declared(all: typeof frame, parts: string[], property: string): string[] {
  return all.filter((r) => parts.every((p) => r.selector.includes(p)) && property in r.body).map((r) => `${r.selector} { ${property}: ${r.body[property]} }`);
}

describe('the word in the middle’s head is always seen whole', () => {
  it('the word never shrinks, and no rule gives it a width or lets it shrink again', () => {
    expect(rule(frame, '[data-dock-middle-tools] > [data-window-title]')).toEqual({ flex: 'none' });
    for (const property of ['flex', 'flex-shrink', 'width', 'max-width']) {
      const found = declared(frame, ['[data-dock-middle-tools]', '[data-window-title]'], property);
      expect(found).toEqual(property === 'flex' ? ['[data-dock-middle-tools] > [data-window-title] { flex: none }'] : []);
    }
  });

  it('the tools beside it take the rest of the head and scroll inside it, on one row and without a bar', () => {
    expect(rule(frame, '[data-dock-middle-tools]')).toMatchObject({ flex: '1 1 auto', 'min-width': '0' });
    expect(rule(frame, '[data-frame-middle-slot]')).toMatchObject({
      flex: '1 1 auto',
      display: 'flex',
      'min-width': '0',
      'overflow-x': 'auto',
      'overflow-y': 'hidden',
      'scrollbar-width': 'none',
    });
    expect(rule(frame, '[data-frame-middle-slot]')['flex-wrap']).toBeUndefined();
    // What a view draws there fills the slot but never shrinks below its own width: it scrolls instead.
    expect(rule(frame, '[data-frame-middle-slot] > *')).toEqual({ flex: '1 0 auto' });
    // No rule for the Baukasten's tools takes that back.
    expect(declared(frame, ['[data-frame-middle-slot]', '[data-bk-werkzeuge]'], 'flex')).toEqual([]);
    expect(declared(frame, ['[data-frame-middle-slot]', '[data-bk-werkzeuge]'], 'min-width')).toEqual([]);
  });

  it('the table’s tools in the head stay on one row and give way in a narrow middle (NF5h); the „+“ menu stands under its button on the screen', () => {
    // The search and the words give way first (control-heights.test.ts); only what still does not fit scrolls.
    const head = rule(grid, '[data-lv-grid-bar][data-lv-grid-head]');
    expect(head).toMatchObject({ flex: '1 1 auto', 'min-width': '0', 'flex-wrap': 'nowrap' });
    expect(rule(grid, '[data-lv-grid-head] [data-lv-grid-plus-menu]')).toEqual({
      position: 'fixed',
      top: 'calc(var(--lv-grid-plus-y) + 2px)',
      left: 'var(--lv-grid-plus-x)',
    });
  });

  it('the head keeps its height', () => {
    expect(rule(frame, ':root')['--fr-fensterkopf']).toBe('22px');
    expect(rule(frame, '[data-dock-middle-head]').height).toBe('var(--fr-fensterkopf)');
  });
});

describe('in a narrow middle the title drops its second part (NF5i)', () => {
  it('the second part goes whole, only where a name stands before it; nothing else of the title changes', () => {
    expect(rule(frame, '[data-dock-middle-tools] > [data-window-title][data-window-short] > [data-window-name] ~ [data-window-subject]')).toEqual({ display: 'none' });
    expect(declared(frame, ['[data-window-short]'], 'display')).toHaveLength(1);
    expect(declared(frame, ['[data-window-short]'], 'text-overflow')).toEqual([]);
  });

  it('it shortens when the slot stands out, and stands whole again only when the head has grown by the part and a margin', () => {
    const at = { overflow: 0, width: 640, shortAt: 0, part: 62 };
    expect(titleShort(false, at)).toBe(false);
    expect(titleShort(false, { ...at, overflow: 0.4 })).toBe(false);
    expect(titleShort(false, { ...at, overflow: 30 })).toBe(true);
    // shortened at 640: whole again from 640 + 62 + the margin, not one pixel before (no flicker at the threshold)
    const short = { overflow: 0, shortAt: 640, part: 62 };
    expect(titleShort(true, { ...short, width: 650 })).toBe(true);
    expect(titleShort(true, { ...short, width: 640 + 62 + TITLE_MARGIN - 1 })).toBe(true);
    expect(titleShort(true, { ...short, width: 640 + 62 + TITLE_MARGIN })).toBe(false);
  });
});
