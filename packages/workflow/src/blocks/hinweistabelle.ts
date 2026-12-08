import { defineBlock } from '../block-id.js';

export const hinweistabelleBlock = defineBlock({
  id: 'hinweistabelle',
  name: 'Hinweistabelle',
  description: 'Kommentare als Tabelle: Nr, OZ, Hinweis, Antwort, Status — als xlsx mit Kennung',
  family: 'HIN',
  role: 'uebersetzer',
  code: 'HWT',
  help: {
    short: 'Kommentare als Tabelle mit Antwort und Status, als xlsx',
    long: 'Führt Kommentare mit Nummer, OZ, Hinweis, Antwort und Status. Die xlsx trägt eine Kennung, damit sie ausgefüllt ohne Raten zurückkommt. Die Tabelle ändert das LV nicht.',
  },
  status: 'ready',
  phase: 'leselv',
  inputs: ['notes'],
  outputs: ['notes'],
  files: { inputs: [], outputs: [{ label: 'xlsx', format: 'liste' }] },
  contains: ['Bestehende Zeilen behalten Nr, Antwort, Status', 'Antworten zurück per Nr'],
});
