// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { type WireAction, wireWasDragged, dragWire, wireTarget } from './wire.js';

function area(): { from: HTMLElement; on: HTMLElement; node: HTMLElement; empty: HTMLElement } {
  document.body.innerHTML = `
    <div class="canvas">
      <div data-node="a"><button data-port-out="a" data-kind="rooms"></button><span class="body">A</span></div>
      <div data-node="b"><button data-port-in="b" data-kind="rooms"></button><button data-port-in="b" data-plug="1" data-plug-free=""></button></div>
      <div class="leer"></div>
    </div>`;
  const q = (s: string) => document.querySelector(s) as HTMLElement;
  return { from: q('[data-port-out]'), on: q('[data-port-in]'), node: q('.body'), empty: q('.leer') };
}
const freePlug = () => document.querySelector('[data-plug-free]') as HTMLElement;

afterEach(() => {
  document.body.innerHTML = '';
});

describe('drawing a wire and letting go (0058)', () => {
  it('on a port of the other side: that wire; on a block: nothing; elsewhere: the dialog with kind', () => {
    const f = area();
    const from = { block: 'a', port: 'rooms' as const, page: 'aus' as const };
    expect(wireTarget(from, f.on)).toEqual({ kind: 'verbinden', from: 'a', to: 'b', port: 'rooms' });
    expect(wireTarget(from, f.node)).toEqual({ kind: 'nichts' });
    expect(wireTarget(from, f.empty)).toEqual({ kind: 'dialog', port: { from: 'a', port: 'rooms' } });
    const on = { block: 'b', port: 'rooms' as const, page: 'ein' as const };
    expect(wireTarget(on, f.from)).toEqual({ kind: 'verbinden', from: 'a', to: 'b', port: 'rooms' });
    expect(wireTarget(on, f.empty)).toEqual({ kind: 'dialog', port: { to: 'b', port: 'rooms' } });
  });

  it('a free plug: reached, it takes the kind drawn; drawn from, the kind of the port reached', () => {
    const f = area();
    const from = { block: 'a', port: 'rooms' as const, page: 'aus' as const };
    expect(wireTarget(from, freePlug())).toEqual({ kind: 'verbinden', from: 'a', to: 'b', port: 'rooms', plug: { block: 'b', side: 'in', plug: 1 } });
    const free = { block: 'b', plug: 1, page: 'ein' as const };
    expect(wireTarget(free, f.from)).toEqual({ kind: 'verbinden', from: 'a', to: 'b', port: 'rooms', plug: { block: 'b', side: 'in', plug: 1 } });
    // From a free plug into nowhere: nothing says which kind, so no create dialog.
    expect(wireTarget(free, f.empty)).toEqual({ kind: 'nichts' });
  });

  it('follows the pointer; a press without moving stays a click', () => {
    const f = area();
    const log: string[] = [];
    const h: WireAction = {
      move: (x, y) => log.push(`bewegen ${x},${y}`),
      end: () => log.push('ende'),
      connect: (from, to, port) => log.push(`verbinden ${from}→${to} ${port}`),
      dialog: (a) => log.push(`dialog ${JSON.stringify(a)}`),
    };
    const start = { block: 'a', port: 'rooms' as const, page: 'aus' as const };
    // A click: nothing but the port's own click.
    dragWire({ clientX: 10, clientY: 10 }, start, h);
    f.from.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 11, clientY: 10 }));
    expect(log).toEqual([]);
    expect(wireWasDragged()).toBe(false);
    // A drag onto the other block's input.
    dragWire({ clientX: 10, clientY: 10 }, start, h);
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 40 }));
    f.on.dispatchEvent(new MouseEvent('pointerup', { bubbles: true, clientX: 100, clientY: 40 }));
    expect(log).toEqual(['bewegen 60,40', 'ende', 'verbinden a→b rooms']);
    // The click that follows the drag on the same element does nothing, once.
    expect(wireWasDragged()).toBe(true);
    expect(wireWasDragged()).toBe(false);
  });

  it('a wire let go on the canvas does not swallow the next click on a port', async () => {
    const f = area();
    const h: WireAction = { move: () => {}, end: () => {}, connect: () => {}, dialog: () => {} };
    dragWire({ clientX: 10, clientY: 10 }, { block: 'a', port: 'rooms', page: 'aus' }, h);
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 60, clientY: 40 }));
    f.empty.dispatchEvent(new MouseEvent('pointerup', { bubbles: true }));
    await new Promise((r) => setTimeout(r, 0));
    expect(wireWasDragged()).toBe(false);
  });
});
