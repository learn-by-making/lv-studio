/**
 * One rule, three heights for the controls (B5.27, 14.12.2026):
 * - `--fr-feld-hoehe` (20 px, Komfort 24): everything in a row with a field — fields, segmented switches,
 *   a button with a word in a field's row or the kit's bar;
 * - `--fr-fensterkopf` / `--fr-zeichen` (22 px): sign buttons and every button in a window's head or bar,
 *   and „Fahrplan“ / „Baukasten“ beside the top bar's signs;
 * - `--fr-knopf` (24 px, Komfort 28): only the button that stands alone and concludes something.
 *
 * jsdom draws no layout: this test reads the rules and their tokens. The rows themselves were measured
 * in a browser with Playwright (NF5g: same top and height in every row, both densities, three skins).
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { describe, expect, it } from 'vitest';

const read = (file: string) =>
  readFileSync(fileURLToPath(new NodeURL(file, import.meta.url)), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '\n');
const css = read('./frame.css');
const lvGridCss = read('./lv-grid.css');

/** The declarations of every rule whose selector list is exactly `selector`, later ones over earlier ones. */
function rule(selector: string, sheet = css): Record<string, string> {
  const out: Record<string, string> = {};
  const start = (from: number) => {
    const blank = sheet.indexOf(`\n\n${selector} {`, from);
    const line = sheet.indexOf(`}\n${selector} {`, from);
    return blank < 0 ? line : line < 0 ? blank : Math.min(blank, line);
  };
  let at = start(0);
  if (at < 0) throw new Error(`No rule ${selector}`);
  while (at >= 0) {
    const body = sheet.slice(sheet.indexOf('{', at + 2) + 1, sheet.indexOf('}', at + 2));
    for (const d of body.split(';').map((x) => x.trim()).filter(Boolean)) out[d.slice(0, d.indexOf(':')).trim()] = d.slice(d.indexOf(':') + 1).trim();
    at = start(at + 2);
  }
  return out;
}

const FIELD = 'var(--fr-feld-hoehe)';
const HEAD = 'var(--fr-fensterkopf)';

