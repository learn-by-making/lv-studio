import { defineBlock } from '../block-id.js';

export const pdfKommentareBlock = defineBlock({
  id: 'pdf-kommentare',
  name: 'PDF-Kommentare lesen',
  description:
    'Anmerkungen aus einem PDF oder einer Anmerkungsliste (CSV/xlsx) lesen und der OZ zuordnen',
  family: 'HIN',
  role: 'uebersetzer',
  code: 'PDK',
  help: {
    short: 'Anmerkungen aus PDF oder Anmerkungsliste lesen und der OZ zuordnen',
    long: 'Liest Kommentare aus einem PDF oder einer Anmerkungsliste als CSV oder xlsx. Jeder Kommentar wird einer OZ zugeordnet. Was sich nicht zuordnen lässt, wird gemeldet.',
  },
  holdsOneFile: true,
  status: 'ready',
  phase: 'leselv',
  inputs: [],
  outputs: ['notes'],
  files: { inputs: [{ label: 'PDF/CSV', format: 'pdf', kind: 'pdf' }], outputs: [] },
  contains: ['OZ aus dem Seitentext ist „zu prüfen“', 'Verschlüsselte PDFs werden abgelehnt'],
});
