import { execute } from './dispatcher.js';
import { type ChatMessage, type ModelAdapter, SYSTEM_PROMPT, toolsFor } from './model.js';
import { ollamaLocation } from './ollama.js';
import type { CommandContext, CommandProposal } from './types.js';

export interface ChatStep {
  nr: number;
  art: 'modell' | 'befehl' | 'abgewiesen' | 'ungueltig' | 'fehler' | 'ende';
  text: string;
  befehl?: string;
}

export interface ChatResult {
  /** The model's final answer, or why there is none. */
  antwort: string;
  /** Proposals created in this turn — for the review list. */
  vorschlaege: CommandProposal[];
  /** Every step, in order: model answers, commands run, refusals. */
  schritte: ChatStep[];
  /** The conversation including this turn, to pass back in next time. */
  verlauf: ChatMessage[];
  /** True when the step limit ended the turn. */
  abgebrochen: boolean;
}

export interface ChatInput {
  adapter: ModelAdapter;
  ctx: CommandContext;
  nachricht: string;
  verlauf?: ChatMessage[];
  /** Model round trips per turn. Default 6. */
  maxSchritte?: number;
  /** Called with each step as it happens, for a live chat view. */
  beiSchritt?: (s: ChatStep) => void;
}

/** A tool result for the model: short, JSON, never the whole project. */
function resultText(data: unknown): string {
  const t = JSON.stringify(data) ?? 'null';
  return t.length > 8000 ? `${t.slice(0, 8000)} … (gekürzt)` : t;
}

/**
 * One chat turn (pure): user message → model with the allowed commands as
 * tools → tool calls through the dispatcher and its guard rails → results
 * back → … → final answer. The model only ever sees the tools its path may
 * use; a call to any other is refused by the dispatcher all the same.
 */
export async function chatLoop(e: ChatInput): Promise<ChatResult> {
  const { adapter, ctx } = e;
  const max = e.maxSchritte ?? 6;
  const tools = toolsFor(adapter.ort);
  const historyEntries: ChatMessage[] = [
    ...(e.verlauf && e.verlauf.length > 0
      ? e.verlauf
      : [{ rolle: 'system' as const, inhalt: SYSTEM_PROMPT }]),
    { rolle: 'user', inhalt: e.nachricht },
  ];
  const steps: ChatStep[] = [];
  const proposals: CommandProposal[] = [];
  const step = (s: Omit<ChatStep, 'nr'>) => {
    const full = { nr: steps.length + 1, ...s };
    steps.push(full);
    e.beiSchritt?.(full);
  };

  for (let round = 0; round < max; round++) {
    let answer: Awaited<ReturnType<ModelAdapter['chat']>>;
    try {
      answer = await adapter.chat(historyEntries, tools);
    } catch (err) {
      const reason = `Das Modell ist nicht erreichbar: ${err instanceof Error ? err.message : String(err)}`;
      step({ art: 'fehler', text: reason });
      return { antwort: reason, vorschlaege: proposals, schritte: steps, verlauf: historyEntries, abgebrochen: false };
    }
    historyEntries.push({
      rolle: 'assistant',
      inhalt: answer.text,
      ...(answer.toolCalls.length > 0 ? { toolCalls: answer.toolCalls } : {}),
    });
    step({
      art: 'modell',
      text:
        answer.toolCalls.length > 0
          ? `ruft ${answer.toolCalls.map((t) => t.name).join(', ')}`
          : answer.text,
    });
    if (answer.toolCalls.length === 0) {
      step({ art: 'ende', text: 'Antwort ohne weiteren Befehl.' });
      return { antwort: answer.text, vorschlaege: proposals, schritte: steps, verlauf: historyEntries, abgebrochen: false };
    }
    for (const call of answer.toolCalls) {
      const r = await execute(call.name, call.argumente, {
        aufrufer: adapter.ort,
        modell: adapter.modell,
        ctx,
      });
      if (r.ok) {
        proposals.push(...(r.vorschlaege ?? []));
        step({ art: 'befehl', befehl: call.name, text: r.text });
        historyEntries.push({
          rolle: 'tool',
          toolName: call.name,
          inhalt: resultText({ ok: true, text: r.text, daten: r.daten }),
        });
      } else {
        const kindValue =
          r.art === 'leitplanke'
            ? 'abgewiesen'
            : r.art === 'unbekannt' || r.art === 'eingabe'
              ? 'ungueltig'
              : 'fehler';
        step({ art: kindValue, befehl: call.name, text: r.grund });
        historyEntries.push({
          rolle: 'tool',
          toolName: call.name,
          inhalt: resultText({ ok: false, grund: r.grund }),
        });
      }
    }
  }
  const text = `Nach ${max} Schritten abgebrochen. ${proposals.length} Vorschläge liegen zur Prüfung bereit.`;
  step({ art: 'ende', text });
  return { antwort: text, vorschlaege: proposals, schritte: steps, verlauf: historyEntries, abgebrochen: true };
}

/**
 * The `connect-src` of the single-file build's planned CSP: no address at all,
 * unless the „KI lokal" block is on and configured — then exactly that origin
 * and nothing else. Anything outside this machine or the office network is
 * not let through.
 */
export function cspConnectSrc(aiLocalUrl: string | null | undefined): string {
  if (!aiLocalUrl || ollamaLocation(aiLocalUrl) === 'fremd') return "connect-src 'none'";
  return `connect-src ${new URL(aiLocalUrl).origin}`;
}
