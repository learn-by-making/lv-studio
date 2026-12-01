/**
 * The marker for tables this package hands out to be filled in and sent back.
 *
 * The takeoff templates of `packages/template` belong to the same family
 * (`# lv-studio-Vorlage gbn-vorlage/1 · …`) and carry a rule fingerprint; only
 * `recogniseTemplate()` reads that fingerprint. Ours describes a table shape:
 *
 *   `# lv-studio-Vorlage wandler/1 · lv · <Name>`
 *
 * It sits in the first cell of the first row. On the way back
 * `erkenneVorlage()` finds it in the first rows, the header is then the first
 * row below it that is not a `#` note, and the columns are taken by their
 * keys rather than guessed.
 */

import type { TemplateIdentifier } from './types.js';

export const CONVERTER_MARKER = '# lv-studio-Vorlage';
export const CONVERTER_TEMPLATE_VERSION = 'wandler/1';

export function markerRow(kindWord: string, name?: string): string {
  return [`${CONVERTER_MARKER} ${CONVERTER_TEMPLATE_VERSION}`, kindWord, name ?? '']
    .filter((part) => part.trim() !== '')
    .join(' · ');
}

/** The marker in the first `bis` rows, or `null`. */
export function detectTemplate(
  rows: readonly (readonly string[])[],
  until = 12,
): (TemplateIdentifier & { zeilenIndex: number }) | null {
  for (let index = 0; index < Math.min(rows.length, until); index += 1) {
    const first = (rows[index]?.[0] ?? '').trim();
    if (!first.startsWith(CONVERTER_MARKER)) continue;
    const parts = first.split('·').map((part) => part.trim());
    const headRow = (parts[0] ?? '').slice(CONVERTER_MARKER.length).trim();
    return {
      version: headRow || CONVERTER_TEMPLATE_VERSION,
      art: parts[1] ?? '',
      zeile: first,
      zeilenIndex: index,
    };
  }
  return null;
}
