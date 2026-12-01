import type { ModuleManifest } from '@lv-studio/module-api';

export const MODULE_KEY = 'bim';

export const manifest: ModuleManifest = {
  // Kept from growbyneed on purpose: module ids are stored in every project file
  // (proposals, locks, log). Renaming one would orphan what existing projects carry.
  id: 'de.growbyneed.bim',
  key: MODULE_KEY,
  name: 'BIM / IFC-Raumdaten',
  version: '0.4.0',
  description: 'Räume direkt aus dem Modell lesen',
  author: 'learnbymaking',
  license: 'Apache-2.0',
  // Experimental on purpose: the reader works on attributes, quantities and
  // property sets, and has only been tried against a hand-written sample model.
  maturity: 'experimental',
  icon: 'cube',
  steps: ['Modell', 'Zuordnung', 'Räume'],
};
