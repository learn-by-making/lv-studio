import { normalise, numbersIn } from './help.js';
import type { ModelAdapter, ModelAnswer, ToolCall, ToolDefinition } from './model.js';
import { COMMANDS } from './register.js';
import type { Command } from './types.js';

/**
 * A deterministic stand-in for a model: for tests, for the demo, and as the
 * **rule baseline** the evaluation harness measures every real model against
 * (a model goes into the app only when it beats the existing rules).
 *
 * It routes a request by the commands' `stichwoerter`, reads an OZ and a
 * quoted text out of the message, maps columns by a synonym table and shortens
 * a Kurztext by abbreviations and dropping words without numbers. No
 * randomness: the same input gives the same answer.
 */

/** Best-matching command for a request, by keyword length; null when nothing matches. */
export function guessCommand(query: string, commands: readonly Command[] = COMMANDS): Command | null {
  const t = ` ${normalise(query)} `;
  let best: { b: Command; punkte: number } | null = null;
  for (const b of commands) {
    let items = 0;
    for (const w of b.stichwoerter) {
      const n = normalise(w);
      if (n && t.includes(n)) items += n.length;
    }
    if (items > 0 && (!best || items > best.punkte)) best = { b, punkte: items };
  }
  return best?.b ?? null;
}

const OZ_PATTERN = /\b\d{1,2}\.\d{2,4}(?:\.\d{1,4})?\b/;

