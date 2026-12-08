import { AI_PROFILES, type AiBlockId, type AiStage, isAiBlock } from './ai-blocks.js';
import { AI_BLOCKS } from './blocks/index.js';
import type { Workflow } from './workflow.js';

/** A stack, structurally — `packages/stapel` depends on this package, not the other way round. */
export interface WithTracks {
  tracks: readonly { id: string; workflow: Workflow }[];
}

export interface AiStatus {
  /** True when at least one AI block sits in the workflow (or any Spur's): only then is there a chat. */
  active: boolean;
  /** The AI blocks found, with the Spur they sit in (null for a single workflow). */
  blocks: { id: AiBlockId; track: string | null; stage: AiStage }[];
  /** True when one of them can be tried (stand `vorschau`). */
  chatPossible: boolean;
  /** One German line for the chat header. */
  text: string;
}

/**
 * Whether the chat is shown. The chat appears only when an AI block
 * is part of the workflow; without one there is no chat, no AI setting,
 * nothing. Takes one workflow or a whole stack.
 */
export function aiActive(quelle: Workflow | WithTracks): AiStatus {
  const workflows: { track: string | null; workflow: Workflow }[] =
    'tracks' in quelle
      ? quelle.tracks.map((s) => ({ track: s.id, workflow: s.workflow }))
      : [{ track: null, workflow: quelle }];
  const blocks: AiStatus['blocks'] = [];
  for (const { track: spur, workflow } of workflows) {
    for (const b of workflow.blocks) {
      if (isAiBlock(b.definition)) {
        blocks.push({ id: b.definition, track: spur, stage: AI_PROFILES[b.definition].stage });
      }
    }
  }
  const chatPossible = blocks.some((b) => b.stage === 'vorschau');
  const names = [...new Set(blocks.map((b) => AI_BLOCKS.find((d) => d.id === b.id)?.name))];
  const text =
    blocks.length === 0
      ? 'Kein KI-Baustein im Workflow: kein Chat.'
      : chatPossible
        ? `${names.join(', ')} — Vorschau: Vorschläge werden einzeln bestätigt.`
        : `${names.join(', ')} — geplant, auf diesem Stand nicht verfügbar.`;
  return { active: blocks.length > 0, blocks: blocks, chatPossible: chatPossible, text };
}
