import { defineBlock } from '../block-id.js';

export const berichtSchreibenBlock = defineBlock({
  id: 'bericht-schreiben',
  name: 'Bericht schreiben',
  description:
    'Die Befunde der Prüfungen als Bericht schreiben, als Tabelle (CSV) oder PDF: Prüfung, Schwere, OZ, Befund, Hinweis, Belege — mit den Tabellen-Schreibern des Wandlers, nur auf Klick „Schreiben“',
  family: 'BEF',
  role: 'ausgabe',
  code: 'BRS',
  help: {
    short: 'Die Befunde der Prüfungen als CSV oder PDF schreiben, nur auf Klick',
    long: 'Sammelt die Befunde am Eingang in eine Tabelle mit Prüfung, Schwere, OZ, Befund, Hinweis und Belegen und schreibt sie als CSV oder PDF. Was keine Zeile werden kann, wird gezählt und genannt. Ein Lauf schreibt nichts; erst „Schreiben“ legt die Datei ab.',
  },
  status: 'ready',
  phase: 'export',
  inputs: ['findings'],
  outputs: [],
  // NE7: the one step of its page by the rule.
  steps: ['Bericht'],
  files: {
    inputs: [],
    outputs: [
      { label: 'csv', format: 'liste' },
      { label: 'PDF', format: 'pdf' },
    ],
  },
  contains: [
    'Format in der Einstellung: Befunde als CSV, Prüfbericht als PDF; BCF bleibt im Werkzeug BIM-Prüfung',
    'Befunde des Mengenchecks, der Qualitätsprüfung, der Normverweise, des Produktchecks und der BIM-Prüfung',
    'Was keine Zeile werden kann, wird gezählt und genannt',
    'Schreibt nur auf Klick, nie im Hintergrund',
  ],
});
