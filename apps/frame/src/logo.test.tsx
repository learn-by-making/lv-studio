// @vitest-environment jsdom
/**
 * The logo at the foot of the left rail: the learnbymaking mark with „learnbymaking“, or the planner's own
 * picture, loaded in Einstellungen and kept in this browser (not in the project). Only PNG, JPEG, WebP
 * and SVG up to 200 KB; a refusal says why in German. An SVG is shown through an `<img>`, never as
 * markup. Its width is the closed rail's, closed and open; its text shows only in the open rail.
 * Fictional pictures only.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FRAME_START, setLogo, useFrame } from './design.js';
import { INITIALS_KEY, initialsNow } from './frame-state.js';
import { takeLogo } from './frame-core.js';
import { FrameLayout, SETTINGS_WINDOW_ID } from './layout.js';
import { isLogoSource, LOGO_KEY, LOGO_MAX_BYTES, logoRefusal, readLogo, rememberedLogo } from './logo.js';
import { T } from './strings.js';

beforeEach(() => {
  localStorage.clear();
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1600 });
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: 1000 });
  useFrame.setState({ ...FRAME_START, logo: null });
});

afterEach(() => {
  cleanup();
  useFrame.setState({ logo: null, messages: [], said: null });
});

/** A fictional SVG with a script in it: shown, the script never runs and never enters the page. */
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><script>window.__logoRan = true</script><rect width="10" height="10"/></svg>';

describe('which files can be the logo', () => {
  it('PNG, JPEG, WebP and SVG up to 200 KB; anything else is refused with the reason', () => {
    expect(logoRefusal({ name: 'zeichen.png', type: 'image/png', size: 1000 })).toBeNull();
    expect(logoRefusal({ name: 'zeichen.svg', type: 'image/svg+xml', size: LOGO_MAX_BYTES })).toBeNull();
    expect(logoRefusal({ name: 'zeichen.gif', type: 'image/gif', size: 1000 })).toBe(T.logo.wrongType('zeichen.gif'));
    expect(logoRefusal({ name: 'zeichen.html', type: 'text/html', size: 10 })).toContain('PNG, JPEG, WebP oder SVG');
    expect(logoRefusal({ name: 'gross.png', type: 'image/png', size: LOGO_MAX_BYTES + 1 })).toBe(T.logo.tooLarge('gross.png', 201, 200));
  });

  it('a remembered logo is read tolerantly: only a data address of an accepted picture counts', () => {
    expect(readLogo(null)).toBeNull();
    expect(readLogo('kein json')).toBeNull();
    expect(readLogo(JSON.stringify({ src: 'https://example.invalid/logo.png', name: 'x' }))).toBeNull();
    expect(readLogo(JSON.stringify({ src: 'data:text/html;base64,PGI+', name: 'x' }))).toBeNull();
    expect(readLogo(JSON.stringify({ src: 'data:image/png;base64,AAAA', name: 'zeichen.png', text: 7 }))).toEqual({ src: 'data:image/png;base64,AAAA', name: 'zeichen.png', text: '' });
    // Only an own text, beside the learnbymaking mark.
    expect(readLogo(JSON.stringify({ src: null, name: '', text: 'Planungsgruppe Muster' }))).toEqual({ src: null, name: '', text: 'Planungsgruppe Muster' });
    expect(readLogo(JSON.stringify({ src: null }))).toBeNull();
    expect(isLogoSource('data:image/svg+xml;base64,PHN2Zz4=')).toBe(true);
    expect(isLogoSource('data:image/svg+xml,<svg>')).toBe(false);
  });
});

