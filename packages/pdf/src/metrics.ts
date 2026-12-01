/**
 * Helvetica metrics and the Windows encoding, so text can be measured without
 * a font file.
 *
 * The PDF specification guarantees fourteen fonts in every reader, Helvetica
 * among them. Using one means **no font is embedded**: the file stays small,
 * and nothing in this app has to ship or fetch a typeface. The cost is that
 * the page is drawn in the reader's Helvetica rather than ours — for a bill of
 * quantities that nobody minds, and a 300 KB font in the single-file build
 * would be a real cost.
 *
 * Measuring is not optional: a line break has to be decided before the text is
 * written, and a wrong width means text running off the page.
 */

/** Character widths in 1/1000 em for bytes 32…255 of the Windows encoding. */
const REGULAR =
  '278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584 761 556 0 222 556 333 1000 556 556 333 1000 667 333 1000 0 611 0 0 222 222 333 333 350 556 1000 333 1000 500 333 944 0 500 667 278 333 556 556 556 556 260 556 333 737 370 556 584 333 737 333 400 584 333 333 333 556 537 278 333 333 365 556 834 834 834 611 667 667 667 667 667 667 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 500 556 556 556 556 278 278 278 278 556 556 556 556 556 556 556 584 611 556 556 556 556 500 556 500';

const BOLD =
  '278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584 761 556 0 278 556 500 1000 556 556 333 1000 667 333 1000 0 611 0 0 278 278 500 500 350 556 1000 333 1000 556 333 944 0 500 667 278 333 556 556 556 556 280 556 333 737 370 556 584 333 737 333 400 584 333 333 333 611 556 278 333 333 365 556 834 834 834 611 722 722 722 722 722 722 1000 722 667 667 667 667 278 278 278 278 722 722 778 778 778 778 778 584 778 722 722 722 722 667 667 611 556 556 556 556 556 556 889 556 556 556 556 556 278 278 278 278 611 611 611 611 611 611 611 584 611 611 611 611 611 556 611 556';

const WIDTHS = {
  regular: REGULAR.split(' ').map(Number),
  bold: BOLD.split(' ').map(Number),
} as const;

/** The characters the Windows encoding puts at 128…159, in order. */
const HIGH = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';

const TO_WIN: Record<string, number> = (() => {
  const map: Record<string, number> = {};
  for (let byte = 160; byte < 256; byte += 1) map[String.fromCharCode(byte)] = byte;
  for (let index = 0; index < HIGH.length; index += 1) {
    const char = HIGH[index] as string;
    if (char !== '�') map[char] = 128 + index;
  }
  return map;
})();

/**
 * Text as single-byte characters of the Windows encoding.
 *
 * Anything the encoding has no place for becomes `?`. Not silently dropped —
 * a missing character that leaves no trace is how a quantity loses a unit.
 */
export function toWinAnsi(text: string): string {
  return (
    String(text ?? '')
      // Dashes and non-breaking spaces that German text is full of and the
      // encoding spells differently.
      .replace(/[−‐‑]/g, '-')
      .replace(/ /g, ' ')
      .split('')
      .map((char) => {
        const code = char.charCodeAt(0);
        if (code >= 32 && code < 127) return char;
        const mapped = TO_WIN[char];
        return mapped === undefined ? '?' : String.fromCharCode(mapped);
      })
      .join('')
  );
}

/** Width of already-encoded text at a given size, in points. */
export function widthOf(encoded: string, bold: boolean, size: number): number {
  const table = bold ? WIDTHS.bold : WIDTHS.regular;
  let total = 0;
  for (let index = 0; index < encoded.length; index += 1) {
    const slot = encoded.charCodeAt(index) - 32;
    total += slot >= 0 && slot < table.length ? (table[slot] as number) : 0;
  }
  return (total * size) / 1000;
}

/** Width of unencoded text — encodes first, so the number is the real one. */
export function textWidth(text: string, bold: boolean, size: number): number {
  return widthOf(toWinAnsi(text), bold, size);
}

/**
 * Break text to a width, in encoded form.
 *
 * A word longer than the line is broken hard rather than allowed to run off
 * the page: a door number that disappears into the margin is worse than an
 * ugly break.
 */
export function wrap(text: string, width: number, bold: boolean, size: number): string[] {
  const lines: string[] = [];
  let line = '';

  for (const raw of toWinAnsi(text).split(' ')) {
    let word = raw;
    while (widthOf(word, bold, size) > width && word.length > 1) {
      let cut = word.length;
      while (cut > 1 && widthOf(word.slice(0, cut), bold, size) > width) cut -= 1;
      if (line !== '') {
        lines.push(line);
        line = '';
      }
      lines.push(word.slice(0, cut));
      word = word.slice(cut);
    }
    const candidate = line === '' ? word : `${line} ${word}`;
    if (line !== '' && widthOf(candidate, bold, size) > width) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }

  lines.push(line);
  return lines;
}
