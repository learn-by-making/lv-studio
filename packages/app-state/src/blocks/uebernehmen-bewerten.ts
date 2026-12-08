import { type Selection, structureFrom, STANDARD_OZ_MASK } from '@lv-studio/lv-vergleich';
import { chosenEntries, chosenEntryIds, libraryProposals } from '../areas/templates-run.js';
import { configText, neutraliserFor, equivalencePhrase } from '../module-results-run.js';
import type { StructureResult } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const uebernehmenBewertenBehaviour = defineBehaviour('uebernehmen-bewerten', {
  wireTo: ['lv'],
  /**
   * Two sources, either or both:
   * - the selection (config `auswahl`, built with `markieren()`) becomes a Gliederung: positions
   *   with an **empty quantity** (`mengeFehlt`), no price, numbered by the mask (config `maske`,
   *   default 1.01.0010);
   * - the entries chosen from the Vorlagenbibliothek of the Eigene Einstellungen (config
   *   `eintraege`, entry ids; KA2.7, what the retired Vorlagenbibliothek block did) become
   *   proposals without quantity or price, their text blocks go on `text`.
   * The `lv` block merges them like every other proposal.
   */
  runner: (context) => ({ instance }) => {
    const selection = instance.config.auswahl as Selection | undefined;
    const marked = !!selection && Array.isArray(selection.eintraege) && selection.eintraege.length > 0;
    const ids = chosenEntryIds(instance.config);
    if (!marked && ids.length === 0) {
      throw new Error('Noch keine Position markiert (übernehmen, prüfen, verwerfen) und keine Vorlage aus der Vorlagenbibliothek gewählt.');
    }
    const library = ids.length > 0 ? libraryProposals(chosenEntries(ids, context.state?.().library)) : null;
    const fromLibrary = {
      ...(library && library.result.proposals.length > 0 ? { positions: [library.result] } : {}),
      ...(library && library.texte.length > 0 ? { text: library.texte } : {}),
    };
    if (!marked) return fromLibrary;
    const name = Array.isArray(instance.config.nennen)
      ? (instance.config.nennen as unknown[]).filter((n): n is string => typeof n === 'string')
      : [];
    const structure = structureFrom(
      selection,
      configText(instance.config, 'maske') ?? STANDARD_OZ_MASK,
      {
        neutralise: neutraliserFor(equivalencePhrase(context, instance.config), name),
      },
    );
    if (structure.proposals.length === 0) {
      if (library) return fromLibrary;
      throw new Error(
        structure.messages[0] ??
          `Nichts zu übernehmen: ${structure.open.length} offen, ${structure.discarded} verworfen.`,
      );
    }
    const result: StructureResult = {
      kind: 'gliederung',
      gliederung: structure,
      titles: structure.titles.map((t) => ({ key: t.key, name: t.name })),
      proposals: structure.proposals.map((p) => ({
        key: p.key,
        titleKey: p.titleKey,
        titleName: p.titleName,
        positionNumber: p.positionNumber,
        unit: p.unit,
        shortText: p.shortText,
        longText: p.longText,
        quantity: 0,
        mengeFehlt: true,
        unitPrice: null,
        contributions: [],
        skipped: p.skipped,
        formula: p.formula,
      })),
      warnings: [
        ...structure.open.map((o) => ({
          kind: 'vorlage-offen',
          text: `${o.oz} ${o.kurztext}: ${o.reason}`,
          hint: 'Nicht übernommen, bis der Planer entscheidet.',
        })),
        ...structure.messages.map((m) => ({ kind: 'vorlage', text: m, hint: '' })),
      ],
    };
    return { ...fromLibrary, positions: [result, ...(fromLibrary.positions ?? [])] };
  },
});