describe('the logo in the frame', () => {
  const foot = () => document.querySelector('[data-rail="left"] [data-rail-foot] [data-frame-logo]') as HTMLElement;
  const settings = () => document.querySelector(`[data-window="${SETTINGS_WINDOW_ID}"]`) as HTMLElement;

  it('the learnbymaking mark stands at the foot of the left rail with „learnbymaking“ beside it (NB1.3)', () => {
    render(<FrameLayout />);
    expect(foot().getAttribute('data-frame-logo')).toBe('standard');
    const mark = foot().querySelector('svg[data-frame-logo-mark]') as SVGElement;
    expect(mark.getAttribute('aria-label')).toBe(T.logo.mark);
    // The circle of the mark, split by a diagonal: two filled halves, no ring with a point.
    expect([...mark.querySelectorAll('path')].map((p) => p.getAttribute('d'))).toEqual([
      'M1202.6 210.9 A350 350 0 0 1 805.5 770.1 Z',
      'M1088.5 129.9 A350 350 0 0 0 691.4 689.1 Z',
    ]);
    expect(mark.querySelector('circle')).toBeNull();
    expect(foot().querySelector('[data-frame-logo-word]')?.textContent).toBe('learnbymaking');
  });

  it('„Eigenes Logo“ shows the logo and the text in use: at the start the learnbymaking mark and „learnbymaking“ in the field', () => {
    render(<FrameLayout />);
    act(() => void fireEvent.click(document.querySelector('[data-rail-item="einstellungen"]') as HTMLElement));
    expect(settings().textContent).toContain(T.settings.logo);
    expect(settings().querySelector('[data-settings-logo-preview] svg[data-frame-logo-mark]')).not.toBeNull();
    expect(settings().querySelector('[data-settings-logo-name]')?.textContent).toBe(T.settings.logoStandard);
    expect(settings().querySelector('[data-settings-logo-load]')?.textContent).toBe(T.settings.logoLoad);
    // A real value, not a placeholder: what stands in the field stands in the rail.
    const text = settings().querySelector('[data-settings-logo-text] input') as HTMLInputElement;
    expect(text.value).toBe('learnbymaking');
    // Nothing to reset yet: the button stands, greyed.
    expect((settings().querySelector('[data-settings-logo-reset]') as HTMLButtonElement).disabled).toBe(true);
    // An own text beside the standard mark.
    act(() => void fireEvent.change(text, { target: { value: 'Planungsgruppe Muster' } }));
    expect(foot().getAttribute('data-frame-logo')).toBe('standard');
    expect(foot().querySelector('svg[data-frame-logo-mark]')).not.toBeNull();
    expect(foot().querySelector('[data-frame-logo-word]')?.textContent).toBe('Planungsgruppe Muster');
    expect(rememberedLogo()).toEqual({ src: null, name: '', text: 'Planungsgruppe Muster' });
    expect((settings().querySelector('[data-settings-logo-reset]') as HTMLButtonElement).disabled).toBe(false);
    // Emptied: no word beside the mark.
    act(() => void fireEvent.change(text, { target: { value: '' } }));
    expect(foot().querySelector('[data-frame-logo-word]')).toBeNull();
    // „learnbymaking“ typed again beside the mark is the standard: nothing kept.
    act(() => void fireEvent.change(text, { target: { value: 'learnbymaking' } }));
    expect(useFrame.getState().logo).toBeNull();
    expect(localStorage.getItem(LOGO_KEY)).toBeNull();
  });

  it('an own SVG is loaded, shown through an <img> and kept in this browser; its text; the standard logo comes back', async () => {
    render(<FrameLayout />);
    act(() => void fireEvent.click(document.querySelector('[data-rail-item="einstellungen"]') as HTMLElement));
    expect(settings().querySelector('[data-settings-logo-name]')?.textContent).toBe(T.settings.logoStandard);
    await act(async () => takeLogo(new File([SVG], 'buero-zeichen.svg', { type: 'image/svg+xml' })));
    await waitFor(() => expect(foot().getAttribute('data-frame-logo')).toBe('eigen'));
    const img = foot().querySelector('img[data-frame-logo-image]') as HTMLImageElement;
    expect(img.getAttribute('src')?.startsWith('data:image/svg+xml;base64,')).toBe(true);
    // The markup of the file never enters the page.
    expect(document.querySelector('[data-rail-foot] svg, [data-rail-foot] script')).toBeNull();
    expect((window as { __logoRan?: boolean }).__logoRan).toBeUndefined();
    expect(useFrame.getState().said).toBe(T.logo.loaded('buero-zeichen.svg'));
    expect(rememberedLogo()?.name).toBe('buero-zeichen.svg');
    expect(localStorage.getItem(LOGO_KEY)).toContain('data:image/svg+xml;base64,');
    // The text stays as it stood in the field: „learnbymaking“ until she types hers.
    expect(foot().querySelector('[data-frame-logo-word]')?.textContent).toBe('learnbymaking');
    expect(settings().querySelector('[data-settings-logo-name]')?.textContent).toBe('buero-zeichen.svg');
    expect(settings().querySelector('[data-settings-logo-preview] img[data-frame-logo-image]')).not.toBeNull();
    const text = settings().querySelector('[data-settings-logo-text] input') as HTMLInputElement;
    expect(text.value).toBe('learnbymaking');
    act(() => void fireEvent.change(text, { target: { value: 'Musterbüro' } }));
    expect(foot().querySelector('[data-frame-logo-word]')?.textContent).toBe('Musterbüro');
    expect(img.getAttribute('alt')).toBe('Musterbüro');
    expect(rememberedLogo()?.text).toBe('Musterbüro');
    act(() => void fireEvent.click(settings().querySelector('[data-settings-logo-reset]') as HTMLElement));
    expect(foot().getAttribute('data-frame-logo')).toBe('standard');
    expect(localStorage.getItem(LOGO_KEY)).toBeNull();
    expect(useFrame.getState().said).toBe(T.logo.reset);
  });

  it('a file too large or of another kind is refused, said in German, and the logo stays', async () => {
    render(<FrameLayout />);
    act(() => setLogo({ src: 'data:image/png;base64,AAAA', name: 'alt.png', text: '' }));
    await act(async () => takeLogo(new File([new Uint8Array(LOGO_MAX_BYTES + 1)], 'riesig.png', { type: 'image/png' })));
    expect(useFrame.getState().messages.map((m) => m.text)).toEqual([T.logo.tooLarge('riesig.png', 201, 200)]);
    await act(async () => takeLogo(new File(['<p>'], 'seite.html', { type: 'text/html' })));
    expect(useFrame.getState().messages.at(-1)?.text).toBe(T.logo.wrongType('seite.html'));
    expect(useFrame.getState().logo?.name).toBe('alt.png');
  });
});

