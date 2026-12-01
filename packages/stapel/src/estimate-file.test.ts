import { type BlockInstance, innerWorkflow, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { parse, serialize } from './file.js';
import { createStack } from './stack.js';
import type { ProjectStack } from './types.js';

/**
 * Schätzpreise bestätigen in the project file: the confirmations on the SCH block and
 * the kept Schätzpreise of the main LV are optional fields of a block; they go through save and open,
 * and a file without them — every file before 751 — opens as before. No new format (`lvstudio/5`).
 */

const T = '2026-11-08T09:00:00.000Z';
const CONFIRMED = { 'p:1': { unitPrice: 12.5, at: T, by: 'a. muster' } };
const KEPT = [{ positionKey: 'p:1', unitPrice: 12.5, block: 'x' }];

/** The first block inside the first Workflow node of the LV track: where the fields go in the test. */
function innerBlock(stack: ProjectStack): BlockInstance {
  const track = stack.tracks.find((t) => t.phase === 'lv-erstellung') ?? stack.tracks[0];
  const node = track?.workflow.blocks.find((b) => innerWorkflow(b));
  const inside = node ? (innerWorkflow(node) as Workflow) : undefined;
  const block =
    inside?.blocks.find((b) => b.definition !== 'eingang' && b.definition !== 'ausgang') ??
    inside?.blocks[0];
  if (!block) throw new Error('kein Baustein in einem Workflow-Knoten');
  return block;
}

describe('Schätzpreise confirmed in the file', () => {
  it('confirmations and kept Schätzpreise come back after save and open', () => {
    const stack = createStack({
      name: 'Lindenhof',
      template: '2d',
      trades: ['Bodenbelag'],
      now: T,
    });
    const block = innerBlock(stack);
    block.priceConfirmations = CONFIRMED;
    block.estimateFills = KEPT;
    const text = serialize(stack);
    expect(JSON.parse(text).format).toMatch(/^lvstudio\/5$/);
    const opened = innerBlock(parse(text));
    expect(opened.priceConfirmations).toEqual(CONFIRMED);
    expect(opened.estimateFills).toEqual(KEPT);
  });

  it('a file without them opens, and its blocks have none', () => {
    const text = serialize(
      createStack({ name: 'Lindenhof', template: '2d', trades: ['Bodenbelag'], now: T }),
    );
    expect(text).not.toContain('priceConfirmations');
    const opened = innerBlock(parse(text));
    expect(opened.priceConfirmations).toBeUndefined();
    expect(opened.estimateFills).toBeUndefined();
  });
});
