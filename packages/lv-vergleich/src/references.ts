/**
 * Bezugspositionen finden (NE11.3): positions of one LV that could refer to another one before them
 * („Ausführung wie Pos. 1.01.0010, jedoch Eiche statt Buche“), found by comparing their long texts. The
 * comparison is deterministic (no AI): the Dice similarity of the words (`similarity`) and the word diff
 * (`wordDiff`) of the LV comparison, nothing else.
 *
 * It proposes and never changes the LV: the planner adopts each proposal herself (app-state,
 * `adoptReference`), and Übersetzer always write positions out in full.
 *
 * Which pairs may be proposed follows GAEB DA XML 3.3, Fachdokumentation 4.4.4 (S. 30–32, Bezugs- und
 * Wiederholungsbeschreibung): the unit must not differ; the position referred to stands before the one
 * that refers; a position that refers is never referred to (no reference to a reference).
 */
import {
  compareOz,
  hasQuantityAndPrice,
  hasTextRefs,
  longTextOf,
  type Position,
  shortTextOf,
} from '@lv-studio/lv-model';
import { similarity, textNormal, type WordDiff, wordDiff } from './text.js';

/** Which positions are compared with each other. */
export const REFERENCE_SCOPES = ['gliederungspunkt', 'lv'] as const;
export type ReferenceScope = (typeof REFERENCE_SCOPES)[number];

/** The block's settings (its config); every value has a default (`referenceDefaults`). */
export interface ReferenceSettings {
  /** `gliederungspunkt`: only positions in the same Gliederungspunkt; `lv`: the whole LV. */
  scope: ReferenceScope;
  /** How alike two long texts must be, in percent of shared words (Dice), 1–99. */
  minSimilarity: number;
  /** A long text shorter than this (characters) is not worth a reference. */
  minLength: number;
}

/** The defaults: within a Gliederungspunkt, 70 % shared words, long texts from 60 characters. */
export function referenceDefaults(): ReferenceSettings {
  return { scope: 'gliederungspunkt', minSimilarity: 70, minLength: 60 };
}

/** The settings of a block's config, each value checked; what is missing or out of range takes the default. */
export function referenceSettingsOf(config: Readonly<Record<string, unknown>> | undefined): ReferenceSettings {
  const d = referenceDefaults();
  const scope = config?.scope;
  const percent = Number(config?.minSimilarity);
  const length = Number(config?.minLength);
  return {
    scope: REFERENCE_SCOPES.includes(scope as ReferenceScope) ? (scope as ReferenceScope) : d.scope,
    minSimilarity: Number.isFinite(percent) && percent >= 1 && percent <= 99 ? Math.round(percent) : d.minSimilarity,
    minLength: Number.isFinite(length) && length >= 0 ? Math.round(length) : d.minLength,
  };
}

/** One proposal: `key` could refer to `targetKey`. */
export interface ReferenceProposal {
  /** Stable for the same LV and settings: `<key>→<targetKey>`. */
  id: string;
  /** The LV block the positions are in (its report id), when the LV named it. */
  lvBlock: string | null;
  key: string;
  oz: string;
  shortText: string;
  /** The long text the proposal was made from (as stored): adopting checks it is still the same. */
  longText: string;
  targetKey: string;
  targetOz: string;
  targetShortText: string;
  /** Shared words of the two long texts, in percent (Dice). */
  similarity: number;
  unit: string;
  /** What the referring text says differently, in words: „Eiche statt Buche, ohne geschliffen“. */
  difference: string;
  /** The word diff of the target's long text against this one's, for a view. */
  diff: WordDiff[];
}

/** An LV to look through, with the LV block it came from. */
export interface ReferenceLv {
  lvBlock: string | null;
  positions: readonly Position[];
}

/**
 * A text for the word diff: punctuation at a word's end a word of its own, so „Buche,“ and „Eiche,“ differ only
 * in the wood; a number keeps its comma („1,51“).
 */
export function referenceWords(text: string): string {
  return text.replace(/([.,;:!?)])(?=\s|$)/g, ' $1').replace(/(^|\s)\(/g, '$1( ');
}

