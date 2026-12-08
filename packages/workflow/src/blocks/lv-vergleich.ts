import { defineBlock } from '../block-id.js';

export const lvVergleichBlock = defineBlock({
  id: 'lv-vergleich',
  name: 'LV-Vergleich',
  description:
    'Zwei LVs gegenüberstellen — Büro-LV, Fremd-LV oder das eigene: gleich, geändert, nur links, nur rechts',
  family: 'BEF',
  role: 'uebersetzer',
  code: 'LVV',
  help: {
    short: 'Büro-LV, Fremd-LV oder eigenes LV Position für Position vergleichen',
    long: 'Stellt zwei LVs gegenüber und ordnet jede Position als gleich, geändert, nur links oder nur rechts ein. Der Vergleich ändert keines der beiden LVs. Unterschiede lassen sich einzeln ansehen.',
  },
  status: 'preparation', // läuft, im Rahmen ohne Oberfläche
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
  contains: [
    'Zuordnung über OZ, dann über den Kurztext',
    'Schwellen vorbelegt, vom Planer zu bestätigen',
    'Fehlende Mengen bleiben leer',
  ],
});
