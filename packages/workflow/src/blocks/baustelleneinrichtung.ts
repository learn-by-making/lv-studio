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
    short: 'Wird nicht mehr angeboten: die Baustelleneinrichtung als Position von Hand oder aus einer Positionsdatei',
    long: 'Wird nicht mehr angeboten: die Baustelleneinrichtung ist meist eine Nebenleistung; wo sie eine Position ist, kommt sie von Hand ins LV oder aus einer Positionsdatei an IN, mit der Menge des Planers. Ein Projekt, das den Baustein hat, behält ihn; er erzeugt weiter Positionen mit der Bauzeit aus dem Terminplan. Fehlende Werte bleiben „Menge fehlt“.',
  },
  status: 'retired', // ausgemustert: nicht angeboten, läuft in alten Projekten
  retiredReason:
    'Die Baustelleneinrichtung ist meist eine Nebenleistung. Wo sie eine Position ist, kommt sie wie jede andere ins LV: von Hand oder aus einer Positionsdatei an IN, mit der Menge, die der Planer einträgt.',
  phase: 'uebergeordnet',
  inputs: [],
  outputs: ['positions'],
  contains: [
    'Titel „00 Übergeordnete Positionen“ im LV des Gewerks',
    'Monate anteilig je Kalendermonat',
    'Kein Wortlaut: Langtext [eigener Text] plus Werte',
  ],
});
