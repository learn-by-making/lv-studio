/**
 * The linked project folder: app-state, nothing on
 * screen yet.
 *
 * One folder per project, chosen by the planner, kept in this browser by `ProjectStack.id`. It is
 * the Ablage: every loaded file is copied into it (`fileInput`, at each of the six entries through
 * `folderHooks`), named by the input naming rule and placed by `INPUT_FOLDERS`; the copy is linked
 * to its version (`SourceStand.file`, gbn/20) and noted in the Ablage manifest
 * (`stack.tools.filing.manifest`, the only list of the folder's files). The project file is saved
 * into `00_Projekt/projekt.lvstudio` with a backup per save (`saveProjectFile`). What the app
 * produces goes there too (`fileOutput`): an LV file into
 * `<Gewerk>/1_Ausschreibung/LV/<Datum_Fassung>/`, a rule set and the Messliste into
 * `<Gewerk>/1_Ausschreibung/Mengenermittlung`, `herkunft.json` beside them (`fileLineage`).
 *
 * Two records, each for one question: the manifest says what lies in the folder, `stand.file` says
 * which file a version is (`sha256` is the hash of the bytes copied, not the version's Datei-ID).
 *
 * Rules kept here:
 * - Nothing in the folder is overwritten or repaired. A file changed outside reads „geändert“ and is
 *   never loaded by itself; `loadChangedAsNewVersion` reads it through the normal entry of its source
 *   (a new version, a new copy, nothing recalculated). A file that is there is never
 *   replaced, only the project file and the Ablage's own directory files (`planFiling`'s `ersetzen`).
 * - A renamed Vergabeeinheit takes its folder along (`followTradeRenames`): each file copied, read
 *   back and compared, its original removed only after the manifest is written, the versions' links
 *   following; a file that cannot be moved stays where it is. This is the one deletion.
 * - The same content in `01_Grundlagen` lies there once: before filing there the manifest is asked
 *   for the SHA-256, and the existing path is linked.
 * - Without a connected folder nothing is filed, and a version has no link („nicht im Ordner“).
 * - The folder of one project never receives another project's files: every action asks whether the
 *   connected folder belongs to the open project.
 *
 * Folder actions run one after the other (`queued`), because each reads the manifest and writes it
 * back. Loading through an entry is not queued: the entry files through the queue itself.
 */
import { sha256 } from '@lv-studio/archive';
import {
  type CheckReport,
  checkFiling,
  DIRECTORY_FILES,
  type ExistingFile,
  type FilingEntry,
  type FilingPlan,
  type InputOrigin,
  inputFilingEntry,
  lineagePathBeside,
  MANIFEST_PATH,
  type Manifest,
  type ManifestFile,
  noteGone,
  noteUse,
  normalisePath,
  type OutputPlace,
  outputFilingEntry,
  outputFolderOf,
  planFiling,
  PROJECT_FILE,
  readManifest,
  renamedTrades,
  type CurrentTrade,
  type TradeRename,
  versionPath,
  writeManifest,
} from '@lv-studio/ablage';
import { appendLog, standNumber } from '@lv-studio/core';
import { activeStand, type LogKind, type SourceRef, type SourceStand, type StandFile } from '@lv-studio/lv-model';
import { FILE_EXTENSION, type ProjectStack, type Track } from '@lv-studio/stapel';
import { blockWithId, type Workflow } from '@lv-studio/workflow';
import { create } from 'zustand';
import { download } from './download.js';
import { inputNamePatternFor } from './file-names.js';
import { folderHooks, type LinkedRead, originalBytesOf, type PlacedOutput } from './folder-hooks.js';
import type { BlockFile } from './runners.js';
import { useStack } from './stack-store.js';
import { blockFileSource, sourceLabel, type StandResult } from './stands.js';
import { backupDelete } from './storage/backup-store.js';
import { type DirectoryHandle, type FolderEntry, type FolderStatus, ProjectFolder, projectFolder } from './storage/folder.js';
import { useStore } from './store.js';
import { base64ToBytes } from './kette.js';

/* ---------------------------------------------------------------- state */

/** What a linked version's file is in the folder; a version without a link is `nicht-im-ordner`. */
export type LinkState = 'vorhanden' | 'fehlt' | 'geaendert' | 'nicht-im-ordner';

/** The result of `checkLinked`. */
export interface LinkedCheck {
  /** When it ran (ISO). */
  at: string;
  /**
   * What lies at each path the check looked at (every path of the manifest and every linked path),
   * by lower-case path: the SHA-256 found, or null when the file is not there.
   */
  found: Record<string, string | null>;
  /** The state of every version with a link of the open Spur, by Stand id. */
  stands: Record<string, LinkState>;
  /** Files in the folder that the manifest does not know: shown, never touched („unbekannt“). */
  unknown: FolderEntry[];
  /** The Ablage's own comparison (`checkFiling`), with its sentence. */
  report: CheckReport | null;
}

export interface ProjectFolderState {
  /** The folder of the open project: none, connected, or known but waiting for one click. */
  status: FolderStatus;
  /** The folder's own name, when connected. */
  name: string | null;
  /** The last check, while connected. */
  check: LinkedCheck | null;
  /** The last thing worth saying (a refused write, a pattern that could not be used …). */
  message: string | null;
}

export const useProjectFolder = create<ProjectFolderState>(() => ({ status: 'kein', name: null, check: null, message: null }));

/** Can this browser connect a folder at all (Chrome, Edge; the desktop app)? */
export function folderSupported(): boolean {
  return ProjectFolder.supported;
}

/* ---------------------------------------------------------------- helpers */

const at = () => new Date().toISOString();
const keyOf = (p: string) => normalisePath(p).toLowerCase();
const stackNow = (): ProjectStack | null => useStack.getState().stack;

/** Is the connected folder the open project's? Every action asks this first. */
function connected(): boolean {
  return projectFolder.connectedFor(stackNow()?.id);
}

/**
 * How long one folder action may hold the queue (ms). A real folder can leave a call unanswered (a
 * permission, a write on a slow share); the next actions must not wait behind it for ever, or „erneut
 * prüfen“ silently does nothing. After the limit the queue goes on and the message says so; the
 * action itself is not cancelled.
 */
export const FOLDER_ACTION_LIMIT_MS = 20_000;
export const STUCK_MESSAGE = 'Eine Aktion im Projektordner hat nach 20 Sekunden nicht geantwortet. Die nächsten laufen weiter; „erneut prüfen“ zeigt den Stand.';

let queue: Promise<void> = Promise.resolve();
/**
 * Run folder actions one after the other: each reads the manifest and writes it back. An action
 * holds the queue at most `limit` ms (null: no limit, for a dialog the person answers).
 */
function queued<T>(fn: () => Promise<T>, limit: number | null = FOLDER_ACTION_LIMIT_MS): Promise<T> {
  let hand!: (p: Promise<T>) => void;
  const result = new Promise<T>((resolve) => {
    hand = resolve;
  });
  queue = queue.then(() => {
    const running = Promise.resolve().then(fn);
    hand(running);
    const settled = running.then(
      () => undefined,
      () => undefined,
    );
    if (limit === null) return settled;
    return new Promise<void>((release) => {
      const timer = setTimeout(() => {
        useProjectFolder.setState({ message: STUCK_MESSAGE });
        release();
      }, limit);
      void settled.then(() => {
        clearTimeout(timer);
        release();
      });
    });
  });
  return result;
}

