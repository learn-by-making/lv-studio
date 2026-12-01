import { isAiPath, aiProvenanceText } from '@lv-studio/lv-model';
import { isAi, guardrail } from './guardrails.js';
import { commandById } from './register.js';
import { checkSchema } from './schema.js';
import type {
  ChangeContext,
  Invocation,
  Caller,
  Command,
  CommandResult,
  CommandContext,
  Feedback,
} from './types.js';
import { proposalProtocol } from './proposal.js';

export interface CallOptions {
  aufrufer: Caller;
  ctx: CommandContext;
  /** The model behind an AI path (`llama3.2:3b`). Empty when unknown. */
  modell?: string;
}

const HUMAN_ONLY = 'Nur für Menschen: eine KI ändert das Projekt nicht.';

/**
 * The context an AI path gets: everything that changes the project refuses,
 * and a proposal is always filed as `offen` under the caller's own path. The
 * guard rail is checked before a command runs; this is the second lock, for
 * the day a command calls `aendern` that should not.
 */
export function aiView(ctx: CommandContext, call: Invocation): CommandContext {
  const no = (): Feedback => ({ ok: false, grund: HUMAN_ONLY });
  const change: ChangeContext = {
    textSetzen: no,
    mengeSetzen: no,
    regelwertSetzen: no,
    regelBestaetigen: no,
    spaltenzuordnungSetzen: no,
    punktBeantworten: no,
    punktErledigt: no,
    konfliktEntscheiden: no,
    positionenLoeschen: no,
    pruefmarkeSetzen: no,
    pruefmarkeErledigen: no,
    entfalleneEntfernen: no,
    exportieren: async () => no(),
    workflowAusfuehren: async () => no(),
    vorschlagEntscheiden: no,
  };
  return {
    jetzt: () => ctx.jetzt(),
    lesen: ctx.lesen,
    ansicht: ctx.ansicht,
    protokollieren: (e) => ctx.protokollieren(e),
    vorschlaege: {
      liste: () => ctx.vorschlaege.liste(),
      ablegen: (v) =>
        ctx.vorschlaege.ablegen({
          ...v,
          status: 'offen',
          quelle: { pfad: call.aufrufer, modell: call.modell },
        }),
    },
    aendern: change,
  };
}

function who(call: Invocation): string {
  return isAiPath(call.aufrufer)
    ? aiProvenanceText({ path: call.aufrufer, model: call.modell })
    : 'Planer';
}

/**
 * Run a command — the one door for menu, keyboard, local model and MCP.
 *
 * Order: known command → guard rail → arguments → run (AI paths on the
 * restricted context) → log. A refusal comes back with its German reason; it
 * never throws. For AI paths, every proposal and every refusal goes into the
 * log as the AI's action („KI lokal (llama3.2) hat vorgeschlagen …"); reading
 * is not logged.
 */
export async function execute(
  command: Command | string,
  args: unknown,
  options: CallOptions,
): Promise<CommandResult> {
  const call: Invocation = { aufrufer: options.aufrufer, modell: options.modell ?? '' };
  const { ctx } = options;
  const b = typeof command === 'string' ? commandById(command) : command;
  if (!b) {
    return { ok: false, art: 'unbekannt', grund: `Unbekannter Befehl „${String(command)}".` };
  }

  const no = guardrail(b, call.aufrufer);
  if (no) {
    if (isAi(call.aufrufer))
      ctx.protokollieren({ wer: who(call), was: `abgewiesen: ${b.titel} — ${no}` });
    return { ok: false, art: 'leitplanke', grund: no };
  }

  const input = args === undefined || args === null ? {} : args;
  const problems = checkSchema(b.eingaben, input);
  if (problems.length > 0) {
    return { ok: false, art: 'eingabe', grund: problems.join(' ') };
  }

  const viewEntry = isAi(call.aufrufer) ? aiView(ctx, call) : ctx;
  let result: CommandResult;
  try {
    result = await b.ausfuehren(viewEntry, input as Record<string, unknown>, call);
  } catch (e) {
    result = {
      ok: false,
      art: 'fehler',
      grund: `${b.titel} ist fehlgeschlagen: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  if (isAi(call.aufrufer) && result.ok) {
    for (const v of result.vorschlaege ?? []) {
      ctx.protokollieren({ wer: who(call), was: proposalProtocol(v) });
    }
  }
  return result;
}
