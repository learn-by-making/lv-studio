/**
 * Where a produced file goes in the project folder.
 *
 * What LV-Studio writes follows the same rule as what it loads: first the Gewerk, then the place in
 * the phase. An LV file (GAEB, PDF, XLSX, CSV, Word, the files of the Ausgabe-Bausteine) lies in
 * `<Gewerk>/1_Ausschreibung/LV/<Datum_Fassung>/`; a rule set export and the Messliste lie in
 * `<Gewerk>/1_Ausschreibung/Mengenermittlung`. `herkunft.json` (which project state a file came from)
 * lies beside its output. There is no folder for sent files: „versendet“ is a
 * fact in the record, not a place.
 *
 * Pure: the caller hands over the bytes and the facts it has; `planFiling` decides the path and
 * never replaces a file that is there.
 */
import { splitFileName } from './input-name.js';
import type { FilingEntry } from './layout.js';

/** The two places a produced file can go. */
export type OutputPlace = 'lv' | 'mengenermittlung';

/**
 * The Fassung word of the LV folder: one folder per day for everything the app wrote, whatever it
 * was for (a draft, a file sent, an interface file — that is in the record, not in the place).
 */
export const OUTPUT_VERSION = 'Export';

/** The provenance file beside the outputs. */
export const LINEAGE_FILE = 'herkunft.json';

/** One file the app produced. */
export interface ProducedOutput {
  place: OutputPlace;
  /** The file's name as the exporter made it, with its extension. */
  fileName: string;
  bytes: Uint8Array;
  /** When it was produced (ISO): the date of the Fassung folder. */
  producedAt: string;
  /** The Gewerk of the open Spur; without one the file lies under `Projektweit`. */
  trade?: string;
  lotNo?: string;
  /** The Spur that produced it, recorded as its use. */
  track?: string;
}

/** The `FilingEntry` for a produced file. Its own name stays (made safe by the Ablage's name rule). */
export function outputFilingEntry(o: ProducedOutput): FilingEntry {
  const { stem, ext } = splitFileName(o.fileName);
  const trade = o.trade?.trim() || undefined;
  return {
    art: o.place,
    ...(trade ? { gewerk: trade } : {}),
    ...(trade && o.lotNo?.trim() ? { losNr: o.lotNo.trim() } : {}),
    ...(o.track ? { spur: o.track, verwendetVon: [{ spur: o.track }] } : {}),
    phase: 'export',
    name: stem.trim() || o.fileName,
    dateiname: stem.trim() || o.fileName,
    endung: ext,
    ...(o.place === 'lv' ? { fassung: OUTPUT_VERSION } : {}),
    eingang: o.producedAt,
    quelle: 'erzeugt',
    bytes: o.bytes,
  };
}

/** The folder a file lies in: `a/b/c.pdf` → `a/b`. */
export function outputFolderOf(path: string): string {
  const i = path.lastIndexOf('/');
  return i < 0 ? '' : path.slice(0, i);
}

/** Where `herkunft.json` lies for an output at `path`: in the same folder. */
export function lineagePathBeside(path: string): string {
  const dir = outputFolderOf(path);
  return dir ? `${dir}/${LINEAGE_FILE}` : LINEAGE_FILE;
}
