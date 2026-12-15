import { defineBlock } from '../block-id.js';

/**
 * „Liste“ (KA2): one Übersetzer for every table, in place of Raumliste, Türliste, Einbauten,
 * „Excel → Tabelle“, Leitfabrikat-Liste and „Kostenberechnung lesen“. It reads a spreadsheet into
 * the Datenart Liste with its Listenart; the consumers read the standard columns they need.
 */
export const listeBlock = defineBlock({
  id: 'liste',
  name: 'Liste',
  description: 'Eine Tabelle aus xlsx oder CSV als Liste: Listenart, Kopfzeilen, Spalten mit Art und Einheit',
  family: 'LIS',
  role: 'uebersetzer',
  code: 'LST',
  help: {
    short: 'Eine Tabelle aus xlsx oder CSV als Liste mit Listenart',
    long: 'Liest die Tabelle, die an IN geladen ist (xlsx oder CSV). Die Listenart (Räume, Türen, Bauteile, Produkte, Kosten, Termine, andere) schlägt nur die Standardspalten vor. Eine oder zwei Zeilen sind die Überschrift; je Spalte werden Name, Art (Text, Zahl mit Einheit, ja/nein) vorgeschlagen und vom Planer bestätigt. Die Bausteine dahinter lesen die Spalten, die sie brauchen, und melden eine fehlende Spalte mit ihrem Namen. Eine Einheit kommt aus der Überschrift, nie aus den Werten.',
  },
  holdsOneFile: true,
  status: 'ready',
  phase: 'grundlagen',
  // KA3: the table comes over the wire from IN (a Liste with its file) on the connectable file port,
  // read again here with the planner's choices; a Liste from another block takes this block's
  // Listenart. Without a wire it reads the project's list of its Listenart.
  inputs: [],
  outputs: ['list'],
  files: { inputs: [{ label: 'xlsx/csv', format: 'liste', kind: 'list' }], outputs: [] },
  // NE7: the file comes at IN (said under „Was ankommt“); its page by the rule has the columns left, the Liste right.
  steps: ['Spalten'],
  contains: ['Listenart', 'Eine oder zwei Kopfzeilen', 'Spalten mit Art und Einheit'],
});
