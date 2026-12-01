import type { FoundationsRule, MailRuleSet } from './rules.js';
import {
  dateInText,
  extensionOfName,
  wholeWord,
  stemOfName,
  tokens,
  wordStart,
} from './text.js';
import type { VersionComparison, FoundationStock } from './types.js';

/**
 * Attachments as Grundlagen: which kind, which plan number and index, which
 * Stand — read from the file name with the office's patterns — and how it
 * relates to what the register already has.
 */

export interface FileDetails {
  plannummer?: string;
  index?: string;
  /** Name from the pattern's `name` group, or the cleaned file name. */
  name: string;
  stand?: string;
  /** Which pattern matched (1-based), when one did. */
  muster?: number;
}

/** Plan number, index, name and Stand from a file name, by the rule set's patterns. */
export function readFileName(fileName: string, rules: MailRuleSet): FileDetails {
  const stemName = stemOfName(fileName).trim();
  const state = dateInText(stemName) ?? undefined;
  for (const [i, source] of rules.planMuster.entries()) {
    let re: RegExp;
    try {
      re = new RegExp(source, 'i');
    } catch {
      continue;
    }
    const m = re.exec(stemName);
    const pn = m?.groups?.plannummer;
    if (!m || !pn) continue;
    const out: FileDetails = {
      plannummer: pn.toUpperCase().replace(/_/g, '-'),
      name: (m.groups?.name ?? stemName).replace(/[_-]+/g, ' ').trim(),
      muster: i + 1,
    };
    if (m.groups?.index) out.index = m.groups.index.toLowerCase();
    if (state) out.stand = state;
    return out;
  }
  const name = stemName
    .replace(/(?<![\p{L}])(stand|index|idx)[-_ ]*[\w.-]*$/iu, '')
    .replace(/(20\d{2})[-_.]?\d{2}[-_.]?\d{2}/g, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const out: FileDetails = { name: name || stemName };
  if (state) out.stand = state;
  return out;
}

/** Which Grundlagen rule an attachment fits, or null. Rules are tried in order. */
export function detectKind(fileName: string, rules: MailRuleSet): FoundationsRule | null {
  const extension = extensionOfName(fileName);
  const stemName = stemOfName(fileName);
  const details = readFileName(fileName, rules);
  for (const r of rules.grundlagen) {
    if (r.endungen.length > 0 && !r.endungen.includes(extension)) continue;
    const wordText = r.namensWoerter.some((w) => wordStart(w).test(stemName.replace(/[_-]+/g, ' ')));
    // A plan needs a plan number or a plan word; a PDF alone is not a plan.
    if (r.art === 'plan') {
      if (details.plannummer || wordText) return r;
      continue;
    }
    if (r.namensWoerter.length === 0 || wordText) return r;
  }
  return null;
}

/** a < b < c; 1 < 2 < 10; mixed letters and digits are not compared. */
export function compareIndex(
  isNew: string | undefined,
  old: string | undefined,
): VersionComparison {
  if (!isNew || !old) return 'unbekannt';
  const a = isNew.toLowerCase();
  const b = old.toLowerCase();
  if (a === b) return 'gleicher-index';
  const countA = /^\d+$/.test(a);
  const countB = /^\d+$/.test(b);
  if (countA && countB) return Number(a) > Number(b) ? 'neuer-index' : 'aelterer-index';
  if (/^[a-z]+$/.test(a) && /^[a-z]+$/.test(b)) {
    if (a.length !== b.length) return a.length > b.length ? 'neuer-index' : 'aelterer-index';
    return a > b ? 'neuer-index' : 'aelterer-index';
  }
  return 'unbekannt';
}

export function compareState(
  isNew: string | undefined,
  old: string | undefined,
): VersionComparison {
  if (!isNew || !old) return 'unbekannt';
  const a = isNew.slice(0, 10);
  const b = old.slice(0, 10);
  if (a === b) return 'gleicher-stand';
  return a > b ? 'neuerer-stand' : 'aelterer-stand';
}

/** Tokens that appear in exactly one entry's name: they can tell entries apart. */
export function distinguishingTokens(stock: readonly FoundationStock[]): Map<string, string[]> {
  const counter = new Map<string, number>();
  const perEntry = stock.map((g) => [...new Set(tokens(g.name))]);
  for (const t of perEntry.flat()) counter.set(t, (counter.get(t) ?? 0) + 1);
  const out = new Map<string, string[]>();
  for (const [i, g] of stock.entries()) {
    out.set(
      g.id,
      (perEntry[i] ?? []).filter((t) => counter.get(t) === 1),
    );
  }
  return out;
}

export interface MailReference {
  /** Entries with the best score; one = assigned, several = ambiguous. */
  ids: string[];
  punkte: number;
  /** What matched, for the evidence („Plannummer KH-A-202", „Wort Raumbuch"). */
  warum: string[];
}

/**
 * Which register entries a sentence is about: a plan number counts most, then
 * a word naming the kind („Raumbuch" for a room list), then a token only one
 * entry's name has („2og" in „Grundriss 2. OG"). The best score wins; a tie is
 * returned as several ids and is reported, never resolved by guessing.
 */
export function foundationsReference(
  sentence: string,
  stock: readonly FoundationStock[],
  rules: MailRuleSet,
): MailReference | null {
  if (stock.length === 0) return null;
  const sentenceTokens = new Set(tokens(sentence));
  const distinguishing = distinguishingTokens(stock);
  let best: MailReference | null = null;
  for (const g of stock) {
    let items = 0;
    const why: string[] = [];
    if (g.plannummer && sentence.toLowerCase().includes(g.plannummer.toLowerCase())) {
      items += 100;
      why.push(`Plannummer ${g.plannummer}`);
    }
    const rule = rules.grundlagen.find((r) => r.art === g.art);
    const wordText = rule?.textWoerter.find(
      (w) => wholeWord(w).test(sentence) || wordStart(w).test(sentence),
    );
    if (wordText) {
      items += 10;
      why.push(`Wort „${wordText}"`);
    }
    for (const t of distinguishing.get(g.id) ?? []) {
      if (sentenceTokens.has(t)) {
        items += 5;
        why.push(`„${t}" aus „${g.name}"`);
      }
    }
    if (items === 0) continue;
    if (!best || items > best.punkte) best = { ids: [g.id], punkte: items, warum: why };
    else if (items === best.punkte) {
      best.ids.push(g.id);
      best.warum.push(...why.filter((w) => !best?.warum.includes(w)));
    }
  }
  return best;
}

/** Register entries a file could be a new Fassung of (same kind, narrowed by name). */
export function candidatesForFile(
  kindValue: string,
  details: FileDetails,
  stock: readonly FoundationStock[],
): FoundationStock[] {
  if (details.plannummer) {
    const same = stock.filter((g) => g.plannummer?.toUpperCase() === details.plannummer);
    if (same.length > 0) return same;
  }
  const sameKind = stock.filter((g) => g.art === kindValue && !(details.plannummer && g.plannummer));
  if (sameKind.length <= 1) return sameKind;
  const fileTokens = new Set(tokens(details.name));
  const distinguishing = distinguishingTokens(sameKind);
  const hits = sameKind.filter((g) =>
    (distinguishing.get(g.id) ?? []).some((t) => fileTokens.has(t)),
  );
  return hits.length > 0 ? hits : sameKind;
}

/**
 * `Planart` of `packages/plaene` (0031) → the kind this package compares by.
 * Kept as a string switch so there is no dependency; `null` and „Sonstiges"
 * stay `sonstiges` (nobody said, or said „other").
 */
export function kindFromPlanKind(planKind: string | null): string {
  switch (planKind) {
    case 'Grundriss':
    case 'Schnitt':
    case 'Ansicht':
    case 'Detail':
      return 'plan';
    case 'Raumbuch':
      return 'raumliste';
    case 'Modell':
      return 'modell';
    case 'Kostenberechnung':
      return 'kostenberechnung';
    case 'Bauzeitenplan':
      return 'bauzeitenplan';
    default:
      return 'sonstiges';
  }
}
