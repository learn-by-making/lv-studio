import { readZip, writeZipCompressed, type ZipEntry } from '@lv-studio/datei';
import type { GaebPhase } from '@lv-studio/gaeb';
import { type ConversionTab, type DeskState, GAEB_PHASES, type RestoredConversion } from './desk.js';
import { freeName } from './folder.js';
import { FILE_FORMATS, type FileFormat } from './matrix.js';

/**
 * The conversion file of the standalone Wandler (14 Dec 2026): what its tabs are, not what they hold. Per tab its name
 * given by hand, the name of its source file, the target format and its settings (the GAEB phase) — references, never
 * the input or the output. Its own kind and version, not the project format:
 *
 * ```json
 * { "format": "lvstudio-umwandlung", "version": 1, "scope": "alle", "current": 0,
 *   "conversions": [{ "name": "Boden EG", "source": "LV_Bodenbelag.x83", "target": "xlsx", "phase": null }] }
 * ```
 *
 * - `scope`: `alle` (every tab, „Speichern“) or `tab` (one tab, „Tab speichern unter …“: opening it adds a tab and
 *   never replaces the open ones); a file of `tab` holds exactly one conversion.
 * - `current`: the tab shown, counted from 0.
 * - per conversion: `name` (`null`: the tab follows its automatic name), `source` (the file's name, `null` without a
 *   source), `target` (one of `FILE_FORMATS` or `null`), `phase` (`81`, `83`, `82` or `null`: the writer's default);
 *   in a package also `input` and `output`, the paths of its files inside the ZIP.
 *
 * A package (`*.umwandlung.zip`, „Speichern mit Dateien …“) is one ZIP with the conversion file at its top and the
 * files in two folders: `Eingang/` the source files (one file used by two tabs once), `Ausgang/` the written files
 * when they were chosen; names made unique („LV (2).x83“). The file name ends in `.umwandlung.json`, after the pattern
 * of the PDF tool's `*.markierungen.json` and `*.werkzeuge.json`.
 *
 * Reading is strict and never throws: another format, another version, a broken file or a field of the wrong kind
 * refuses the whole file with one German sentence. A field it does not know is passed over. No DOM, no React.
 */

export const CONVERSION_FILE_FORMAT = 'lvstudio-umwandlung';
export const CONVERSION_FILE_VERSION = 1;
/** The ending of a conversion file. */
export const CONVERSION_FILE_SUFFIX = '.umwandlung.json';
/** The ending of a package (the conversion file with its files). */
export const CONVERSION_PACKAGE_SUFFIX = '.umwandlung.zip';
/** The folders of a package: the source files, the written files. */
export const PACKAGE_INPUT = 'Eingang';
export const PACKAGE_OUTPUT = 'Ausgang';

/** One conversion as a file keeps it. */
export interface SavedConversion {
  /** The tab's name given by hand; null: its automatic name. */
  name: string | null;
  /** The source file's name; null: no source. */
  source: string | null;
  target: FileFormat | null;
  phase: GaebPhase | null;
  /** In a package: the path of the source file inside the ZIP. */
  input?: string;
  /** In a package: the path of the written file inside the ZIP. */
  output?: string;
}

export interface ConversionFile {
  /** `alle`: every tab; `tab`: one tab, which opens beside the open ones. */
  scope: 'alle' | 'tab';
  /** The conversion shown, counted from 0. */
  current: number;
  conversions: SavedConversion[];
}

export type ConversionFileRead = { ok: true; file: ConversionFile } | { ok: false; reason: string };

/** A file inside a package, as the desk takes it. */
export interface PackageFile {
  name: string;
  bytes: Uint8Array;
}

/* ---------- the file of a desk ---------- */

