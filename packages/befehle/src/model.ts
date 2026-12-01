import type { AiPath } from '@lv-studio/lv-model';
import { commandsFor } from './register.js';
import type { JsonSchema } from './schema.js';
import type { Caller } from './types.js';

/**
 * The model adapter: the one interface every model path is driven through
 * (decision 0038). A local model gets LV-Studio's commands as its tools; what it
 * answers is a text and/or tool calls, nothing else. The adapter does not run
 * tools — the chat loop sends them through the dispatcher and its guard rails.
 */

export interface ChatMessage {
  rolle: 'system' | 'user' | 'assistant' | 'tool';
  inhalt: string;
  /** On an assistant message: the tool calls it made. */
  toolCalls?: ToolCall[];
  /** On a tool message: which tool this is the result of. */
  toolName?: string;
}

export interface ToolDefinition {
  name: string;
  beschreibung: string;
  parameter: JsonSchema;
}

export interface ToolCall {
  name: string;
  /** As the model sent it; validated by the dispatcher, never trusted. */
  argumente: unknown;
}

export interface ModelAnswer {
  text: string;
  toolCalls: ToolCall[];
}

export interface ModelAdapter {
  /** `mock`, `ollama:llama3.2` … — for reports and the log. */
  name: string;
  /** Which path this is: decides what the guard rails allow and what the log says. */
  ort: AiPath;
  /** The model as the runtime names it. */
  modell: string;
  chat(messages: ChatMessage[], tools: ToolDefinition[]): Promise<ModelAnswer>;
}

/** The commands a caller may run, as tool definitions for a model. */
export function toolsFor(caller: Caller): ToolDefinition[] {
  return commandsFor(caller).map((b) => ({
    name: b.id,
    beschreibung:
      b.klasse === 'vorschlagen'
        ? `${b.beschreibung} Ergebnis: ein offener Vorschlag, den der Planer prüft.`
        : b.beschreibung,
    parameter: b.eingaben,
  }));
}

/** The system prompt every path gets — the guard rails in the model's own words. */
export const SYSTEM_PROMPT = [
  'Du arbeitest in LV-Studio, einer Anwendung für Leistungsverzeichnisse (LV).',
  'Du hast nur die Befehle, die dir als Werkzeuge gegeben sind. Du darfst lesen, die Ansicht bewegen und vorschlagen.',
  'Du darfst keine Menge schreiben, nichts bestätigen, nichts exportieren, nichts löschen. Bittet der Nutzer darum, sag, dass das der Planer selbst tut, und welcher Befehl im Menü es ist.',
  'Jeder Vorschlag wird vom Planer einzeln geprüft. Ändere in Texten keine Zahl und keine Einheit.',
  'Wenn du unsicher bist, lass ein Feld leer statt zu raten. Antworte auf Deutsch und knapp.',
].join(' ');
