import { defineBlock } from '../block-id.js';

export const vorbemerkungenBlock = defineBlock({
  id: 'vorbemerkungen',
  name: 'Vorbemerkungen',
  description: 'Textbausteine verwalten — und was LV-Studio selbst beitragen kann',
  family: 'TXT',
  role: 'uebersetzer',
  code: 'VBM',
  help: {
    short: 'Eigene Textbausteine und erzeugte Abschnitte zusammenstellen',
    long: 'Verwaltet eigene Textbausteine mit Platzhaltern und ordnet sie Titeln zu. Geschrieben werden nur Abschnitte über die eigene Arbeit: Quellen, Regelwerte, Rechenwege, Ausgelassenes. Normtexte und Vortexte liefert LV-Studio nicht.',
  },
  // A person works here, though the block is not an Arbeitsbaustein.
  stationGroup: {
    group: 'arbeit',
    reason: 'The planner writes and assigns the text blocks; only a few blocks are generated.',
  },
  status: 'ready',
  inputs: [],
  outputs: ['text'],
  steps: ['Checkliste', 'Bausteine', 'Vorschau'],
  contains: [
    'Eigene Bausteine mit Platzhaltern',
    'Zuordnung auf Titelebene',
    'Checkliste mit Normverweis — ohne Normtext',
    'Erzeugt: Grundlagen, Mengenermittlung, Abzüge, offene Punkte',
  ],
});
