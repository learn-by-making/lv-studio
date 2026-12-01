import type { Caller, Command, AiRule, CommandClass } from './types.js';

/**
 * The guard rails of decision 0013, as data.
 *
 * | An AI may | An AI may not |
 * |---|---|
 * | read the LV, quantities, calculation paths, Spuren, open points, findings | write a quantity |
 * | propose short and long texts, vocabulary, filters, columns, mappings | confirm a value, approve, export |
 * | create findings with evidence, answer open points, sort mails/comments | delete or merge without a preview |
 *
 * Enforced in two places that do not trust each other: the command's `ki`
 * rule, and — independently — its `klasse`: an `aendern` command is refused
 * for every AI path even if somebody marked it `erlaubt` by mistake. The
 * registry test fails on such a mismatch, so the second lock is never the
 * only one.
 */
export const GUARDRAILS = {
  darf: [
    'das LV, Mengen und Rechenwege lesen',
    'Workflows, Aufgaben, Offene Punkte und Befunde lesen',
    'die Ansicht bewegen: Workflow öffnen, filtern, suchen, zu einer OZ springen',
    'Kurz- und Langtexte, Vokabeln, Filter und Spalten vorschlagen',
    'eine Spaltenzuordnung für einen Import vorschlagen',
    'Befunde mit Belegen vorschlagen',
    'Antworten auf Offene Punkte vorschlagen',
    'Mails und Kommentare einordnen und zuordnen (als Vorschlag)',
  ],
  darfNicht: [
    'eine Menge schreiben',
    'einen Wert bestätigen oder freigeben',
    'exportieren',
    'Positionen löschen oder zusammenführen',
    'einen Vorschlag annehmen — auch nicht den eigenen',
    'den Workflow ausführen oder Regelwerte setzen',
  ],
} as const;

export function isAi(caller: Caller): boolean {
  return caller !== 'mensch';
}

/** What the class allows an AI at most. `aendern` is never for an AI. */
const CLASS_AT_MOST: Record<CommandClass, AiRule> = {
  lesen: 'erlaubt',
  vorschlagen: 'nur-vorschlag',
  aendern: 'verboten',
};

/**
 * Whether `aufrufer` may run `befehl`. `null` = yes; otherwise the German
 * reason, which the chat shows and the log records.
 */
export function guardrail(
  command: Pick<Command, 'titel' | 'klasse' | 'ki'>,
  caller: Caller,
): string | null {
  if (!isAi(caller)) return null;
  if (command.klasse === 'aendern' || CLASS_AT_MOST[command.klasse] === 'verboten') {
    return `„${command.titel}" ändert das Projekt und ist nur für Menschen. Eine KI darf lesen und vorschlagen; bestätigen, exportieren, löschen und Mengen schreiben bleibt beim Planer.`;
  }
  if (command.ki === 'verboten') {
    return `„${command.titel}" ist für KI gesperrt.`;
  }
  if (command.klasse === 'vorschlagen' && command.ki !== 'nur-vorschlag') {
    return `„${command.titel}" ist falsch eingestuft: ein Vorschlagsbefehl muss „nur-vorschlag" sein.`;
  }
  return null;
}

/** Problems in a command's own declaration — the registry test asserts there are none. */
export function classificationProblem(command: Command): string | null {
  if (command.klasse === 'aendern' && command.ki !== 'verboten') {
    return `${command.id}: ändert, muss für KI „verboten" sein.`;
  }
  if (command.klasse === 'vorschlagen' && command.ki !== 'nur-vorschlag') {
    return `${command.id}: schlägt vor, muss „nur-vorschlag" sein.`;
  }
  if (command.klasse === 'vorschlagen' && !command.zielArt) {
    return `${command.id}: schlägt vor, braucht eine Zielart.`;
  }
  if (command.klasse === 'lesen' && command.ki === 'nur-vorschlag') {
    return `${command.id}: liest, „nur-vorschlag" ergibt keinen Sinn.`;
  }
  if (!/^[a-z][a-z0-9_]*$/.test(command.id)) return `${command.id}: Id nur aus a–z, 0–9, _.`;
  return null;
}
