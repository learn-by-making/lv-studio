/**
 * Neutralisieren: a manufacturer text without the names, with the criteria.
 *
 * The rule of `lv-model/src/product.ts`, applied to running text: the name
 * stays out, what it stood for stays in, and naming it is a tick per name. A
 * ticked name gets the office's equivalence phrase appended — through
 * `productText()`, so „never twice" is the same rule in both places. The phrase
 * is a project setting and **empty by default**; this package never writes a
 * wording of its own. A ticked name with no phrase set is reported.
 */

import { productText } from '@lv-studio/lv-model';
import type { Message } from '@lv-studio/wandler';
import { type KeyFigure, readKeyFigures, criteriaOf } from './key-figures.js';
import type { ReferenceProduct } from './reference-products.js';
import {
  type Known,
  type NameKind,
  type NameFind,
  findNames,
  summariseNames,
  normalName,
} from './names.js';

export interface NeutralOptions {
  /** Names known from outside the text (see `bekanntAus()` for a Leitfabrikat list). */
  bekannt?: Known;
  /** The Leitfabrikat list, to offer its criteria for a name. Optional. */
  leitfabrikate?: readonly ReferenceProduct[];
  /** Names ticked „Leitfabrikat nennen". Everything else is removed. */
  nennen?: readonly string[];
  /** The office's equivalence phrase (project setting). Empty by default. */
  gleichwertig?: string;
}

export interface NameProposal {
  name: string;
  art: NameKind;
  /** Why it was read as a name. */
  grund: string;
  /** How often it occurs in the text. */
  anzahl: number;
  /** The tick: named in the text (with the phrase) or removed. */
  nennen: boolean;
  /** Criteria the Leitfabrikat list records for this name, offered — not inserted. */
  listenKriterien: string[];
}

export interface Neutralisation {
  original: string;
  /** The proposed text. A proposal: nothing has been written anywhere. */
  text: string;
  namen: NameProposal[];
  /** Kennwerte still in the proposed text. */
  kennwerte: KeyFigure[];
  meldungen: Message[];
}

export const MESSAGE_EQUIVALENT_MISSING = 'Gleichwertigkeitsformulierung fehlt';
export const MESSAGE_WITHOUT_CRITERIA = 'Name ohne Kriterien — neutral nicht beschreibbar';

/** Names and products of a Leitfabrikat list, for `bekannt`. */
export function knownFrom(list: readonly ReferenceProduct[]): Known {
  return {
    hersteller: list.map((l) => l.hersteller).filter((h) => h !== ''),
    produkte: list.map((l) => l.produkt).filter((p) => p !== ''),
  };
}

function listCriteriaFor(name: string, list: readonly ReferenceProduct[]): string[] {
  const key = normalName(name);
  const out: string[] = [];
  for (const l of list) {
    if (normalName(l.produkt) === key || normalName(l.hersteller) === key) {
      for (const k of l.kriterien) if (!out.includes(k)) out.push(k);
    }
  }
  return out;
}

/** Tidy a line after names were cut out of it. Returns `null` when nothing is left. */
function tidyRow(line: string): string | null {
  let z = line
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\s+([,;.:])/g, '$1')
    .replace(/([,;:])(?:\s*[,;])+/g, '$1')
    .replace(/^(\s*[-•*]?\s*)[,;–-]\s*/, '$1')
    .replace(/:\s*[,;]\s*/g, ': ')
    .replace(/[,;]\s*\./g, '.')
    .replace(/\s+[–-]\s*$/, '')
    .replace(/\s+$/, '');
  z = z.replace(/^(\s*)[–]\s+/, '$1');
  const content = z.replace(/\([^)]*\)/g, '').replace(/[\s\p{P}\p{S}]/gu, '');
  if (content === '') return null;
  // A line that was only „Hersteller: <Name>" leaves its heading behind.
  if (/^\s*[-•*]?\s*[\wÄÖÜäöüß ]+:\s*(\([^)]*\))?\s*$/.test(z) && z.trim().length < 40) return null;
  return z;
}

