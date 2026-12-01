import { DIRECTORY_FILES } from './layout.js';
import { currentFiles, type Manifest, type ManifestFile } from './manifest.js';
import { normalisePath } from './names.js';

/**
 * Compare the manifest with what is really in the folder. A check reports, it
 * never changes: an unknown file is named and left where it is, a changed one
 * is named with both checksums, and nothing is restored or deleted.
 */

export interface ExistingFile {
  pfad: string;
  sha256: string;
}

export interface CheckReport {
  /** In the manifest, not in the folder. */
  fehlend: ManifestFile[];
  /** In both, but the content differs: changed outside the tool. */
  veraendert: { datei: ManifestFile; gefunden: string }[];
  /** In the folder, not in the manifest. Reported, never deleted. */
  unbekannt: ExistingFile[];
  /** Recorded as removed (confirmed backup removal) but still present. */
  nochVorhanden: ManifestFile[];
  unveraendert: number;
  zusammenfassung: string;
}

export function checkFiling(
  manifest: Manifest,
  existingFiles: readonly ExistingFile[],
): CheckReport {
  const keyText = (p: string) => normalisePath(p).toLowerCase();
  // A listing may start at the parent folder: strip the project folder name.
  const prefix = `${manifest.projektordner.toLowerCase()}/`;
  const relativePath = (p: string) => {
    const k = keyText(p);
    return k.startsWith(prefix) ? k.slice(prefix.length) : k;
  };
  const found = new Map<string, ExistingFile>();
  for (const d of existingFiles) found.set(relativePath(d.pfad), d);

  const report: CheckReport = {
    fehlend: [],
    veraendert: [],
    unbekannt: [],
    nochVorhanden: [],
    unveraendert: 0,
    zusammenfassung: '',
  };
  const known = new Set<string>(DIRECTORY_FILES.map((p) => p.toLowerCase()));
  for (const d of manifest.dateien) known.add(keyText(d.pfad));

  for (const d of manifest.dateien.filter((x) => x.entfernt)) {
    if (found.has(keyText(d.pfad))) report.nochVorhanden.push(d);
  }
  for (const d of currentFiles(manifest)) {
    const there = found.get(keyText(d.pfad));
    if (!there) report.fehlend.push(d);
    else if (there.sha256.toLowerCase() !== d.sha256.toLowerCase()) {
      report.veraendert.push({ datei: d, gefunden: there.sha256 });
    } else report.unveraendert += 1;
  }
  for (const [k, d] of found) {
    if (!known.has(k)) report.unbekannt.push(d);
  }

  const pieces = [`${report.unveraendert} unverändert`];
  if (report.fehlend.length) pieces.push(`${report.fehlend.length} fehlen`);
  if (report.veraendert.length) {
    pieces.push(`${report.veraendert.length} außerhalb von LV-Studio geändert`);
  }
  if (report.unbekannt.length) {
    pieces.push(`${report.unbekannt.length} unbekannt (nicht gelöscht)`);
  }
  if (report.nochVorhanden.length) {
    pieces.push(`${report.nochVorhanden.length} als entfernt vermerkt, aber noch vorhanden`);
  }
  report.zusammenfassung = `Ablage geprüft: ${pieces.join(', ')}.`;
  return report;
}
