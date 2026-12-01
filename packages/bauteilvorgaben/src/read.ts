import type { Requirement, RequirementOrigin } from './catalogue.js';

/**
 * Reading requirements out of a document.
 *
 * The second half of the module, and the smaller one. It exists because the
 * requirements are already written down somewhere — in the Ausschreibungs­zuarbeit,
 * on a data sheet, in a note on a drawing — and retyping them is both work and
 * a chance to mistype.
 *
 * It reads **one shape**, and that shape is almost all of them:
 *
 * ```
 * Feuerwiderstand EI 30
 * Schallschutz R'w ≥ 42 dB
 * U-Wert ≤ 0,9 W/(m²K)
 * Oberfläche: SB2
 * ```
 *
 * A name, optionally a comparator, a value, optionally a unit. That is a
 * regular enough shape to parse and an irregular enough world that the result
 * is a **proposal**: every hit carries the sentence it came from, so the
 * planner judges the reading rather than the number alone.
 *
 * What it does **not** do is guess at prose. A requirement buried in a
 * paragraph („die Trennwände sind in Brandschutzqualität auszuführen") is not
 * found, and that is the honest outcome: a module that produced
 * „Brandschutz: ja" from that sentence would have invented a requirement.
 * Finding those is where a language model would earn its place, and it would
 * propose into exactly these structures.
 */

const COMPARATORS: { token: string; kind: Requirement['comparator'] }[] = [
  { token: '≥', kind: 'mindestens' },
  { token: '>=', kind: 'mindestens' },
  { token: 'mindestens', kind: 'mindestens' },
  { token: 'min.', kind: 'mindestens' },
  { token: '≤', kind: 'hoechstens' },
  { token: '<=', kind: 'hoechstens' },
  { token: 'höchstens', kind: 'hoechstens' },
  { token: 'max.', kind: 'hoechstens' },
  { token: '=', kind: 'ist' },
];

/** `12,5` or `0.9` — German first, because that is what the documents use. */
const NUMBER = /^-?\d+(?:[.,]\d+)?$/;

export interface ReadRequirement {
  label: string;
  comparator: Requirement['comparator'];
  value: number | null;
  unit: string;
  text: string;
  origin: RequirementOrigin;
}

function parseNumber(token: string): number | null {
  if (!NUMBER.test(token)) return null;
  const value = Number.parseFloat(token.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

/**
 * One line into a requirement, or `null`.
 *
 * `null` is the common answer and the right one: most lines of a document are
 * prose. A parser that found something in every line would be inventing.
 */
export function readLine(
  line: string,
  origin: Omit<RequirementOrigin, 'read'>,
): ReadRequirement | null {
  const raw = line.trim();
  if (raw === '' || raw.length > 160) return null;

  // „Label: Rest" is the clearest shape. Without a colon, the comparator or the
  // first number marks the boundary.
  let label = '';
  let rest = '';
  const colon = raw.indexOf(':');
  if (colon > 0) {
    label = raw.slice(0, colon).trim();
    rest = raw.slice(colon + 1).trim();
  } else {
    const found = COMPARATORS.find((entry) => raw.includes(entry.token));
    if (found) {
      const at = raw.indexOf(found.token);
      label = raw.slice(0, at).trim();
      rest = raw.slice(at).trim();
    } else {
      // Neither a colon nor a comparator: the weakest shape there is, and the
      // one that produced „Bürohaus Lindenhof, Los: 3" out of a cover line.
      // So it is accepted only where the remainder is unmistakably a value —
      // a number **with a unit**, or a single code like `XC1`.
      //
      // „Feuerwiderstand EI 30" without a colon is missed by this, and that is
      // the right trade: a missed requirement shows up in `skipped`, an
      // invented one has to be found by hand in the catalogue.
      const words = raw.split(/\s+/);
      const at = words.findIndex((word, index) => index > 0 && /\d/.test(word));
      if (at <= 0) return null;
      const tail = words.slice(at);
      const isNumberWithUnit = parseNumber(tail[0] ?? '') != null && tail.length > 1;
      const isCode =
        tail.length === 1 && /^(?=.*[A-Za-zÄÖÜäöü])(?=.*\d)[\w./-]+$/.test(tail[0] ?? '');
      if (!isNumberWithUnit && !isCode) return null;
      label = words.slice(0, at).join(' ');
      rest = tail.join(' ');
    }
  }

  if (label === '' || rest === '') return null;
  // A label that is a whole sentence is prose, not a requirement.
  if (label.split(/\s+/).length > 5) return null;

  let comparator: Requirement['comparator'] = 'ist';
  for (const entry of COMPARATORS) {
    if (rest.startsWith(entry.token)) {
      comparator = entry.kind;
      rest = rest.slice(entry.token.length).trim();
      break;
    }
  }

  const words = rest.split(/\s+/).filter((word) => word !== '');
  const first = words[0] ?? '';
  const number = parseNumber(first);

  const read = raw;
  if (number != null) {
    return {
      label,
      comparator,
      value: number,
      unit: words
        .slice(1)
        .join(' ')
        .replace(/[.;,]$/, ''),
      text: '',
      origin: { ...origin, read },
    };
  }

  // A value that is a word: EI30, SB2, RAL 7016. Kept as text, because
  // „EI 30" is not the number 30.
  const word = rest.replace(/[.;,]$/, '').trim();
  if (word === '' || word.split(/\s+/).length > 4) return null;
  return { label, comparator, value: null, unit: '', text: word, origin: { ...origin, read } };
}

export interface ReadResult {
  found: ReadRequirement[];
  /** Lines the reader looked at and made nothing of. */
  skipped: number;
  /** The lines behind `skipped`, as read (trimmed), so the planner can see what was not understood. */
  skippedLines: string[];
}

/**
 * Read a whole document.
 *
 * `skipped` is part of the answer: „11 Vorgaben aus 240 Zeilen" tells the
 * planner how much of the document this did *not* understand, which is what
 * decides whether they still read it themselves.
 */
export function readDocument(text: string, document: string): ReadResult {
  const found: ReadRequirement[] = [];
  let skipped = 0;
  const skippedLines: string[] = [];
  let section = '';

  text.split('\n').forEach((line, index) => {
    const raw = line.trim();
    if (raw === '') return;
    // A numbered heading becomes the place reference, so a hit can be found
    // again in the original.
    const heading = /^(\d+(?:\.\d+)*)\s+(.{3,60})$/.exec(raw);
    if (heading && !/[:=≥≤]/.test(raw)) {
      section = `${heading[1]} ${heading[2]}`;
      return;
    }
    const hit = readLine(raw, { document, at: section === '' ? `Zeile ${index + 1}` : section });
    if (hit) found.push(hit);
    else {
      skipped += 1;
      skippedLines.push(raw);
    }
  });

  return { found, skipped, skippedLines };
}

/** A read requirement as a catalogue entry — unconfirmed, with its origin. */
export function toRequirement(read: ReadRequirement, key: string): Requirement {
  return {
    key,
    label: read.label,
    comparator: read.comparator,
    value: {
      label: read.label,
      value: read.value,
      unit: read.unit,
      // Read out of a document, which is neither a standard nor the office's
      // own decision. It stays `vorbelegt` until somebody stands behind it.
      source: 'vorbelegt',
      confirmed: false,
    },
    text: read.text,
    origin: read.origin,
  };
}
