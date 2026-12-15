/**
 * Taking positions from the library into an LV — through `packages/core`'s
 * `fuegePositionEin` / `fuegeHinweistextEin`, so numbering, the log sentence
 * and the undo step are the ones every other insert gets.
 *
 * A position from the library is a hand position whose formula says where it
 * came from („aus Bibliothek <Titel> <OZ>, Fassung n") and whose quantity is
 * **missing** (`mengeFehlt`), never 0: a template has no quantity. Product
 * names the library flagged are passed on as warnings — the text is not
 * changed here; neutralising is the Produkte Spur's decision.
 */

import {
  type EditResult,
  type EditOptions,
  insertHintText,
  insertPosition,
  type Lv,
  type Target,
} from '@lv-studio/core';
import type { Position } from '@lv-studio/lv-model';
import {
  type Library,
  type LibraryPosition,
  type Entry,
  entryWithId,
  positionsOf,
  positionInEntry,
} from './library.js';
import type { StlbReferences } from './stlb.js';
import { findGaps } from './stop-points.js';

export const QUANTITY_FROM_LIBRARY =
  'Menge offen — aus der Vorlagenbibliothek übernommen, nicht gesetzt (keine 0)';

/** „aus Bibliothek Malerarbeiten – eigene Vorlage 1.02.0020, Fassung 2". */
export function provenanceText(e: Entry, p?: LibraryPosition): string {
  return `aus Bibliothek ${e.titel}${p?.oz ? ` ${p.oz}` : ''}, Fassung ${e.fassung}`;
}

export type AdoptionResult =
  | (Extract<EditResult, { ok: true }> & {
      /** References the library carried, by the new position keys — for the caller's `StlbVerweise`. */
      stlb: StlbReferences;
      /** Product names flagged in the library for the taken positions, and open Stoppstellen. */
      warnungen: string[];
    })
  | Extract<EditResult, { ok: false }>;

function mark(lv: Lv, key: string, provenance: string, text: boolean): Lv {
  return {
    ...lv,
    positions: lv.positions.map((p): Position => {
      if (p.key !== key) return p;
      return text
        ? { ...p, formula: provenance }
        : { ...p, formula: provenance, skipped: [QUANTITY_FROM_LIBRARY], quantityMissing: true };
    }),
  };
}

/**
 * Insert positions of a library entry at a target. `ozs` picks positions of
 * an LV entry (compared numerically); without it every position is taken. A
 * text block goes in as a Hinweistext.
 */
export function insertFromLibrary(
  lv: Lv,
  library: Library,
  entryId: string,
  target: Target,
  options: EditOptions & { ozs?: readonly string[] } = {},
): AdoptionResult {
  const e = entryWithId(library, entryId);
  if (!e) return { ok: false, grund: `Eintrag ${entryId} ist nicht in der Bibliothek.` };
  const warnings: string[] = [];

  if (e.inhalt.art === 'positionsvorlage') {
    return {
      ok: false,
      grund: `„${e.titel}“ ist eine Positionsvorlage: sie gibt den Text der Positionen in „Listen → Positionen“, sie ist keine Position des LV.`,
    };
  }
  if (e.inhalt.art === 'legende') {
    return {
      ok: false,
      grund: `„${e.titel}“ ist eine Legende: sie sagt, was die Abkürzungen einer Spalte einer Liste bedeuten, sie ist keine Position des LV.`,
    };
  }
  if (e.inhalt.art === 'textbaustein') {
    const r = insertHintText(lv, target, e.inhalt.text, options);
    if (!r.ok) return r;
    const key = r.keys[0] as string;
    const open = findGaps(e.inhalt.text).luecken.length;
    if (open > 0) warnings.push(`Textbaustein „${e.titel}": ${open} Stoppstelle(n) offen.`);
    for (const h of e.produktHinweise)
      warnings.push(`„${e.titel}": Produktname ${h.namen.join(', ')}`);
    return {
      ...r,
      lv: mark(r.lv, key, provenanceText(e), true),
      text: `${r.text} (${provenanceText(e)})`,
      stlb: {},
      warnungen: warnings,
    };
  }

  let chosen: LibraryPosition[];
  if (options.ozs) {
    chosen = [];
    for (const oz of options.ozs) {
      const hits = positionInEntry(e, oz);
      if (hits.length === 0) return { ok: false, grund: `${oz} gibt es in „${e.titel}" nicht.` };
      if (hits.length > 1) {
        return {
          ok: false,
          grund: `${oz} steht in „${e.titel}" ${hits.length}-mal — welche gemeint ist, bitte einzeln wählen.`,
        };
      }
      chosen.push(hits[0] as LibraryPosition);
    }
  } else {
    chosen = positionsOf(e);
  }
  if (chosen.length === 0) return { ok: false, grund: `„${e.titel}" hat keine Positionen.` };

  let current = lv;
  const keys: string[] = [];
  const stlb: StlbReferences = {};
  let place: Target = target;
  for (const p of chosen) {
    const provenance = provenanceText(e, p);
    const r =
      p.art === 'text'
        ? insertHintText(
            current,
            place,
            [p.kurztext, p.langtext].filter(Boolean).join('\n'),
            options,
          )
        : insertPosition(
            current,
            place,
            {
              shortText: p.kurztext,
              longText: p.langtext,
              unit: p.einheit,
              unitPrice: null,
              art: p.art,
              ...(p.wahlGruppe ? { wahlGruppe: p.wahlGruppe } : {}),
            },
            options,
          );
    if (!r.ok) return r;
    const key = r.keys[0] as string;
    current = mark(r.lv, key, provenance, p.art === 'text');
    keys.push(key);
    if (p.stlb) stlb[key] = p.stlb;
    place = { title: target.title, after: key };
    const hint = e.produktHinweise.find((h) => h.stelle === p.oz);
    if (hint) {
      warnings.push(
        `${p.oz} ${p.kurztext}: ${hint.art === 'pruefung' ? 'Produktname' : 'Verdacht auf Produktnamen'} ${hint.namen.join(', ')} — nicht entfernt, bitte neutralisieren oder bewusst ausschreiben.`,
      );
    }
    const open = findGaps(`${p.kurztext}\n${p.langtext}`).luecken.length;
    if (open > 0) warnings.push(`${p.oz} ${p.kurztext}: ${open} Stoppstelle(n) offen.`);
  }
  const fresh = current.positions.filter((p) => keys.includes(p.key));
  return {
    ok: true,
    lv: current,
    text: `${keys.length === 1 ? 'Position' : `${keys.length} Positionen`} ${provenanceText(e)} eingefügt: ${fresh
      .map((p) => p.oz)
      .join(', ')}`,
    keys,
    stlb,
    warnungen: warnings,
  };
}
