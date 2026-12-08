import { defineBlock } from '../block-id.js';

export const eigeneRegelnBlock = defineBlock({
  id: 'eigene-regeln',
  name: 'Eigene Regeln',
  description: 'Geprüfte Abzugswerte aus den eigenen Einstellungen, als Datei',
  family: 'POS',
  role: 'uebersetzer',
  code: 'EGR',
  help: {
    short: 'Wird nicht mehr angeboten: die eigenen Regeln liegen in den Eigenen Einstellungen',
    long: 'Wird nicht mehr angeboten: der eigene Regelsatz wird in den Eigenen Einstellungen ein- und ausgegeben. Ein Regelsatz trägt Zahlen mit Abschnitt und Normausgabe, nie den Wortlaut einer Norm; beim Einlesen ist jeder Wert im neuen Projekt erneut zu bestätigen.',
  },
  // Reads a file, but `isSource` does not count it.
  stationGroup: {
    group: 'eingang',
    reason: 'Brings the rule values of the own settings, or a rule file, into the project.',
  },
  // KA2.7: the rule set is an own setting, not a block. It never ran: the rule values are the project's settings.
  status: 'retired', // ausgemustert: nicht angeboten, bleibt in alten Projekten
  retiredReason:
    'Der eigene Regelsatz liegt jetzt in den Eigenen Einstellungen: dort wird er eingelesen und ausgegeben. Die Abzugswerte gelten im Projekt wie bisher.',
  inputs: [],
  outputs: [],
  contains: [
    'Regelsatz als JSON exportieren und einlesen',
    'Werte mit Quelle, Abschnitt und Normausgabe',
    'Bestätigung reist nicht mit',
    'Abweichende Einheit wird nicht übernommen',
  ],
});
