/**
 * ADAPTER — the one place the helper gets its command registry from.
 *
 * Since 0038 this is the real registry of `@lv-studio/befehle`: the same
 * commands, guard rails and proposal checks the app uses. The helper's
 * context is `stapelKontext()` over the project as read — every Spur readable,
 * every change refused, the view answering „keine Seite" — and every call goes
 * through befehle's `fuehreAus(…, { aufrufer: 'claude-mcp' })`.
 *
 * Duplicates are the helper's business (it appends to the proposal file and
 * skips an id already there), so the context accepts a proposal again here
 * instead of refusing it.
 */
import {
  type Command as BefehleBefehl,
  type CommandProposal as BefehleVorschlag,
  type CommandContext,
  commandsFor,
  execute,
  stackContext,
} from '@lv-studio/befehle';
import type { Caller, Command, CommandRegistry, JsonSchema } from './interface.js';

function asHelperCommand(b: BefehleBefehl): Command {
  return {
    id: b.id,
    titel: b.titel,
    beschreibung:
      b.klasse === 'vorschlagen'
        ? `${b.beschreibung} Ergebnis: ein offener Vorschlag in der Vorschlagsdatei; LV-Studio übernimmt ihn erst nach Bestätigung durch den Planer.`
        : b.beschreibung,
    eingaben: b.eingaben as JsonSchema,
    klasse: b.klasse,
    ki: b.ki,
    ...(b.zielArt ? { zielArt: b.zielArt } : {}),
    // The server calls the registry's `fuehreAus`, never this directly.
    ausfuehren: () => ({ ok: false, grund: 'Nur über die Registry ausführbar.', art: 'fehler' }),
  };
}

export const defaultRegistry: CommandRegistry = {
  erlaubteBefehle: (caller: Caller) => commandsFor(caller).map(asHelperCommand),
  fuehreAus: (commandId, args, ctx) => {
    const existing = ctx.vorschlaege as readonly BefehleVorschlag[];
    const base = stackContext(ctx.stapel, {
      vorschlaege: [...existing],
      jetzt: () => ctx.jetzt,
    });
    const context: CommandContext = {
      ...base,
      vorschlaege: {
        liste: () => [...existing],
        ablegen: (v) => ({ ok: true, text: v.id }),
      },
    };
    return execute(commandId, args, { aufrufer: ctx.aufrufer, modell: ctx.modell, ctx: context });
  },
};
