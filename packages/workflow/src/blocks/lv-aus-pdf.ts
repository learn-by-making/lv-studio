import { defineBlock } from '../block-id.js';

export const lvAusPdfBlock = defineBlock({
  id: 'lv-aus-pdf',
  // The Übersetzer of decision 2 (08.12.2026): PDF → Dokument → „LV aus PDF lesen“ → LV. It reads
  // with the Wandler's PDF reader (`pdfToTable`, `pdfPagesToLv`) and turns the table into an LV the
  // way the Wandler does (`tableToLv`); it never guesses beyond the reader's rules.
  name: 'LV aus PDF lesen',
  description:
    'Ein gedrucktes LV aus einer PDF mit Text lesen und als LV weitergeben; was der Leser nicht zuordnen konnte, steht mit Zeilennummer im Bericht',
  family: 'LV',
  role: 'uebersetzer',
  code: 'LPD',
  help: {
    short: 'Ein gedrucktes LV aus einer PDF lesen und als LV weitergeben',
    long: 'Liest die PDF, die an IN geladen ist, mit Text (kein Scan) Zeile für Zeile: OZ, Titel, Kurz- und Langtext, Menge, Einheit, EP und GP. Kopf- und Fußzeilen, Überträge und Summen werden entfernt und genannt; eine Zeile, die nichts wird, steht mit ihrer Nummer im Bericht. Ein GP, der nicht Menge × EP ist, wird gemeldet, nie korrigiert. Fehlende Mengen bleiben leer. Ein Scan oder eine PDF ohne OZ-Spalte ergibt kein LV; der Baustein sagt das. Ergebnis prüfen.',
  },
  status: 'ready',
  phase: 'vorlagen',
  inputs: [],
  outputs: ['lv'],
  // NE7: the one step of its page by the rule.
  steps: ['Lesen'],
  // KA3: the PDF comes over the wire from IN, as a Dokument.
  files: { inputs: [{ label: 'PDF', format: 'pdf', kind: 'pdf' }], outputs: [] },
  contains: [
    'OZ, Titel, Kurz- und Langtext, Menge, Einheit, EP, GP aus dem Seitentext',
    'Kurztext aus der fetten Schrift, wo die PDF sie nennt, sonst die erste Zeile (der Bericht sagt, welches)',
    'Kopf- und Fußzeilen, Überträge, Summen und Zusammenstellung entfernt und genannt',
    'GP ungleich Menge × EP gemeldet, nie korrigiert',
    'Ein Scan oder eine PDF ohne OZ-Spalte ergibt kein LV, mit Grund',
    'Wird nie von selbst das LV des Projekts',
  ],
});
