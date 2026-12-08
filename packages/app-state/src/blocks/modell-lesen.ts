import { parseSpf } from '@lv-studio/bim';
import { asText, configText, heldFile, modelFor } from '../runner-helpers.js';
import type { IfcModelSource, ModelReadPayload } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

export const modellLesenBehaviour = defineBehaviour('modell-lesen', {
  /**
   * „Modell lesen“: the IFC file the block holds, parsed by the one IFC reader (`parseSpf`), or —
   * without one — the model the app has loaded (`modelFor`). Handed on the `model` wire; rooms
   * are not mapped here, that stays the BIM block's.
   */
  runner: (context) => ({ instance }) => {
    const file = heldFile(context, instance.id, instance.config, /\.ifc$/i, 'IFC-Dateien');
    let source: IfcModelSource;
    if (file) {
      const text = asText(file);
      try {
        source = { name: file.name, model: parseSpf(text), text };
      } catch (error) {
        throw new Error(`${file.name}: ${error instanceof Error ? error.message : 'nicht lesbar.'}`);
      }
    } else {
      source = modelFor(context, configText(instance.config, 'modell'));
    }
    const model = typeof source.model === 'string' ? parseSpf(source.model) : source.model;
    const report: ModelReadPayload = {
      kind: 'modell-gelesen',
      block: instance.id,
      datei: source.name,
      schema: model.schema,
      objekte: model.entities.size,
    };
    return { model: [{ ...source, model }], list: [report] };
  },
});