/** Resolves when every folder action started so far is done (the sync entries file without waiting). */
export function folderIdle(): Promise<void> {
  return queue;
}

/** The Ablage manifest the project holds. */
export function manifestOf(stack: ProjectStack | null): Manifest | null {
  const m = (stack?.tools.filing as { manifest?: Manifest } | undefined)?.manifest;
  return m && Array.isArray(m.dateien) ? m : null;
}

/**
 * The folder's manifest into the project. Bookkeeping of the folder, not the planner's change: the
 * project's unsaved state stays as it is (a file loaded, which wrote it, has marked it already).
 */
function setManifest(manifest: Manifest): void {
  useStack.getState().aendere((s) => ({ ...s, tools: { ...s.tools, filing: { ...((s.tools.filing as object | undefined) ?? {}), manifest } } }), { edit: false });
}

/** The folder's own manifest, when it has a readable one: it is newer than the copy in a saved project. */
async function manifestFromFolder(): Promise<Manifest | null> {
  const bytes = await projectFolder.readFile(MANIFEST_PATH);
  if (!bytes) return null;
  const r = readManifest(new TextDecoder().decode(bytes));
  return r.ok ? r.manifest : null;
}

/**
 * The SHA-256 of a file in the folder. To keep a check fast a file is hashed only when its size
 * differs from the record or its modified time is later than when the tool filed it; otherwise the
 * record's checksum stands.
 */
async function shaOf(entry: FolderEntry, record: { sha256: string; bytes: number; abgelegt: string } | undefined): Promise<string | null> {
  if (record && entry.size === record.bytes && entry.modified <= Date.parse(record.abgelegt)) return record.sha256.toLowerCase();
  const bytes = await projectFolder.readFile(entry.path);
  return bytes ? (await sha256(bytes)).toLowerCase() : null;
}

/** What a source is for the table of folders. */
function originOf(source: SourceRef, workflow: Workflow | null): InputOrigin {
  if (source.kind !== 'bausteindatei') return { kind: source.kind };
  return { kind: 'bausteindatei', definition: workflow ? (blockWithId(workflow, source.block)?.block.definition ?? null) : null };
}

const baseName = (path: string) => path.split('/').pop() ?? path;

/* ---------------------------------------------------------------- carrying out a plan */

/** A file moved from one path of the folder to another (a renamed Vergabeeinheit). */
interface Move {
  von: string;
  nach: string;
}

/**
 * The copy half of a move: the original read and compared with its record, written at the target
 * (never over a file that lies there), read back and compared again. The target's modified time, or
 * why the file stays where it is.
 */
async function copyVerified(from: string, to: string, expected: string): Promise<number | string> {
  const bytes = await projectFolder.readFile(from);
  if (!bytes) return 'nicht lesbar';
  if ((await sha256(bytes)).toLowerCase() !== expected.toLowerCase()) return 'außerhalb von LV-Studio geändert';
  const w = await projectFolder.writeFile(to, bytes);
  if (!w) return `${to}: dort liegt schon eine Datei`;
  const back = await projectFolder.readFile(to);
  if (!back || (await sha256(back)).toLowerCase() !== expected.toLowerCase()) return `die Kopie in ${to} weicht ab`;
  return w.modified;
}

/** The manifest's lines with the moves that did not happen taken back: the file is where it was. */
function withoutMoves(lines: readonly ManifestFile[], notMoved: readonly Move[]): ManifestFile[] {
  if (notMoved.length === 0) return [...lines];
  const targets = new Set(notMoved.map((m) => keyOf(m.nach)));
  const back = new Map(notMoved.map((m) => [keyOf(m.von), m.nach]));
  return lines
    .filter((d) => d.entfernt || !targets.has(keyOf(d.pfad)))
    .map((d) => {
      const nach = back.get(keyOf(d.pfad));
      if (!d.entfernt || nach === undefined || !d.entfernt.grund.startsWith(`Verschoben nach ${nach}.`)) return d;
      const { entfernt: _undone, ...rest } = d;
      return rest;
    });
}

/** The links of every Spur's versions follow moved files (the open Spur's in the engine, the others' in their content). */
function relink(moved: readonly Move[]): void {
  if (moved.length === 0) return;
  const to = new Map(moved.map((m) => [keyOf(m.von), m.nach]));
  const follow = (stands: readonly SourceStand[]): SourceStand[] | null => {
    let changed = false;
    const out = stands.map((s) => {
      const nach = s.file ? to.get(keyOf(s.file.path)) : undefined;
      if (!s.file || nach === undefined) return s;
      changed = true;
      return { ...s, file: { ...s.file, path: nach } };
    });
    return changed ? out : null;
  };
  let changed = false;
  const project = useStore.getState().project;
  const open = useStack.getState().activeTrack;
  const stands = project ? follow(project.stands) : null;
  if (project && stands) {
    useStore.setState({ project: { ...project, stands } });
    changed = true;
  }
  const tracks = (stackNow()?.tracks ?? []).filter((t) => t.id !== open && follow(storedStands(t)) !== null);
  if (tracks.length > 0) {
    const ids = new Set(tracks.map((t) => t.id));
    useStack.getState().aendere(
      (st) => ({ ...st, tracks: st.tracks.map((t) => (ids.has(t.id) ? { ...t, content: { ...(t.content as object), stands: follow(storedStands(t)) ?? storedStands(t) } } : t)) }),
      { edit: false },
    );
    changed = true;
  }
  // The links are part of the project file: it is unsaved until saved again.
  if (changed) useStore.setState({ dirty: true, saved: false });
}

/**
 * Carry out a plan through the handle: new files (never over a file that is there), the project file
 * and directory files replaced, the log appended, backups copied. The manifest's `abgelegt` of every
 * file written becomes the modified time the folder reports for it, so a later check can tell a
 * file changed outside from the tool's own write; the manifest is written last. Returns the manifest,
 * or the reason the plan stopped.
 */
