/**
 * Blocks that hold exactly one file: loading another replaces it, whatever its name
 * (`blockFileLoad` in app-state). Such a block is **one source** for the Stände of its input
 * (gbn/19, `SourceRef` without `file`); every other block keeps one file per name, and each name is
 * a source of its own.
 */
export const SINGLE_FILE_BLOCKS: ReadonlySet<string> = new Set([
  'kostenberechnung-lesen',
  'leitfabrikat-liste',
  'ava-rueckimport',
  'pdf-kommentare',
]);
