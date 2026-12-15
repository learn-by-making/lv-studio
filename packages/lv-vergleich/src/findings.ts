/**
 * The Befunde of an LV comparison (NE8.4): one per pair that is not equal and one per Gliederungspunkt that
 * differs, each a sentence with its OZ and what differs, in the shape every check gives (`severity`, `text`,
 * `hint`, `at`, `evidence`). The comparison reports; it never changes either LV, so every Befund is a
 * „Hinweis“: whether a difference is wanted is the planner's question.
 */
import { type LvComparison, type Pair, pairKind } from './comparison.js';

export interface ComparisonFinding {
  id: string;
  severity: 'hinweis';
  /** `gleich` never comes; a Gliederungspunkt's difference is `gliederung`. */
  status: Pair['status'] | 'gliederung';
  text: string;
  hint: string;
  at: { positionKey: string; oz: string };
  /** What the sentence rests on: the two sides as they were read. */
  evidence: { label: string; value: string }[];
}

const quantity = (q: number | null) =>
  q === null ? 'keine Menge' : q.toLocaleString('de-DE', { maximumFractionDigits: 3 });

function pairFinding(c: LvComparison, pair: Pair, i: number): ComparisonFinding {
  const side = pair.left ?? pair.right;
  const oz = side?.oz ?? '';
  const evidence: ComparisonFinding['evidence'] = [];
  if (pair.left)
    evidence.push({
      label: c.left,
      value:
        `${pair.left.oz} ${pair.left.shortText} · ${quantity(pair.left.quantity)} ${pair.left.unit}`.trim(),
    });
  if (pair.right)
    evidence.push({
      label: c.right,
      value:
        `${pair.right.oz} ${pair.right.shortText} · ${quantity(pair.right.quantity)} ${pair.right.unit}`.trim(),
    });
  const hint =
    pair.status === 'nurLinks'
      ? `Steht nur in „${c.left}“.`
      : pair.status === 'nurRechts'
        ? `Steht nur in „${c.right}“.`
        : (pair.hint ?? `Zugeordnet über die OZ; anders: ${pairKind(pair)}.`);
  return {
    id: `paar-${i}`,
    severity: 'hinweis',
    status: pair.status,
    text: `${oz} ${side?.shortText ?? ''}: ${pairKind(pair)}`.trim(),
    hint,
    at: { positionKey: side?.key ?? '', oz },
    evidence,
  };
}

const TITLE_WORD = {
  nurLinks: 'nur links',
  nurRechts: 'nur rechts',
  umbenannt: 'umbenannt',
  umnummeriert: 'umnummeriert',
} as const;

/** Every difference of the comparison as a Befund, positions in the order of the pairs, then the Gliederung. */
export function comparisonFindings(c: LvComparison): ComparisonFinding[] {
  const pairs = c.pairs.flatMap((p, i) => (p.status === 'gleich' ? [] : [pairFinding(c, p, i)]));
  const titles = c.titles.map((t, i): ComparisonFinding => {
    const title = t.left ?? t.right;
    const oz = title?.key ?? '';
    const names = [
      t.left ? `${c.left}: ${t.left.key} ${t.left.name}` : null,
      t.right ? `${c.right}: ${t.right.key} ${t.right.name}` : null,
    ].filter((x): x is string => x !== null);
    return {
      id: `gliederung-${i}`,
      severity: 'hinweis',
      status: 'gliederung',
      text: `Gliederungspunkt ${oz} ${title?.name ?? ''}: ${TITLE_WORD[t.kind]}`.trim(),
      hint: names.join(' · '),
      at: { positionKey: `titel:${oz}`, oz },
      evidence: names.map((n) => ({ label: 'Gliederungspunkt', value: n })),
    };
  });
  return [...pairs, ...titles];
}