async function carryOut(plan: FilingPlan): Promise<{ ok: true; manifest: Manifest } | { ok: false; reason: string }> {
  const replaceable = new Set([PROJECT_FILE, ...DIRECTORY_FILES].map(keyOf));
  const modified = new Map<string, number>();
  const moved: Move[] = [];
  const notMoved: (Move & { reason: string })[] = [];
  const emptied: string[] = [];
  for (const v of plan.vorgaenge) {
    if (v.art === 'ueberspringen') continue;
    if (v.art === 'ordner-entfernen') {
      emptied.push(v.pfad);
      continue;
    }
    if (v.art === 'verschieben') {
      const r = await copyVerified(v.von, v.nach, v.sha256);
      if (typeof r === 'string') notMoved.push({ von: v.von, nach: v.nach, reason: r });
      else {
        modified.set(keyOf(v.nach), r);
        moved.push({ von: v.von, nach: v.nach });
      }
      continue;
    }
    if (v.art === 'kopieren') {
      const w = await projectFolder.copyFile(v.von, v.nach);
      if (!w) return { ok: false, reason: `${v.nach}: nicht geschrieben (${v.grund})` };
      modified.set(keyOf(v.nach), w.modified);
      continue;
    }
    if (v.pfad === MANIFEST_PATH) continue;
    if (v.art === 'anhaengen') {
      if (!(await projectFolder.appendFile(v.pfad, v.daten))) return { ok: false, reason: `${v.pfad}: nicht angehängt` };
      continue;
    }
    const replace = v.art === 'ersetzen' || replaceable.has(keyOf(v.pfad));
    const w = await projectFolder.writeFile(v.pfad, v.daten, { replace });
    if (!w) return { ok: false, reason: `${v.pfad}: nicht geschrieben (${replace ? 'Schreiben fehlgeschlagen' : 'dort liegt schon eine Datei'})` };
    modified.set(keyOf(v.pfad), w.modified);
  }
  const manifest: Manifest = {
    ...plan.manifest,
    dateien: withoutMoves(plan.manifest.dateien, notMoved).map((d) => {
      const m = modified.get(keyOf(d.pfad));
      if (m === undefined) return d;
      const was = Date.parse(d.abgelegt);
      return { ...d, abgelegt: new Date(Number.isNaN(was) ? m : Math.max(m, was)).toISOString() };
    }),
  };
  if (!(await projectFolder.writeFile(MANIFEST_PATH, writeManifest(manifest), { replace: true }))) {
    // The originals of the moves are all still there: the copies show up as unknown, nothing is lost.
    return { ok: false, reason: `${MANIFEST_PATH}: nicht geschrieben` };
  }
  // Only now, with the manifest saying where the files lie, the originals of the moves go.
  const stayed: string[] = notMoved.map((m) => `${m.von}: nicht verschoben (${m.reason})`);
  for (const m of moved) if (!(await projectFolder.removeFile(m.von))) stayed.push(`${m.von}: verschoben nach ${m.nach}, das Original blieb liegen`);
  for (const folder of emptied) await projectFolder.removeEmptyFolder(folder);
  relink(moved);
  if (stayed.length > 0) useProjectFolder.setState({ message: stayed.join(' · ') });
  // What the tool wrote itself is what lies there now: the last check must not call it „geändert“.
  const check = useProjectFolder.getState().check;
  if (check && modified.size > 0) {
    const found = { ...check.found };
    for (const d of manifest.dateien) if (modified.has(keyOf(d.pfad))) found[keyOf(d.pfad)] = d.sha256.toLowerCase();
    useProjectFolder.setState({ check: { ...check, found } });
  }
  return { ok: true, manifest };
}

/* ---------------------------------------------------------------- filing bytes */

/** Where a loaded file went. */
export type FileInputResult =
  | { outcome: 'kein-ordner' }
  | { outcome: 'keine-version' }
  | { outcome: 'schon-verknuepft'; path: string }
  /** The version's file was missing in the folder; the loaded bytes are its content and lie there again. */
  | { outcome: 'zurueckgelegt'; path: string }
  | { outcome: 'abgelegt' | 'verknuepft' | 'wieder-angelegt'; path: string; hints: string[] }
  | { outcome: 'fehler'; reason: string };

interface FilingContext {
  stand: SourceStand;
  fileName: string;
  bytes: Uint8Array;
  origin: InputOrigin;
  trade?: string;
  lotNo?: string;
  track?: string;
}

/** File one file's bytes for a version (no link set here): the path it lies at, and the manifest after. */
async function fileBytes(c: FilingContext): Promise<{ result: FileInputResult; file?: StandFile }> {
  const stack = stackNow();
  if (!stack || !connected()) return { result: { outcome: 'kein-ordner' } };
  const listing = await projectFolder.listFiles();
  const present = new Map(listing.map((e) => [keyOf(e.path), e]));
  const manifest = manifestOf(stack);
  const sha = (await sha256(c.bytes)).toLowerCase();
  const file = (path: string): StandFile => ({ path, sha256: sha, size: c.bytes.byteLength });
  const filing = inputFilingEntry({
    origin: c.origin,
    fileName: c.fileName,
    loadedAt: c.stand.loadedAt ?? at(),
    ...(c.stand.contentDate ? { contentDate: c.stand.contentDate } : {}),
    standNumber: standNumber(c.stand),
    ...(c.trade ? { trade: c.trade } : {}),
    ...(c.lotNo ? { lotNo: c.lotNo } : {}),
    project: stack.name,
    ...(c.track ? { track: c.track } : {}),
    pattern: inputNamePatternFor(stack).pattern,
    source: 'Geladen in LV-Studio',
    bytes: c.bytes,
  });

  // 01_Grundlagen holds a content once, whatever day it was loaded on: link what is there.
  if (filing.entry.art === 'grundlage' && manifest) {
    for (const d of manifest.dateien) {
      if (d.entfernt || d.art !== 'grundlage' || d.sha256.toLowerCase() !== sha) continue;
      const there = present.get(keyOf(d.pfad));
      if (!there || (await shaOf(there, d)) !== sha) continue;
      let next = manifest;
      if (c.track) next = noteUse(next, d.pfad, { spur: c.track });
      if (next !== manifest) {
        await projectFolder.writeFile(MANIFEST_PATH, writeManifest(next), { replace: true });
        setManifest(next);
      }
      return { result: { outcome: 'verknuepft', path: d.pfad, hints: filing.hints }, file: file(d.pfad) };
    }
  }

  const plan = await planFiling(manifest, [filing.entry], {
    projekt: stack.name,
    jetzt: at(),
    vorhandenePfade: listing.map((e) => e.path),
  });
  const mine = plan.vorgaenge[0];
  if (!mine || !('pfad' in mine)) return { result: { outcome: 'fehler', reason: plan.hinweise.join(' ') || `${c.fileName}: nicht abgelegt.` } };
  if (mine.art === 'ueberspringen') {
    // The same content at the same place: nothing to write but the use (and the record).
    const done = await carryOut(plan);
    if (!done.ok) return { result: { outcome: 'fehler', reason: done.reason } };
    setManifest(done.manifest);
    return { result: { outcome: 'verknuepft', path: mine.pfad, hints: [...filing.hints, ...plan.hinweise] }, file: file(mine.pfad) };
  }
  const done = await carryOut(plan);
  if (!done.ok) return { result: { outcome: 'fehler', reason: done.reason } };
  setManifest(done.manifest);
  const again = mine.grund.startsWith('Fehlte');
  return {
    result: { outcome: again ? 'wieder-angelegt' : 'abgelegt', path: mine.pfad, hints: [...filing.hints, ...plan.hinweise] },
    file: file(mine.pfad),
  };
}

/** The log line of a filing. */
function filedSentence(stand: SourceStand, r: FileInputResult): string | null {
  if (r.outcome !== 'abgelegt' && r.outcome !== 'verknuepft' && r.outcome !== 'wieder-angelegt') return null;
  const what = `Version ${standNumber(stand)} (${sourceLabel(stand.source)})`;
  const how = r.outcome === 'abgelegt' ? 'im Projektordner abgelegt' : r.outcome === 'verknuepft' ? 'mit der Datei im Projektordner verknüpft' : 'im Projektordner wieder angelegt';
  return `${what} ${how}: ${r.path}${r.hints.length > 0 ? ` (${r.hints.join(' ')})` : ''}`;
}

