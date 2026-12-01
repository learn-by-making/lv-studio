/**
 * BIM-Prüfung: rule-based model checking on top of `modules/bim`.
 *
 *   const modell = pruefmodell(ifcText, 'Modell.ifc');
 *   const bericht = pruefen(regelsatz, modell);           // reports, never changes
 *   const abgleich = mitStatus(bericht, statusbuch);     // decisions by finding key
 *   const { datei } = bcfExport(auswahl, { autor, datum });
 *   const { regelsatz } = idsLesen(idsXml);              // IDS 1.0 subset → rules
 *   const ito = auswertung(definition, modell);          // list for „Listen → LV"
 *
 * See docs/ENTSCHEIDUNGEN.md (0019) and
 * our own research (not part of this repository).
 */
export * from './bcf.js';
export * from './guid.js';
export * from './ids.js';
export * from './ito.js';
export * from './model.js';
export * from './check.js';
export * from './rule-set.js';
export * from './types.js';
export * from './templates.js';
export { parseXml, type XmlElement, XmlError } from './xml.js';
