import { defineBlock } from '../block-id.js';

/**
 * „Modell → Liste“ (KA2): one Übersetzer from an IFC model to a Liste, in place of
 * „BIM / IFC-Raumdaten“ (IFR), „IFC → Tabelle“ (IFT) and the Informationsauswertung (ITO). The
 * planner chooses what the rows are: Räume, Türen or Bauteile of one IFC class.
 */
export const modellListeBlock = defineBlock({
  id: 'modell-liste',
  name: 'Modell → Liste',
  description: 'Räume, Türen oder Bauteile einer IFC-Klasse aus dem Modell als Liste, jeder Wert mit Herkunft',
  family: 'LIS',
  role: 'uebersetzer',
  code: 'MLI',
  help: {
    short: 'Räume, Türen oder Bauteile aus dem IFC-Modell als Liste',
    long: 'Liest aus dem IFC-Modell eine Liste. Der Planer wählt, was die Zeilen sind: Räume (mit Fläche, Höhe, Umfang und Belägen), Türen oder die Bauteile einer IFC-Klasse, auf Wunsch mit gewählten Spalten und einem Gruppierungsvorschlag. Jeder Wert nennt seine Herkunft: Basismenge, Property-Set oder Geometrie. Ein leeres Feld bleibt leer; Elemente ohne Wert im Auswahlfeld werden als unklar gezählt, nicht still aussortiert.',
  },
  status: 'preparation', // IFC kommt nach der Beta
  phase: 'grundlagen',
  inputs: [],
  outputs: ['list'],
  // The model on the file port: wired from „Modell lesen“, else the block reads the loaded one.
  files: { inputs: [{ label: 'IFC', format: 'ifc', kind: 'model' }], outputs: [] },
  steps: ['Modell', 'Zeilen', 'Spalten', 'Liste'],
  contains: [
    'Zeilen: Räume, Türen oder Bauteile einer IFC-Klasse',
    'Räume mit Basismengen, Belägen und Öffnungen',
    'Spalten wählbar, Auswahl über selectElements, unklare gezählt',
    'Gruppierung als Vorschlag, mit Anzahl und genauen Summen',
  ],
});