/** The Gewerk of a track, by its id in the stack. */
function tradeOf(stack: ProjectStack, track: Track | undefined): { trade?: string; lotNo?: string } {
  const t = track?.trade ? stack.trades.find((g) => g.id === track.trade) : undefined;
  return t ? { trade: t.name, ...(t.lot ? { lotNo: t.lot } : {}) } : {};
}

/** Put a link on a Stand of the open project, with its log line. */
function linkStand(standId: string, file: StandFile | undefined, log: { kind: LogKind; text: string } | null): void {
  const project = useStore.getState().project;
  if (!project) return;
  const stands = project.stands.map((s) => {
    if (s.id !== standId) return s;
    if (file) return { ...s, file };
    const { file: _gone, ...rest } = s;
    return rest;
  });
  useStore.setState({
    project: { ...project, stands, ...(log ? { log: appendLog(project.log, log.kind, log.text, at()) } : {}) },
    dirty: true,
    saved: false,
  });
}

/**
 * File the bytes of a loaded file for version `standId` of the open Spur and link them (`stand.file`).
 * Called by the six entries after their version is written (also when the content was the same: a
 * version without a link gets one, no new version). Without a connected folder: nothing. A version
 * that has a link keeps it.
 */
export function fileInput(standId: string, fileName: string, bytes: Uint8Array): Promise<FileInputResult> {
  return queued(() => fileInputNow(standId, fileName, bytes));
}

async function fileInputNow(standId: string, fileName: string, bytes: Uint8Array): Promise<FileInputResult> {
  const stack = stackNow();
  if (!stack || !connected()) return { outcome: 'kein-ordner' };
  const trackId = useStack.getState().activeTrack;
  const stand = useStore.getState().project?.stands.find((s) => s.id === standId);
  if (!stand) return { outcome: 'keine-version' };
  if (stand.file) return (await putBack(standId, stand, stand.file, bytes)) ?? { outcome: 'schon-verknuepft', path: stand.file.path };
  const track = stack.tracks.find((t) => t.id === trackId);
  const { result, file } = await fileBytes({
    stand,
    fileName,
    bytes,
    origin: originOf(stand.source, useStore.getState().workflow),
    ...tradeOf(stack, track),
    ...(trackId ? { track: trackId } : {}),
  });
  if (result.outcome === 'fehler') useProjectFolder.setState({ message: result.reason });
  // The Spur may have changed while the file was written: then the file is filed, not linked.
  if (file && useStack.getState().activeTrack === trackId && stackNow()?.id === stack.id) {
    const sentence = filedSentence(stand, result);
    linkStand(standId, file, sentence ? { kind: 'import', text: sentence } : null);
    // The copy was just written or found the same: the marks say „vorhanden“ without a new check.
    const check = useProjectFolder.getState().check;
    if (check) {
      useProjectFolder.setState({
        check: { ...check, found: { ...check.found, [keyOf(file.path)]: file.sha256 }, stands: { ...check.stands, [standId]: 'vorhanden' } },
      });
    }
  }
  return result;
}

/**
 * A linked version's file is missing in the folder and the planner loaded it again (nobody
 * puts a file back by hand). When the loaded bytes are exactly the linked file (its SHA-256),
 * they are written back at the link's path — never over a file that lies there —, the manifest's
 * record notes the write, the log gets one line, the mark reads „vorhanden“ and a notice says where
 * the file lies again. Null when there is nothing to put back: the file is there, or the bytes are
 * another content (that is a new version, made by the entry before this is called).
 */
async function putBack(standId: string, stand: SourceStand, link: StandFile, bytes: Uint8Array): Promise<FileInputResult | null> {
  const path = link.path;
  if (await projectFolder.statFile(path)) return null;
  if ((await sha256(bytes)).toLowerCase() !== link.sha256.toLowerCase()) return null;
  const w = await projectFolder.writeFile(path, bytes);
  if (!w) {
    const reason = `${path}: nicht wieder abgelegt (Schreiben fehlgeschlagen)`;
    useProjectFolder.setState({ message: reason });
    return { outcome: 'fehler', reason };
  }
  const manifest = manifestOf(stackNow());
  if (manifest) {
    const abgelegt = new Date(w.modified).toISOString();
    let touched = false;
    const dateien = manifest.dateien.map((d) => {
      if (d.entfernt || keyOf(d.pfad) !== keyOf(path)) return d;
      touched = true;
      return { ...d, abgelegt };
    });
    if (touched) {
      const next: Manifest = { ...manifest, geschrieben: at(), dateien };
      await projectFolder.writeFile(MANIFEST_PATH, writeManifest(next), { replace: true });
      setManifest(next);
    }
  }
  const text = `Version ${standNumber(stand)} (${sourceLabel(stand.source)}) wieder im Projektordner abgelegt: ${path}`;
  linkStand(standId, link, { kind: 'import', text });
  const check = useProjectFolder.getState().check;
  if (check) {
    useProjectFolder.setState({
      check: { ...check, found: { ...check.found, [keyOf(path)]: link.sha256.toLowerCase() }, stands: { ...check.stands, [standId]: 'vorhanden' } },
    });
  }
  useStore.getState().toast('Wieder im Projektordner', text);
  return { outcome: 'zurueckgelegt', path };
}

/* ---------------------------------------------------------------- what the app produces */

/** Note what the tool itself just wrote in the last check, so it does not read „geändert“. */
function noteOwnWrite(path: string, sha: string): void {
  const check = useProjectFolder.getState().check;
  if (check) useProjectFolder.setState({ check: { ...check, found: { ...check.found, [keyOf(path)]: sha.toLowerCase() } } });
}

/**
 * A produced file into the open project's folder: an LV file into
 * `<Gewerk>/1_Ausschreibung/LV/<Datum_Fassung>/`, a rule set or the Messliste into
 * `<Gewerk>/1_Ausschreibung/Mengenermittlung` (the Gewerk of the open Spur, else `Projektweit`).
 * Placed by `planFiling` with the folder's paths, so nothing that lies there is replaced (a second
 * file of the same name gets `_F2`); noted in the manifest. Null without a connected folder or when
 * the write failed (the reason is in `useProjectFolder.message`): the caller then downloads.
 */
export function fileOutput(place: OutputPlace, fileName: string, bytes: Uint8Array): Promise<PlacedOutput | null> {
  return queued(async () => {
    const stack = stackNow();
    if (!stack || !connected()) return null;
    const trackId = useStack.getState().activeTrack;
    const track = stack.tracks.find((t) => t.id === trackId);
    const now = at();
    const entry = outputFilingEntry({ place, fileName, bytes, producedAt: now, ...tradeOf(stack, track), ...(trackId ? { track: trackId } : {}) });
    const listing = await projectFolder.listFiles();
    const plan = await planFiling(manifestOf(stack), [entry], { projekt: stack.name, jetzt: now, vorhandenePfade: listing.map((e) => e.path) });
    const mine = plan.vorgaenge[0];
    if (!mine || !('pfad' in mine)) {
      useProjectFolder.setState({ message: plan.hinweise.join(' ') || `${fileName}: nicht in den Projektordner geschrieben.` });
      return null;
    }
    const done = await carryOut(plan);
    if (!done.ok) {
      useProjectFolder.setState({ message: done.reason });
      return null;
    }
    setManifest(done.manifest);
    return { path: mine.pfad, folder: outputFolderOf(mine.pfad), fileName: baseName(mine.pfad), hints: plan.hinweise };
  });
}

