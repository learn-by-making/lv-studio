import { defineBlock } from '../block-id.js';

export const ifcAnsichtBlock = defineBlock({
  id: 'ifc-ansicht',
  name: 'IFC-Ansicht',
  description:
    'Das Modell ansehen — nur exakt lesbare Geometrie, der Rest mit Grund; Räume und Bauteile wählen, Befunde der BIM-Prüfung und Zeilen aus „Modell → Liste“ hervorheben',
  family: 'BIM',
  role: 'ansicht',
  code: 'IFA',
  help: {
    short: 'Das Modell ansehen, nur mit exakt lesbarer Geometrie',
    long: 'Zeigt das Modell mit der Geometrie, die sich exakt lesen lässt; der Rest wird mit Grund genannt. Räume und Bauteile lassen sich wählen. Befunde der BIM-Prüfung und Zeilen aus „Modell → Liste“ werden hervorgehoben.',
  },
  stationGroup: {
    group: 'eingang',
    reason: 'A viewer that reads the IFC model and hands nothing on; the rule would call it computed.',
  },
  status: 'preparation', // läuft, im Rahmen ohne Oberfläche; IFC kommt nach der Beta
  phase: 'grundlagen',
  // Optional: a BIM-Prüfung's findings or a Liste from „Modell → Liste“, to highlight what they name.
  inputs: ['findings', 'list'],
  outputs: [],
  files: { inputs: [{ label: 'IFC', format: 'ifc', kind: 'model' }], outputs: [] },
  contains: [
    'Grundriss je Geschoss und Axonometrie',
    'Nicht exakt Lesbares wird genannt, nie angenähert',
    'Auswahl über die Selektion des BIM-Moduls',
    'Hervorheben per GlobalId, Unbekanntes wird gezählt',
  ],
});
