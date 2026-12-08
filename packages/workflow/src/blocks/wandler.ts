import { defineBlock } from '../block-id.js';

export const wandlerBlock = defineBlock({
  id: 'wandler',
  name: 'Wandler',
  description:
    'Eine Datei von einem Format ins andere: Excel, CSV, PDF, GAEB, Word, IFC, LV-Studio-JSON, Text — was nicht geht, sagt der Baustein mit Grund',
  family: 'LIS',
  role: 'uebersetzer',
  code: 'WDL',
  help: {
    short: 'Wird nicht mehr angeboten: der Wandler ist ein Werkzeug in der rechten Leiste',
    long: 'Wird nicht mehr angeboten: der Wandler ist kein Baustein mehr, sondern ein Werkzeug in der rechten Leiste. Er wandelt zwischen Excel, CSV, PDF, GAEB, Word, IFC, LV-Studio-JSON und Text, auch eine Tabelle nach GAEB; was ein Zielformat nicht tragen kann, meldet er mit Grund. Ein Projekt, das den Baustein hat, behält ihn; er wandelt weiter wie bisher.',
  },
  // KA2.8: the Wandler is a Werkzeug in the right rail, not a block (Section C).
  status: 'retired', // ausgemustert: nicht angeboten, läuft in alten Projekten
  retiredReason:
    'Der Wandler ist jetzt ein Werkzeug in der rechten Leiste: dort wandelt er eine Datei von einem Format ins andere, auch eine Tabelle nach GAEB.',
  phase: 'export',
  // The table can also come on the wire (config `von: 'tabelle'`); the file
  // the block writes goes to the app's download place, the table it passed
  // through goes out on `list`, so a chain can continue from any format.
  inputs: ['list'],
  outputs: ['list'],
  files: {
    inputs: [{ label: 'xlsx/csv/pdf/X8x/docx/ifc/gbn', format: 'liste' }],
    outputs: [{ label: 'Zielformat', format: 'liste' }],
  },
  steps: ['Von', 'Nach', 'Bericht'],
  contains: [
    'Konfiguration: von und nach (xlsx, csv, pdf, gaeb, docx, ifc, json, txt; von auch „tabelle“)',
    'Jede Umwandlung als Kette über Tabelle oder LV, Berichte aller Schritte hintereinander',
    'PDF-LV lesen aus dem Seitentext; Scans werden abgelehnt (keine OCR)',
    'Welche Paare gehen: KONVERTIERUNGEN (@lv-studio/drehscheibe)',
  ],
});
