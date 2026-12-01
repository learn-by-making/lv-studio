/**
 * Formulas, references and Excel dates for the XLSX writer.
 *
 * Formulas are stored the way the file format wants them: English function
 * names, comma as argument separator, no leading `=`. Excel shows them in the
 * reader's language (`WENN`, `;`).
 */

const MS_PER_DAY = 86_400_000;
const EPOCH = Date.UTC(1899, 11, 30);

/** `2027-05-03` → Excel serial number (1900 date system). `null` for anything else. */
export function dateToExcelSerial(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(y, mo - 1, d);
  const sample = new Date(t);
  if (sample.getUTCFullYear() !== y || sample.getUTCMonth() !== mo - 1 || sample.getUTCDate() !== d) {
    return null;
  }
  const serial = Math.round((t - EPOCH) / MS_PER_DAY);
  // Before 1 March 1900 Excel counts its phantom 29 Feb 1900; not needed here.
  return serial >= 61 ? serial : null;
}

/** Excel serial number → `YYYY-MM-DD`. `null` for a non-integer or one before March 1900. */
export function excelSerialToDate(serial: number): string | null {
  if (!Number.isInteger(serial) || serial < 61) return null;
  return new Date(EPOCH + serial * MS_PER_DAY).toISOString().slice(0, 10);
}

/** `'To-do'!` — a sheet name always quoted, an apostrophe doubled. */
export function sheetRef(sheet: string): string {
  return `'${sheet.replace(/'/g, "''")}'!`;
}

/** `B7` → `{ spalte: 1, zeile: 7 }` (column 0-based, row 1-based). */
export function cellFrom(ref: string): { spalte: number; zeile: number } {
  const m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(ref);
  if (!m) throw new Error(`„${ref}" ist keine Zelladresse.`);
  let column = 0;
  for (const ch of m[1]!) column = column * 26 + (ch.charCodeAt(0) - 64);
  return { spalte: column - 1, zeile: Number(m[2]) };
}

const REF = /(\$?)([A-Z]{1,3})(\$?)(\d+)/y;

function columnNumber(letters: string): number {
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n;
}

/**
 * The formula in relative form (R1C1-like) as seen from `spalte`/`zeile`,
 * or `null` when it contains something whose meaning would shift in a way
 * this function does not model (a whole-column or whole-row range).
 *
 * Two cells whose formulas have the same relative form can share one
 * formula in the file without changing what either cell computes.
 */
export function relativeFormula(formula: string, column: number, row: number): string | null {
  let out = '';
  let i = 0;
  while (i < formula.length) {
    const ch = formula[i]!;
    if (ch === '"') {
      const end = formula.indexOf('"', i + 1);
      // Doubled quotes inside a string: keep scanning.
      let j = end;
      while (j >= 0 && formula[j + 1] === '"') j = formula.indexOf('"', j + 2);
      if (j < 0) return null;
      out += formula.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < formula.length) {
        if (formula[j] === "'" && formula[j + 1] === "'") j += 2;
        else if (formula[j] === "'") break;
        else j += 1;
      }
      if (j >= formula.length) return null;
      out += formula.slice(i, j + 1);
      i = j + 1;
      continue;
    }
    const before = i > 0 ? formula[i - 1]! : '';
    if (/[A-Z$]/.test(ch) && !/[A-Za-z0-9_.\\]/.test(before)) {
      REF.lastIndex = i;
      const m = REF.exec(formula);
      if (m) {
        const after = formula[i + m[0].length] ?? '';
        if (!/[A-Za-z0-9_.(]/.test(after)) {
          const c = m[1] ? `C${columnNumber(m[2]!)}` : `C[${columnNumber(m[2]!) - 1 - column}]`;
          const r = m[3] ? `R${m[4]}` : `R[${Number(m[4]) - row}]`;
          out += `¤${r}${c}¤`;
          i += m[0].length;
          continue;
        }
      }
      // A name or a function: copy the whole word.
      let j = i;
      while (j < formula.length && /[A-Za-z0-9_.$\\]/.test(formula[j]!)) j += 1;
      out += formula.slice(i, j);
      i = j;
      continue;
    }
    out += ch;
    i += 1;
  }
  // A colon left between anything but two cell references is a whole row or
  // column range: not modelled, so the formula is not shared.
  const withoutRanges = out.replace(/¤[^¤]*¤:¤[^¤]*¤/g, '');
  if (/:/.test(withoutRanges.replace(/"[^"]*"|'[^']*'/g, ''))) return null;
  return out;
}
