/**
 * The AI side of the app (decisions 0038, 0039, 0049) — one logic for every layout.
 *
 * Both layouts used to keep their own copy of this, and they had drifted: the
 * chat, the choice between mock and Ollama, the MCP helper's proposal file and
 * live connection, and when a proposal counts as veraltet. Here is the union of
 * both, and the layouts only draw it:
 *
 * - The chat exists only while an AI block sits in a workflow (`kiZustand`). It
 *   runs `chatSchleife` with the deterministic mock unless the KI-lokal block has
 *   an Ollama address on this machine or in the office network.
 * - Every human decision goes through `fuehreAus(…, { aufrufer: 'mensch' })`,
 *   the same door the models use.
 * - Proposals come from the chat, the helper's proposal file (read, re-read)
 *   and its live connection (`GET /vorschlaege`, then Server-Sent Events
 *   `vorschlag`, one proposal each; loopback only, the token stays in the page).
 *
 * No words of the layouts' voice live here: states and refusals are codes, the
 * layout says them.
 */
import {
  type CommandResult,
  type ChatMessage,
  type ChatStep,
  chatLoop,
  execute,
  aiActive,
  mockAdapter,
  type ModelAdapter,
  ollamaAdapter,
  ollamaLocation,
  type CommandProposal,
} from '@lv-studio/befehle';
import { longTextOf, shortTextOf } from '@lv-studio/lv-model';
import { blockOf, type Workflow } from '@lv-studio/workflow';
import { create } from 'zustand';
import { commandContext, useProposals, proposalFileRead } from './befehle-adapter.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

type ReadReport = ReturnType<typeof proposalFileRead>;

/** What the shared AI parts need from the command layer, so they depend on app-state alone. */
export type { Command as Befehl, CommandProposal as Vorschlag } from '@lv-studio/befehle';
export { commandsFor as befehleFuer } from '@lv-studio/befehle';

/* ------------------------------------------------------------ which AI blocks */

/**
 * `kiAktiv` over the stack, with the open Spur's workflow taken from the engine
 * (the stack holds it only after the next write-back).
 */
export function aiStateFrom(stack: { tracks: readonly { id: string; workflow: Workflow }[] } | null, activeTrack: string | null, workflow: Workflow) {
  if (!stack) return aiActive(workflow);
  return aiActive({ tracks: [...stack.tracks.filter((s) => s.id !== activeTrack), { id: activeTrack ?? 'offen', workflow }] });
}

export function aiState() {
  const { stack, activeTrack } = useStack.getState();
  return aiStateFrom(stack, activeTrack, useStore.getState().workflow);
}

/** The same, as a hook: re-renders when the stack or the open workflow changes. */
export function useAiState() {
  const stack = useStack((s) => s.stack);
  const activeTrack = useStack((s) => s.activeTrack);
  const workflow = useStore((s) => s.workflow);
  return aiStateFrom(stack, activeTrack, workflow);
}

/* ------------------------------------------------------------ the model */

export const AI_STANDARD_MODEL = 'llama3.2';

/** The KI-lokal block's settings (address, model) in the open workflow. */
export function aiLocalConfig(): { url: string; modell: string; instanz: string | null } {
  const b = blockOf(useStore.getState().workflow, 'ki-lokal');
  const c = (b?.config ?? {}) as { url?: unknown; modell?: unknown };
  return {
    url: typeof c.url === 'string' ? c.url.trim() : '',
    modell: typeof c.modell === 'string' && c.modell.trim() ? c.modell.trim() : AI_STANDARD_MODEL,
    instanz: b?.id ?? null,
  };
}

/**
 * Why an entered Ollama address is not used, or null when it is (or none is
 * entered). No scheme is ever added: the page assembles no address, so
 * „localhost:11434" is answered with `ohneSchema` instead of quietly running the mock.
 */
export type AiAddressProblem = 'ohneSchema' | 'fremd';
export function aiAddressProblem(url: string): AiAddressProblem | null {
  const u = url.trim();
  if (!u) return null;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(u)) return 'ohneSchema';
  return ollamaLocation(u) === 'fremd' ? 'fremd' : null;
}

/** The mock by default; Ollama only with a usable address on this machine or in the office. */
export function aiAdapter(): ModelAdapter {
  const k = aiLocalConfig();
  if (k.url && aiAddressProblem(k.url) === null) return ollamaAdapter({ url: k.url, modell: k.modell });
  return mockAdapter({ ort: 'ki-lokal', modell: 'mock' });
}

