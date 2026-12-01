import type { ComparisonBase, ComparisonInput } from './comparison.js';
import { effectiveReference } from './protocol.js';
import type { ExchangeProcess, AvaProtocolData, LeadingSystem } from './types.js';

/**
 * Where the base of a three-way comparison comes from, and who leads
 * (decision 0048). Both read the exchange log only.
 */

function sameTrade(a: ExchangeProcess, b: ExchangeProcess): boolean {
  return a.gewerk === null || b.gewerk === null || a.gewerk === b.gewerk;
}

/**
 * The base of a returned LV:
 *
 * 1. the Bezug (0046 §3, or the planner's assignment) names the dispatch it answers;
 * 2. a returned LV of the same Gewerk that answers the same dispatch, came in
 *    between, carries its content and was **worked through** (it has an
 *    Anwendungsvermerk with decisions) is the newer common state — the AVA
 *    had that, and the planner decided on it;
 * 3. otherwise the dispatch's full content (from 0048 on), else its
 *    fingerprint (older dispatches: partial three-way), else none (two-way).
 */
export function comparisonBase(p: AvaProtocolData, importId: string): ComparisonBase | null {
  const on = p.vorgaenge.find((v) => v.id === importId);
  if (on?.richtung !== 'ein') return null;
  const reference = effectiveReference(p, importId);
  if (!reference?.exportId) return null;
  const outOf = p.vorgaenge.find((v) => v.id === reference.exportId);
  if (outOf?.richtung !== 'aus') return null;
  const reviewed = p.vorgaenge
    .filter(
      (v) =>
        v.richtung === 'ein' &&
        v.id !== importId &&
        v.bearbeitet === true &&
        v.inhalt !== undefined &&
        v.nr > outOf.nr &&
        v.nr < on.nr &&
        sameTrade(v, on) &&
        effectiveReference(p, v.id)?.exportId === outOf.id &&
        p.anwendungen.some((a) => a.importId === v.id && a.entscheidungen !== undefined),
    )
    .at(-1);
  if (reviewed?.inhalt) {
    return {
      vorgangId: reviewed.id,
      datei: reviewed.datei,
      am: reviewed.am,
      quelle: 'ruecklauf',
      inhalt: reviewed.inhalt,
    };
  }
  return {
    vorgangId: outOf.id,
    datei: outOf.datei,
    am: outOf.am,
    quelle: 'versand',
    ...(outOf.inhalt ? { inhalt: outOf.inhalt } : {}),
    fassung: outOf.lvFassung,
  };
}

/** The setting (default `nachVersand`) and whether the Gewerk was sent before this import. */
export function leadingFor(
  p: AvaProtocolData,
  importId: string | null,
  trade: string | null,
): ComparisonInput['fuehrend'] {
  const setting: LeadingSystem = p.einstellungen.fuehrend ?? 'nachVersand';
  const on = importId ? p.vorgaenge.find((v) => v.id === importId) : undefined;
  const dispatchedBefore = p.vorgaenge.some(
    (v) =>
      v.richtung === 'aus' &&
      (trade === null || v.gewerk === null || v.gewerk === trade) &&
      (on === undefined || v.nr < on.nr),
  );
  return { einstellung: setting, versandtVorher: dispatchedBefore };
}
