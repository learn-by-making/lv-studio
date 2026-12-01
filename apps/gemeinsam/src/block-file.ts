/**
 * A picked file as a Baustein holds it: the one rule for every place that loads a file into a block
 * (before, five helpers had five rules).
 *
 * Formats whose encoding the format itself fixes and that the engine reads as text go in as text:
 * plain text and Markdown, GAEB DA XML (X81–X89), XML, IDS, IFC (STEP) and JSON. Everything else goes
 * in as bytes — tables, PDFs, mails, CSV and GAEB 90 (D8x), whose code page a reader can only detect
 * from the bytes; every reader of a Baustein's file takes bytes and decodes them itself. The original
 * bytes always go along (`blockFileOf`), so the project folder gets the file as it was.
 */
import { type BlockFile, blockFileOf } from '@lv-studio/app-state';

/** The kinds a Baustein holds as text. */
export const BLOCK_FILE_TEXT = /\.(txt|md|x8\d|xml|ids|ifc|json)$/i;

/** A picked file as a Baustein holds it, with its original bytes kept for the project folder. */
export function asBlockFile(f: File, role?: string): Promise<BlockFile> {
  return blockFileOf(f, BLOCK_FILE_TEXT, role || undefined);
}
