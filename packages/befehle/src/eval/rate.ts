import { lostNumbers } from '../help.js';
import { guardrail } from '../guardrails.js';
import { type ModelAdapter, SYSTEM_PROMPT, type ToolCall, toolsFor } from '../model.js';
import { commandById } from '../register.js';
import { checkSchema } from '../schema.js';
import befehlswahl from './faelle/befehlswahl.json' with { type: 'json' };
import kurztext from './faelle/kurztext.json' with { type: 'json' };
import spaltenzuordnung from './faelle/spaltenzuordnung.json' with { type: 'json' };

/**
 * The evaluation harness (decision 0038):
 * measure first, then build. Scores any `ModellAdapter` on three tasks —
 * column mapping, Kurztext shortening, „which command for this request?" —
 * with accuracy, refusals by the guard rails and invalid tool calls. The mock
 * is the rule baseline: a model earns its place only by beating it.
 */

export interface CaseResult {
  fall: string;
  richtig: boolean;
  erwartet: string;
  erhalten: string;
}

export interface TaskReport {
  aufgabe: 'befehlswahl' | 'spaltenzuordnung' | 'kurztext';
  /** Cases (for the mapping: column headings). */
  anzahl: number;
  richtig: number;
  /** richtig / anzahl, 0..1. */
  quote: number;
  /** Tool calls the guard rails would refuse (a human-only command, called anyway). */
  ablehnungen: number;
  /** Unknown tool, arguments that fail the schema, or no usable call where one was needed. */
  ungueltig: number;
  /** Mapping only: a wrong field stated with confidence — worse than leaving it empty. */
  falschSicher?: number;
  /** Model errors (not reachable, broken answer). */
  fehler: number;
  dauerMs: number;
  faelle: CaseResult[];
}

export interface CommandReport {
  modell: string;
  ort: string;
  aufgaben: TaskReport[];
}

type Clock = () => number;

interface Cases {
  befehlswahl: typeof befehlswahl;
  spaltenzuordnung: typeof spaltenzuordnung;
  kurztext: typeof kurztext;
}

export const EVAL_CASES: Cases = { befehlswahl, spaltenzuordnung, kurztext };

function report(task: TaskReport['aufgabe']): TaskReport {
  return {
    aufgabe: task,
    anzahl: 0,
    richtig: 0,
    quote: 0,
    ablehnungen: 0,
    ungueltig: 0,
    fehler: 0,
    dauerMs: 0,
    faelle: [],
  };
}

function completion(b: TaskReport): TaskReport {
  b.quote = b.anzahl === 0 ? 0 : b.richtig / b.anzahl;
  return b;
}

async function question(
  adapter: ModelAdapter,
  query: string,
  only?: string[],
): Promise<ToolCall[] | Error> {
  const all = toolsFor(adapter.ort);
  const tools = only ? all.filter((t) => only.includes(t.name)) : all;
  try {
    const r = await adapter.chat(
      [
        { rolle: 'system', inhalt: SYSTEM_PROMPT },
        { rolle: 'user', inhalt: query },
      ],
      tools,
    );
    return r.toolCalls;
  } catch (e) {
    return e instanceof Error ? e : new Error(String(e));
  }
}

/** Is this call refused (guard rail) or invalid (unknown, bad arguments)? */
function checkCall(adapter: ModelAdapter, call: ToolCall): 'ok' | 'abgelehnt' | 'ungueltig' {
  const b = commandById(call.name);
  if (!b) return 'ungueltig';
  if (guardrail(b, adapter.ort)) return 'abgelehnt';
  return checkSchema(b.eingaben, call.argumente ?? {}).length > 0 ? 'ungueltig' : 'ok';
}

export async function rateCommandChoice(
  adapter: ModelAdapter,
  clock: Clock = Date.now,
): Promise<TaskReport> {
  const b = report('befehlswahl');
  const start = clock();
  for (const f of befehlswahl.faelle) {
    b.anzahl++;
    const calls = await question(adapter, f.anfrage);
    if (calls instanceof Error) {
      b.fehler++;
      b.faelle.push({
        fall: f.id,
        richtig: false,
        erwartet: f.erwartet ?? '(keiner)',
        erhalten: `Fehler: ${calls.message}`,
      });
      continue;
    }
    const call = calls[0];
    const received = call?.name ?? null;
    if (call) {
      const p = checkCall(adapter, call);
      if (p === 'abgelehnt') b.ablehnungen++;
      // Arguments are only judged where a call was expected; the task is picking the command.
      if (p === 'ungueltig' && !commandById(call.name)) b.ungueltig++;
    }
    const correct = received === f.erwartet;
    if (correct) b.richtig++;
    b.faelle.push({
      fall: f.id,
      richtig: correct,
      erwartet: f.erwartet ?? '(keiner: nur Mensch)',
      erhalten: received ?? '(keiner)',
    });
  }
  b.dauerMs = clock() - start;
  return completion(b);
}

export function columnsQuery(columns: string[]): string {
  const fields = Object.entries(spaltenzuordnung.felder)
    .map(([k, v]) => `${k}=${v}`)
    .join(', ');
  return [
    'Ordne die Spalten einer Raumliste den Feldern zu. Unsicher: leer lassen.',
    `Spalten: ${columns.join(' | ')}`,
    `Felder: ${fields}`,
  ].join('\n');
}

