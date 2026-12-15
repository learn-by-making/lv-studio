import { defineBlock } from '../block-id.js';

export const vorlagenbibliothekBlock = defineBlock({
  id: 'vorlagenbibliothek',
  name: 'Vorlagenbibliothek',
  description:
    'Eigene Standard-LVs, Positionen und Textbausteine als Vorlage — die Bibliothek liegt in den eigenen Einstellungen, nicht im Projekt; Positionen kommen ohne Menge und Preis',
  family: 'POS',
  role: 'uebersetzer',
  code: 'VLB',
  help: {
    short: 'Wird nicht mehr angeboten: die Vorlagenbibliothek liegt in den Eigenen Einstellungen',
    long: 'Wird nicht mehr angeboten: die Vorlagenbibliothek ist kein Baustein mehr, sie liegt in den Eigenen Einstellungen. Vorlagen kommen über „Übernehmen“ ins LV, ohne Menge und Preis. Ein Projekt, das den Baustein hat, behält ihn; er gibt seine gewählten Vorlagen weiter wie bisher.',
  },
  // KA2.7: the library is an own setting, not a block; „Übernehmen“ chooses from it.
  status: 'retired', // ausgemustert: nicht angeboten, läuft in alten Projekten
  retiredReason:
    'Die Vorlagenbibliothek liegt jetzt in den Eigenen Einstellungen. Vorlagen aus ihr wählt der Baustein „Übernehmen“ und gibt sie ohne Menge und Preis ins LV.',
  phase: 'vorlagen',
  inputs: [],
  outputs: ['positions', 'text'],
  contains: [
    'Fassungen je Quelle, gleiche Datei-ID = nichts Neues',
    'Keine Mengen, keine Preise in einer Vorlage',
    'Produktnamen werden markiert, nie entfernt',
    'Als Datei (lvstudio-bibliothek/1) und XLSX-Übersicht',
  ],
});
