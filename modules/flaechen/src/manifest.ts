import type { ModuleManifest } from '@lv-studio/module-api';

export const MODULE_KEY = 'flaechen';

export const manifest: ModuleManifest = {
  // Kept from growbyneed on purpose: module ids are stored in every project file
  // (proposals, locks, log). Renaming one would orphan what existing projects carry.
  id: 'de.growbyneed.flaechen',
  key: MODULE_KEY,
  name: 'Flächengewerke',
  version: '0.4.0',
  description: 'Boden, Wand und Decke aus Raumlisten',
  author: 'learnbymaking',
  license: 'Apache-2.0',
  maturity: 'experimental',
  icon: 'sigma',
  steps: ['Raumliste', 'Zuordnung', 'Regeln', 'LV'],
};