/** The conversion file of a desk's tabs: all of them, or only the tab `only`. */
export function conversionFileOf(
  state: Pick<DeskState, 'sources' | 'conversions' | 'current'>,
  only?: string,
): ConversionFile {
  const tabs = only ? state.conversions.filter((c) => c.id === only) : state.conversions;
  const shown = tabs.findIndex((c) => c.id === state.current);
  return {
    scope: only ? 'tab' : 'alle',
    current: shown < 0 ? 0 : shown,
    conversions: tabs.map((c) => savedOf(state, c)),
  };
}

function savedOf(state: Pick<DeskState, 'sources'>, c: ConversionTab): SavedConversion {
  const source = c.source ? state.sources.find((s) => s.id === c.source) : undefined;
  return { name: c.name ?? null, source: source?.name ?? c.expected ?? null, target: c.target, phase: c.phase };
}

/** What the desk opens of a file: its conversions, each with its file where a package brought one. */
export function restoredOf(file: ConversionFile, files: readonly (PackageFile | null)[] = []): RestoredConversion[] {
  return file.conversions.map((c, i) => ({
    name: c.name,
    source: c.source,
    target: c.target,
    phase: c.phase,
    ...(files[i] ? { file: files[i] } : {}),
  }));
}

/** A file name from a tab's name or another word: without the signs Windows refuses, never empty. */
export function fileStem(name: string, fallback = 'Umwandlung'): string {
  const clean = [...name]
    .map((ch) => (ch.charCodeAt(0) < 32 ? ' ' : ch))
    .join('')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  return clean || fallback;
}

/** The conversion file's name for a stem („Umwandlungen“ → „Umwandlungen.umwandlung.json“). */
export const conversionFileName = (stem: string): string => `${fileStem(stem)}${CONVERSION_FILE_SUFFIX}`;
/** The package's name for a stem („Umwandlungen“ → „Umwandlungen.umwandlung.zip“). */
export const conversionPackageName = (stem: string): string => `${fileStem(stem)}${CONVERSION_PACKAGE_SUFFIX}`;

/* ---------- writing ---------- */

/** The conversion file as text (JSON, two spaces). */
export function writeConversionFile(file: ConversionFile): string {
  return `${JSON.stringify(
    {
      format: CONVERSION_FILE_FORMAT,
      version: CONVERSION_FILE_VERSION,
      scope: file.scope,
      current: file.current,
      conversions: file.conversions.map((c) => ({
        name: c.name,
        source: c.source,
        target: c.target,
        phase: c.phase,
        ...(c.input ? { input: c.input } : {}),
        ...(c.output ? { output: c.output } : {}),
      })),
    },
    null,
    2,
  )}\n`;
}

/* ---------- reading ---------- */

class Refusal {
  constructor(readonly reason: string) {}
}

const refuse = (reason: string): never => {
  throw new Refusal(reason);
};

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** A path inside a package: relative, forward slashes, no empty part, no `.` or `..`. */
function isInnerPath(path: string): boolean {
  if (path === '' || path.startsWith('/') || path.includes('\\')) return false;
  return path.split('/').every((p) => p !== '' && p !== '.' && p !== '..');
}

function conversionIn(v: unknown, at: number): SavedConversion {
  const what = `Umwandlung ${at}`;
  if (!isObject(v)) return refuse(`${what} der Umwandlungsdatei ist kein Eintrag mit Feldern.`);
  const text = (key: string): string | null => {
    const x = v[key];
    if (x === undefined || x === null) return null;
    if (typeof x !== 'string') return refuse(`${what}: „${key}“ ist kein Text.`);
    return x;
  };
  const name = text('name');
  const source = text('source');
  const target = v.target ?? null;
  if (target !== null && !FILE_FORMATS.includes(target as FileFormat))
    refuse(`${what}: das Zielformat „${String(target)}“ kennt der Wandler nicht.`);
  const phase = v.phase ?? null;
  if (phase !== null && !GAEB_PHASES.includes(phase as GaebPhase))
    refuse(`${what}: die GAEB-Phase „${String(phase)}“ kennt der Wandler nicht; er schreibt X81, X82 und X83.`);
  const out: SavedConversion = {
    name: name?.trim() ? name.trim() : null,
    source: source?.trim() ? source : null,
    target: target as FileFormat | null,
    phase: phase as GaebPhase | null,
  };
  for (const key of ['input', 'output'] as const) {
    const path = text(key);
    if (path === null) continue;
    if (!isInnerPath(path)) refuse(`${what}: „${path}“ ist kein Pfad innerhalb des ZIP.`);
    out[key] = path;
  }
  return out;
}