/**
 * `herkunft.json` (which project state the files came from) beside the output at `outputPath`. It is
 * the tool's own file and regenerated: replaced when what lies there is what the tool wrote last
 * (its record's checksum); a file of that name the tool did not write, or one changed outside, is
 * never replaced — the next free `herkunft_F2.json` is written instead. Noted in the manifest.
 */
export function fileLineage(outputPath: string, text: string): Promise<string | null> {
  return queued(async () => {
    const stack = stackNow();
    const manifest = manifestOf(stack);
    if (!stack || !connected() || !manifest) return null;
    const bytes = new TextEncoder().encode(text);
    const base = lineagePathBeside(outputPath);
    const sibling = manifest.dateien.find((d) => !d.entfernt && keyOf(d.pfad) === keyOf(outputPath));
    const now = at();
    for (let n = 1; n < 100; n += 1) {
      const path = versionPath(base, n);
      const record = manifest.dateien.find((d) => !d.entfernt && keyOf(d.pfad) === keyOf(path));
      const there = await projectFolder.statFile(path);
      const own = record && there ? (await shaOf(there, record)) === record.sha256.toLowerCase() : false;
      if (there && !own) continue;
      const w = await projectFolder.writeFile(path, bytes, { replace: own });
      if (!w) {
        useProjectFolder.setState({ message: `${path}: nicht geschrieben` });
        return null;
      }
      const abgelegt = new Date(w.modified).toISOString();
      const line: ManifestFile = record
        ? { ...record, sha256: w.sha256, bytes: w.size, abgelegt }
        : {
            pfad: path,
            sha256: w.sha256,
            bytes: w.size,
            art: sibling?.art ?? 'lv',
            unterart: null,
            name: 'herkunft',
            fassung: sibling?.fassung ?? null,
            ablagefassung: n,
            stand: null,
            eingang: now,
            quelle: 'erzeugt',
            gewerk: sibling?.gewerk ?? null,
            phase: 'export',
            spur: sibling?.spur ?? null,
            verwendetVon: [],
            abgelegt,
          };
      const next: Manifest = {
        ...manifest,
        geschrieben: now,
        dateien: record ? manifest.dateien.map((d) => (d === record ? line : d)) : [...manifest.dateien, line],
      };
      await projectFolder.writeFile(MANIFEST_PATH, writeManifest(next), { replace: true });
      setManifest(next);
      noteOwnWrite(path, w.sha256);
      return path;
    }
    return null;
  });
}

/* ---------------------------------------------------------------- the links of the project */

/** A version with a link, and the Spur it belongs to. */
export interface VersionLink {
  track: string | null;
  standId: string;
  stand: SourceStand;
}

/** The project's Stände of the other Spuren, read from their stored content (never parsed into the engine). */
function storedStands(track: Track): SourceStand[] {
  const content = track.content as { stands?: unknown } | undefined;
  return Array.isArray(content?.stands) ? (content.stands as SourceStand[]) : [];
}

/** Every version with a link in the project: the open Spur's from the engine, the others' from their content. */
function allLinks(): VersionLink[] {
  const stack = stackNow();
  const open = useStack.getState().activeTrack;
  const out: VersionLink[] = [];
  for (const s of useStore.getState().project?.stands ?? []) if (s.file) out.push({ track: open, standId: s.id, stand: s });
  for (const t of stack?.tracks ?? []) {
    if (t.id === open) continue;
    for (const s of storedStands(t)) if (s.file) out.push({ track: t.id, standId: s.id, stand: s });
  }
  return out;
}

/* ---------------------------------------------------------------- the check */

/**
 * Compare the folder with the manifest and the links (after connecting, and before going back):
 * every linked version is `vorhanden`, `fehlt` or `geaendert`; files the manifest does not know are
 * `unknown`. Reports, never changes: nothing is loaded, restored, overwritten or deleted. Null
 * without a connected folder.
 */
export function checkLinked(): Promise<LinkedCheck | null> {
  return queued(checkLinkedNow);
}

async function checkLinkedNow(): Promise<LinkedCheck | null> {
  if (!connected()) return null;
  const listing = await projectFolder.listFiles();
  const manifest = manifestOf(stackNow());
  const records = new Map<string, ManifestFile>();
  for (const d of manifest?.dateien ?? []) if (!d.entfernt || !records.has(keyOf(d.pfad))) records.set(keyOf(d.pfad), d);
  const present = new Map(listing.map((e) => [keyOf(e.path), e]));
  const found: Record<string, string | null> = {};
  const look = async (path: string, record?: { sha256: string; bytes: number; abgelegt: string }) => {
    const k = keyOf(path);
    if (k in found) return;
    const e = present.get(k);
    found[k] = e ? await shaOf(e, record) : null;
  };
  for (const [k, d] of records) await look(k, d);
  for (const l of allLinks()) {
    const f = l.stand.file as StandFile;
    const record = records.get(keyOf(f.path));
    // A linked file without a record is compared with the link: hashed only when size or time say so.
    await look(f.path, record ?? { sha256: f.sha256, bytes: f.size, abgelegt: l.stand.loadedAt ?? '' });
  }
  const existing: ExistingFile[] = listing.map((e) => ({ pfad: e.path, sha256: found[keyOf(e.path)] ?? '' }));
  const report = manifest ? checkFiling(manifest, existing) : null;
  const known = new Set([...records.keys(), ...DIRECTORY_FILES.map(keyOf), ...allLinks().map((l) => keyOf((l.stand.file as StandFile).path))]);
  const unknown = listing.filter((e) => !known.has(keyOf(e.path)));
  const check: LinkedCheck = { at: at(), found, stands: {}, unknown, report };
  for (const s of useStore.getState().project?.stands ?? []) check.stands[s.id] = linkStateIn(s, check) ?? 'nicht-im-ordner';
  useProjectFolder.setState({ check });
  return check;
}

/** A version's state in a check: `nicht-im-ordner` without a link; null when the check did not look at its file. */
export function linkStateIn(stand: Pick<SourceStand, 'file'>, check: LinkedCheck | null): LinkState | null {
  if (!stand.file) return 'nicht-im-ordner';
  if (!check) return null;
  const f = check.found[keyOf(stand.file.path)];
  if (f === undefined) return null;
  if (f === null) return 'fehlt';
  return f === stand.file.sha256.toLowerCase() ? 'vorhanden' : 'geaendert';
}

/** A version's state after the last check (any Spur's version): see `linkStateIn`. */
export function linkStateOf(stand: Pick<SourceStand, 'file'>): LinkState | null {
  return linkStateIn(stand, useProjectFolder.getState().check);
}

