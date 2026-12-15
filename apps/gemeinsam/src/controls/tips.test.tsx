// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { TIP_WORDS, type TipWords } from './texts-tips.js';
import { memoryTipStorage, TipBox, TipStore, TipsSwitch } from './tips.js';
import { readTipState, type Tip, writeTipState } from './tips-model.js';

afterEach(() => cleanup());

/** Words that are none of the real ones, so a word written in the part itself would show. */
const WORDS: TipWords = {
  box: 'W-box',
  understood: 'W-understood',
  understoodTip: 'W-understood-tip',
  noMore: 'W-no-more',
  noMoreTip: 'W-no-more-tip',
  switchLabel: 'W-switch',
  switchTipOn: 'W-on',
  switchTipOff: 'W-off',
};

const TIPS: Tip[] = [
  { id: 't.flaeche', when: 'werkzeug:flaeche', anchor: 'flaeche', title: 'Titel Fläche', text: 'Text Fläche.' },
  { id: 't.messen', when: 'modus:messen', title: 'Titel Messen', text: 'Text Messen.' },
];
const CONTEXT = ['werkzeug:flaeche', 'modus:messen'];

const one = (sel: string) => document.querySelector(sel) as HTMLElement | null;

function show(store: TipStore, context: readonly string[] = CONTEXT) {
  return render(
    <div data-test-host="">
      <TipsSwitch words={WORDS} store={store} />
      <button type="button" data-tip-anchor="flaeche">
        anchor
      </button>
      <TipBox tips={TIPS} context={context} words={WORDS} store={store} />
    </div>,
  );
}

describe('TipBox and TipsSwitch', () => {
  it('first open: the tip of the most specific context, with the words handed in', () => {
    const storage = memoryTipStorage();
    show(new TipStore(storage));
    const box = one('[data-tip-box]');
    expect(box?.getAttribute('data-tip-box')).toBe('t.flaeche');
    expect(box?.getAttribute('role')).toBe('note');
    expect(box?.getAttribute('aria-label')).toBe('W-box: Titel Fläche');
    expect(one('[data-tip-title]')?.textContent).toBe('Titel Fläche');
    expect(one('[data-tip-text]')?.textContent).toBe('Text Fläche.');
    const understood = one('[data-tip-understood]');
    const noMore = one('[data-tip-no-more]');
    expect(understood?.textContent).toBe('W-understood');
    expect(understood?.getAttribute('title')).toBe('W-understood-tip');
    expect(noMore?.textContent).toBe('W-no-more');
    expect(noMore?.getAttribute('title')).toBe('W-no-more-tip');
    expect(one('[data-tips-switch]')?.textContent).toBe('W-switch');
    expect(one('[data-tips-switch]')?.getAttribute('aria-pressed')).toBe('true');
    expect(one('[data-tips-switch]')?.getAttribute('title')).toBe('W-on');
    // placed once measured: the anchor is found (jsdom measures nothing, so it is the corner)
    expect(box?.getAttribute('data-tip-placement')).toBe('ecke');
    expect(box?.style.left).not.toBe('');
    // it takes no focus
    expect(document.activeElement).toBe(document.body);
    // no class, no colour of its own
    expect(document.querySelector('[data-test-host] [class]')).toBeNull();
    expect(box?.getAttribute('style') ?? '').not.toMatch(/colou?r|background/);
  });

  it('„Verstanden“ hides it and the next tip of the context appears; kept in the storage', () => {
    const storage = memoryTipStorage();
    show(new TipStore(storage));
    fireEvent.click(one('[data-tip-understood]') as HTMLElement);
    expect(one('[data-tip-box]')?.getAttribute('data-tip-box')).toBe('t.messen');
    expect(readTipState(storage.raw).seen).toEqual(['t.flaeche']);
    fireEvent.click(one('[data-tip-understood]') as HTMLElement);
    expect(one('[data-tip-box]')).toBeNull();
    cleanup();
    // a new start of the app reads what was seen
    show(new TipStore(storage));
    expect(one('[data-tip-box]')).toBeNull();
  });

  it('Escape while the focus is inside marks the tip seen, and the focus goes back', () => {
    const storage = memoryTipStorage();
    show(new TipStore(storage), ['werkzeug:flaeche']);
    const anchor = one('[data-tip-anchor]') as HTMLElement;
    anchor.focus();
    const understood = one('[data-tip-understood]') as HTMLElement;
    act(() => {
      understood.focus();
      fireEvent.focus(understood, { relatedTarget: anchor });
    });
    fireEvent.keyDown(understood, { key: 'Escape' });
    expect(one('[data-tip-box]')).toBeNull();
    expect(readTipState(storage.raw).seen).toEqual(['t.flaeche']);
    expect(document.activeElement).toBe(anchor);
  });

  it('„Keine Tipps mehr zeigen“ hides all and is remembered; the switch brings every tip back', () => {
    const storage = memoryTipStorage(writeTipState({ on: true, seen: ['t.messen'] }));
    show(new TipStore(storage));
    fireEvent.click(one('[data-tip-no-more]') as HTMLElement);
    expect(one('[data-tip-box]')).toBeNull();
    expect(one('[data-tips-switch]')?.getAttribute('aria-pressed')).toBe('false');
    expect(one('[data-tips-switch]')?.getAttribute('title')).toBe('W-off');
    expect(readTipState(storage.raw).on).toBe(false);
    cleanup();
    show(new TipStore(storage));
    expect(one('[data-tip-box]')).toBeNull();
    fireEvent.click(one('[data-tips-switch]') as HTMLElement);
    expect(one('[data-tips-switch]')?.getAttribute('aria-pressed')).toBe('true');
    expect(one('[data-tip-box]')?.getAttribute('data-tip-box')).toBe('t.flaeche');
    fireEvent.click(one('[data-tip-understood]') as HTMLElement);
    // the tip seen before switching off is shown again too
    expect(one('[data-tip-box]')?.getAttribute('data-tip-box')).toBe('t.messen');
  });

  it('a context without a tip draws nothing', () => {
    show(new TipStore(memoryTipStorage()), ['leer']);
    expect(one('[data-tip-box]')).toBeNull();
  });

  it('the real words are the ones of the texts file', () => {
    show(new TipStore(memoryTipStorage()));
    cleanup();
    render(<TipBox tips={TIPS} context={CONTEXT} words={TIP_WORDS} store={new TipStore(memoryTipStorage())} />);
    expect(one('[data-tip-understood]')?.textContent).toBe('Verstanden');
    expect(one('[data-tip-no-more]')?.textContent).toBe('Keine Tipps mehr zeigen');
  });

  it('tips.tsx writes no word, no class and no colour of its own', () => {
    const source = readFileSync(fileURLToPath(new NodeURL('./tips.tsx', import.meta.url)), 'utf8');
    const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    for (const word of Object.values(TIP_WORDS)) expect(code).not.toContain(word);
    expect(code).not.toMatch(/className|class=/);
    expect(code).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(|hsl\(|oklch\(/i);
    // no German letter in the code: every word comes in as `words`
    expect(code).not.toMatch(/[äöüßÄÖÜ„“]/);
  });
});
