import type { GenerationResult } from '@lv-studio/core';
import type { Position, Title } from '@lv-studio/lv-model';
import type { ReferenceProduct } from '@lv-studio/produkte';
import { docxLv, excelLv, type LvData } from '@lv-studio/qualitaet';
import { type Bundle, valuesOf } from '@lv-studio/workflow';
import type { ModuleContext, ReferenceProductsPayload } from '../module-results.js';
import { productPayloadsAt } from '../liste-read.js';
import { tagged } from './typen.js';

/*
 * What the runners of Qualitätsprüfung and Normverweise (`blocks/lv-qualitaet.ts`, `normverweise.ts`)
 * and the LV Ausgabe share with the store actions in quality.ts. In a file of
 * its own, which the package's index does not export, so these helpers stay out of its public API.
 */

export function lvFrom(inputs: Bundle, context: ModuleContext): { titles: Title[]; positions: Position[] } {
  const lv = valuesOf<GenerationResult>(inputs, 'lv');
  if (lv.length > 0) {
    return {
      titles: lv.flatMap((e) => e.titles),
      positions: lv.flatMap((e) => e.positions),
    };
  }
  return { titles: [...(context.existingTitles ?? [])], positions: [...context.existing] };
}

export function referenceProductsFromRun(context: ModuleContext, inputs: Bundle): ReferenceProduct[] {
  // A Leitfabrikat list on the wire first (optional input, as for the
  // Produktcheck); else the one the same Spur read in its last run; else
  // „nicht geprüft" says so.
  const atWire = productPayloadsAt(inputs);
  if (atWire.length > 0) return atWire.flatMap((p) => p.liste);
  const e = context.state?.().moduleResults.leitfabrikate ?? [];
  return tagged<ReferenceProductsPayload>(e, 'leitfabrikate').flatMap((p) => p.liste);
}

export function fileName(name: string, ending: string): string {
  return `${name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'LV'}${ending}`;
}

/**
 * The Excel-LV of an LV (unpriced with the marker line, or priced), or null without positions. One
 * writer for the page's button (`exportExcelLv`), „Schreiben“ and the result files of „LV ausgeben“.
 */
export function excelLvFile(
  lv: LvData,
  options: { prices?: boolean; longText?: boolean } = {},
): { name: string; bytes: Uint8Array; hints: string[] } | null {
  if (lv.positions.every((x) => x.flags.isRemoved)) return null;
  const withPrice = options.prices === true;
  const r = excelLv(lv, { preise: withPrice ? 'mit' : 'ohne', langtexte: options.longText !== false });
  return { name: fileName(withPrice ? `${lv.name} bepreist` : lv.name, '.xlsx'), bytes: r.bytes, hints: r.hinweise };
}

/** The Word-LV of an LV, or null without positions; one writer, as for `excelLvFile`. */
export function wordLvFile(
  lv: LvData,
  options: { prices?: boolean; longText?: boolean } = {},
): { name: string; bytes: Uint8Array } | null {
  if (lv.positions.every((x) => x.flags.isRemoved)) return null;
  return {
    name: fileName(lv.name, '.docx'),
    bytes: docxLv(lv, { preise: options.prices === true ? 'mit' : 'ohne', langtexte: options.longText !== false }),
  };
}

/** The own lists (Normenliste, Nebenleistungs-Listen) the store holds; empty without one. */
export function ownListsOf(context: ModuleContext) {
  const s = context.state?.();
  return { normen: s?.ownStandards ?? [], neben: s?.ownAncillaryServices ?? [] };
}
