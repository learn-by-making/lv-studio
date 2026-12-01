/**
 * The gate before every GAEB file the app writes from the UI: a position
 * without quantity would go out without `<Qty>` — schema-valid, but against FD33 S. 78.
 *
 * - The Export-Station, the Ausgabe-Bausteine („Schreiben“, `stationsFile`) and the AVA dispatch
 *   (`avaVersenden`): the file is **blocked with a warning** naming those positions, unless the
 *   person overrides it for this one action.
 * - The result files at a node (⤓, „alles herunterladen“, the preview): the file is always written;
 *   the UI **warns before the download** (`missingQuantity` on the file), and the ZIP carries a
 *   `…_Hinweis.txt` beside it (`missingQuantityNote`).
 *
 * Either way the file goes out without `<Qty>`, never 0. The writers in `packages/gaeb` stay as they are.
 */
import { type Position, quantityMissing, shortTextOf } from '@lv-studio/lv-model';

/** A position that would go into GAEB without `<Qty>`. */
export interface MissingQuantity {
  oz: string;
  shortText: string;
}

/** The positions without quantity the GAEB writer would write without `<Qty>`, in LV order. */
export function missingQuantities(positions: readonly Position[]): MissingQuantity[] {
  return positions
    .filter((p) => !p.flags.isRemoved && quantityMissing(p))
    .map((p) => ({ oz: p.oz, shortText: shortTextOf(p) }));
}

/** Is this an export format the gate applies to (GAEB X81, X82, X83)? */
export function isGaebFormat(format: string): boolean {
  return /^x8[123]$/i.test(format);
}

/** At most this many positions are named in a reason; the rest is counted. */
const NAMED = 8;

/** „5 Positionen ohne Menge: 1.01.0010 Linoleum …, … und 2 weitere“. */
export function missingQuantityList(items: readonly MissingQuantity[]): string {
  const n = items.length;
  const named = items.slice(0, NAMED).map((m) => `${m.oz} ${m.shortText}`.trim());
  const more = n > NAMED ? ` und ${n - NAMED} weitere` : '';
  return `${n} ${n === 1 ? 'Position' : 'Positionen'} ohne Menge: ${named.join(' · ')}${more}`;
}

/** Why a GAEB file was not written; `how` says how to write it anyway. */
export function missingQuantityReason(items: readonly MissingQuantity[], how: string): string {
  return `GAEB nicht geschrieben – ${missingQuantityList(items)}. Mengen eintragen oder ${how}; dann ohne <Qty>.`;
}

/**
 * The text of `…_Hinweis.txt` beside a GAEB result file in a ZIP: every position without
 * quantity, one per line — the file itself is there, written without `<Qty>`.
 */
export function missingQuantityNote(fileName: string, items: readonly MissingQuantity[]): string {
  const n = items.length;
  return [
    `${fileName}: ${n} ${n === 1 ? 'Position' : 'Positionen'} ohne Menge.`,
    'Die GAEB-Datei ist ohne <Qty> geschrieben; die Mengen werden in der AVA eingetragen.',
    '',
    ...items.map((m) => `${m.oz}\t${m.shortText}`),
    '',
  ].join('\n');
}

/** The gate: null when the file may be written, else the positions that block it. */
export function gaebQuantityGate(
  positions: readonly Position[],
  format: string,
  allowMissingQuantity: boolean | undefined,
): MissingQuantity[] | null {
  if (!isGaebFormat(format) || allowMissingQuantity === true) return null;
  const missing = missingQuantities(positions);
  return missing.length > 0 ? missing : null;
}
