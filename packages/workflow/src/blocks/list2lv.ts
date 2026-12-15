import { defineBlock } from '../block-id.js';

export const list2lvBlock = defineBlock({
  id: 'list2lv',
  name: 'Listen → Positionen',
  description: 'Beliebige Listen in Positionen wandeln',
  family: 'POS',
  role: 'uebersetzer',
  code: 'LTL',
  help: {
    short: 'Eine Liste in Positionen und Zulagen wandeln, je Spalte entschieden',
    long: 'Wandelt die Liste am Eingang (Fenster, Türen, Bauteile oder eine freie Liste) in Positionen. Je Spalte entscheidet der Planer: trennt Positionen, eigene Position, Zulage, nur im Text, oder nicht verwendet; die Standardspalten der Listenart sind vorgewählt. Eine Zulage entsteht je Gruppe für jeden Wert außer der Grundausführung, die der Planer nennt; ohne sie entsteht keine Zulage. Der Text kommt aus einer Positionsvorlage, deren Felder ihren Wert aus einer Spalte holen; ein Feld, dessen Wert in einer Position nicht einheitlich ist, lässt seine Zeile weg und wird genannt. Die Menge ist die Zahl der Zeilen oder die Summe einer Zahlenspalte; eine Zeile ohne Mengenwert bleibt draußen und wird genannt. Eine Spalte, die nicht verwendet wird und innerhalb einer Position verschieden ist, wird genannt.',
  },
  workBlock: true,
  status: 'ready',
  inputs: ['list'],
  outputs: ['positions'],
  // The Liste block before it does file, heading and columns; the surface shows these two (KA6.5a).
  steps: ['Gruppieren', 'Text'],
  contains: [
    'Liest die Liste am Eingang, hält keine eigene Tabelle',
    'Je Spalte: trennt Positionen, eigene Position, Zulage, nur im Text',
    'Die Zahl der Positionen steht sofort fest',
    'Menge aus der Zahl der Zeilen oder der Summe einer Zahlenspalte',
    'Text aus einer Positionsvorlage mit Feldern',
  ],
});
