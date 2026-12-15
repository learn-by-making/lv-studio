import { defineBlock } from '../block-id.js';

export const geruestBlock = defineBlock({
  id: 'geruest',
  name: 'Gerüst',
  description:
    'Gerüstflächen aus Außenwänden des Modells (nur erklärte Mengen) oder aus einer Liste — Zuschläge sind Planerwerte und starten leer',
  family: 'POS',
  role: 'uebersetzer',
  code: 'GER',
  help: {
    short: 'Wird nicht mehr angeboten: das Gerüst als Position von Hand oder aus einer Positionsdatei',
    long: 'Wird nicht mehr angeboten: das Gerüst ist meist eine Nebenleistung; wo es eine Position ist, kommt es von Hand ins LV oder aus einer Positionsdatei an IN, mit der Menge des Planers. Ein Projekt, das den Baustein hat, behält ihn; er rechnet weiter Gerüstflächen aus Modell oder Liste. Zuschläge starten leer.',
  },
  status: 'retired', // ausgemustert: nicht angeboten, läuft in alten Projekten
  retiredReason:
    'Das Gerüst ist meist eine Nebenleistung. Wo es eine Position ist, kommt es wie jede andere ins LV: von Hand oder aus einer Positionsdatei an IN, mit der Menge, die der Planer einträgt.',
  phase: 'uebergeordnet',
  inputs: ['list'],
  outputs: ['positions'],
  files: { inputs: [{ label: 'IFC', format: 'ifc', kind: 'model' }], outputs: [] },
  contains: [
    'Außenwand nur mit IsExternal, Länge × Höhe aus Qto_WallBaseQuantities',
    'Wände ohne Kennzeichen oder Mengen werden genannt',
    'Vorhaltung über die Grundstandzeit',
  ],
});
