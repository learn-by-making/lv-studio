import { defineBlock } from '../block-id.js';

export const bezugspositionenBlock = defineBlock({
  id: 'bezugspositionen',
  name: 'Bezugspositionen finden',
  description:
    'Findet Positionen, die auf eine andere verweisen könnten („Ausführung wie Pos. …, jedoch …“) — schlägt vor, ändert das LV nie',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'BZP',
  help: {
    short: 'Positionen finden, die auf eine ähnliche verweisen könnten',
    long: 'Vergleicht die Langtexte eines LV Wort für Wort und schlägt vor, wo eine Position auf eine frühere mit gleicher Einheit verweisen könnte: „Ausführung wie Pos. …, jedoch …“. Der Vergleich ist fest geregelt, ohne KI. Der Baustein ändert das LV nicht; jeden Vorschlag übernimmt die Planerin selbst, und die OZ im Text folgt der Bezugsposition.',
  },
  status: 'ready', // NE11.3
  phase: 'texte',
  inputs: ['lv'],
  outputs: ['findings'],
  steps: ['Vorschläge'],
  contains: [
    'Wortvergleich der Langtexte, ohne KI',
    'Gleiche Einheit, Bezugsposition davor, kein Verweis auf einen Verweis',
    'Übernehmen nur von Hand, je Vorschlag',
  ],
});
