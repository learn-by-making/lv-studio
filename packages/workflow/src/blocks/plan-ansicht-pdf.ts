import { defineBlock } from '../block-id.js';

export const planAnsichtPdfBlock = defineBlock({
  id: 'plan-ansicht-pdf',
  name: 'Plan-Ansicht PDF',
  description:
    'Einen Vektor-PDF-Plan als Zeichenmodell lesen (Linien, Texte, Blöcke) — was nicht ausgewertet wird, wird gezählt und genannt',
  family: 'PLN',
  role: 'ansicht',
  code: 'PLA',
  help: {
    short: 'Einen Vektor-PDF-Plan mit Linien, Texten und Blöcken lesen',
    long: 'Liest einen Vektor-PDF-Plan als Zeichnung mit Linien, Texten und Blöcken. Was nicht ausgewertet wird, wird gezählt und genannt. Ein gescannter Plan enthält keine Vektoren und lässt sich nicht auswerten.',
  },
  stationGroup: {
    group: 'eingang',
    reason: 'A viewer that reads a PDF plan and hands nothing on; the rule would call it computed.',
  },
  status: 'ready',
  phase: 'grundlagen',
  inputs: [],
  outputs: [],
  files: { inputs: [{ label: 'PDF', format: 'pdf', kind: 'pdf' }], outputs: [] },
  contains: [
    'Pfade, Texte, Blöcke im Nutzerkoordinatensystem',
    'Rasterbilder: „nicht messbar“',
    'Clipping wird nicht angewendet (gesagt)',
  ],
});