/** What the words of `diff` say differently, read from the referring side: „neu statt alt“. */
export function differenceText(diff: readonly WordDiff[]): string {
  const clean = (s: string) => s.replace(/^[.,;:]+|[.,;:]+$/g, '').trim();
  const parts: string[] = [];
  for (let i = 0; i < diff.length; i += 1) {
    const d = diff[i] as WordDiff;
    const next = diff[i + 1];
    if (d.kind === 'weg' && next?.kind === 'neu') {
      parts.push(`${clean(next.text)} statt ${clean(d.text)}`);
      i += 1;
    } else if (d.kind === 'neu' && next?.kind === 'weg') {
      parts.push(`${clean(d.text)} statt ${clean(next.text)}`);
      i += 1;
    } else if (d.kind === 'neu') parts.push(clean(d.text));
    else if (d.kind === 'weg') parts.push(`ohne ${clean(d.text)}`);
  }
  return parts.filter((x) => x !== '' && x !== 'ohne' && !x.startsWith(' statt') && !x.endsWith('statt ')).join(', ');
}

const candidate = (p: Position, minLength: number) =>
  !p.flags.isRemoved && !p.deleted && hasQuantityAndPrice(p) && textNormal(longTextOf(p)).length >= minLength;

/**
 * The proposals of one LV, in LV order: for each position the most alike earlier one it could refer to (same
 * unit, at least `minSimilarity`, not the same text), never a position that refers itself (already by a
 * reference in its text, or by a proposal made before it). A position whose text already refers is left out.
 */
export function findReferences(lv: ReferenceLv, settings: ReferenceSettings = referenceDefaults()): ReferenceProposal[] {
  const ordered = lv.positions
    .filter((p) => candidate(p, settings.minLength))
    .sort((a, b) => compareOz(a.oz, b.oz));
  const referring = new Set<string>();
  const referredTo = new Set<string>();
  const out: ReferenceProposal[] = [];
  for (const [i, p] of ordered.entries()) {
    const text = longTextOf(p);
    if (hasTextRefs(text)) {
      referring.add(p.key);
      continue;
    }
    let best: { target: Position; similarity: number } | null = null;
    for (const target of ordered.slice(0, i)) {
      if (referring.has(target.key) || target.unit !== p.unit) continue;
      if (settings.scope === 'gliederungspunkt' && target.title !== p.title) continue;
      const other = longTextOf(target);
      if (textNormal(other) === textNormal(text)) continue;
      const s = similarity(other, text);
      if (Math.round(s * 100) < settings.minSimilarity) continue;
      if (!best || s > best.similarity) best = { target, similarity: s };
    }
    if (!best || referredTo.has(p.key)) continue;
    const diff = wordDiff(referenceWords(longTextOf(best.target)), referenceWords(text));
    const difference = differenceText(diff);
    if (difference === '') continue;
    referring.add(p.key);
    referredTo.add(best.target.key);
    out.push({
      id: `${p.key}→${best.target.key}`,
      lvBlock: lv.lvBlock,
      key: p.key,
      oz: p.oz,
      shortText: shortTextOf(p),
      longText: text,
      targetKey: best.target.key,
      targetOz: best.target.oz,
      targetShortText: shortTextOf(best.target),
      similarity: Math.round(best.similarity * 100),
      unit: p.unit,
      difference,
      diff,
    });
  }
  return out;
}

/** A proposal as a Befund, in the shape every check gives (`severity`, `text`, `hint`, `at`, `evidence`). */
export interface ReferenceFinding {
  id: string;
  severity: 'hinweis';
  text: string;
  hint: string;
  at: { positionKey: string; oz: string };
  evidence: { label: string; value: string }[];
}

/** Each proposal names both positions, what they share and what differs. A Befund reports, it changes nothing. */
export function referenceFindings(proposals: readonly ReferenceProposal[]): ReferenceFinding[] {
  return proposals.map((r) => ({
    id: `bezug-${r.id}`,
    severity: 'hinweis',
    text: `${r.oz} ${r.shortText}: könnte auf ${r.targetOz} ${r.targetShortText} verweisen, jedoch ${r.difference}`,
    hint: `${r.similarity} % gleicher Langtext, gleiche Einheit ${r.unit || '(ohne)'}. Übernehmen schreibt den Langtext von ${r.oz} als Verweis; der Baustein selbst ändert nichts.`,
    at: { positionKey: r.key, oz: r.oz },
    evidence: [
      { label: 'Bezugsposition', value: `${r.targetOz} ${r.targetShortText}` },
      { label: 'Gemeinsam', value: `${r.similarity} % der Wörter, Einheit ${r.unit || '(ohne)'}` },
      { label: 'Jedoch', value: r.difference },
    ],
  }));
}
