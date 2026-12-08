import { describe, expect, it } from 'vitest';
import { buildName } from './build.js';
import { aiActive } from './ai-active.js';
import { AI_PROFILES } from './ai-blocks.js';
import { AI_BLOCKS } from './blocks/index.js';
import { runWorkflow } from './run.js';
import type { Workflow } from './workflow.js';

/** AGPL-3.0-or-later, one build, nothing locked. */
describe('ein Build (0065)', () => {
  it('der Build heißt LV-Studio, ohne „Plus“', () => {
    expect(buildName()).toBe('LV-Studio');
  });

  it('ein früherer Plus-Baustein läuft und wird nicht mit „LV-Studio Plus“ übersprungen', async () => {
    const wf: Workflow = { blocks: [{ id: 'a', definition: 'preisspiegel', x: 0, y: 0 }], connections: [] } as unknown as Workflow;
    const r = await runWorkflow(wf, { preisspiegel: async () => ({}) } as never);
    expect(r.skipped.some((s) => s.reason.includes('Plus'))).toBe(false);
  });

  it('KI bleibt experimentell und aus: kein Chat ohne KI-Baustein, Chat nur mit einem Baustein in Vorschau', () => {
    // No AI block is a link of the chain: none is built in the catalogue's sense.
    for (const k of AI_BLOCKS) expect(k.status, k.id).toBe('planned');
    const empty = aiActive({ blocks: [], connections: [] } as unknown as Workflow);
    expect(empty.active).toBe(false);
    expect(empty.chatPossible).toBe(false);
    // A planned AI block (no runtime) gives no chat either.
    const geplant = aiActive({ blocks: [{ id: 'k', definition: 'ki-winzig', x: 0, y: 0 }], connections: [] } as unknown as Workflow);
    expect(AI_PROFILES['ki-winzig'].stage).toBe('geplant');
    expect(geplant.chatPossible).toBe(false);
    expect(geplant.text).not.toContain('Plus');
    // Only a block the planner placed, in preview, opens the chat — and it only proposes.
    const local = aiActive({ blocks: [{ id: 'k', definition: 'ki-lokal', x: 0, y: 0 }], connections: [] } as unknown as Workflow);
    expect(local.chatPossible).toBe(true);
    expect(local.text).toContain('Vorschläge werden einzeln bestätigt');
  });
});
