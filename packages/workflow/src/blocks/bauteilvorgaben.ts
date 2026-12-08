import { defineBlock } from '../block-id.js';

export const bauteilvorgabenBlock = defineBlock({
  id: 'bauteilvorgaben',
  name: 'Bauteilvorgaben',
  description: 'Was ein Bauteil können muss',
  family: 'POS',
  role: 'uebersetzer',
  code: 'BTV',
  help: {
    short: 'Wird nicht mehr angeboten: die Bauteilvorgaben liegen in den Eigenen Einstellungen',
    long: 'Wird nicht mehr angeboten: der Katalog je Bauteiltyp wird in den Eigenen Einstellungen gepflegt. Vorgaben aus Unterlagen werden mit Herkunft gelesen und einmal zugeordnet. Ein Leitfabrikat steht nur mit Kriterien und nur auf Wunsch.',
  },
  // A person works here, though the block is not an Arbeitsbaustein.
  stationGroup: {
    group: 'arbeit',
    reason: 'A catalogue the planner maintains by hand; it has no ports.',
  },
  // KA2.7: the catalogue is an own setting, not a block. It never ran: other blocks read the catalogue.
  status: 'retired', // ausgemustert: nicht angeboten, bleibt in alten Projekten
  retiredReason:
    'Die Bauteilvorgaben liegen jetzt in den Eigenen Einstellungen: dort wird der Katalog je Bauteiltyp gepflegt.',
  // A catalogue, like „Eigene Regeln": the planner's own data that other blocks read
  // rather than something wired into a chain. Whether it also produces
  // positions of its own is open and deliberately not answered here.
  inputs: [],
  outputs: [],
  steps: ['Katalog', 'Unterlagen', 'Zuordnung'],
  contains: [
    'Katalog je Bauteiltyp, selbst gepflegt und exportierbar',
    'Zuordnung über die Bezeichnung, einmal bestätigt',
    'Vorgaben aus Unterlagen gelesen, mit Herkunft',
    'Leitfabrikat nur mit Kriterien — und nur auf Wunsch',
  ],
});