function quote(t: string): string | null {
  const m = t.match(/[„"“]([^"“”]+)["“”]/);
  return m?.[1]?.trim() ?? null;
}

/** Arguments the mock can read out of a request; the rest is left out (and the dispatcher says so). */
export function guessArguments(b: Command, query: string): Record<string, unknown> {
  const args: Record<string, unknown> = {};
  const schema = b.eingaben;
  if (!('properties' in schema)) return args;
  const props = schema.properties;
  const oz = query.match(OZ_PATTERN)?.[0];
  const q = quote(query);
  if (props.oz && oz) args.oz = props.oz.type === 'array' ? [oz] : oz;
  for (const key of ['text', 'antwort']) {
    if (props[key] && q) args[key] = q;
  }
  for (const [key, p] of Object.entries(props)) {
    if (args[key] !== undefined || p.type !== 'string' || !p.enum) continue;
    const n = normalise(query);
    const hits = p.enum.find((w) => n.includes(normalise(w)));
    if (hits) args[key] = hits;
  }
  if (props.begruendung) args.begruendung = 'Aus der Anfrage abgeleitet (Mock).';
  if (props.grund) args.grund = 'Aus der Anfrage (Mock).';
  return args;
}

/* ------------------------------------------------------------ column mapping */

/** Synonyms per field — the same kind of table the import's detection uses. */
export const SYNONYMS: Readonly<Record<string, string[]>> = {
  number: ['raum-nr', 'raum nr', 'raumnummer', 'room number', 'room no', 'nr'],
  name: ['raumbezeichnung', 'raumname', 'bezeichnung', 'bez', 'room name', 'name'],
  storey: ['geschoss', 'gesch', 'etage', 'ebene', 'storey', 'floor level'],
  floorArea: ['flaeche', 'nrf', 'ngf', 'net area', 'area', 'grundflaeche'],
  perimeter: ['umfang', 'umf', 'perimeter'],
  height: ['lichte hoehe', 'lrh', 'lh', 'hoehe', 'clear height', 'height'],
  finishFloor: ['belag boden', 'ob boden', 'floor covering', 'boden'],
  finishWall: ['belag wand', 'ob wand', 'wall covering', 'wand'],
  finishCeiling: ['belag decke', 'ob decke', 'ceiling covering', 'decke'],
  finishSkirting: ['sockel', 'fussleiste', 'skirting'],
  openings: ['oeffnungen', 't/f', 'openings'],
};

export function guessColumn(heading: string, fields: readonly string[]): string {
  const h = normalise(heading);
  let best: { feld: string; laenge: number } | null = null;
  for (const field of fields) {
    for (const syn of SYNONYMS[field] ?? []) {
      const n = normalise(syn);
      if (
        (h === n || h.startsWith(`${n} `) || h.startsWith(`${n}.`) || h === n.replace(/ /g, '')) &&
        (!best || n.length > best.laenge)
      ) {
        best = { feld: field, laenge: n.length };
      }
    }
  }
  return best?.feld ?? '';
}

/* ------------------------------------------------------------ shortening */

const ABBREVIATIONS: [RegExp, string][] = [
  [/einschließlich/g, 'einschl.'],
  [/inklusive/g, 'inkl.'],
  [/beziehungsweise/g, 'bzw.'],
  [/entsprechend/g, 'entspr.'],
  [/Stück/g, 'St.'],
  [/ca\. /g, 'ca. '],
  [/Oberfläche/g, 'Oberfl.'],
  [/Untergrundvorbereitung/g, 'Untergrundvorb.'],
];

/** Shorten a Kurztext to `max` characters without losing a number. Returns the best it can. */
export function shorten(text: string, max: number): string {
  let t = text;
  for (const [m, r] of ABBREVIATIONS) t = t.replace(m, r);
  // Parentheses without a number are commentary.
  t = t.replace(/\s*\([^()\d]*\)/g, '');
  t = t.replace(/\s+/g, ' ').trim();
  const words = t.split(' ');
  while (words.join(' ').length > max && words.length > 1) {
    // Drop the last word that carries no number.
    let i = words.length - 1;
    while (i > 0 && numbersIn(words[i] ?? '').length > 0) i--;
    if (i === 0) break;
    words.splice(i, 1);
  }
  return words.join(' ').replace(/[,;:]$/, '');
}

/* ------------------------------------------------------------ the adapter */

function line(t: string, label: string): string | null {
  const m = t.match(new RegExp(`^${label}:\\s*(.*)$`, 'm'));
  return m?.[1]?.trim() ?? null;
}

export interface MockOptions {
  modell?: string;
  ort?: ModelAdapter['ort'];
}

export function mockAdapter(o: MockOptions = {}): ModelAdapter {
  return {
    name: 'mock',
    ort: o.ort ?? 'ki-lokal',
    modell: o.modell ?? 'mock',
    async chat(messages, tools): Promise<ModelAnswer> {
      const last = messages[messages.length - 1];
      if (!last) return { text: 'Keine Nachricht.', toolCalls: [] };
      if (last.rolle === 'tool') {
        let text = last.inhalt;
        try {
          const r = JSON.parse(last.inhalt) as { ok: boolean; text?: string; grund?: string };
          text = r.ok ? (r.text ?? '') : `Das ging nicht: ${r.grund ?? ''}`;
        } catch {
          // keep raw
        }
        return { text, toolCalls: [] };
      }
      const query = last.inhalt;
      const offered = (name: string) => tools.some((t: ToolDefinition) => t.name === name);

      // Structured tasks of the evaluation harness.
      const columns = line(query, 'Spalten');
      const fields = line(query, 'Felder');
      if (columns && fields && offered('vorschlag_spaltenzuordnung')) {
        const keys = fields
          .split(',')
          .map((f) => f.split('=')[0]?.trim() ?? '')
          .filter(Boolean);
        const assignment: Record<string, string> = {};
        const awarded = new Set<string>();
        for (const columnIndex of columns.split(' | ')) {
          const field = guessColumn(columnIndex, keys);
          assignment[columnIndex] = field && !awarded.has(field) ? field : '';
          if (field) awarded.add(field);
        }
        const call: ToolCall = {
          name: 'vorschlag_spaltenzuordnung',
          argumente: { zuordnung: assignment, begruendung: 'Nach Synonymliste (Mock).' },
        };
        return { text: '', toolCalls: [call] };
      }
      const shortText = line(query, 'Kurztext');
      const atMost = line(query, 'Höchstens');
      const oz = line(query, 'OZ');
      if (shortText && atMost && oz && offered('vorschlag_kurztext_kuerzen')) {
        const max = Number.parseInt(atMost, 10);
        return {
          text: '',
          toolCalls: [
            {
              name: 'vorschlag_kurztext_kuerzen',
              argumente: {
                oz,
                text: shorten(shortText, max),
                begruendung: 'Abgekürzt, Wörter ohne Zahl gestrichen (Mock).',
              },
            },
          ],
        };
      }

      const b = guessCommand(query);
      if (!b) return { text: 'Dafür habe ich keinen Befehl.', toolCalls: [] };
      if (!offered(b.id)) {
        return { text: `Das darf ich nicht: „${b.titel}" macht der Planer selbst.`, toolCalls: [] };
      }
      return { text: '', toolCalls: [{ name: b.id, argumente: guessArguments(b, query) }] };
    },
  };
}
