import { type Scene, sceneStatistics } from '@lv-studio/bim-ansicht';
import { valuesOf } from '@lv-studio/workflow';
import {
  globalIdsFromFindings,
  globalIdsFromTable,
  type IfcHighlightReport,
  type IfcViewPayload,
  sceneFrom,
} from '../areas/ifc-view.js';
import { report, textFrom } from '../areas/ifc-view-run.js';
import { tagged } from '../areas/typen.js';
import { listenAt, listeTable } from '../liste-read.js';
import type { BimFindings } from '../runners.js';
import { defineBehaviour } from './behaviour.js';

export const ifcAnsichtBehaviour = defineBehaviour('ifc-ansicht', {
  kind: 'planning',
  wireFrom: ['bim-pruefung', 'modell-liste'],
  runner: (context) => ({ instance, inputs }) => {
    const kept = (context.fileList?.(instance.id) ?? []).at(-1);
    const state = context.state?.();
    // A model on the file port first, then the file the block holds, then the loaded one.
    const atWire = valuesOf<{ name: string; model: unknown; text?: string }>(inputs, 'model')
      .map((m) =>
        typeof m.model === 'string'
          ? { name: m.name, text: m.model }
          : m.text !== undefined
            ? { name: m.name, text: m.text }
            : null,
      )
      .find((m) => m !== null);
    const source =
      atWire ??
      (kept
        ? { name: kept.name, text: textFrom(kept) }
        : (state?.ifcSource ?? null));
    if (!source) throw new Error('Kein IFC-Modell im Baustein geladen.');
    let scene: Scene;
    try {
      scene = sceneFrom(source.name, source.text);
    } catch (error) {
      throw new Error(
        `„${source.name}“ ist nicht lesbar: ${error instanceof Error ? error.message : 'unbekannt'}`,
      );
    }
    const highlights: IfcHighlightReport[] = [];
    for (const b of tagged<BimFindings>(valuesOf(inputs, 'findings'), 'bim-pruefung')) {
      highlights.push(
        report(
          scene,
          `${b.block === 'modellvergleich' ? 'Modellvergleich' : 'BIM-Prüfung'}: ${b.bericht.regelsatz}`,
          globalIdsFromFindings(b),
        ),
      );
    }
    for (const l of listenAt(inputs)) {
      const ids = globalIdsFromTable(listeTable(l));
      // A list without a GlobalId column points at nothing — said, not skipped.
      highlights.push(
        ids === null
          ? {
              source: `${l.note} (keine Spalte GlobalId)`,
              globalIds: 0,
              drawn: [],
              notDrawable: [],
              unknown: [],
            }
          : report(scene, l.note, ids),
      );
    }
    const payload: IfcViewPayload = {
      kind: 'ifc-ansicht',
      block: instance.id,
      datei: source.name,
      schema: scene.schema,
      statistik: sceneStatistics(scene),
      geschosse: scene.storeys,
      hervorhebungen: highlights,
    };
    // Not on a wire (the block has no output): reachable through `modulErgebnisse`.
    return { list: [payload] };
  },
});
