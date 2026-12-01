/**
 * Leistungsfächer — the services that follow from no quantity.
 *
 * Site set-up, shop drawings, daywork: positions every tender needs and no room
 * list produces. And underneath them the distinction that decides money —
 * a **Nebenleistung is included in the unit price and is never its own
 * position**, because tendering it separately means it gets paid twice.
 *
 * That is not a rule in a comment. `generateServices` filters `neben` out and
 * has no branch that could make a position from one; the Nebenleistungen leave
 * through `notesOf` into the preliminary notes, which is the only form in which
 * they belong in the document.
 */
export * from './demo.js';
export * from './generate.js';
export * from './services.js';
