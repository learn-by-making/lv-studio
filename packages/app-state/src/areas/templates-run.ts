import type { GenerationResult } from '@lv-studio/core';
import { type Position, parseOz, type Title } from '@lv-studio/lv-model';
import type { ProposalResult } from '@lv-studio/module-api';
import { type Entry, entryWithId, type Library, type MorphPlan, positionsOf } from '@lv-studio/vorlagen';
import { type Runners, valuesOf } from '@lv-studio/workflow';
import type { ModuleContext } from '../module-results.js';
import type { LibraryResult, TemplateTextPayload } from './templates.js';

/*
 * What the runners of Übernehmen, the retired Vorlagenbibliothek and LV-Morph
 * (`blocks/uebernehmen-bewerten.ts`, `vorlagenbibliothek.ts`, `lv-morph.ts`) need, and `morphPlanFrom`, which the store actions in templates.ts share. A leaf:
 * templates.ts reaches blocks/index.ts at runtime (through kette.ts), so a block file that imported
 * these from there would close a cycle.
 */

export function morphPlanFrom(config: Record<string, unknown>): MorphPlan | null {
  const p = config.plan as MorphPlan | undefined;
  return p && typeof p.quellMaske === 'string' && Array.isArray(p.titel) ? p : null;
}

/** The LV on the wire, else the project's own. */
export function lvFrom(
  inputs: Parameters<Runners[string]>[0]['inputs'],
  context: ModuleContext,
): { titles: Title[]; positions: Position[] } {
  const lv = valuesOf<GenerationResult>(inputs, 'lv');
  if (lv.length > 0) {
    return { titles: lv.flatMap((e) => e.titles), positions: lv.flatMap((e) => e.positions) };
  }
  return { titles: [...(context.existingTitles ?? [])], positions: [...context.existing] };
}

/** The library entry ids a block chose (config `eintraege`); empty without any. */
export function chosenEntryIds(config: Record<string, unknown>): string[] {
  return Array.isArray(config.eintraege) ? (config.eintraege as unknown[]).filter((x): x is string => typeof x === 'string') : [];
}

/**
 * The chosen entries of the own Vorlagenbibliothek (Eigene Einstellungen), in the order chosen.
 * Throws the German reason when the library cannot be reached or an entry is gone: an entry is
 * never left out silently.
 */
export function chosenEntries(ids: readonly string[], library: Library | undefined): Entry[] {
  if (!library) throw new Error('Keine Vorlagenbibliothek erreichbar.');
  return ids.map((id) => {
    const e = entryWithId(library, id);
    if (!e) throw new Error(`„${id}“ ist nicht (mehr) in der Bibliothek.`);
    return e;
  });
}

export function libraryProposals(entries: readonly Entry[]): {
  result: LibraryResult;
  texte: TemplateTextPayload[];
} {
  const titles = new Map<string, string>();
  const proposals: ProposalResult['proposals'][number][] = [];
  const warnings: ProposalResult['warnings'][number][] = [];
  const texts: TemplateTextPayload[] = [];
  const awarded = new Set<string>();
  for (const e of entries) {
    if (e.inhalt.art === 'textbaustein') {
      texts.push({ kind: 'vorlage-text', eintrag: e.id, titel: e.titel, text: e.inhalt.text });
      continue;
    }
    for (const p of positionsOf(e)) {
      if (p.art === 'text') {
        texts.push({
          kind: 'vorlage-text',
          eintrag: e.id,
          titel: `${e.titel} ${p.oz}`.trim(),
          text: [p.kurztext, p.langtext].filter(Boolean).join('\n'),
        });
        continue;
      }
      if (p.art !== 'normal') {
        warnings.push({
          kind: 'vorlage-positionsart',
          text: `${p.oz} ${p.kurztext}: Positionsart „${p.art}“ reist im Vorschlag nicht mit`,
          hint: 'Einzeln mit „Aus Bibliothek einfügen“ übernehmen, dann bleibt die Positionsart.',
        });
      }
      for (const h of e.produktHinweise.filter((x) => x.stelle === p.oz)) {
        warnings.push({
          kind: 'vorlage-produkt',
          text: `${p.oz} ${p.kurztext}: ${h.art === 'pruefung' ? 'Produktname' : 'Verdacht auf Produktnamen'} ${h.namen.join(', ')}`,
          hint: 'Nicht entfernt — neutralisieren oder bewusst ausschreiben.',
        });
      }
      const parts = parseOz(p.oz);
      const titleKey = p.titel || parts?.title || '01';
      titles.set(titleKey, p.titelName || titles.get(titleKey) || titleKey);
      let key = `bibliothek:${e.stamm}:${p.oz || p.kurztext}`;
      for (let i = 2; awarded.has(key); i += 1) key = `bibliothek:${e.stamm}:${p.oz}#${i}`;
      awarded.add(key);
      proposals.push({
        key,
        titleKey,
        titleName: p.titelName || titleKey,
        positionNumber: parts?.position ?? String((proposals.length + 1) * 10).padStart(4, '0'),
        unit: p.einheit,
        shortText: p.kurztext,
        longText: p.langtext,
        quantity: 0,
        mengeFehlt: true,
        unitPrice: null,
        contributions: [],
        skipped: ['Menge offen — aus der Vorlagenbibliothek, nicht gesetzt (keine 0)'],
        formula: `aus Bibliothek ${e.titel}${p.oz ? ` ${p.oz}` : ''}, Fassung ${e.fassung}`,
      });
    }
  }
  return {
    result: {
      kind: 'bibliothek',
      entries: entries.map((e) => e.id),
      titles: [...titles].map(([key, name]) => ({ key, name })),
      proposals,
      warnings,
    },
    texte: texts,
  };
}
