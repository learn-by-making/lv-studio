import type {
  ChatMessage,
  ModelAdapter,
  ModelAnswer,
  ToolCall,
  ToolDefinition,
} from './model.js';

/**
 * Ollama adapter (KI lokal).
 *
 * Talks to Ollama's native `/api/chat` with `stream: false`. Tool format as
 * documented by Ollama (github.com/ollama/ollama/blob/main/docs/api.md,
 * „Chat request (with tools)", checked 22 Oct 2026):
 *
 * - request `tools`: `[{ type: 'function', function: { name, description, parameters } }]`
 *   where `parameters` is a JSON Schema — our command `eingaben` as they are;
 * - response `message.tool_calls`: `[{ function: { name, arguments } }]`, with
 *   `arguments` an **object** (we also accept a JSON string, as some
 *   OpenAI-compatible servers send one);
 * - a tool result goes back as `{ role: 'tool', content, tool_name }`.
 *
 * This adapter is only created when the user configured an address in the
 * „KI lokal" block. Nothing in the package calls it otherwise. Still open:
 * whether a page opened from `file://` may call
 * `http://127.0.0.1:11434` — Ollama allows cross-origin requests from
 * 127.0.0.1 and 0.0.0.0 by default and more via `OLLAMA_ORIGINS`
 * (docs.ollama.com/faq), and Chrome's Local Network Access rules apply.
 */

export interface OllamaConfig {
  /** e.g. `http://127.0.0.1:11434` — configured by the user, never assumed. */
  url: string;
  modell: string;
  /** Injected for tests and for the Node eval; defaults to the global `fetch`. */
  fetch?: typeof fetch;
  /**
   * Whether a reasoning model (e.g. Qwen3) may think before it answers. Off by default:
   * choosing a command or shortening a Kurztext needs no long reasoning, and on a laptop
   * thinking multiplies the time per request. Ollama ignores it for models that cannot think.
   */
  denken?: boolean;
  /**
   * Context window in tokens. Ollama's own default (4096) is too small for the command list:
   * the tool descriptions alone exceed it and the model silently sees only part of them.
   * Default 16384; more needs more graphics memory.
   */
  kontext?: number;
  /** Milliseconds; a local model on a laptop can be slow. Default 120 s. */
  zeitlimit?: number;
}

export type OllamaLocation = 'rechner' | 'buero-netz' | 'fremd';

/**
 * Where the address points. `rechner`: nothing leaves the machine.
 * `buero-netz`: a private address (a stronger machine over the office network)
 * — it leaves the machine but stays in the office, and the block says
 * so. `fremd`: anything else, refused — that would not be „KI lokal".
 */
export function ollamaLocation(url: string): OllamaLocation {
  let host: string;
  try {
    host = new URL(url).hostname.replace(/^\[|\]$/g, '');
  } catch {
    return 'fremd';
  }
  if (host === 'localhost' || host === '127.0.0.1' || host === '::1') return 'rechner';
  const m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (m) {
    const [a, b] = [Number(m[1]), Number(m[2])];
    if (a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31))
      return 'buero-netz';
  }
  return 'fremd';
}

interface OllamaMessage {
  role: string;
  content: string;
  tool_calls?: { function: { name: string; arguments: unknown } }[];
  tool_name?: string;
}

export function asOllamaMessage(n: ChatMessage): OllamaMessage {
  const out: OllamaMessage = { role: n.rolle, content: n.inhalt };
  if (n.toolCalls && n.toolCalls.length > 0) {
    out.tool_calls = n.toolCalls.map((t) => ({
      function: { name: t.name, arguments: t.argumente },
    }));
  }
  if (n.toolName) out.tool_name = n.toolName;
  return out;
}

export function asOllamaTool(t: ToolDefinition) {
  return {
    type: 'function' as const,
    function: { name: t.name, description: t.beschreibung, parameters: t.parameter },
  };
}

/** Read Ollama's answer. Arguments that are not JSON stay as text; the dispatcher refuses them. */
export function readOllamaAnswer(data: unknown): ModelAnswer {
  const message = (data as { message?: OllamaMessage } | null)?.message;
  if (!message) throw new Error('Antwort von Ollama ohne „message".');
  const toolCalls: ToolCall[] = (message.tool_calls ?? []).map((t) => {
    let toolArgs = t.function?.arguments;
    if (typeof toolArgs === 'string') {
      try {
        toolArgs = JSON.parse(toolArgs);
      } catch {
        // left as the string: an invalid tool call, counted as such
      }
    }
    return { name: String(t.function?.name ?? ''), argumente: toolArgs };
  });
  return { text: withoutThinking(message.content ?? ''), toolCalls };
}

/**
 * Some reasoning models (Kolibri-1 on Ollama 0.40, 22 Oct 2026) write their reasoning into the
 * answer even with `think: false`, ending it with `</think>`. Only the part after the last
 * closing tag is the answer; a leading `<think>…</think>` block is removed as well.
 */
export function withoutThinking(text: string): string {
  const end = text.lastIndexOf('</think>');
  const rest = end >= 0 ? text.slice(end + '</think>'.length) : text;
  return rest.replace(/^\s*<think>[\s\S]*?<\/think>/, '').trim();
}

export function ollamaAdapter(config: OllamaConfig): ModelAdapter {
  if (ollamaLocation(config.url) === 'fremd') {
    throw new Error(
      `„${config.url}" ist weder dieser Rechner noch das eigene Netz. KI lokal spricht nur mit einem Dienst im eigenen Netz.`,
    );
  }
  if (!config.modell.trim()) throw new Error('Kein Modell angegeben.');
  const base = config.url.replace(/\/+$/, '');
  const fetchFn = config.fetch ?? fetch;
  return {
    name: `ollama:${config.modell}`,
    ort: 'ki-lokal',
    modell: config.modell,
    async chat(messages, tools) {
      const abort = new AbortController();
      const clock = setTimeout(() => abort.abort(), config.zeitlimit ?? 120_000);
      try {
        const answer = await fetchFn(`${base}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: config.modell,
            messages: messages.map(asOllamaMessage),
            tools: tools.map(asOllamaTool),
            stream: false,
            think: config.denken ?? false,
            // Same input, same output, as far as the runtime allows: an LV is a document.
            options: { temperature: 0, num_ctx: config.kontext ?? 16_384 },
          }),
          signal: abort.signal,
        });
        if (!answer.ok) {
          throw new Error(`Ollama antwortet mit ${answer.status}.`);
        }
        return readOllamaAnswer(await answer.json());
      } finally {
        clearTimeout(clock);
      }
    },
  };
}
