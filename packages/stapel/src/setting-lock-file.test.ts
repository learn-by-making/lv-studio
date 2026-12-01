import { type BlockInstance, innerWorkflow, isSettingLocked, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { parse, serialize } from './file.js';
import { createStack } from './stack.js';
import type { ProjectStack } from './types.js';

/**
 * A setting locked in the Baukasten (3b-2) in the project file: `lockedSettings` is an optional
 * field of a block, on the top level and inside a Workflow node; it goes through save and open, and
 * a file without it opens as before. No new format (`lvstudio/5`).
 */

const T = '2026-11-18T09:00:00.000Z';

function lvTrack(stack: ProjectStack) {
  const track = stack.tracks.find((t) => t.phase === 'lv-erstellung') ?? stack.tracks[0];
  if (!track) throw new Error('keine Spur');
  return track;
}

/** The first Workflow node of the LV track, and the first block inside it that is no IN or OUT. */
function places(stack: ProjectStack): { node: BlockInstance; inner: BlockInstance } {
  const node = lvTrack(stack).workflow.blocks.find((b) => innerWorkflow(b));
  const inside = node ? (innerWorkflow(node) as Workflow) : undefined;
  const inner = inside?.blocks.find((b) => b.definition !== 'eingang' && b.definition !== 'ausgang');
  if (!node || !inner) throw new Error('kein Baustein in einem Workflow-Knoten');
  return { node, inner };
}

const fresh = () => createStack({ name: 'Lindenhof', template: '2d', trades: ['Bodenbelag'], now: T });

describe('a locked setting in the project file (3b-2)', () => {
  it('comes back after save and open, inside a Workflow node and on the top level', () => {
    const stack = fresh();
    const { node, inner } = places(stack);
    inner.lockedSettings = ['files', 'refresh'];
    node.lockedSettings = ['name'];
    const text = serialize(stack);
    expect(JSON.parse(text).format).toBe('lvstudio/5');
    const opened = places(parse(text));
    expect(opened.inner.lockedSettings).toEqual(['files', 'refresh']);
    expect(isSettingLocked(opened.inner, 'files')).toBe(true);
    expect(isSettingLocked(opened.inner, 'name')).toBe(false);
    expect(opened.node.lockedSettings).toEqual(['name']);
  });

  it('a group this version does not know is kept, not refused', () => {
    const stack = fresh();
    places(stack).inner.lockedSettings = ['files', 'kuenftig'] as unknown as BlockInstance['lockedSettings'];
    const opened = places(parse(serialize(stack)));
    expect(opened.inner.lockedSettings).toEqual(['files', 'kuenftig']);
  });

  it('a file without it opens, and its blocks have none', () => {
    const text = serialize(fresh());
    expect(text).not.toContain('lockedSettings');
    const opened = places(parse(text));
    expect(opened.inner.lockedSettings).toBeUndefined();
    expect(opened.node.lockedSettings).toBeUndefined();
  });
});
