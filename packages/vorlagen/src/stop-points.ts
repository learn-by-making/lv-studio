/**
 * Stoppstellen: marked gaps `[[…]]` in a text that the planner fills.
 *
 * Not tied to STLB-Bau content — any office text block can carry them
 * („Farbton [[Farbton nach Bemusterung]]"). The label inside the brackets says
 * what belongs there; an empty `[[]]` is a gap without a label. A gap is filled
 * only by a value somebody typed: an empty value leaves it open, and the check
 * reports every open gap with its position. A text with an open gap is not
 * finished — the check says so, it never fills one.
 */

import { longTextOf, type Position, shortTextOf } from '@lv-studio/lv-model';

export interface Gap {
  /** 1-based, in reading order. */
  nr: number;
  /** The words between the brackets, trimmed; `''` for `[[]]`. */
  label: string;
  /** Offset of `[[` in the text. */
  start: number;
  /** Offset after `]]`. */
  ende: number;
}

export interface GapReading {
  luecken: Gap[];
  /** `[[` without a closing `]]` — reported, not read as a gap. */
  unvollstaendig: number[];
}

const GAP = /\[\[([^[\]]*)\]\]/g;

export function findGaps(text: string): GapReading {
  const gaps: Gap[] = [];
  for (const m of text.matchAll(GAP)) {
    const start = m.index ?? 0;
    gaps.push({
      nr: gaps.length + 1,
      label: (m[1] as string).trim(),
      start,
      ende: start + m[0].length,
    });
  }
  // A `[[` that no gap starts at is unclosed (or nested).
  const incomplete: number[] = [];
  for (const m of text.matchAll(/\[\[/g)) {
    const at = m.index ?? 0;
    if (!gaps.some((l) => l.start === at)) incomplete.push(at);
  }
  return { luecken: gaps, unvollstaendig: incomplete };
}

export function hasOpenGaps(text: string): boolean {
  const l = findGaps(text);
  return l.luecken.length > 0 || l.unvollstaendig.length > 0;
}

/** Values by label (fills every gap with that label) or by number (`'#2'`), number wins. */
export type GapValues = Readonly<Record<string, string>>;

export interface FillResult {
  text: string;
  gefuellt: Gap[];
  offen: Gap[];
  /** Values that would have put a new `[[` / `]]` into the text — refused, the gap stays open. */
  abgelehnt: { luecke: Gap; grund: string }[];
  /** Values given for no gap in the text. */
  ungenutzt: string[];
}

/** Fill gaps. A value that is empty or only spaces fills nothing. */
export function fillGaps(text: string, values: GapValues): FillResult {
  const { luecken: gaps } = findGaps(text);
  const filled: Gap[] = [];
  const open: Gap[] = [];
  const rejected: FillResult['abgelehnt'] = [];
  const used = new Set<string>();
  let out = '';
  let pos = 0;
  for (const l of gaps) {
    out += text.slice(pos, l.start);
    pos = l.ende;
    const keyText = values[`#${l.nr}`] !== undefined ? `#${l.nr}` : l.label;
    const value = l.label === '' && keyText === l.label ? undefined : values[keyText];
    if (value !== undefined) used.add(keyText);
    if (value === undefined || value.trim() === '') {
      open.push(l);
      out += text.slice(l.start, l.ende);
      continue;
    }
    if (/\[\[|\]\]/.test(value)) {
      rejected.push({ luecke: l, grund: 'Der Wert enthält selbst [[ oder ]].' });
      open.push(l);
      out += text.slice(l.start, l.ende);
      continue;
    }
    filled.push(l);
    out += value.trim();
  }
  out += text.slice(pos);
  const unused = Object.keys(values).filter((k) => !used.has(k));
  return { text: out, gefuellt: filled, offen: open, abgelehnt: rejected, ungenutzt: unused };
}

export interface GapFinding {
  key: string;
  oz: string;
  feld: 'kurztext' | 'langtext';
  /** „Farbton", „Lücke 2 ohne Bezeichnung", „[[ ohne ]] bei Zeichen 14". */
  offen: string[];
}

/**
 * The check: every live position whose short or long text still has a gap.
 * Reports, never changes. An empty result means no open gap was found in the
 * positions given — not that the texts are otherwise complete.
 */
export function checkGaps(positions: readonly Position[]): GapFinding[] {
  const out: GapFinding[] = [];
  for (const p of positions) {
    if (p.flags.isRemoved) continue;
    for (const [field, text] of [
      ['kurztext', shortTextOf(p)],
      ['langtext', longTextOf(p)],
    ] as const) {
      const l = findGaps(text);
      const open = [
        ...l.luecken.map((x) => x.label || `Lücke ${x.nr} ohne Bezeichnung`),
        ...l.unvollstaendig.map((at) => `[[ ohne ]] bei Zeichen ${at + 1}`),
      ];
      if (open.length > 0) out.push({ key: p.key, oz: p.oz, feld: field, offen: open });
    }
  }
  return out;
}