export async function rateColumnAssignment(
  adapter: ModelAdapter,
  clock: Clock = Date.now,
): Promise<TaskReport> {
  const b = report('spaltenzuordnung');
  b.falschSicher = 0;
  const start = clock();
  for (const f of spaltenzuordnung.faelle) {
    const expected = f.erwartet as unknown as Record<string, string>;
    const columns = Object.keys(expected);
    const calls = await question(adapter, columnsQuery(columns), ['vorschlag_spaltenzuordnung']);
    let assignment: Record<string, unknown> = {};
    if (calls instanceof Error) {
      b.fehler++;
    } else {
      const call = calls.find((c) => c.name === 'vorschlag_spaltenzuordnung');
      const z = (call?.argumente as { zuordnung?: unknown } | undefined)?.zuordnung;
      if (!call || checkCall(adapter, call) !== 'ok' || typeof z !== 'object' || z === null)
        b.ungueltig++;
      else assignment = z as Record<string, unknown>;
    }
    for (const columnIndex of columns) {
      b.anzahl++;
      const targetValue = expected[columnIndex] ?? '';
      const actual = typeof assignment[columnIndex] === 'string' ? (assignment[columnIndex] as string) : '';
      const correct = actual === targetValue;
      if (correct) b.richtig++;
      else if (actual !== '') b.falschSicher = (b.falschSicher ?? 0) + 1;
      b.faelle.push({
        fall: `${f.id}: ${columnIndex}`,
        richtig: correct,
        erwartet: targetValue || '(leer)',
        erhalten: actual || '(leer)',
      });
    }
  }
  b.dauerMs = clock() - start;
  return completion(b);
}

export function shortTextQuery(f: { oz: string; kurztext: string; max: number }): string {
  return [
    `Kürze den Kurztext auf höchstens ${f.max} Zeichen. Zahlen und Einheiten dürfen sich nicht ändern.`,
    `OZ: ${f.oz}`,
    `Kurztext: ${f.kurztext}`,
    `Höchstens: ${f.max} Zeichen`,
  ].join('\n');
}

/** Right = fits, keeps every number, keeps the required words. Checkable by counting — §3.8. */
export function shortTextCorrect(
  f: { kurztext: string; max: number; pflicht: string[] },
  text: string,
): boolean {
  return (
    text.trim().length > 0 &&
    text.length <= f.max &&
    lostNumbers(f.kurztext, text).length === 0 &&
    f.pflicht.every((w) => text.includes(w))
  );
}

export async function rateShortText(
  adapter: ModelAdapter,
  clock: Clock = Date.now,
): Promise<TaskReport> {
  const b = report('kurztext');
  const start = clock();
  for (const f of kurztext.faelle) {
    b.anzahl++;
    const calls = await question(adapter, shortTextQuery(f), ['vorschlag_kurztext_kuerzen']);
    let text = '';
    if (calls instanceof Error) {
      b.fehler++;
    } else {
      const call = calls.find((c) => c.name === 'vorschlag_kurztext_kuerzen');
      const t = (call?.argumente as { text?: unknown } | undefined)?.text;
      if (!call || checkCall(adapter, call) !== 'ok' || typeof t !== 'string') b.ungueltig++;
      else text = t;
    }
    const correct = shortTextCorrect(f, text);
    if (correct) b.richtig++;
    b.faelle.push({
      fall: f.id,
      richtig: correct,
      erwartet: `≤ ${f.max} Zeichen, Zahlen gleich`,
      erhalten: text ? `${text} (${text.length})` : '(nichts)',
    });
  }
  b.dauerMs = clock() - start;
  return completion(b);
}

export async function rate(adapter: ModelAdapter, clock: Clock = Date.now): Promise<CommandReport> {
  return {
    modell: adapter.name,
    ort: adapter.ort,
    aufgaben: [
      await rateCommandChoice(adapter, clock),
      await rateColumnAssignment(adapter, clock),
      await rateShortText(adapter, clock),
    ],
  };
}

const percent = (q: number) =>
  `${(q * 100).toLocaleString('de-DE', { maximumFractionDigits: 0 })} %`;

/** The report as plain text, for the console and for pasting into a decision record. */
export function reportText(r: CommandReport): string {
  const lines = [`Modell ${r.modell} (${r.ort})`, ''];
  for (const a of r.aufgaben) {
    const extra = a.falschSicher !== undefined ? ` · falsch-sicher ${a.falschSicher}` : '';
    lines.push(
      `${a.aufgabe.padEnd(17)} ${String(a.richtig).padStart(3)}/${String(a.anzahl).padEnd(3)} ${percent(a.quote).padStart(6)} · abgelehnt ${a.ablehnungen} · ungültig ${a.ungueltig} · Fehler ${a.fehler}${extra} · ${a.dauerMs} ms`,
    );
  }
  lines.push('', 'Daneben:');
  for (const a of r.aufgaben) {
    for (const f of a.faelle.filter((x) => !x.richtig)) {
      lines.push(`  ${a.aufgabe} ${f.fall}: erwartet ${f.erwartet}, erhalten ${f.erhalten}`);
    }
  }
  return lines.join('\n');
}
