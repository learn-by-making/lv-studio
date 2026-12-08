import { defineBlock } from '../block-id.js';

export const baustelleneinrichtungBlock = defineBlock({
  id: 'baustelleneinrichtung',
  name: 'Baustelleneinrichtung',
  description:
    'Positionen für Einrichten, Vorhalten, Räumen, Container, Bauzaun — Bauzeit aus dem Terminplan; fehlende Werte bleiben „Menge fehlt“',
  family: 'POS',
  role: 'uebersetzer',
  code: 'BEI',
  help: {
    short: 'Wird nicht mehr angeboten: Baustelleneinrichtung im Leistungsfächer eintragen',
    long: 'Wird nicht mehr angeboten: die Baustelleneinrichtung ist meist eine Nebenleistung und wird im Leistungsfächer eingetragen, mit der Menge des Planers. Ein Projekt, das den Baustein hat, behält ihn; er erzeugt weiter Positionen mit der Bauzeit aus dem Terminplan. Fehlende Werte bleiben „Menge fehlt“.',
  },
  // `isSource` counts it as a source (an Übersetzer without input, family POS), but nothing is loaded.
  stationGroup: {
    group: 'uebersetzt',
    reason: 'No file comes in: the positions are generated from the block settings and the schedule.',
  },
  status: 'retired', // ausgemustert: nicht angeboten, läuft in alten Projekten
  retiredReason:
    'Die Baustelleneinrichtung ist meist eine Nebenleistung und wird jetzt im Leistungsfächer eingetragen: als Nebenleistung, Besondere Leistung oder Standardposition, mit der Menge, die der Planer einträgt.',
  phase: 'uebergeordnet',
  inputs: [],
  outputs: ['positions'],
  contains: [
    'Titel „00 Übergeordnete Positionen“ im LV des Gewerks',
    'Monate anteilig je Kalendermonat',
    'Kein Wortlaut: Langtext [Text vom Büro] plus Werte',
  ],
});