/** Read a conversion file. Never throws: what it cannot read is refused with one German sentence. */
export function readConversionFile(text: string): ConversionFileRead {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: false, reason: 'Die Datei ist keine Umwandlungsdatei des Wandlers: sie ist kein lesbares JSON.' };
  }
  try {
    if (!isObject(data) || data.format !== CONVERSION_FILE_FORMAT)
      return refuse('Die Datei ist keine Umwandlungsdatei des Wandlers.');
    if (data.version !== CONVERSION_FILE_VERSION)
      return refuse(
        `Die Umwandlungsdatei hat die Fassung ${String(data.version)}; dieses Programm liest die Fassung ${CONVERSION_FILE_VERSION}.`,
      );
    const scope = data.scope;
    if (scope !== 'alle' && scope !== 'tab')
      return refuse('Die Umwandlungsdatei sagt nicht, ob sie alle Tabs oder einen Tab enthält („scope“).');
    if (!Array.isArray(data.conversions) || data.conversions.length === 0)
      return refuse('Die Umwandlungsdatei enthält keine Umwandlung.');
    if (scope === 'tab' && data.conversions.length !== 1)
      return refuse(
        `Eine Umwandlungsdatei für einen Tab enthält genau eine Umwandlung; diese enthält ${data.conversions.length}.`,
      );
    const conversions = data.conversions.map((c, i) => conversionIn(c, i + 1));
    const current = data.current ?? 0;
    if (typeof current !== 'number' || !Number.isInteger(current) || current < 0 || current >= conversions.length)
      return refuse('Die Umwandlungsdatei zeigt auf einen Tab, den sie nicht enthält („current“).');
    return { ok: true, file: { scope, current, conversions } };
  } catch (e) {
    if (e instanceof Refusal) return { ok: false, reason: e.reason };
    return { ok: false, reason: 'Die Umwandlungsdatei ließ sich nicht lesen.' };
  }
}

/** Whether a dropped or chosen file is a conversion file (`datei`) or a package (`paket`) rather than a source. */
export function conversionFileKind(name: string, bytes: Uint8Array): 'datei' | 'paket' | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.zip')) return 'paket';
  if (lower.endsWith(CONVERSION_FILE_SUFFIX)) return 'datei';
  if (!lower.endsWith('.json')) return null;
  // Another JSON (an LV-Studio project) is a source: only the format's own name makes it a conversion file.
  try {
    const data: unknown = JSON.parse(new TextDecoder().decode(bytes).replace(/^﻿/, ''));
    return isObject(data) && data.format === CONVERSION_FILE_FORMAT ? 'datei' : null;
  } catch {
    return null;
  }
}

/* ---------- the package ---------- */

/** What a package was written with: the bytes, how many files went in, the sources not loaded, the targets not written. */
export interface PackageWritten {
  bytes: Uint8Array;
  file: ConversionFile;
  inputs: number;
  outputs: number;
  /** Sources a tab names that are not loaded: only named in the conversion file. */
  missing: string[];
  /** Tabs whose target was asked for but is not written (no target, not written, or failed): no output. */
  notWritten: number;
}

/**
 * The package of a desk's tabs (all, or only `only`): the conversion file under `name` at the top, the source files
 * in `Eingang/`, with `outputs` the written files in `Ausgang/`, each name made unique in its folder.
 */
