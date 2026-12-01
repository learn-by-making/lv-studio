import type { Position } from '@lv-studio/lv-model';

/**
 * OZ in comments.
 *
 * A Lese-LV prints the OZ as the office's PDF shows it — `01.0010` without the
 * lot in the demo — while the LV holds `1.01.0010`. A comment OZ is matched to
 * an LV position by the full OZ first (numerically per part), then by the last
 * two parts **only when exactly one position has them**. Ambiguous or unknown
 * is reported, never guessed.
 */

/** An OZ at the start of a comment: „1.01.0030: …", „OZ 01.0030 – …", „Pos. 01.0030 …". */
const OZ_AT_START =
  /^\s*(?:(?:OZ|Pos\.?|Position)\s*)?(\d{1,3}(?:\.\d{1,5}){1,3})(?=\s*[:\-–—)]|\s)/i;

/** A text item that is nothing but an OZ (`01.0010`, `1.01.0010`). */
const OZ_ONLY = /^\s*(\d{1,3}(?:\.\d{2,5}){1,3})\s*$/;

/** `12.10.2026` looks like an OZ and is a date: not read as one. */
const DATE = /^\d{1,2}\.\d{1,2}\.(19|20)\d{2}$/;

function noDate(oz: string | undefined): string | null {
  return oz === undefined || DATE.test(oz) ? null : oz;
}

export function ozFromComment(text: string): string | null {
  return noDate(OZ_AT_START.exec(text)?.[1]);
}

export function isOzText(text: string): string | null {
  return noDate(OZ_ONLY.exec(text)?.[1]);
}

function parts(oz: string): number[] | null {
  const t = oz.trim();
  return /^\d+(\.\d+)*$/.test(t) ? t.split('.').map(Number) : null;
}

export function sameOz(a: string, b: string): boolean {
  const ta = parts(a);
  const tb = parts(b);
  return ta !== null && tb !== null && ta.join('.') === tb.join('.');
}

export interface PositionHit {
  position: Position | null;
  /** `voll`, `titelPosition`, or `null` with `grund`. */
  wie: 'voll' | 'titelPosition' | null;
  grund: string;
}

/** The LV position a comment OZ means. */
export function positionTo(oz: string, positions: readonly Position[]): PositionHit {
  const t = parts(oz);
  if (!t) return { position: null, wie: null, grund: `OZ „${oz}“ nicht lesbar.` };
  const active = positions.filter((p) => !p.flags.isRemoved);
  const full = active.filter((p) => parts(p.oz)?.join('.') === t.join('.'));
  if (full.length === 1) return { position: full[0] as Position, wie: 'voll', grund: '' };
  if (full.length > 1) {
    return {
      position: null,
      wie: null,
      grund: `OZ ${oz} steht ${full.length}-mal im LV — nicht zugeordnet.`,
    };
  }
  if (t.length >= 2) {
    const short = t.slice(-2).join('.');
    const hits = active.filter((p) => (parts(p.oz) ?? []).slice(-2).join('.') === short);
    if (hits.length === 1) {
      return {
        position: hits[0] as Position,
        wie: 'titelPosition',
        grund: `${oz} als ${hits[0]!.oz} gelesen (ohne Los).`,
      };
    }
    if (hits.length > 1) {
      return {
        position: null,
        wie: null,
        grund: `${oz} passt zu ${hits.map((p) => p.oz).join(', ')} — nicht zugeordnet.`,
      };
    }
  }
  return { position: null, wie: null, grund: `OZ ${oz} nicht im LV.` };
}
