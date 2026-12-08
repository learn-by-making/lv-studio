/** What was selected last: one value, the last call wins, a repeat tells nobody. */
import { afterEach, describe, expect, it } from 'vitest';
import { select, selectionNow } from './selection.js';

afterEach(() => select(null));

describe('the selection (3b-1)', () => {
  it('the last one selected wins, position or Baustein', () => {
    expect(selectionNow()).toBeNull();
    select({ kind: 'position', key: 'p1' });
    expect(selectionNow()).toEqual({ kind: 'position', key: 'p1' });
    const block = { kind: 'block', track: 't', node: 'wf-a', id: 'b', reportId: 'wf-a/b' } as const;
    select(block);
    expect(selectionNow()).toEqual(block);
    select({ kind: 'position', key: 'p2' });
    expect(selectionNow()).toEqual({ kind: 'position', key: 'p2' });
    select(null);
    expect(selectionNow()).toBeNull();
  });

  it('selecting the same thing again keeps the value it had (no redraw for nothing)', () => {
    select({ kind: 'block', track: 't', node: null, id: 'wf-a', reportId: 'wf-a' });
    const first = selectionNow();
    select({ kind: 'block', track: 't', node: null, id: 'wf-a', reportId: 'wf-a' });
    expect(selectionNow()).toBe(first);
    // The same id in another track is another Baustein.
    select({ kind: 'block', track: 'u', node: null, id: 'wf-a', reportId: 'wf-a' });
    expect(selectionNow()).not.toBe(first);
  });

  it('the project and a VE are selected like the rest; another VE is another selection', () => {
    select({ kind: 'project' });
    const project = selectionNow();
    select({ kind: 'project' });
    expect(selectionNow()).toBe(project);
    select({ kind: 've', trade: 'g1' });
    const ve = selectionNow();
    select({ kind: 've', trade: 'g1' });
    expect(selectionNow()).toBe(ve);
    select({ kind: 've', trade: 'g2' });
    expect(selectionNow()).toEqual({ kind: 've', trade: 'g2' });
  });
});