/** Read the file a version is linked to, hashing it: what going back needs. Not queued (only reads). */
export async function readLinked(stand: Pick<SourceStand, 'file'>): Promise<LinkedRead> {
  if (!stand.file || !connected()) return { state: 'kein-ordner' };
  const path = stand.file.path;
  const bytes = await projectFolder.readFile(path);
  if (!bytes) return { state: 'fehlt', path };
  return (await sha256(bytes)).toLowerCase() === stand.file.sha256.toLowerCase() ? { state: 'vorhanden', path, bytes } : { state: 'geaendert', path };
}

/* ---------------------------------------------------------------- actions on a version */

/**
 * „Als neue Version laden“: the file of version `standId` was changed outside; read it from the folder
 * and send it through the normal entry of its source. That appends a new version, files a copy under
 * a new name and recalculates nothing. The changed file stays where it is, and the
 * older version keeps „geändert“: its content is no longer in the folder.
 */
export async function loadChangedAsNewVersion(standId: string): Promise<StandResult> {
  const refuse = (reason: 'no-project' | 'unknown' | 'no-folder' | 'file-missing' | 'no-content', grund: string): StandResult => ({ ok: false, reason, grund });
  const stand = useStore.getState().project?.stands.find((s) => s.id === standId);
  if (!stand) return refuse('unknown', 'Diese Version gibt es nicht.');
  if (!stand.file) return refuse('no-content', 'Diese Version ist nicht mit einer Datei im Projektordner verknüpft.');
  if (!connected()) return refuse('no-folder', `Der Projektordner ist nicht verbunden (${stand.file.path}).`);
  const bytes = await projectFolder.readFile(stand.file.path);
  if (!bytes) return refuse('file-missing', `Die Datei fehlt im Projektordner: ${stand.file.path}.`);
  if ((await sha256(bytes)).toLowerCase() === stand.file.sha256.toLowerCase()) {
    return refuse('no-content', `Die Datei ist unverändert: ${stand.file.path}.`);
  }
  const r = await useStore.getState().loadInputFile(stand.source, stand.fileName ?? baseName(stand.file.path), bytes);
  await folderIdle();
  await checkLinked();
  return r;
}

/**
 * „Datei erneut laden“ and „neue Version laden“ (the Ablage page and the notice): a
 * file the planner picked goes through the normal entry of version `standId`'s source. The same
 * content as a version whose copy is missing puts the copy back (`putBack`); other content is a new
 * version with its own copy; nothing recalculates. Then the check runs again. Only
 * for a version of the open Spur: another Spur's source is loaded there.
 */
export async function loadFileForVersion(standId: string, fileName: string, bytes: Uint8Array): Promise<StandResult> {
  const stand = useStore.getState().project?.stands.find((s) => s.id === standId);
  if (!stand) return { ok: false, reason: 'unknown', grund: 'Diese Version gehört nicht zum offenen Workflow.' };
  const r = await useStore.getState().loadInputFile(stand.source, fileName, bytes);
  await folderIdle();
  if (connected()) await checkLinked();
  return r;
}

/**
 * „Verknüpfung vergessen“ (the cross at a file that is „fehlt“): the version loses
 * its link and keeps everything else; the log says so. When the file is gone from the folder and no
 * other version links it, the manifest notes its removal with date and reason (the line stays).
 * Nothing in the folder changes.
 */
export function forgetLink(standId: string, reason = 'Datei im Projektordner gelöscht, Verknüpfung vergessen.'): Promise<StandResult> {
  return queued(async () => {
    const stand = useStore.getState().project?.stands.find((s) => s.id === standId);
    if (!stand) return { ok: false, reason: 'unknown', grund: 'Diese Version gibt es nicht.' } as const;
    if (!stand.file) return { ok: false, reason: 'no-content', grund: 'Diese Version hat keine Verknüpfung.' } as const;
    const path = stand.file.path;
    const text = `Version ${standNumber(stand)} (${sourceLabel(stand.source)}): Verknüpfung mit ${path} vergessen. ${reason}`;
    linkStand(standId, undefined, { kind: 'edit', text });
    const stack = stackNow();
    const manifest = manifestOf(stack);
    if (connected() && manifest && !(await projectFolder.statFile(path))) {
      const elsewhere = allLinks().some((l) => keyOf((l.stand.file as StandFile).path) === keyOf(path));
      if (!elsewhere) {
        const r = noteGone(manifest, path, at(), reason);
        if (r.abgelehnt.length === 0 && r.manifest !== manifest) {
          await projectFolder.writeFile(MANIFEST_PATH, writeManifest(r.manifest), { replace: true });
          setManifest(r.manifest);
        }
      }
    }
    const check = useProjectFolder.getState().check;
    if (check) useProjectFolder.setState({ check: { ...check, stands: { ...check.stands, [standId]: 'nicht-im-ordner' } } });
    return { ok: true, text } as const;
  });
}

/* ---------------------------------------------------------------- the folder on the page „Ablage“ */

/** What a file in the folder is, on the page „Ablage“: a linked or recorded file's state, or a file nobody filed. */
export type FolderFileState = 'vorhanden' | 'fehlt' | 'geaendert' | 'unbekannt';

/** A version that is linked to a file of the folder. */
export interface FolderFileVersion {
  /** The Spur it belongs to (null: the open one without an id). */
  track: string | null;
  standId: string;
  /** The version's number („Version 2“). */
  number: number;
  source: SourceRef;
}

/** One file of the project folder, as the page „Ablage“ lists it. */
export interface FolderFile {
  path: string;
  /** The Ablage's kind of the file; null for a file the manifest does not know. */
  kind: ManifestFile['art'] | null;
  /** The sub-folder kind (`Raumlisten`, `Angebote` …), when the Ablage has one. */
  subKind: string | null;
  /** The versions linked to it (none for a backup, the project file or an unknown file). */
  versions: FolderFileVersion[];
  /** Its state after the last check; null when the check did not look at it (not connected yet). */
  state: FolderFileState | null;
}

/**
 * Every file of the folder as the page „Ablage“ shows it: the manifest's current files with the
 * versions that link them and their state in the last check, then the files the manifest does not
 * know („unbekannt“). Read only; nothing here touches the folder.
 */
export function folderFiles(manifest: Manifest | null, check: LinkedCheck | null, links: readonly VersionLink[]): FolderFile[] {
  const byPath = new Map<string, FolderFileVersion[]>();
  for (const l of links) {
    const k = keyOf((l.stand.file as StandFile).path);
    byPath.set(k, [...(byPath.get(k) ?? []), { track: l.track, standId: l.standId, number: standNumber(l.stand), source: l.stand.source }]);
  }
  const state = (path: string, sha: string): FolderFileState | null => {
    const f = check?.found[keyOf(path)];
    if (f === undefined) return null;
    if (f === null) return 'fehlt';
    return f === sha.toLowerCase() ? 'vorhanden' : 'geaendert';
  };
  const out: FolderFile[] = [];
  const seen = new Set<string>();
  for (const d of manifest?.dateien ?? []) {
    const k = keyOf(d.pfad);
    if (d.entfernt || seen.has(k)) continue;
    seen.add(k);
    out.push({ path: d.pfad, kind: d.art, subKind: d.unterart, versions: byPath.get(k) ?? [], state: state(d.pfad, d.sha256) });
  }
  for (const e of check?.unknown ?? []) {
    if (seen.has(keyOf(e.path))) continue;
    seen.add(keyOf(e.path));
    out.push({ path: e.path, kind: null, subKind: null, versions: [], state: 'unbekannt' });
  }
  // What needs the planner stands first: „fehlt“, „geändert“, then „unbekannt“, then the rest by path.
  const rank = (f: FolderFile) => (f.state === 'fehlt' ? 0 : f.state === 'geaendert' ? 1 : f.state === 'unbekannt' ? 2 : 3);
  return out.sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path, 'de'));
}

