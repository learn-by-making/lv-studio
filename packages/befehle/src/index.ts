/**
 * @lv-studio/befehle — the command layer (decisions 0013, 0038).
 *
 * Every function as a named command with inputs and guard rails, shared by
 * menu, keyboard, local models and Claude via MCP; the KI-Vorschlag shape and
 * the proposal file; model adapters (mock, Ollama); the chat loop; the
 * evaluation harness (`./eval/`, Node only, not exported here).
 *
 * Pure: no store, no DOM. The app implements `BefehlsKontext` in
 * `packages/app-state/src/befehle-adapter.ts`.
 */

export { isAiBlock, AI_BLOCKS as KI_BAUSTEINE, AI_PROFILES as KI_PROFILE, aiActive } from '@lv-studio/workflow';
export { CHANGE_COMMANDS, applyProposal } from './commands-change.js';
export { VIEW_COMMANDS, LV_FILTER } from './commands-view.js';
export { READ_COMMANDS } from './commands-read.js';
export { SHORT_TEXT_RULE, shortTextLimit, PROPOSAL_COMMANDS } from './commands-propose.js';
export * from './chat.js';
export * from './dispatcher.js';
export { normalise, lostNumbers, numbersIn } from './help.js';
export * from './guardrails.js';
export * from './mock.js';
export * from './model.js';
export * from './ollama.js';
export * from './register.js';
export * from './schema.js';
export * from './views.js';
export * from './storage-context.js';
export * from './types.js';
export * from './proposal.js';
export * from './proposal-file.js';
