import { defineBlock } from '../block-id.js';

/**
 * „Herstellertexte neutralisieren“ (KA2.5): one Übersetzer in place of „Herstellertexte
 * importieren“ and „Neutralisieren“. It holds the manufacturer texts as files and takes text on its
 * input; the Leitfabrikat list on `list` names what is a name and offers its criteria.
 */
export const herstellertexteNeutralisierenBlock = defineBlock({
  id: 'herstellertexte-neutralisieren',
  name: 'Herstellertexte neutralisieren',
  description:
    'Ausschreibungstexte von Herstellern lesen und neutralisieren: Fabrikat- und Markennamen entfernen, ein angehakter Name bleibt mit der eigenen Gleichwertigkeitsformulierung',
  family: 'TXT',
  role: 'uebersetzer',
  code: 'HTN',
  help: {
    short: 'Herstellertexte lesen und neutralisieren: Fabrikatnamen raus, Kriterien bleiben',
    long: 'Liest Ausschreibungstexte von Herstellern als Text, aus den Dateien im Baustein oder vom Eingang. Herstellernamen werden mit Grund markiert, Kennwerte mit Fundstelle. Dann werden Fabrikat- und Markennamen entfernt. Ein angehakter Name bleibt mit der eigenen Gleichwertigkeitsformulierung, die nie doppelt angehängt wird. Ein entfernter Name ohne Kriterien wird gezählt und gemeldet. Eine Fabrikatsvorgabe entsteht nur durch einen Haken des Planers.',
  },
  status: 'ready',
  phase: 'produkte',
  inputs: ['text', 'list'],
  outputs: ['text'],
  files: { inputs: [{ label: 'Text', format: 'dokument' }], outputs: [] },
  // NE7: its page by the one rule has one step (what arrived, nothing to decide on the page, the texts out).
  steps: ['Neutralisieren'],
  contains: [
    'Mehrere Texte je Baustein',
    'Farbe und Verbrauch sind keine Kriterien',
    'Haken je Name in der Baustein-Einstellung',
    'Gleichwertig-Formulierung ist Projekteinstellung, leer gemeldet',
    'Name ohne Kriterien wird gemeldet',
  ],
});