/** `folderFiles` for the open project, from the stores. */
export function folderFilesNow(): FolderFile[] {
  return folderFiles(manifestOf(stackNow()), useProjectFolder.getState().check, allLinks());
}

/** The paths that lie in the connected folder now (for `planFiling`'s `vorhandenePfade`); empty without one. */
export async function folderPaths(): Promise<string[]> {
  if (!connected()) return [];
  return (await projectFolder.listFiles()).map((e) => e.path);
}

/**
 * Carry out a plan of the page „Ablage“ in the connected folder: new files only (never over a file
 * that is there), the project file and the directory files replaced, the manifest noted; then the
 * check runs again. The plan must be made with `vorhandenePfade` from `folderPaths()`.
 */
export function carryOutFiling(plan: FilingPlan): Promise<{ ok: true; written: number } | { ok: false; reason: string }> {
  return queued(async () => {
    if (!connected()) return { ok: false, reason: 'Kein Projektordner verbunden.' } as const;
    const done = await carryOut(plan);
    if (!done.ok) {
      useProjectFolder.setState({ message: done.reason });
      return done;
    }
    setManifest(done.manifest);
    await checkLinkedNow();
    return { ok: true, written: plan.vorgaenge.filter((v) => v.art !== 'ueberspringen').length } as const;
  });
}

/* ---------------------------------------------------------------- the held bytes */

/** A block's file as bytes: its original bytes where known, else what it holds (text as UTF-8). */
function bytesOfHeld(file: BlockFile): Uint8Array {
  return originalBytesOf(file) ?? (typeof file.inhalt === 'string' ? new TextEncoder().encode(file.inhalt) : file.inhalt);
}

interface StoredFile {
  name: string;
  text?: string;
  base64?: string;
}

/**
 * The files the project still holds as bytes (`workState.blockFiles`) into the folder, linked to their
 * active version, for every Spur: done when a folder is connected to a project. Every other version
 * stays „nicht im Ordner“ until its file is loaded again (the same content then gets the link).
 */
async function fileHeldBytesNow(): Promise<number> {
  const stack = stackNow();
  if (!stack || !connected()) return 0;
  let n = 0;
  const open = useStack.getState().activeTrack;
  // The open Spur: in the engine.
  const s = useStore.getState();
  for (const [blockId, files] of Object.entries(s.blockFiles)) {
    const block = blockWithId(s.workflow, blockId)?.block;
    if (!block) continue;
    for (const f of files) {
      const stand = activeStand(useStore.getState().project?.stands ?? [], blockFileSource(block.definition, block.id, f.name));
      if (!stand || stand.file) continue;
      const r = await fileInputNow(stand.id, f.name, bytesOfHeld(f));
      if (r.outcome === 'abgelegt' || r.outcome === 'verknuepft' || r.outcome === 'wieder-angelegt') n += 1;
    }
  }
  // The other Spuren: in their stored content, changed there.
  for (const t of stack.tracks) {
    if (t.id === open || t.content === undefined) continue;
    const content = t.content as { stands?: SourceStand[]; log?: unknown[]; workState?: { blockFiles?: Record<string, StoredFile[]> } };
    const held = content.workState?.blockFiles ?? {};
    let stands = storedStands(t);
    let log = Array.isArray(content.log) ? content.log : null;
    let changed = false;
    for (const [blockId, files] of Object.entries(held)) {
      const block = blockWithId(t.workflow, blockId)?.block;
      if (!block) continue;
      for (const f of files) {
        const stand = activeStand(stands, blockFileSource(block.definition, block.id, f.name));
        if (!stand || stand.file) continue;
        const bytes = f.text !== undefined ? new TextEncoder().encode(f.text) : base64ToBytes(f.base64 ?? '');
        const { result, file } = await fileBytes({
          stand,
          fileName: f.name,
          bytes,
          origin: { kind: 'bausteindatei', definition: block.definition },
          ...tradeOf(stack, t),
          track: t.id,
        });
        if (!file) continue;
        stands = stands.map((x) => (x.id === stand.id ? { ...x, file } : x));
        const sentence = filedSentence(stand, result);
        if (sentence && log) log = appendLog(log as never, 'import', sentence, at()) as unknown[];
        changed = true;
        n += 1;
      }
    }
    if (changed) {
      const nextContent = { ...content, stands, ...(log ? { log } : {}) };
      useStack.getState().aendere((st) => ({ ...st, tracks: st.tracks.map((x) => (x.id === t.id ? { ...x, content: nextContent } : x)) }), { edit: false });
    }
  }
  return n;
}

/** `fileHeldBytesNow`, queued: how many files were filed or linked. */
export function fileHeldBytes(): Promise<number> {
  return queued(fileHeldBytesNow);
}

/* ---------------------------------------------------------------- connecting */

/** The folder state of the open project into `useProjectFolder` (and the engine's `folderName`). */
function publish(status: FolderStatus): void {
  const name = status === 'verbunden' ? projectFolder.name : null;
  useProjectFolder.setState({ status, name, ...(status === 'verbunden' ? {} : { check: null }) });
  useStore.setState({ folderName: name });
}

let watching = false;
/** Opening another project lets go of the folder: it belongs to the project it was connected for. */
function watchProject(): void {
  if (watching) return;
  watching = true;
  let id = stackNow()?.id ?? null;
  useStack.subscribe((s) => {
    const next = s.stack?.id ?? null;
    if (next === id) return;
    id = next;
    if (projectFolder.projectId !== null && projectFolder.projectId !== next) projectFolder.release();
    useProjectFolder.setState({ status: 'kein', name: null, check: null, message: null });
  });
}

/** The least time between two checks on getting the focus back (ms). */
export const FOCUS_CHECK_GAP_MS = 5000;
let focusWatching = false;
let lastFocusCheck = 0;
/**
 * The check runs again when the window gets the focus back while a folder is connected (a
 * file deleted or changed in Explorer shows without a click), not more often than every
 * `FOCUS_CHECK_GAP_MS`. Sizes and times only, as `checkLinked` does; it reports, it never loads.
 */
function watchFocus(): void {
  if (focusWatching || typeof window === 'undefined') return;
  focusWatching = true;
  const again = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (useProjectFolder.getState().status !== 'verbunden' || !connected()) return;
    const now = Date.now();
    if (now - lastFocusCheck < FOCUS_CHECK_GAP_MS) return;
    lastFocusCheck = now;
    void checkLinked();
  };
  window.addEventListener('focus', again);
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', again);
}

/* ---------------------------------------------------------------- a renamed Vergabeeinheit */

/** The Vergabeeinheit of each Workflow of the project now, for `renamedTrades`. */
function currentTrades(stack: ProjectStack): CurrentTrade[] {
  return stack.tracks.flatMap((t) => {
    const g = t.trade ? stack.trades.find((x) => x.id === t.trade) : undefined;
    return g ? [{ spur: t.id, gewerk: g.name, ...(g.lot ? { losNr: g.lot } : {}) }] : [];
  });
}