/* ------------------------------------------------------------ the chat */

export interface AiChatEntry {
  who: 'planer' | 'modell' | 'schritt';
  /** A step's kind; on the model's answer `abgewiesen` when it refused. */
  kind?: ChatStep['art'];
  text: string;
  /** On the answer: proposals this turn put into the review list. */
  newProposals?: number;
  /** On the answer: the loop stopped at its step limit. */
  abgebrochen?: boolean;
}

export interface AiChatState {
  entries: AiChatEntry[];
  /** What the model has seen, for the next turn. */
  verlauf: ChatMessage[];
  laeuft: boolean;
  /** The proposal file last read, for „neu lesen". */
  file: { name: string; text: () => Promise<string> } | null;
  live: AiLive | null;
}

export type AiLiveState = 'verbindet' | 'verbunden' | 'unterbrochen' | 'fehler';
export interface AiLive {
  url: string;
  state: AiLiveState;
  /** With `fehler`: what went wrong (HTTP status, message). */
  error?: string;
}

export const useAiChat = create<AiChatState>(() => ({ entries: [], verlauf: [], laeuft: false, file: null, live: null }));

/** The model's own words for a refusal, as the mock and the loop phrase it. */
const REFUSED = /^Das darf ich nicht|^Das ging nicht/;

/** One chat turn: through `chatSchleife`, every step shown once, proposals into the review list. */
export async function aiSend(text: string): Promise<void> {
  const t = text.trim();
  if (!t || useAiChat.getState().laeuft) return;
  const adapter = aiAdapter();
  useAiChat.setState((s) => ({ laeuft: true, entries: [...s.entries, { who: 'planer', text: t }] }));
  try {
    const r = await chatLoop({
      adapter,
      ctx: commandContext(),
      nachricht: t,
      verlauf: useAiChat.getState().verlauf,
      beiSchritt: (step) => {
        // The model's turns are its answer, shown once at the end.
        if (step.art === 'ende' || step.art === 'modell') return;
        useAiChat.setState((s) => ({ entries: [...s.entries, { who: 'schritt', kind: step.art, text: step.text }] }));
      },
    });
    // Proposals reach the list through the context already; a model may still hand one back twice.
    if (r.vorschlaege.length) {
      const list = useProposals.getState().list;
      const created = r.vorschlaege.filter((v) => !list.some((x) => x.id === v.id));
      if (created.length) useProposals.getState().set([...list, ...created]);
    }
    useAiChat.setState((s) => ({
      verlauf: r.verlauf,
      entries: [
        ...s.entries,
        {
          who: 'modell',
          text: r.antwort,
          ...(REFUSED.test(r.antwort) ? { kind: 'abgewiesen' as const } : {}),
          ...(r.vorschlaege.length ? { newProposals: r.vorschlaege.length } : {}),
          ...(r.abgebrochen ? { abgebrochen: true } : {}),
        },
      ],
    }));
  } catch (error) {
    useAiChat.setState((s) => ({ entries: [...s.entries, { who: 'schritt', kind: 'fehler', text: error instanceof Error ? error.message : String(error) }] }));
  } finally {
    useAiChat.setState({ laeuft: false });
  }
}

export function aiChatClear(): void {
  useAiChat.setState({ entries: [], verlauf: [] });
}

/* ------------------------------------------------------------ the review list */

export function openProposals(list: readonly CommandProposal[] = useProposals.getState().list): CommandProposal[] {
  return list.filter((v) => v.status === 'offen');
}

/** Open text proposals for one position of the open LV, by OZ (shown in its row). */
export function openProposalsFor(oz: string, list: readonly CommandProposal[] = useProposals.getState().list): CommandProposal[] {
  return list.filter((v) => v.status === 'offen' && v.ziel.ref === oz && (v.ziel.art === 'kurztext' || v.ziel.art === 'langtext'));
}

/** The value a proposal's target has now, where the open LV can say it. */
export function proposalNow(v: CommandProposal): string | undefined {
  const p = useStore.getState().project?.positions.find((x) => x.oz === v.ziel.ref);
  if (!p) return undefined;
  if (v.ziel.art === 'kurztext') return shortTextOf(p);
  if (v.ziel.art === 'langtext') return longTextOf(p);
  return undefined;
}

