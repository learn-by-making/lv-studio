import { defineBlock } from '../block-id.js';

export const termineLesenBlock = defineBlock({
  id: 'termine-lesen',
  name: 'Termine lesen',
  description:
    'Einen Bauzeitenplan lesen — den Plan aus Bauablauf-Studio (bauablauf-plan/1) oder eine Tabelle — und als Termine weitergeben, z. B. an den Vergabeterminplan',
  family: 'TRM',
  role: 'uebersetzer',
  code: 'TRL',
  help: {
    short: 'Wird nicht mehr angeboten: IN liest einen Bauablaufplan als Termine',
    long: 'Wird nicht mehr angeboten: ein Plan aus Bauablauf-Studio (bauablauf-plan/1) wird an IN geladen und geht als Termine weiter; ein Bauzeitenplan als Tabelle ist an IN eine Liste der Art Termine. Ein Projekt, das den Baustein hat, behält ihn; er liest weiter wie bisher.',
  },
  stationGroup: {
    group: 'eingang',
    reason: 'Reads a schedule file; isSource leaves out TRM only because the Vergabeterminplan is computed.',
  },
  // KA3: IN is the one loader and calls this block's reading function (Section C: it goes).
  status: 'retired', // ausgemustert: nicht angeboten, läuft in alten Projekten
  retiredReason: 'IN liest einen Bauablaufplan selbst: die Datei an IN laden, sie geht als Termine weiter; eine Tabelle ist eine Liste der Art Termine.',
  phase: 'grundlagen',
  inputs: [],
  outputs: [],
  files: {
    inputs: [{ label: 'bauablauf-plan/1, xlsx/csv', format: 'liste' }],
    outputs: [{ label: 'Termine', format: 'liste', kind: 'termine' }],
  },
  contains: [
    'Liest Dateien aus Bauablauf-Studio (learnbymaking.com/bauablauf)',
    'Vorgänge, Lose, Statusdatum und Basisplan im Bericht',
    'Vorgang ohne Gewerk oder mit unlesbarem Datum: genannt, nicht geraten',
    'MSPDI (Microsoft Project XML): geplant, noch kein Leser',
  ],
});