/** The renamed Vergabeeinheiten whose folder the open project's manifest has not followed yet. */
export function tradeRenamesNow(): TradeRename[] {
  const stack = stackNow();
  return stack ? renamedTrades(manifestOf(stack), currentTrades(stack)) : [];
}

async function followRenamesNow(): Promise<void> {
  const stack = stackNow();
  if (!stack || !connected()) return;
  const umbenannt = renamedTrades(manifestOf(stack), currentTrades(stack));
  if (umbenannt.length === 0) return;
  const listing = await projectFolder.listFiles();
  const plan = await planFiling(manifestOf(stack), [], { projekt: stack.name, jetzt: at(), vorhandenePfade: listing.map((e) => e.path), umbenannt });
  const done = await carryOut(plan);
  if (!done.ok) {
    useProjectFolder.setState({ message: done.reason });
    return;
  }
  setManifest(done.manifest);
  if (plan.hinweise.length > 0 && !useProjectFolder.getState().message) useProjectFolder.setState({ message: plan.hinweise.join(' ') });
}

/**
 * A Vergabeeinheit was renamed: with the project's folder connected, its files move into the folder
 * of the new name (`planFiling`'s `verschieben`: copied, read back and compared, the original removed
 * after the manifest is written, the old folder removed when empty), the versions' links follow, and
 * the check runs. Without a folder nothing is written: the manifest still names the old folder, and
 * the move is made when the folder is connected next.
 */
export function followTradeRenames(): Promise<void> {
  return queued(async () => {
    if (!connected() || tradeRenamesNow().length === 0) return;
    await followRenamesNow();
    await checkLinkedNow();
  });
}

/** After a folder became the open project's: its manifest, a renamed VE's folder, the held bytes, the check. */
async function afterConnect(): Promise<void> {
  watchProject();
  watchFocus();
  const fromFolder = await manifestFromFolder();
  if (fromFolder) setManifest(fromFolder);
  publish('verbunden');
  await followRenamesNow();
  await fileHeldBytesNow();
  await checkLinkedNow();
}

/** „Projektordner verbinden“: pick a folder (needs a click) for the open project; then file and check. */
export function connectProjectFolder(): Promise<boolean> {
  return queued(async () => {
    const id = stackNow()?.id;
    if (!id) return false;
    if (!(await projectFolder.pick(id))) return false;
    await afterConnect();
    return true;
  }, null);
}

/** Connect a given folder handle to the open project (a dropped folder; the tests). */
export function connectProjectFolderWith(handle: DirectoryHandle): Promise<boolean> {
  return queued(async () => {
    const id = stackNow()?.id;
    if (!id) return false;
    if (!(await projectFolder.attach(id, handle))) return false;
    await afterConnect();
    return true;
  });
}

/**
 * On opening a project: its kept folder, without asking. `verbunden` when the browser still allows it
 * (then the check runs), `erneut-verbinden` when it wants one click first (`reconnectProjectFolder`,
 * „Projektordner verbinden“), `kein` without a kept folder.
 */
export function restoreProjectFolder(): Promise<FolderStatus> {
  return queued(async () => {
    const id = stackNow()?.id;
    if (!id) {
      publish('kein');
      return 'kein';
    }
    if (projectFolder.projectId !== null && projectFolder.projectId !== id) projectFolder.release();
    const status = await projectFolder.restore(id);
    if (status === 'verbunden') await afterConnect();
    else publish(status);
    return status;
  });
}

/** The one click per session: the kept folder of the open project again, asking the browser. */
export function reconnectProjectFolder(): Promise<boolean> {
  return queued(async () => {
    const id = stackNow()?.id;
    if (!id) return false;
    if (!(await projectFolder.reconnect(id))) return false;
    await afterConnect();
    return true;
  }, null);
}

/** Forget the open project's folder in this browser. Nothing in the folder changes; links stay in the project. */
export function disconnectProjectFolder(): Promise<void> {
  return queued(async () => {
    const id = stackNow()?.id;
    if (id) await projectFolder.forget(id);
    publish('kein');
  });
}

/* ---------------------------------------------------------------- saving */

export type SaveResult =
  | { where: 'ordner'; path: string; backup: string | null; hints: string[] }
  | { where: 'download'; name: string }
  | { where: 'fehler'; reason: string };

/** The download name of a project file (as the layouts have it). */
export function projectDownloadName(stack: Pick<ProjectStack, 'name'>): string {
  return `${(stack.name || 'Projekt').replace(/[^\wäöüÄÖÜß -]+/g, '_')}${FILE_EXTENSION}`;
}

/**
 * Save the project: with a connected folder into `00_Projekt/projekt.lvstudio`, the state it replaces
 * kept first and a backup of this save in `90_Sicherungen/` (`planFiling`; which backups may go is
 * `backupPlan`'s proposal and is only ever asked, never done); the log goes into `protokoll.jsonl`.
 * Without a folder: a download. Null without a project.
 */
export async function saveProjectFile(): Promise<SaveResult | null> {
  const sp = useStack.getState();
  const stack = sp.stack;
  if (!stack) return null;
  const text = sp.saveStack();
  if (!connected()) {
    const name = projectDownloadName(stack);
    download(name, text, 'application/json');
    useStore.setState({ dirty: false, saved: true });
    // Saved: the backup of the unsaved work is not needed any more (NB2).
    await backupDelete();
    return { where: 'download', name };
  }
  return queued(async () => {
    const now = at();
    const listing = await projectFolder.listFiles();
    const entry: FilingEntry = { art: 'projekt', name: 'Projekt', endung: FILE_EXTENSION.slice(1), eingang: now, quelle: 'Speichern', text };
    const current = useStack.getState().stack ?? stack;
    const plan = await planFiling(manifestOf(current), [entry], {
      projekt: current.name,
      jetzt: now,
      protokoll: current.log,
      vorhandenePfade: listing.map((e) => e.path),
    });
    const done = await carryOut(plan);
    if (!done.ok) {
      useProjectFolder.setState({ message: done.reason });
      return { where: 'fehler', reason: done.reason } as const;
    }
    setManifest(done.manifest);
    useStore.setState({ dirty: false, saved: true });
    await backupDelete();
    // The check runs again after saving: what changed outside shows without a click.
    await checkLinkedNow();
    const backup = plan.vorgaenge.find((v) => v.art === 'anlegen' && v.pfad !== PROJECT_FILE && v.grund.startsWith('Sicherung'));
    return { where: 'ordner', path: PROJECT_FILE, backup: backup && 'pfad' in backup ? backup.pfad : null, hints: plan.hinweise } as const;
  });
}

/* ---------------------------------------------------------------- wiring */

folderHooks.connected = connected;
folderHooks.fileInput = fileInput;
folderHooks.readLinked = readLinked;
folderHooks.connect = connectProjectFolder;
folderHooks.disconnect = disconnectProjectFolder;
folderHooks.fileOutput = fileOutput;
folderHooks.fileLineage = fileLineage;
folderHooks.followRenames = followTradeRenames;
