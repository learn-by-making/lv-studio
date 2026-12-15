import { defineBlock } from '../block-id.js';

export const leistungsfaecherBlock = defineBlock({
  id: 'leistungsfaecher',
  name: 'Leistungsfächer',
  description: 'In Vorbereitung: Leistungen, die aus keiner Menge folgen',
  family: 'POS',
  role: 'uebersetzer',
  code: 'LFA',
  help: {
    short: 'In Vorbereitung, läuft nicht: Leistungen, die aus keiner Menge folgen',
    long: 'Zurückgestellt, bis geklärt ist, was er mit Standardpositionen, Besonderen Leistungen und Nebenleistungen tut. Er lässt sich planen und verbinden, läuft aber nicht und liefert keine Position und keinen Text.',
  },
  // B5.24 (13 Dec 2026): postponed until it is clear what it does with Standardpositionen,
  // Besondere Leistungen and Nebenleistungen. Planned: it stays visible and can be planned and
  // connected, never runs (`isBuilt`). Its runner stays in its behaviour for when it comes back.
  status: 'planned',
  // Two outputs, and that *is* the design. A Besondere Leistung and a
  // standard position are positions. A **Nebenleistung is not**: it is
  // included in the unit price, and tendering it as its own position means
  // it gets paid twice. So it leaves on the `text` port, into the
  // Vorbemerkungen, and cannot become a position by accident.
  inputs: ['positions'],
  outputs: ['positions', 'text'],
  // NE7: the one step of its page by the rule (what arrived and the choices left, the positions right).
  steps: ['Auswahl'],
  contains: [
    'Nebenleistungen: aufgeführt, nie als Position',
    'Besondere Leistungen: als Position, wenn gewollt',
    'Standardpositionen mit Optionen und Default-Text',
    'Wiederkehrendes aus eigenen LVs erkannt',
  ],
});
