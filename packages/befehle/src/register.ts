import { CHANGE_COMMANDS } from './commands-change.js';
import { VIEW_COMMANDS } from './commands-view.js';
import { READ_COMMANDS } from './commands-read.js';
import { PROPOSAL_COMMANDS } from './commands-propose.js';
import { ok } from './help.js';
import { guardrail } from './guardrails.js';
import { type JsonSchema, s } from './schema.js';
import type { Caller, Command } from './types.js';

const HELP: Command = {
  id: 'befehle_lesen',
  titel: 'Befehle lesen',
  beschreibung: 'Listet die Befehle, die der Aufrufer ausführen darf, mit Beschreibung.',
  bereich: 'grundlagen',
  eingaben: s.objekt({}),
  klasse: 'lesen',
  ki: 'erlaubt',
  stichwoerter: ['was kannst du', 'hilfe', 'welche befehle', 'was darfst du'],
  ausfuehren: (_ctx, _args, call) => {
    const list = commandsFor(call.aufrufer).map((b) => ({
      id: b.id,
      titel: b.titel,
      beschreibung: b.beschreibung,
    }));
    return ok(`${list.length} Befehle.`, list);
  },
};

/** The command list of the chat, the local models and the MCP helper. (The palette Strg+K lists the frame's commands since NE17.) */
export const COMMANDS: readonly Command[] = [
  ...READ_COMMANDS,
  HELP,
  ...VIEW_COMMANDS,
  ...PROPOSAL_COMMANDS,
  ...CHANGE_COMMANDS,
];

export function commandById(id: string): Command | undefined {
  return COMMANDS.find((b) => b.id === id);
}

/** The commands a caller may run — for a model's tool list or Claude's MCP tool list. */
export function commandsFor(caller: Caller): Command[] {
  return COMMANDS.filter((b) => guardrail(b, caller) === null);
}

export interface McpTool {
  name: string;
  description: string;
  inputSchema: JsonSchema;
}

/** One command as an MCP tool. The helper process lists `mcpTools('claude-mcp')`. */
export function asMcpTool(b: Command): McpTool {
  const extra =
    b.klasse === 'vorschlagen'
      ? ' Ergebnis ist ein offener Vorschlag; LV-Studio übernimmt ihn erst nach Bestätigung durch den Planer.'
      : '';
  return { name: b.id, description: `${b.beschreibung}${extra}`, inputSchema: b.eingaben };
}

export function mcpTools(caller: Caller = 'claude-mcp'): McpTool[] {
  return commandsFor(caller).map(asMcpTool);
}
