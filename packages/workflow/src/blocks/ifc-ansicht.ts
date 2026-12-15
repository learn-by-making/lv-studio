import { defineBlock } from '../block-id.js';

export const ifcAnsichtBlock = defineBlock({
  id: 'ifc-ansicht',
  name: 'IFC-Ansicht',
  description:
    'Das Modell als Grundriss je Geschoss und als Axonometrie ansehen — nur exakt lesbare Geometrie, der Rest mit Grund; Elemente wählen, nach IFC-Klasse oder Spalte einer Liste einfärben, Befunde und Zeilen hervorheben',
  family: 'BIM',
  role: 'ansicht',
  code: 'IFA',
  help: {
    short: 'Das Modell ansehen, nur mit exakt lesbarer Geometrie',
    long: 'Zeigt das Modell als Grundriss je Geschoss und als Axonometrie, mit der Geometrie, die sich exakt lesen lässt; der Rest wird mit Grund genannt, nie angenähert. Ein Klick wählt ein Element, „Eigenschaften“ zeigt, was das Modell dazu sagt. Die Farbe folgt der IFC-Klasse oder einer Spalte einer Liste aus „Modell → Liste“. Befunde der BIM-Prüfung und Zeilen einer Liste mit GlobalId werden hervorgehoben. Gibt nichts weiter.',
  },
  status: 'ready', // NE8.1: Grundriss und Axonometrie als SVG, ohne WebGL
  phase: 'grundlagen',
  // Optional: a BIM-Prüfung's findings or a Liste from „Modell → Liste“, to highlight what they name.
  inputs: ['findings', 'list'],
  outputs: [],
  files: { inputs: [{ label: 'IFC', format: 'ifc', kind: 'model' }], outputs: [] },
  steps: ['Grundriss', 'Axonometrie'],
  contains: [
    'Grundriss je Geschoss und Axonometrie',
    'Nicht exakt Lesbares wird genannt, nie angenähert',
    'Auswahl über die Selektion des BIM-Moduls',
    'Hervorheben per GlobalId, Unbekanntes wird gezählt',
  ],
});
