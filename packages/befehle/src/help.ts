import type { CommandResult, Feedback } from './types.js';

export function ok(text: string, data?: unknown): CommandResult {
  return data === undefined ? { ok: true, text } : { ok: true, text, daten: data };
}

export function error(reason: string): CommandResult {
  return { ok: false, grund: reason, art: 'fehler' };
}

export function rejected(reason: string): CommandResult {
  return { ok: false, grund: reason, art: 'abgelehnt' };
}

export function from(r: Feedback, data?: unknown): CommandResult {
  return r.ok ? ok(r.text, data) : error(r.grund);
}

export function text(args: Record<string, unknown>, key: string): string {
  const v = args[key];
  return typeof v === 'string' ? v.trim() : '';
}

/** The numbers a text states, as written („2,5", „120", „1.135"). */
export function numbersIn(t: string): string[] {
  return t.match(/\d+(?:[.,]\d+)*/g) ?? [];
}

/**
 * Numbers of `vorher` that `nachher` no longer states. A text proposal that
 * loses or changes a number is the error a language model makes sooner or
 * later — and the one an LV must not have.
 */
export function lostNumbers(previousValue: string, afterValue: string): string[] {
  const afterwards = numbersIn(afterValue);
  const rest = [...afterwards];
  const missing: string[] = [];
  for (const z of numbersIn(previousValue)) {
    const i = rest.indexOf(z);
    if (i >= 0) rest.splice(i, 1);
    else missing.push(z);
  }
  return missing;
}

/** Lower case, umlauts folded, punctuation to spaces — for keyword matching. */
export function normalise(t: string): string {
  return t
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9.,]+/g, ' ')
    .trim();
}

/** The optional `spur` argument: undefined means „the open Spur". */
export function trackArg(args: Record<string, unknown>): string | undefined {
  return text(args, 'spur') || undefined;
}