describe('the logo by the stylesheet', () => {
  const css = readFileSync(fileURLToPath(new NodeURL('./frame.css', import.meta.url)), 'utf8')
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const rule = (selector: string) => {
    const at = css.indexOf(`\n\n${selector} {`);
    if (at < 0) throw new Error(`No rule ${selector}`);
    return css.slice(css.indexOf('{', at) + 1, css.indexOf('}', at));
  };

  it('an own logo is as wide as the closed rail, at its left, closed and open alike; its word only in the open rail', () => {
    expect(rule('[data-frame-logo-image]')).toContain('width: var(--fr-leiste);');
    expect(rule('[data-frame-logo-image]')).toContain('object-position: left center;');
    expect(rule('[data-rail-foot]')).toContain('justify-content: flex-start;');
    // No rule of the open rail changes the picture.
    expect(css.split('}').filter((r) => r.includes('data-rail-open') && r.includes('data-frame-logo-image'))).toEqual([]);
    expect(rule('[data-rail]:not([data-rail-open]) [data-frame-logo-word]')).toContain('display: none;');
  });
});

describe('the Kürzel in Einstellungen → Benutzerdefiniert (WZ3)', () => {
  it('LV-Studio has the same field as the tools: it keeps the initials in this browser for the PDF-Werkzeug', () => {
    render(<FrameLayout />);
    act(() => void fireEvent.click(document.querySelector('[data-rail-item="einstellungen"]') as HTMLElement));
    const win = document.querySelector(`[data-window="${SETTINGS_WINDOW_ID}"]`) as HTMLElement;
    const input = win.querySelector('[data-settings-initials] input') as HTMLInputElement;
    expect(input.getAttribute('aria-label')).toBe(T.settings.initials);
    expect(win.textContent).toContain(T.settings.initialsTip);
    act(() => void fireEvent.change(input, { target: { value: 'JA' } }));
    expect(initialsNow()).toBe('JA');
    expect(localStorage.getItem(INITIALS_KEY)).toBe('JA');
    act(() => void fireEvent.change(input, { target: { value: '' } }));
    expect(initialsNow()).toBe('');
  });
});