export async function writeConversionPackage(
  state: Pick<DeskState, 'sources' | 'conversions' | 'current'>,
  options: { name: string; outputs: boolean; only?: string },
): Promise<PackageWritten> {
  const file = conversionFileOf(state, options.only);
  const tabs = options.only ? state.conversions.filter((c) => c.id === options.only) : state.conversions;
  const entries: ZipEntry[] = [];
  const inputNames: string[] = [];
  const outputNames: string[] = [];
  const inputOf = new Map<string, string>();
  const missing: string[] = [];
  let notWritten = 0;
  tabs.forEach((c, i) => {
    const saved = file.conversions[i] as SavedConversion;
    const source = c.source ? state.sources.find((s) => s.id === c.source) : undefined;
    if (source) {
      let path = inputOf.get(source.id);
      if (!path) {
        const unique = freeName(source.name, inputNames);
        inputNames.push(unique);
        path = `${PACKAGE_INPUT}/${unique}`;
        inputOf.set(source.id, path);
        entries.push({ name: path, daten: source.bytes });
      }
      saved.input = path;
    } else if (saved.source && !missing.includes(saved.source)) missing.push(saved.source);
    if (!options.outputs) return;
    const written = c.written.state === 'written' ? c.written.result.datei : null;
    if (!written) {
      if (c.target) notWritten += 1;
      return;
    }
    const unique = freeName(written.name, outputNames);
    outputNames.push(unique);
    saved.output = `${PACKAGE_OUTPUT}/${unique}`;
    entries.push({ name: saved.output, daten: written.inhalt });
  });
  entries.unshift({ name: options.name, daten: writeConversionFile(file) });
  return {
    bytes: await writeZipCompressed(entries),
    file,
    inputs: inputNames.length,
    outputs: outputNames.length,
    missing,
    notWritten,
  };
}

export type PackageRead =
  | {
      ok: true;
      file: ConversionFile;
      /** Per conversion its source file from `Eingang/`, or null (none, or not in the ZIP). */
      files: (PackageFile | null)[];
      /** Sources the file names but the ZIP does not hold. */
      missing: string[];
    }
  | { ok: false; reason: string };

/** Read a package. Never throws: a broken ZIP, none or several conversion files, a broken conversion file are refused in one sentence. */
export async function readConversionPackage(bytes: Uint8Array): Promise<PackageRead> {
  let entries: Record<string, Uint8Array>;
  try {
    entries = await readZip(bytes);
  } catch (e) {
    const why = e instanceof Error && e.name === 'ZipFehler' ? ` ${e.message}` : '';
    return { ok: false, reason: `Das ZIP ließ sich nicht lesen.${why}` };
  }
  const own = Object.keys(entries).filter((n) => !n.includes('/') && n.toLowerCase().endsWith(CONVERSION_FILE_SUFFIX));
  if (own.length === 0)
    return { ok: false, reason: `Das ZIP enthält keine Umwandlungsdatei (*${CONVERSION_FILE_SUFFIX}) des Wandlers.` };
  if (own.length > 1)
    return { ok: false, reason: 'Das ZIP enthält mehrere Umwandlungsdateien; der Wandler liest eines mit genau einer.' };
  const read = readConversionFile(new TextDecoder().decode(entries[own[0] as string]));
  if (!read.ok) return read;
  const byPath = new Map<string, PackageFile>();
  const missing: string[] = [];
  const files = read.file.conversions.map((c) => {
    const data = c.input ? entries[c.input] : undefined;
    if (!c.input || !data) {
      if (c.source && !missing.includes(c.source)) missing.push(c.source);
      return null;
    }
    // one file for two tabs stays one file (one object): the desk lists it once
    let f = byPath.get(c.input);
    if (!f) {
      f = { name: c.source ?? (c.input.split('/').pop() as string), bytes: data };
      byPath.set(c.input, f);
    }
    return f;
  });
  return { ok: true, file: read.file, files, missing };
}
