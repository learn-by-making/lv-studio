import { describe, expect, it } from 'vitest';
import { isBuilt } from './block-status.js';
import { blockById, blocksByPhase } from './catalogue.js';
import { aiActive } from './ai-active.js';
import {
  hardwareHint,
  AI_BLOCK_IDS,
  AI_PROFILES,
  vramNeed,
} from './ai-blocks.js';
import { addBlock, emptyWorkflow } from './workflow.js';

describe('AI blocks (0038)', () => {
  it('are in the catalogue, honest about availability, and say where they compute and what leaves the machine', () => {
    for (const id of AI_BLOCK_IDS) {
      const b = blockById(id);
      expect(b, id).toBeDefined();
      // None runs inside the chain: no ports, no runner.
      expect(b && isBuilt(b)).toBe(false);
      expect(b?.inputs).toEqual([]);
      expect(b?.outputs).toEqual([]);
      expect(b?.description).toMatch(/^Rechnet .+\. Verlässt den Rechner: .+\.$/);
    }
    expect(blockById('ki-winzig')?.description).toMatch(/Verlässt den Rechner: nichts\./);
    expect(AI_PROFILES['ki-lokal'].stage).toBe('vorschau');
    expect(AI_PROFILES['claude-mcp'].stage).toBe('vorschau');
    expect(AI_PROFILES['ki-winzig'].stage).toBe('geplant');
    expect(AI_PROFILES.langdock.stage).toBe('geplant');
    expect(
      blocksByPhase()
        .find((g) => g.phase === null)
        ?.blocks.map((b) => b.id),
    ).toEqual(expect.arrayContaining([...AI_BLOCK_IDS]));
  });

  it('shows the chat only when an AI block sits in the workflow or in any Spur of the stack', () => {
    const empty = emptyWorkflow('w');
    expect(aiActive(empty)).toMatchObject({ active: false, chatPossible: false });
    const withTiny = addBlock(empty, 'ki-winzig').workflow;
    expect(aiActive(withTiny)).toMatchObject({ active: true, chatPossible: false });
    expect(aiActive(withTiny).text).toMatch(/geplant/);
    const stackLike = {
      tracks: [
        { id: 'a', workflow: empty },
        { id: 'b', workflow: addBlock(empty, 'ki-lokal').workflow },
      ],
    };
    const z = aiActive(stackLike);
    expect(z).toMatchObject({
      active: true,
      chatPossible: true,
      blocks: [{ id: 'ki-lokal', track: 'b', stage: 'vorschau' }],
    });
  });

  it('compares VRAM needed with VRAM available; unknown stays unknown', () => {
    const eight = vramNeed({ parameterBn: 8, quantisation: 'q4', context: 'kurz' });
    expect(eight).toBe(5.5);
    expect(hardwareHint(eight, 6)).toMatchObject({ available: true });
    expect(hardwareHint(eight, 6).text).toMatch(/knapp/);
    const thirty = vramNeed({ parameterBn: 32, quantisation: 'q4', context: 'mittel' });
    expect(hardwareHint(thirty, 6)).toMatchObject({ available: false });
    expect(hardwareHint(thirty, 6).text).toMatch(/^Auf diesem Rechner nicht verfügbar/);
    expect(hardwareHint(thirty, 24).available).toBe(true);
    expect(hardwareHint(eight, null)).toMatchObject({ available: null });
  });
});
