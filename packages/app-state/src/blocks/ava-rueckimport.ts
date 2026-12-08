import { priceLocks } from '@lv-studio/core';
import {
  readAvaFile,
  compare as rueckimportVergleiche,
  apply,
  type ReimportOptions,
  type ReimportDecision as RueckimportEntscheidung,
} from '@lv-studio/rueckimport';
import { oneHeldFile, textOf, lvFrom } from '../module-results-run.js';
import type { ReimportPayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const avaRueckimportBehaviour = defineBehaviour('ava-rueckimport', {
  wireFrom: ['lv'],
  /**
   * One AVA file against the LV. Options (`optionen`: preise/mengen/texte,
   * default prices only) and per-row decisions (`entscheidungen`) are block
   * config; the payload carries what applying *would* do. Prices that are
   * the planner's (`preisSperren` of core) become conflicts.
   */
  runner: (context) => ({ instance, inputs }) => {
    const file = oneHeldFile(context, instance.id, instance.config, 'AVA-Datei (X82/X84/X86)');
    const read = readAvaFile(textOf(file), file.name);
    if (!read.ok) throw new Error(read.fehler);
    const { positions } = lvFrom(inputs, context);
    if (positions.length === 0) throw new Error('Kein LV zum Abgleich vorhanden.');
    // Pairs the planner confirmed for this file earlier; the file name is the source.
    const saved = (context.state?.().assignments ?? []).filter((g) => g.quelle === read.datei.dateiName);
    const comparison = rueckimportVergleiche(positions, read.datei, saved);
    const preview = apply({
      lvPositionen: positions,
      vergleich: comparison,
      optionen: (instance.config.optionen ?? {}) as Partial<ReimportOptions>,
      entscheidungen: (instance.config.entscheidungen ?? {}) as Record<
        string,
        RueckimportEntscheidung
      >,
      jetzt: context.now?.() ?? new Date().toISOString(),
      preisSperren: priceLocks(positions),
    });
    const payload: ReimportPayload = {
      kind: 'rueckimport',
      block: instance.id,
      datei: read.datei,
      vergleich: comparison,
      vorschau: preview,
      findings: preview.konflikte,
    };
    return { findings: [payload] };
  },
});
