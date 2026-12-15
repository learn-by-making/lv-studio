import { defineBlock } from '../block-id.js';

export const vorbemerkungenBlock = defineBlock({
  id: 'vorbemerkungen',
  name: 'Vorbemerkungen',
  description: 'Textbausteine verwalten — und was LV-Studio selbst beitragen kann',
  family: 'TXT',
  // NE12.5 (09.12.2026): a Hauptbaustein — the planner writes here, a new run never overwrites it.
  role: 'hauptbaustein',
  code: 'VBM',
  help: {
    short: 'Eigene Textbausteine und erzeugte Abschnitte zusammenstellen',
    long: 'Verwaltet eigene Textbausteine mit Platzhaltern und ordnet sie Titeln zu. Geschrieben werden nur Abschnitte über die eigene Arbeit: Quellen, Regelwerte, Rechenwege, Ausgelassenes. Normtexte und vorformulierte Vorbemerkungen liefert LV-Studio nicht.',
  },
  status: 'ready',
  inputs: [],
  outputs: ['text'],
  // NE7: its page by the rule: the texts to choose left, the text that goes out right.
  steps: ['Auswahl'],
  contains: [
    'Eigene Bausteine mit Platzhaltern',
    'Zuordnung auf Titelebene',
    'Checkliste mit Normverweis — ohne Normtext',
    'Erzeugt: Grundlagen, Mengenermittlung, Abzüge, offene Punkte',
  ],
});