/** Veraltet: the file reader said so, or the target moved since the proposal was made. */
export function proposalStale(v: CommandProposal): boolean {
  if ((v.hinweise ?? []).some((h) => /veraltet/i.test(h))) return true;
  if (v.bisher === undefined) return false;
  const n = proposalNow(v);
  return n !== undefined && n !== v.bisher;
}

/** Commands after which the LV has to be walked again. */
const NEW_CALCULATE = new Set(['vorschlag_annehmen', 'regelwert_setzen', 'menge_setzen', 'text_setzen']);

/**
 * A human command through the one door. `neuRechnen` says the layout has to
 * walk the workflow again (its `regen`), because the command changed an input.
 */
export async function aiHuman(command: string, args: Record<string, unknown> = {}): Promise<CommandResult & { neuRechnen: boolean }> {
  const r = await execute(command, args, { aufrufer: 'mensch', ctx: commandContext() });
  return { ...r, neuRechnen: r.ok && NEW_CALCULATE.has(command) };
}

/** Accept or reject one proposal (with an optional reason). */
export function proposalDecide(v: CommandProposal, accept: boolean, reason?: string) {
  return accept ? aiHuman('vorschlag_annehmen', { id: v.id }) : aiHuman('vorschlag_ablehnen', { id: v.id, ...(reason?.trim() ? { grund: reason.trim() } : {}) });
}

/* ------------------------------------------------------------ the MCP helper's file and live connection */

/** The helper's proposal file: read, checked again (untrusted), into the review list. Returns the report. */
export async function aiFileRead(file: { name: string; text: () => Promise<string> }): Promise<ReadReport> {
  const r = proposalFileRead(await file.text());
  useAiChat.setState({ file: file });
  return r;
}

export async function aiFileNewRead(): Promise<ReadReport | null> {
  const d = useAiChat.getState().file;
  return d ? aiFileRead(d) : null;
}

/** `<projekt>.mcp-verbindung.json` (0039 §9): address and token, or null when it is not one. */
export function connectionFileRead(text: string): { url: string; token: string } | null {
  try {
    const d = JSON.parse(text) as { url?: unknown; adresse?: unknown; token?: unknown };
    const url = typeof d.url === 'string' ? d.url : typeof d.adresse === 'string' ? d.adresse : '';
    const token = typeof d.token === 'string' ? d.token : '';
    return url && token ? { url: url.trim(), token: token.trim() } : null;
  } catch {
    return null;
  }
}

/** Why a live address is refused: no scheme typed, or not the loopback address. */
export type AiLiveProblem = 'ohneSchema' | 'nurLokal';
export function aiLiveProblem(url: string): AiLiveProblem | null {
  const base = url.trim().replace(/\/+$/, '');
  if (/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(base)) return null;
  return /^[a-z][a-z0-9+.-]*:/i.test(base) ? 'nurLokal' : 'ohneSchema';
}

let source: EventSource | null = null;

/**
 * The helper's live connection: GET the list, then Server-Sent Events — the
 * helper sends one named event `vorschlag` per new proposal. Loopback only;
 * the token never leaves this page. Not tested against a running helper from
 * file://. Returns the refusal, or null when it tried (the state says how it went).
 */
export async function aiLiveConnect(url: string, token: string): Promise<AiLiveProblem | null> {
  const problem = aiLiveProblem(url);
  if (problem) return problem;
  const base = url.trim().replace(/\/+$/, '');
  const q = `token=${encodeURIComponent(token.trim())}`;
  aiLiveSeparate();
  useAiChat.setState({ live: { url: base, state: 'verbindet' } });
  try {
    const r = await fetch(`${base}/vorschlaege?${q}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    proposalFileRead(await r.text());
    if (typeof EventSource !== 'undefined') {
      source = new EventSource(`${base}/ereignisse?${q}`);
      source.addEventListener('vorschlag', (e) => {
        const v = JSON.parse(String((e as MessageEvent).data)) as CommandProposal;
        proposalFileRead(JSON.stringify({ format: 'lvstudio-vorschlaege/1', projekt: { id: '', name: '', datei: '' }, vorschlaege: [v] }));
      });
      source.onerror = () => useAiChat.setState({ live: { url: base, state: 'unterbrochen' } });
    }
    useAiChat.setState({ live: { url: base, state: 'verbunden' } });
  } catch (error) {
    useAiChat.setState({ live: { url: base, state: 'fehler', error: error instanceof Error ? error.message : String(error) } });
  }
  return null;
}

export function aiLiveSeparate(): void {
  source?.close();
  source = null;
  useAiChat.setState({ live: null });
}
