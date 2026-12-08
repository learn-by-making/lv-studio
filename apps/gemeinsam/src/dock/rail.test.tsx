// @vitest-environment jsdom
/**
 * The side rail: items in sections with a line between two, the foot items at the end, marked only
 * while what they open is seen, the first button opening and closing the rail; a closed rail that may
 * not open (half width) has no such button.
 */
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Rail, type RailEntry, type RailWords } from './rail.js';

const WORDS: RailWords = { name: (side) => `Leiste ${side}`, expand: 'Ausklappen', collapse: 'Einklappen' };
const sign = <svg aria-hidden="true" />;

afterEach(cleanup);

function Probe({ entries, canOpen }: { entries: readonly RailEntry[]; canOpen?: boolean }) {
  const [open, setOpen] = useState(false);
  return <Rail side="left" entries={entries} open={open} onOpen={setOpen} words={WORDS} canOpen={canOpen} foot={<span data-probe-logo="" />} />;
}

const rail = () => document.querySelector('[data-rail="left"]') as HTMLElement;
const item = (id: string) => document.querySelector(`[data-rail-item="${id}"]`) as HTMLElement;

describe('Rail', () => {
  it('stands in sections and at the foot; an item says its name and is marked only while seen', () => {
    const press = vi.fn();
    render(
      <Probe
        entries={[
          { id: 'a', label: 'Erstes', icon: sign, marked: true, onPress: press, data: { 'data-dock-toggle': 'a' } },
          { id: 'b', label: 'Zweites', icon: sign, marked: false, onPress: press, section: 1, keys: 'Control+K', popup: 'dialog' },
          { id: 'c', node: <button type="button" data-probe-own="" />, section: 1 },
          { id: 'z', label: 'Unten', icon: sign, marked: false, onPress: press, end: true },
        ]}
      />,
    );
    expect(rail().getAttribute('aria-label')).toBe('Leiste left');
    const shape = [...rail().children].map((c) =>
      c.hasAttribute('data-rail-line') ? '|' : c.hasAttribute('data-rail-space') ? '~' : (c.getAttribute('data-rail-item') ?? c.getAttribute('data-rail-slot') ?? (c.hasAttribute('data-rail-expand') ? '»' : 'foot')),
    );
    expect(shape).toEqual(['»', '|', 'a', '|', 'b', 'c', '~', 'z', 'foot']);
    expect(item('a').getAttribute('aria-label')).toBe('Erstes');
    expect(item('a').getAttribute('aria-pressed')).toBe('true');
    expect(item('a').hasAttribute('data-rail-marked')).toBe(true);
    expect(item('a').getAttribute('data-dock-toggle')).toBe('a');
    expect(item('a').querySelector('[data-rail-label]')?.textContent).toBe('Erstes');
    // One that opens a dialog says so, and whether it is open, by aria-expanded.
    expect(item('b').getAttribute('aria-haspopup')).toBe('dialog');
    expect(item('b').getAttribute('aria-expanded')).toBe('false');
    expect(item('b').hasAttribute('aria-pressed')).toBe(false);
    expect(item('b').getAttribute('aria-keyshortcuts')).toBe('Control+K');
    expect(item('z').hasAttribute('data-rail-marked')).toBe(false);
    act(() => void fireEvent.click(item('b')));
    expect(press).toHaveBeenCalledTimes(1);
    expect(document.querySelector('[data-rail-slot="c"] [data-probe-own]')).not.toBeNull();
  });

  it('the first button opens the rail (the names beside the signs) and closes it', () => {
    render(<Probe entries={[{ id: 'a', label: 'Erstes', icon: sign, marked: false, onPress: () => undefined }]} />);
    const expand = rail().querySelector('[data-rail-expand]') as HTMLElement;
    expect(expand.getAttribute('aria-expanded')).toBe('false');
    expect(expand.getAttribute('aria-label')).toBe('Ausklappen');
    act(() => void fireEvent.click(expand));
    expect(rail().hasAttribute('data-rail-open')).toBe(true);
    expect(expand.getAttribute('aria-expanded')).toBe('true');
    expect(expand.getAttribute('aria-label')).toBe('Einklappen');
    act(() => void fireEvent.click(expand));
    expect(rail().hasAttribute('data-rail-open')).toBe(false);
  });

  it('the fold button is its sign alone, pointing where the rail goes: left » closed and « open, right mirrored; its name is a tooltip', () => {
    const sides = (['left', 'right'] as const).map((side) => {
      cleanup();
      function Side() {
        const [open, setOpen] = useState(false);
        return <Rail side={side} entries={[]} open={open} onOpen={setOpen} words={WORDS} />;
      }
      render(<Side />);
      const expand = () => document.querySelector(`[data-rail="${side}"] [data-rail-expand]`) as HTMLElement;
      const closed = expand().querySelector('[data-rail-sign]')?.getAttribute('data-rail-sign');
      // No word stands beside the sign: the only text is the name, drawn by the layout as a tooltip.
      expect(expand().textContent).toBe('Ausklappen');
      expect(expand().querySelector('[data-rail-label]')?.textContent).toBe('Ausklappen');
      act(() => void fireEvent.click(expand()));
      expect(expand().textContent).toBe('Einklappen');
      return [closed, expand().querySelector('[data-rail-sign]')?.getAttribute('data-rail-sign')];
    });
    expect(sides).toEqual([
      ['right', 'left'],
      ['left', 'right'],
    ]);
  });

  it('where it may not open (half width) it has no such button and stays closed', () => {
    render(<Probe canOpen={false} entries={[{ id: 'a', label: 'Erstes', icon: sign, marked: false, onPress: () => undefined }]} />);
    expect(rail().querySelector('[data-rail-expand]')).toBeNull();
    expect(rail().hasAttribute('data-rail-open')).toBe(false);
  });
});
