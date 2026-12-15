import { importGaeb } from '@lv-studio/gaeb';
import { readX84X86AsLv } from '@lv-studio/rueckimport';
import { gaebOldHint } from './areas/quality.js';
import { asText } from './runner-helpers.js';
import type { BlockFile, ReadLv } from './runners.js';

/**
 * A GAEB file read as an LV, tagged as read so it never becomes the project's LV by itself
 * (`generatedLvs`). X81–X83 through `importGaeb`, X84/X86 through the Rückimport's adapter, marked
 * as a draft — the same two readers as the Referenz-LVs, never a third. GAEB 90/2000 and
 * `lvstudio-lv/1` are refused with the reason. A missing quantity stays missing (`quantityMissing`).
 * The LV carries its file, so a block behind that reads GAEB takes it from the `lv` wire (KA3).
 * Used by IN (a GAEB file loaded there) and by „LV lesen“ while a project still has it.
 */
export function readGaebLv(file: BlockFile): ReadLv {
  const text = asText(file);
  const old = gaebOldHint(file.name, text);
  if (old) throw new Error(`${file.name}: ${old}`);
  if (text.trimStart().startsWith('{')) {
    throw new Error(
      /"format"\s*:\s*"lvstudio-lv\/1"/.test(text)
        ? `${file.name}: lvstudio-lv/1 ist das Ausgabeformat für andere Werkzeuge; LV-Studio liest es noch nicht. Bitte eine GAEB-Datei laden.`
        : `${file.name}: keine GAEB-Datei.`,
    );
  }
  let read: ReturnType<typeof importGaeb>;
  let draft: string | null = null;
  try {
    const x = readX84X86AsLv(text, file.name);
    read = x?.lv ?? importGaeb(text, file.name);
    draft = x?.hinweis ?? null;
  } catch (error) {
    throw new Error(`${file.name}: ${error instanceof Error ? error.message : 'nicht lesbar.'}`);
  }
  const missing = new Set(read.missingQuantity);
  const phase = /\.x8([46])$/i.exec(file.name)?.[1];
  return {
    kind: 'gaeb-lv',
    datei: file.name,
    titles: read.titles,
    positions: read.positions.map((p) => (missing.has(p.key) ? { ...p, quantityMissing: true } : p)),
    ...(read.outlineTexts && read.outlineTexts.length > 0 ? { outlineTexts: read.outlineTexts } : {}),
    bericht: [
      draft
        ? `${read.positions.length} Positionen aus ${file.name}${phase ? ` (X8${phase})` : ''}.`
        : `${read.positions.length} Positionen aus ${file.name} (X${read.phase}, GAEB ${read.version}).`,
      ...(draft ? [draft] : []),
      ...read.warnings,
    ],
    file: { name: file.name, inhalt: file.inhalt },
  };
}
