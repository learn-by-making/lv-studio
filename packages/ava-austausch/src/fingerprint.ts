import { fingerprint, sha256Text } from '@lv-studio/archive';
import { kindOf, longTextOf, quantityMissing, type Position } from '@lv-studio/lv-model';
import type { AvaFingerprint, LvVersion } from './types.js';

/**
 * The fingerprint of an LV as an AVA received it.
 *
 * Built on `fingerprint()` of `packages/archive` (OZ, Menge, Einheit, Kurztext —
 * the same identity `changesSince` uses for any output), extended by the two
 * things an AVA also receives and a planner changes: the Positionsart and the
 * long text. The long text is kept as a hash: enough to say „changed“, without
 * copying every text of every dispatch into the project file.
 */

/** Line ends and surrounding blanks only — a changed word is a changed text (as `rueckimport`). */
export function normalText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((z) => z.trim())
    .join('\n')
    .trim();
}

/**
 * A 53-bit string hash (cyrb53) of the normalised text, as 14 hex digits.
 * Synchronous on purpose: the sync status is a selector. It is for comparing
 * two texts of the same LV, not a checksum of a file (that is SHA-256).
 */
export function textHash(text: string): string {
  const s = normalText(text);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const n = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return n.toString(16).padStart(14, '0');
}

/** The live positions, in the order `fingerprint()` takes them. */
function live(positions: readonly Position[]): Position[] {
  return positions.filter((p) => !p.flags.isRemoved);
}

export function avaFingerprint(positions: readonly Position[]): AvaFingerprint[] {
  const baseValue = fingerprint(positions);
  return live(positions).map((p, i) => ({
    ...(baseValue[i] as (typeof baseValue)[number]),
    art: kindOf(p),
    langtext: textHash(longTextOf(p)),
    mengeFehlt: quantityMissing(p),
  }));
}

/** The canonical text a Fassung's checksum is taken over: sorted by OZ, fixed key order. */
export function versionText(positionList: readonly AvaFingerprint[]): string {
  return JSON.stringify(
    [...positionList]
      .sort((a, b) => a.oz.localeCompare(b.oz, 'de-DE'))
      .map((f) => [f.oz, f.quantity, f.unit, f.shortText, f.art, f.langtext, f.mengeFehlt]),
  );
}

export async function lvVersion(
  positions: readonly Position[],
  source: LvVersion['quelle'] = 'lv',
): Promise<LvVersion> {
  const positionList = avaFingerprint(positions);
  return { pruefsumme: await sha256Text(versionText(positionList)), positionen: positionList, quelle: source };
}
