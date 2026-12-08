import { defineBlock } from '../block-id.js';

export const gaebTabelleBlock = defineBlock({
  id: 'gaeb-tabelle',
  // The id stays for saved workflows; the block gives the LV it read, not a table. A table out
  // of a GAEB file is the Wandler's (`nach: tabelle`). The block is the LV's Eingabe-Baustein „LV lesen“: X81–X83 through the GAEB reader, X84/X86 through the
  // adapter of the AVA-Rückimport (the same two readers as the Referenz-LVs).
  name: 'LV lesen',
  description:
    'Ein LV aus GAEB lesen (X81, X82, X83; X84 und X86 mit Prüfhinweis) und als LV weitergeben, fehlende Mengen bleiben leer',
  family: 'LV',
  role: 'uebersetzer',
  code: 'LVL',
  help: {
    short: 'Wird nicht mehr angeboten: IN liest eine GAEB-Datei als LV',
    long: 'Wird nicht mehr angeboten: eine GAEB-Datei wird an IN geladen und ist dort ein LV; IN liest sie mit demselben Leser (X81–X83, X84 und X86 mit Prüfhinweis). Ein Projekt, das den Baustein hat, behält ihn; er liest weiter wie bisher.',
  },
  // KA3: IN is the one loader and calls this block's reading function (Section C: it goes).
  status: 'retired', // ausgemustert: nicht angeboten, läuft in alten Projekten
  retiredReason: 'IN liest eine GAEB-Datei selbst: die Datei an IN laden, sie geht als LV weiter.',
  phase: 'vorlagen',
  inputs: [],
  outputs: ['lv'],
  // The GAEB file goes on as it came: from a wire before the held file, to a block behind.
  files: {
    inputs: [{ label: 'X81–X86', format: 'gaeb', kind: 'lv' }],
    outputs: [{ label: 'GAEB', format: 'gaeb', kind: 'lv' }],
  },
  contains: [
    'OZ, Titel, Kurz- und Langtext, Menge, Einheit, EP, GP',
    'X84/X86 über den Leser des AVA-Rückimports, mit dem Hinweis „Ergebnis prüfen“',
    'lvstudio-lv/1, GAEB 90 und GAEB 2000 werden mit Grund abgelehnt',
    'Wird nie von selbst das LV des Projekts',
  ],
});
