import type { GenerationResult } from '@lv-studio/core';
import { type ComparedLv, compareLv, comparisonFindings, standardThresholds } from '@lv-studio/lv-vergleich';
import { plugRoleOf, valuesOf } from '@lv-studio/workflow';
import { lvStateFrom, heldFilesOf, lvStateFromFile, configText } from '../module-results-run.js';
import type { ModuleFile, LvComparisonPayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const lvVergleichBehaviour = defineBehaviour('lv-vergleich', {
  wireFrom: ['lv'],
  /**
   * Two LVs side by side. Candidates are the LVs on the wire and the GAEB files the block holds
   * (Vorlage before Fremd-LV). An LV read from a file (IN reads GAEB as an LV, NE8.4) is a candidate of its
   * own under its file's name; the LVs without a file (the project's own LV) are one, `lv` („Eigenes LV“).
   * Exactly two, or the config names them (`links`, `rechts`: a file name or `lv`) — the first two of a
   * longer list are not „the" two. Every difference goes out as a Befund (`comparisonFindings`).
   */
  runner: (context) => ({ instance, inputs }) => {
    const candidates = new Map<string, () => ComparedLv>();
    const atWire = valuesOf<GenerationResult & { datei?: unknown }>(inputs, 'lv');
    const own = atWire.filter((e) => typeof e.datei !== 'string');
    if (own.length > 0) {
      candidates.set('lv', () =>
        lvStateFrom(
          context.lvName ?? 'Eigenes LV',
          own.flatMap((e) => e.titles),
          own.flatMap((e) => e.positions),
        ),
      );
    }
    // NE14: the LV whose plug at IN has the Rolle Vergleich is the right side.
    const compared: string[] = [];
    for (const e of atWire) {
      if (typeof e.datei !== 'string' || candidates.has(e.datei)) continue;
      const name = e.datei;
      candidates.set(name, () => lvStateFrom(name, e.titles, e.positions));
      if (plugRoleOf(e) === 'vergleich') compared.push(name);
    }
    const rank = (d: ModuleFile) => (d.rolle === 'vorlage' ? 0 : d.rolle === 'fremd' ? 1 : 2);
    for (const d of [...heldFilesOf(context, instance.id)].sort((a, b) => rank(a) - rank(b))) {
      if (!candidates.has(d.name)) candidates.set(d.name, () => lvStateFromFile(d));
    }
    const linksName = configText(instance.config, 'links');
    const rechtsName = configText(instance.config, 'rechts');
    let pair: [string, string];
    const others = [...candidates.keys()].filter((k) => !compared.includes(k));
    if (linksName !== undefined && rechtsName !== undefined) {
      pair = [linksName, rechtsName];
    } else if (compared.length === 1 && others.length === 1) {
      pair = [others[0] as string, compared[0] as string];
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
      findings: comparisonFindings(comparison),
    };
    return { findings: [payload] };
  },
});
