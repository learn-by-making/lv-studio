/**
 * The same change in many long texts at once: „oder gleichwertig" behind every
 * DIN reference of the pinned positions, a word replaced in all of them. Pure: it says per text
 * what would change; writing goes through the table's write path with a reason, like a single edit.
 *
 * Inserting never doubles: where the insertion already stands right there, the place is counted as
 * „schon da" and left alone — the same rule as the equivalence phrase of a product name (0040).
 */

export type TextChangeKind = 'dahinter' | 'davor' | 'ersetzen';

export interface TextChange {
  /** What to look for: literal text, or `din` for every DIN/EN/ISO reference („DIN EN ISO 13788", „DIN 18534-3"). */
  search: string;
  pattern?: 'text' | 'din';
  insert: string;
  where: TextChangeKind;
}

export interface TextChangeResult {
  created: string;
  /** Places found. */
  hit: number;
  /** Places where the insertion already stood. */
  alreadyThere: number;
}

const DIN = /\b(?:DIN|EN|ISO)(?:[  ]+(?:EN|ISO|IEC|VDE))*[  ]+\d+(?:[-–]\d+)*(?::\d{4}(?:-\d{2})?)?/g;

const mask = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function textChange(text: string, a: TextChange): TextChangeResult {
  const without = { created: text, hit: 0, alreadyThere: 0 };
  if (a.pattern !== 'din' && a.search === '') return without;
  if (a.where !== 'ersetzen' && a.insert.trim() === '') return without;
  const re = a.pattern === 'din' ? new RegExp(DIN.source, 'g') : new RegExp(mask(a.search), 'g');
  let hit = 0;
  let alreadyThere = 0;
  const created = text.replace(re, (find: string, ...rest: unknown[]) => {
    const pos = rest[rest.length - 2] as number;
    hit++;
    if (a.where === 'ersetzen') return a.insert;
    const extra = a.insert.trim();
    if (a.where === 'dahinter') {
      const afterwards = text.slice(pos + find.length).replace(/^[\s,]+/, '');
      if (afterwards.startsWith(extra)) {
        alreadyThere++;
        return find;
      }
      return `${find} ${extra}`;
    }
    const before = text.slice(0, pos).replace(/[\s,]+$/, '');
    if (before.endsWith(extra)) {
      alreadyThere++;
      return find;
    }
    return `${extra} ${find}`;
  });
  return { created, hit, alreadyThere };
}
