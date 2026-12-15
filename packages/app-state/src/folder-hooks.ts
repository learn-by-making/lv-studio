/**
 * Where the store reaches the project folder.
 *
 * The folder's logic (`project-folder.ts`) needs both stores — the engine's (`useStore`, the Stände)
 * and the stack's (`useStack`, the project id and the Ablage manifest) — and the stack store imports
 * the engine store. So the engine store does not import the folder; it calls these hooks, which
 * `project-folder.ts` fills when it is loaded. Without them (a test of the store alone) a loaded file
 * is simply not filed, which is also what happens without a connected folder.
 */
import type { OutputPlace } from '@lv-studio/ablage';
import type { SourceStand } from '@lv-studio/lv-model';

/** Where a produced file went in the project folder. */
export interface PlacedOutput {
  /** Its path inside the folder. */
  path: string;
  /** The folder it lies in (`<Gewerk>/1_Ausschreibung/LV/<Datum_Fassung>`): `OutputRecord.folder`. */
  folder: string;
  /** Its name there (made safe by the Ablage's name rule; a second one the same day gets `_F2`). */
  fileName: string;
  hints: string[];
}

/** What the folder holds for a Stand with a link. */
export type LinkedRead =
  | { state: 'kein-ordner' }
  | { state: 'fehlt'; path: string }
  | { state: 'geaendert'; path: string }
  | { state: 'vorhanden'; path: string; bytes: Uint8Array };

export interface FolderHooks {
  /** Is a folder connected to the open project? Without one nothing is filed, and nothing waits. */
  connected?: () => boolean;
  /** File the bytes of a loaded file for the open project's Stand `standId` and link them. */
  fileInput?: (standId: string, fileName: string, bytes: Uint8Array) => Promise<unknown>;
  /** Read the file a Stand is linked to, when it is there unchanged. */
  readLinked?: (stand: SourceStand) => Promise<LinkedRead>;
  /** „Projektordner verbinden“ for the open project (needs a click by the person). */
  connect?: () => Promise<boolean>;
  /** Forget the open project's folder in this browser. */
  disconnect?: () => Promise<void>;
  /** Write a produced file into the open project's folder; null when it did not go there. */
  fileOutput?: (place: OutputPlace, fileName: string, bytes: Uint8Array) => Promise<PlacedOutput | null>;
  /** Write `herkunft.json` beside the output at `outputPath`; its path, or null. */
  fileLineage?: (outputPath: string, text: string) => Promise<string | null>;
  /** A Vergabeeinheit was renamed: its folder in the project folder follows (when one is connected). */
  followRenames?: () => Promise<void>;
}

export const folderHooks: FolderHooks = {};

/** File a loaded file's bytes for its Stand, when a folder is connected; nothing otherwise. */
export async function fileLoadedInput(standId: string | null | undefined, fileName: string, bytes: Uint8Array | null | undefined): Promise<void> {
  if (!standId || !bytes || !folderHooks.fileInput || folderHooks.connected?.() === false) return;
  await folderHooks.fileInput(standId, fileName, bytes);
}

/* ------------------------------------------------- the original bytes of a block's file */

/** The bytes a block's file was read from, where the block holds it as text (`blockFileOf`). */
const originals = new WeakMap<object, Uint8Array>();

/** The original bytes recorded for a block's file object, if any. */
export function originalBytesOf(file: object): Uint8Array | undefined {
  return originals.get(file);
}

/**
 * A picked file as a block holds it — text (decoded as UTF-8, as `File.text()` does) or bytes — with
 * its original bytes kept beside it, so the project folder gets the file as it was and not its text
 * encoded again. `asText` says which kinds go in as text; the layouts' own rules apply
 * until they are made one.
 */
export async function blockFileOf(f: Blob & { name: string }, asText: boolean | RegExp, role?: string): Promise<{ name: string; inhalt: string | Uint8Array; rolle?: string }> {
  const bytes = new Uint8Array(await f.arrayBuffer());
  const text = typeof asText === 'boolean' ? asText : asText.test(f.name);
  const file = { name: f.name, inhalt: text ? new TextDecoder().decode(bytes) : bytes, ...(role ? { rolle: role } : {}) };
  if (text) originals.set(file, bytes);
  return file;
}