export function neutralise(text: string, options: NeutralOptions = {}): Neutralisation {
  const list = options.leitfabrikate ?? [];
  const known: Known = options.bekannt ?? knownFrom(list);
  const phrase = (options.gleichwertig ?? '').trim();
  const isNamed = new Set((options.nennen ?? []).map(normalName));
  const finds = findNames(text, known);
  const messages: Message[] = [];

  // Cut from the back so earlier offsets stay valid.
  let fresh = text;
  const supplemented = new Set<string>();
  const firstFoundAt = new Map<string, NameFind>();
  for (const f of finds) {
    const key = normalName(f.name);
    if (!firstFoundAt.has(key)) firstFoundAt.set(key, f);
  }
  for (const f of [...finds].reverse()) {
    const key = normalName(f.name);
    if (isNamed.has(key)) {
      if (firstFoundAt.get(key) !== f || phrase === '' || supplemented.has(key)) continue;
      // Never twice: the phrase already in the text counts.
      if (text.toLowerCase().includes(phrase.toLowerCase())) continue;
      const named = text.slice(f.von, f.bis);
      const withPart = productText({ key: f.name, tender: true, criteria: '' }, named, {
        addEquivalence: true,
        equivalenceText: phrase,
      });
      if (withPart) fresh = fresh.slice(0, f.von) + withPart.text + fresh.slice(f.bis);
      supplemented.add(key);
      continue;
    }
    fresh = fresh.slice(0, f.einleitungVon) + fresh.slice(f.bis);
  }

  // Cutting never removes a line break, so old and new lines stay aligned and
  // only a line that was cut is tidied.
  const old = text.split('\n');
  const rows: string[] = [];
  for (const [i, line] of fresh.split('\n').entries()) {
    if (line.trim() === '') {
      if (rows.length > 0 && rows[rows.length - 1] !== '') rows.push('');
      continue;
    }
    if (line === old[i]) {
      rows.push(line.replace(/\s+$/, ''));
      continue;
    }
    const raw = tidyRow(line);
    const clean = raw !== null && !/^\s/.test(old[i] ?? '') ? raw.trimStart() : raw;
    if (clean !== null) rows.push(clean);
  }
  while (rows.length > 0 && rows[rows.length - 1] === '') rows.pop();
  const proposal = rows.join('\n');

  const names: NameProposal[] = summariseNames(finds).map((n) => ({
    ...n,
    nennen: isNamed.has(normalName(n.name)),
    listenKriterien: listCriteriaFor(n.name, list),
  }));

  for (const n of names) {
    messages.push(
      n.nennen
        ? { art: 'info', text: `„${n.name}" bleibt genannt (angekreuzt).` }
        : { art: 'verworfen', text: `„${n.name}" entfernt (${n.grund}, ${n.anzahl}×).` },
    );
  }
  if (phrase === '' && names.some((n) => n.nennen)) {
    messages.push({
      art: 'unklar',
      text: `${MESSAGE_EQUIVALENT_MISSING}: ${names
        .filter((n) => n.nennen)
        .map((n) => `„${n.name}"`)
        .join(', ')} angekreuzt, aber im Projekt ist keine Formulierung hinterlegt.`,
    });
  }

  const keyFigures = readKeyFigures(proposal).map(({ von: _v, bis: _b, ...k }) => k);
  if (names.length > 0 && criteriaOf(keyFigures).length === 0) {
    const bid = names.flatMap((n) => n.listenKriterien);
    messages.push({
      art: 'unklar',
      text: `${MESSAGE_WITHOUT_CRITERIA}: ${names.map((n) => `„${n.name}"`).join(', ')}${
        bid.length > 0 ? ` — die Leitfabrikat-Liste nennt: ${bid.join('; ')}` : ''
      }.`,
    });
  }

  return { original: text, text: proposal, namen: names, kennwerte: keyFigures, meldungen: messages };
}