describe('controls: one rule, three heights (B5.27)', () => {
  it('the three heights are tokens, and Komfort makes fields, heads and concluding buttons grow', () => {
    const root = rule(':root');
    expect(root).toMatchObject({ '--fr-feld-hoehe': '20px', '--fr-fensterkopf': '22px', '--fr-zeichen': '22px', '--fr-knopf': '24px' });
    expect(rule(":root[data-density='komfort']")).toMatchObject({ '--fr-feld-hoehe': '24px', '--fr-fensterkopf': '26px', '--fr-knopf': '28px' });
  });

  it('a text field, a choice and a text area are as high as a field with their line: border-box', () => {
    for (const s of ['[data-kit-field-value] > :is(input, select, textarea)', '[data-kit-bar] > input', '[data-kit-search] > input', '.fr-plus-name > input']) {
      expect(rule(s), s).toMatchObject({ 'box-sizing': 'border-box', height: FIELD });
    }
    expect(rule('.fr-feld input,\n.fr-feld select,\n.fr-feld textarea')).toMatchObject({ 'box-sizing': 'border-box', 'min-height': FIELD });
    expect(rule('[data-create-flow] [data-create-search] [data-kit-search] > input').height).toBe(FIELD);
    expect(rule('button[data-kit-segment]').height).toBe(FIELD);
  });

  it('a button with a word in a row with fields is as high as they, small or not', () => {
    expect(rule("[data-kit-button][data-kit-size='small']").height).toBe(FIELD);
    expect(rule(":is([data-kit-bar], [data-kit-field-value]) > button[data-kit-button]:not([data-kit-button='link'])").height).toBe(FIELD);
    expect(rule('.fr-plus-name > .fr-k')['min-height']).toBe(FIELD);
    expect(rule('.fr-reihe:has(> .fr-feld):not([data-window] .fr-reihe)')['align-items']).toBe('flex-end');
    expect(rule('.fr-reihe:has(> .fr-feld):not([data-window] .fr-reihe) > .fr-k:not(.fr-k-link)')['min-height']).toBe(FIELD);
  });

  it('in a head or a bar of a window, and in the top bar, a button is as high as the sign buttons beside it', () => {
    expect(rule('[data-window-buttons] > button')).toMatchObject({ width: HEAD, height: HEAD });
    expect(rule('[data-dock-window-bar] > button').height).toBe(HEAD);
    expect(rule('[data-frame-table-link],\n[data-frame-lv-search-open]').height).toBe(HEAD);
    expect(rule("[data-level-head] button[data-kit-button]:not([data-kit-button='link'])").height).toBe(HEAD);
    expect(rule('[data-level-head] .fr-k:not(.fr-k-link)')['min-height']).toBe(HEAD);
    // The top bar keeps its height in Komfort: its signs and „Fahrplan“ / „Baukasten“ keep theirs.
    expect(rule('.fr-menu-knopf,\n.fr-zeichen-knopf,\n[data-dock-fullscreen]').height).toBe('var(--fr-zeichen)');
    expect(rule('[data-dock-toggles] > button').height).toBe('var(--fr-zeichen)');
  });

  it('in the head of the middle, every control of the LV table is as high as the head (NF5h)', () => {
    const lv = (selector: string) => rule(selector, lvGridCss);
    expect(lv('[data-lv-grid-head] button')).toMatchObject({ 'min-width': HEAD, height: HEAD });
    expect(lv('[data-lv-grid-head] :is([data-lv-grid-long-texts] button, [data-lv-grid-typing-button], [data-lv-grid-marks-button], [data-lv-grid-gone])').height).toBe(HEAD);
    expect(lv('[data-lv-grid-head] [data-lv-stands-bar] button').height).toBe(HEAD);
    expect(lv('[data-lv-grid-head] > [data-lv-grid-search] > input').height).toBe(HEAD);
    expect(rule('[data-dock-middle-buttons] > button')).toMatchObject({ width: HEAD, height: HEAD });
    expect(rule('[data-dock-middle-head]').height).toBe(HEAD);
    // no literal height is left in the head's rules but the views' fine line and their hidden words
    const head = lvGridCss.slice(lvGridCss.indexOf('[data-lv-grid-bar][data-lv-grid-head] {'), lvGridCss.indexOf('[data-lv-grid-bar-space] {'));
    expect(head.match(/(?<![-\w])height:\s*\d+px/g) ?? []).toEqual(['height: 14px', 'height: 1px']);
  });

  it('in a narrow middle the head gives way: the search, then „seit Stand“; the Stände keep their width (NF5h, NF5i)', () => {
    const lv = (selector: string) => rule(selector, lvGridCss);
    expect(lv('[data-lv-grid-bar][data-lv-grid-head]')).toMatchObject({
      flex: '1 1 auto',
      'min-width': '0',
      '--lvg-search-least': '48px',
      '--lvg-search-usable': '96px',
    });
    // What gives way grows from nothing up to its own width: the Stand's words first, the search last.
    const search = lv('[data-lv-grid-head] > [data-lv-grid-search]');
    expect(search).toMatchObject({ flex: '1 1 0', 'min-width': 'var(--lvg-search-least)', 'max-width': 'max-content' });
    expect(lv('[data-lv-grid-head] > [data-lv-grid-search] > input')).toMatchObject({ 'min-width': 'var(--lvg-search-least)', 'max-width': 'var(--fr-suche)' });
    // while the toggles are words the search keeps a usable width (head-signs.ts reads --lvg-search-usable in px)
    expect(lv('[data-lv-grid-bar][data-lv-grid-head]:not([data-lv-grid-signs])')).toEqual({ '--lvg-search-least': 'var(--lvg-search-usable)' });
    const stands = lv('[data-lv-grid-head] > [data-lv-stands-bar]');
    expect(stands).toMatchObject({ flex: '1000000 1 0', 'max-width': 'max-content' });
    expect(lv('[data-lv-grid-head] [data-lv-stands-bar] button')['min-width']).toBe('max-content');
    // „seit Stand: …“ gives way down to its least, which head-signs.ts reads as its min-width
    expect(lv('[data-lv-grid-head] [data-lv-stands-against]')).toMatchObject({ 'min-width': '4em', overflow: 'hidden', 'text-overflow': 'ellipsis' });
    expect(lv('[data-lv-grid-head] > [data-lv-grid-bar-space]').flex).toBe('0.001 1 0');
  });

  it('in a narrow middle the four toggles stand as signs, all together; a word is never cut (NF5i)', () => {
    const lv = (selector: string) => rule(selector, lvGridCss);
    const four = ':is([data-lv-grid-long-texts] button, [data-lv-grid-typing-button], [data-lv-grid-marks-button])';
    // as words: whole, never shrunk to „La…“, the sign not shown
    const words = lv('[data-lv-grid-head] :is([data-lv-grid-long-texts] button, [data-lv-grid-typing-button], [data-lv-grid-marks-button], [data-lv-grid-gone])');
    expect(words).toMatchObject({ height: HEAD, border: '1px solid var(--lvg-field-line)' });
    for (const p of ['flex', 'min-width', 'max-width', 'text-overflow', 'overflow']) expect(words[p], p).toBeUndefined();
    expect(lvGridCss).not.toContain('--lvg-word-least');
    expect(lv(`[data-lv-grid-bar]:not([data-lv-grid-signs]) ${four} > [data-lv-grid-sign]`)).toEqual({ display: 'none' });
    // as signs: as wide as high like every sign button in a window's head; the word laid out but not shown
    expect(lv(`[data-lv-grid-head][data-lv-grid-signs] ${four}`)).toEqual({ width: HEAD, overflow: 'hidden', color: 'var(--lvg-ink)' });
    expect(lv('[data-lv-grid-head] button')).toMatchObject({ 'min-width': HEAD, height: HEAD });
    expect(lv(`[data-lv-grid-head][data-lv-grid-signs] ${four} > span`)).toMatchObject({ position: 'absolute', visibility: 'hidden' });
    // pressed by more than colour: the pressed sign keeps its fine frame, the others have none
    expect(lv(`[data-lv-grid-head][data-lv-grid-signs] ${four}:not([aria-pressed='true'])`)).toEqual({ 'border-color': 'transparent' });
    expect(lv("[data-lv-grid-head] :is([data-lv-grid-long-texts] button, [data-lv-grid-typing-button], [data-lv-grid-marks-button], [data-lv-grid-gone])[aria-pressed='true']")).toMatchObject({ 'border-color': 'var(--lvg-pressed-line)' });
    expect(lv("[data-lv-grid-bar] button[aria-pressed='true']")).toMatchObject({ background: 'var(--lvg-pressed)' });
  });

  it('a field is a field: the name of a Textbaustein in the text editor is border-box (NF5h)', () => {
    expect(rule('[data-rt-panel] > [data-rt-template-name]')).toMatchObject({ 'box-sizing': 'border-box', height: FIELD });
  });

  it('a button in a row of a table is as high as a field in a row: the Mengenfächer\'s quick filter (NF5h)', () => {
    expect(rule('button[data-mf-quick]').height).toBe(FIELD);
  });

  it('only the button that stands alone keeps the button height', () => {
    expect(rule('button[data-kit-button]').height).toBe('var(--fr-knopf)');
    expect(rule('.fr-k')['min-height']).toBe('var(--fr-knopf)');
  });

  it('a switch of two choices is two equal halves on one line', () => {
    const halves = rule("[data-kit-segments='wide'] > [data-kit-segment]:first-child:nth-last-child(2),\n[data-kit-segments='wide'] > [data-kit-segment]:last-child:nth-child(2)");
    expect(halves).toMatchObject({ flex: '1 1 0', 'min-width': '0', 'text-overflow': 'ellipsis' });
    expect(rule('button[data-kit-segment]')['white-space']).toBe('nowrap');
  });
});
