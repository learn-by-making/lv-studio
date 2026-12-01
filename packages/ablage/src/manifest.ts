import type { FilingKind, Phase, Use } from './layout.js';

/**
 * `00_Projekt/manifest.json`: every file the tool filed, with its checksum.
 *
 * The manifest is the record, the folder is the evidence. Lines are never
 * dropped: a backup removed after confirmation keeps its line with `entfernt`,
 * so the manifest still says that it existed and why it is gone.
 */

export const MANIFEST_FORMAT = 'lvstudio-ablage/1' as const;

export interface Removal {
  am: string;
  grund: string;
}

export interface ManifestFile {
  /** Relative to the project folder, forward slashes. */
  pfad: string;
  sha256: string;
  bytes: number;
  art: FilingKind;
  unterart: string | null;
  /** The name as the planner wrote it, before transcription. */
  name: string;
  /** The Fassung as people say it („Index C"), null when none was given. */
  fassung: string | null;
  /** 1 for the first file in this place, 2 for `_F2` and so on. */
  ablagefassung: number;
  stand: string | null;
  eingang: string;
  quelle: string;
  gewerk: string | null;
  phase: Phase | null;
  spur: string | null;
  verwendetVon: Use[];
  /** When the tool wrote it into the folder. */
  abgelegt: string;
  entfernt?: Removal;
}

export interface Manifest {
  format: typeof MANIFEST_FORMAT;
  projekt: string;
  projektordner: string;
  geschrieben: string;
  /** Folder name per Gewerk, fixed at first use so paths stay valid. */
  gewerkOrdner: Record<string, string>;
  /** How many log entries protokoll.jsonl already holds. */
  protokollZeilen: number;
  dateien: ManifestFile[];
}

export function emptyManifest(project: string, projectFolder: string, atTime: string): Manifest {
  return {
    format: MANIFEST_FORMAT,
    projekt: project,
    projektordner: projectFolder,
    geschrieben: atTime,
    gewerkOrdner: {},
    protokollZeilen: 0,
    dateien: [],
  };
}

export function writeManifest(manifest: Manifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export type ManifestResult = { ok: true; manifest: Manifest } | { ok: false; fehler: string };

const isText = (v: unknown): v is string => typeof v === 'string';

/** Read a manifest back. Refuses anything that is not `lvstudio-ablage/1`. */
export function readManifest(text: string): ManifestResult {
  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    return { ok: false, fehler: 'manifest.json ist kein gültiges JSON.' };
  }
  if (typeof data !== 'object' || data === null) {
    return { ok: false, fehler: 'manifest.json enthält kein Objekt.' };
  }
  const m = data as Partial<Manifest>;
  if (m.format !== MANIFEST_FORMAT) {
    return {
      ok: false,
      fehler: `Unbekanntes Format „${String(m.format)}", erwartet ${MANIFEST_FORMAT}.`,
    };
  }
  if (!Array.isArray(m.dateien) || !isText(m.projekt) || !isText(m.projektordner)) {
    return { ok: false, fehler: 'manifest.json ist unvollständig (projekt, dateien).' };
  }
  for (const [i, d] of m.dateien.entries()) {
    if (!isText(d?.pfad) || !isText(d?.sha256) || typeof d?.bytes !== 'number') {
      return { ok: false, fehler: `Eintrag ${i + 1} ohne Pfad, Datei-ID oder Größe.` };
    }
  }
  return {
    ok: true,
    manifest: {
      format: MANIFEST_FORMAT,
      projekt: m.projekt,
      projektordner: m.projektordner,
      geschrieben: isText(m.geschrieben) ? m.geschrieben : '',
      gewerkOrdner: m.gewerkOrdner ?? {},
      protokollZeilen: typeof m.protokollZeilen === 'number' ? m.protokollZeilen : 0,
      dateien: m.dateien,
    },
  };
}

/** Files that are meant to be in the folder now. */
export function currentFiles(manifest: Manifest): ManifestFile[] {
  return manifest.dateien.filter((d) => !d.entfernt);
}

/** Record that a Spur (and LV-Fassung) used a file. Returns a new manifest. */
export function noteUse(
  manifest: Manifest,
  path: string,
  use: Use,
): Manifest {
  return {
    ...manifest,
    dateien: manifest.dateien.map((d) =>
      d.pfad === path ? { ...d, verwendetVon: withUse(d.verwendetVon, [use]) } : d,
    ),
  };
}

export function withUse(soFar: Use[], isNew: readonly Use[]): Use[] {
  const list = [...soFar];
  for (const v of isNew) {
    if (!list.some((b) => b.spur === v.spur && b.lvFassung === v.lvFassung)) list.push(v);
  }
  return list;
}

export type RemovalResult = { manifest: Manifest; abgelehnt: string[] };

/**
 * Note that a filed file is gone from the folder and its link was forgotten on purpose (a file
 * deleted because it is of no use any more).
 * The line stays with `entfernt`, as for a removed backup; this only records what the planner did
 * outside, it never deletes. The caller says the file is gone; a file already noted is left as it is.
 */
export function noteGone(
  manifest: Manifest,
  path: string,
  atTime: string,
  reason: string,
): RemovalResult {
  const d = manifest.dateien.find((x) => x.pfad === path);
  if (!d) return { manifest, abgelehnt: [`${path}: nicht im Verzeichnis.`] };
  if (d.entfernt) return { manifest, abgelehnt: [] };
  return {
    abgelehnt: [],
    manifest: {
      ...manifest,
      dateien: manifest.dateien.map((x) => (x === d ? { ...x, entfernt: { am: atTime, grund: reason } } : x)),
    },
  };
}

/**
 * Mark backups as removed after the planner confirmed it. Only backups: every
 * other file is a record and has no removal path. The line stays.
 */
export function noteRemoval(
  manifest: Manifest,
  paths: readonly string[],
  atTime: string,
  reason: string,
): RemovalResult {
  const rejected: string[] = [];
  const target = new Set(paths);
  for (const path of paths) {
    const d = manifest.dateien.find((x) => x.pfad === path);
    if (!d) rejected.push(`${path}: nicht im Verzeichnis.`);
    else if (d.art !== 'sicherung') rejected.push(`${path}: keine Sicherung, wird nie entfernt.`);
  }
  return {
    abgelehnt: rejected,
    manifest: {
      ...manifest,
      dateien: manifest.dateien.map((d) =>
        target.has(d.pfad) && d.art === 'sicherung' && !d.entfernt
          ? { ...d, entfernt: { am: atTime, grund: reason } }
          : d,
      ),
    },
  };
}
