import type { GenerationResult } from '@lv-studio/core';
import { type ComparedLv, compareLv, standardThresholds } from '@lv-studio/lv-vergleich';
import { valuesOf } from '@lv-studio/workflow';
import { lvStateFrom, heldFilesOf, lvStateFromFile, configText } from '../module-results-run.js';
import type { ModuleFile, LvComparisonPayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const lvVergleichBehaviour = defineBehaviour('lv-vergleich', {
  wireFrom: ['lv'],
  /**
   * Two LVs side by side. Candidates are the LV on the wire („Eigenes LV")
   * and the GAEB files the block holds (Vorlage before Fremd-LV). Exactly
   * two, or the config names them (`links`, `rechts`: a file name or
   * `lv`) — the first two of a longer list are not „the" two.
   */
  runner: (context) => ({ instance, inputs }) => {
    const candidates = new Map<string, () => ComparedLv>();
    const lv = valuesOf<GenerationResult>(inputs, 'lv');
    if (lv.length > 0) {
      candidates.set('lv', () =>
        lvStateFrom(
          context.lvName ?? 'Eigenes LV',
          lv.flatMap((e) => e.titles),
          lv.flatMap((e) => e.positions),
        ),
      );
    }
    const rank = (d: ModuleFile) => (d.rolle === 'vorlage' ? 0 : d.rolle === 'fremd' ? 1 : 2);
    for (const d of [...heldFilesOf(context, instance.id)].sort((a, b) => rank(a) - rank(b))) {
      candidates.set(d.name, () => lvStateFromFile(d));
    }
    const linksName = configText(instance.config, 'links');
    const rechtsName = configText(instance.config, 'rechts');
    let pair: [string, string];
    if (linksName !== undefined && rechtsName !== undefined) {
      pair = [linksName, rechtsName];
    } else if (candidates.size === 2) {
      pair = [...candidates.keys()] as [string, string];
    } else if (candidates.size < 2) {
      throw new Error(
        'Zum Vergleich braucht es zwei LVs (eigenes LV am Eingang und/oder GAEB-Dateien).',
      );
    } else {
      throw new Error(
        `${candidates.size} LVs vorhanden (${[...candidates.keys()].join(', ')}) — im Baustein links und rechts wählen.`,
      );
    }
    if (pair[0] === pair[1]) throw new Error('Links und rechts ist dasselbe LV.');
    const [links, rechts] = pair.map((name) => {
      const load = candidates.get(name);
      if (!load) throw new Error(`„${name}“ ist nicht geladen.`);
      return load();
    }) as [ComparedLv, ComparedLv];
    const comparison = compareLv(links, rechts, standardThresholds());
    const payload: LvComparisonPayload = {
      kind: 'lv-vergleich',
      vergleich: comparison,
      findings: comparison.pairs.filter((p) => p.status !== 'gleich'),
    };
    return { findings: [payload] };
  },
});
