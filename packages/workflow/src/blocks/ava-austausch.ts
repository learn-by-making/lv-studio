import { defineBlock } from '../block-id.js';

export const avaAustauschBlock = defineBlock({
  id: 'ava-austausch',
  name: 'AVA-Datenaustausch',
  description:
    'Was an welche AVA ging und was zurückkam: Austauschprotokoll, Änderungen seit Versand, Synchronstatus je Position, Prüfliste vor dem Export — berichtet, übernimmt nie von selbst',
  family: 'LV',
  role: 'ausgabe',
  code: 'AVA',
  help: {
    short: 'Was an welche AVA ging, was zurückkam, und wo jede Position steht',
    long: 'Führt das Austauschprotokoll je Versand und Rücklauf und zeigt je Position, ob sie versandt, geändert, zurück, übernommen oder im Konflikt ist. Vor dem Versand läuft eine Prüfliste; sie hält nur an, wenn das so eingestellt ist. Übernommen wird nie von selbst.',
  },
  status: 'preparation', // AVA-Datenaustausch nicht in der Beta
  phase: 'export',
  // An LV Ausgabe: it writes the exchange files and hands nothing on a wire; its
  // report is read from the run like every viewer's.
  inputs: ['lv'],
  outputs: [],
  files: {
    inputs: [{ label: 'X82/X84/X86', format: 'gaeb' }],
    outputs: [{ label: 'X83/X82 + PDF + Excel (ZIP)', format: 'gaeb' }],
  },
  steps: ['Prüfliste', 'Versand', 'Rücklauf', 'Abgleich'],
  contains: [
    'Austauschprotokoll je Versand und Rücklauf, nur ergänzt',
    'Synchronstatus in Worten: nicht versandt, versandt, geändert, Abweichung, übernommen, Konflikt',
    'AVA-Profile ohne Behauptungen, die eigenen Erfahrungen werden selbst eingetragen',
    'Rundreise-Test mit dem eigenen Leser (der Test selbst ohne XSD-Prüfung)',
    'geschriebenes GAEB gegen XSD 3.3 geprüft und in einem AVA-Programm eingelesen, gelesenes mit dem eigenen Leser',
  ],
});
