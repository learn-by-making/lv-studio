import { defineBlock } from '../block-id.js';

export const positionenAusDateiBlock = defineBlock({
  id: 'positionen-aus-datei',
  name: 'Positionen aus Datei',
  description:
    'Positionen samt Mengenzeilen je Bauteil aus einem anderen Werkzeug übernehmen (lvstudio-positionen/1, z. B. bauablauf-4d) — durch den normalen Abgleich, Handwerte und Sperren bleiben',
  family: 'POS',
  role: 'uebersetzer',
  code: 'PAD',
  help: {
    short: 'Wird nicht mehr angeboten: IN liest eine Positionsdatei als Positionen',
    long: 'Wird nicht mehr angeboten: eine Positionsdatei (lvstudio-positionen/1) wird an IN geladen und geht als Positionen weiter, mit demselben Leser. Ein Projekt, das den Baustein hat, behält ihn; er liest weiter wie bisher.',
  },
  // KA3: IN is the one loader and calls this block's reading function (Section C: it goes).
  status: 'retired', // ausgemustert: nicht angeboten, läuft in alten Projekten
  retiredReason: 'IN liest eine Positionsdatei selbst: die Datei an IN laden, sie geht als Positionen weiter.',
  phase: 'mengen',
  inputs: [],
  outputs: ['positions'],
  files: { inputs: [{ label: 'Positionsdatei', format: 'liste' }], outputs: [] },
  contains: [
    'Mengenzeilen mit Bauteil-ID, Bauabschnitt und Merkmalen',
    'Fehlerhafte Positionen werden mit Nummer und Grund genannt, die übrigen übernommen',
    'Fehlende Menge bleibt „Menge fehlt“',
    'Abweichende Summe der Mengenzeilen wird gemeldet, nicht korrigiert',
  ],
});
