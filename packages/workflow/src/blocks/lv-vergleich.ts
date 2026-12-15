import { defineBlock } from '../block-id.js';

export const lvVergleichBlock = defineBlock({
  id: 'lv-vergleich',
  name: 'LV-Vergleich',
  description:
    'Zwei LVs gegenüberstellen — eigenes Standard-LV, Fremd-LV oder das LV des Projekts: gleich, geändert, nur links, nur rechts',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'LVV',
  help: {
    short: 'Eigenes Standard-LV, Fremd-LV oder das LV des Projekts Position für Position vergleichen',
    long: 'Stellt zwei LVs gegenüber und ordnet jede Position als gleich, geändert, nur links oder nur rechts ein. Der Vergleich ändert keines der beiden LVs. Unterschiede lassen sich einzeln ansehen.',
  },
  status: 'ready', // NE8.4: eigene Seite (Vergleich) und Befunde
  phase: 'vorlagen',
  inputs: ['lv'],
  outputs: ['findings'],
  files: {
    inputs: [
      { label: 'GAEB links', format: 'gaeb', kind: 'lv' },
      { label: 'GAEB rechts', format: 'gaeb', kind: 'lv' },
    ],
    outputs: [],
  },
  steps: ['Vergleich'],
  contains: [
    'Zuordnung über OZ, dann über den Kurztext',
    'Schwellen vorbelegt, vom Planer zu bestätigen',
    'Fehlende Mengen bleiben leer',
  ],
});
