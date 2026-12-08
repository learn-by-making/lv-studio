import { defineBlock } from '../block-id.js';

export const leistungsfaecherBlock = defineBlock({
  id: 'leistungsfaecher',
  name: 'Leistungsfächer',
  description: 'Leistungen, die aus keiner Menge folgen',
  family: 'POS',
  role: 'uebersetzer',
  code: 'LFA',
  help: {
    short: 'Leistungen, die aus keiner Menge folgen: Neben- und Besondere',
    long: 'Listet Nebenleistungen, Besondere Leistungen und Standardpositionen eines Gewerks. Eine Nebenleistung geht nur in die Vorbemerkungen, nie als Position. Besondere Leistungen werden Position, wenn der Planer es will.',
  },
  status: 'ready',
  // Two outputs, and that *is* the design. A Besondere Leistung and a
  // standard position are positions. A **Nebenleistung is not**: it is
  // included in the unit price, and tendering it as its own position means
  // it gets paid twice. So it leaves on the `text` port, into the
  // Vorbemerkungen, and cannot become a position by accident.
  inputs: ['positions'],
  outputs: ['positions', 'text'],
  steps: ['Gewerk', 'Auswahl', 'Positionen'],
  contains: [
    'Nebenleistungen: aufgeführt, nie als Position',
    'Besondere Leistungen: als Position, wenn gewollt',
    'Standardpositionen mit Optionen und Default-Text',
    'Wiederkehrendes aus eigenen LVs erkannt',
  ],
});
