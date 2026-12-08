import type { PortKind } from './catalogue.js';

/**
 * What a file loaded at IN is (KA3, decision 7): the file decides the Datenart, the planner never
 * chooses it. A table (xlsx, CSV) is always a Liste; an IFC file a Modell; a GAEB file an LV; a PDF
 * a Dokument; only a file with its own identifier brings its Datenart (`bauablauf-plan/1` →
 * Termine, `lvstudio-positionen/1` → Positionen).
 */

/** The sentence IN refuses a file with: it names the formats IN reads. */
export const IN_READS =
  'IN liest Tabellen (xlsx, CSV), IFC-Modelle, GAEB-Dateien (X81–X86), PDF, Bauablaufpläne (bauablauf-plan/1) und Positionsdateien (lvstudio-positionen/1).';

/**
 * The Datenart of a file by its name and, for JSON, its identifier (`head`: the start of its text);
 * `null` for a file IN does not read.
 */
export function kindOfFile(name: string, head?: string): PortKind | null {
  const n = name.trim().toLowerCase();
  if (/\.(xlsx|xlsm|csv)$/.test(n)) return 'list';
  if (/\.ifc$/.test(n)) return 'model';
  if (/\.x8[1-6]$/.test(n)) return 'lv';
  if (/\.pdf$/.test(n)) return 'pdf';
  if (/\.json$/.test(n)) {
    const text = head ?? '';
    if (/"format"\s*:\s*"bauablauf-plan\/1"/.test(text)) return 'termine';
    if (/"format"\s*:\s*"lvstudio-positionen\/1"/.test(text)) return 'positions';
  }
  return null;
}

/** Why IN refuses `name`, in German, or `null` when it reads it. */
export function inRefusal(name: string, head?: string): string | null {
  return kindOfFile(name, head) ? null : `„${name}“ kann IN nicht lesen. ${IN_READS}`;
}
