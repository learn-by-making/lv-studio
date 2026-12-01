import { sha256 } from '@lv-studio/archive';
import {
  foundationsRegisterCsv,
  indexHtml,
  readmeText,
  type ProtocolEntry,
  protocolRows,
} from './rendering.js';
import {
  type FilingEntry,
  FOLDER,
  filingPathWithHints,
  isTradeKind,
  versionPath,
  tradeFolderName,
  INDEX_PATH,
  README_PATH,
  MANIFEST_PATH,
  PROJECT_FILE,
  PROTOCOL_PATH,
  projectFolderName,
  REGISTER_PATH,
} from './layout.js';
import {
  emptyManifest,
  type Manifest,
  type ManifestFile,
  writeManifest,
  withUse,
} from './manifest.js';
import { normalisePath, timestampOf } from './names.js';

/**
 * Planning, not writing. `planFiling` says what to write where; the app (File
 * System Access API) or `filingAsZip` carries it out. There is no delete
 * operation in a plan, and `ersetzen` only ever targets the current project
 * file and the generated directory files.
 */

export type WriteOperation =
  | {
      art: 'anlegen';
      pfad: string;
      daten: Uint8Array;
      sha256: string;
      geaendert: string;
      grund: string;
    }
  | {
      art: 'ersetzen';
      pfad: string;
      daten: Uint8Array;
      sha256: string;
      geaendert: string;
      grund: string;
    }
  | {
      art: 'anhaengen';
      pfad: string;
      daten: Uint8Array;
      /** Number of log entries the file already holds. */
      abZeile: number;
      geaendert: string;
      grund: string;
    }
  /** Copy a file already in the folder (the old project state into a backup). */
  | { art: 'kopieren'; von: string; nach: string; grund: string }
  | { art: 'ueberspringen'; pfad: string; grund: string };

export interface FilingPlan {
  projekt: string;
  projektordner: string;
  erstellt: string;
  vorgaenge: WriteOperation[];
  /** The manifest after the plan has been carried out. */
  manifest: Manifest;
  hinweise: string[];
}

export interface FilingOptions {
  projekt: string;
  /** ISO timestamp of this filing. */
  jetzt: string;
  /** The project log (Projektstapel.log). New entries go to protokoll.jsonl. */
  protokoll?: readonly ProtocolEntry[];
  /** Paths found in the folder, also those not in the manifest: never overwritten. */
  vorhandenePfade?: readonly string[];
}

const encoder = new TextEncoder();

function record(
  entry: FilingEntry,
  path: string,
  filingVersion: number,
  sha: string,
  bytes: number,
  now: string,
): ManifestFile {
  return {
    pfad: path,
    sha256: sha,
    bytes,
    art: entry.art,
    unterart: entry.unterart ?? null,
    name: entry.name,
    fassung: entry.fassung?.trim() ? entry.fassung : null,
    ablagefassung: filingVersion,
    stand: entry.stand ?? null,
    eingang: entry.eingang,
    quelle: entry.quelle,
    gewerk: entry.gewerk?.trim() ? entry.gewerk : null,
    phase: entry.phase ?? null,
    spur: entry.spur ?? null,
    verwendetVon: entry.verwendetVon ? [...entry.verwendetVon] : [],
    abgelegt: now,
  };
}

export async function planFiling(
  stock: Manifest | null,
  newOnes: readonly FilingEntry[],
  options: FilingOptions,
): Promise<FilingPlan> {
  const { jetzt: now } = options;
  const manifest: Manifest = stock
    ? {
        ...stock,
        gewerkOrdner: { ...stock.gewerkOrdner },
        dateien: stock.dateien.map((d) => ({ ...d, verwendetVon: [...d.verwendetVon] })),
      }
    : emptyManifest(options.projekt, projectFolderName(options.projekt), now);
  const processes: WriteOperation[] = [];
  const hints: string[] = [];

  // Windows servers do not tell `Plan.pdf` from `plan.pdf`, so neither do we.
  const keyText = (p: string) => normalisePath(p).toLowerCase();
  const occupied = new Set<string>(manifest.dateien.map((d) => keyText(d.pfad)));
  for (const p of options.vorhandenePfade ?? []) occupied.add(keyText(p));
  const sentenceAt = (p: string) => manifest.dateien.find((d) => keyText(d.pfad) === keyText(p));

  /**
   * First free Fassung of a place; or the record that already holds this content. A record noted as
   * removed (`entfernt`) never holds it: its place stays taken, the content gets the next Fassung.
   */
  const freePlace = (base: string, sha: string) => {
    let n = 1;
    while (occupied.has(keyText(versionPath(base, n)))) {
      const sentence = sentenceAt(versionPath(base, n));
      if (sentence && !sentence.entfernt && sentence.sha256 === sha) return { gleich: sentence, nummer: n };
      n += 1;
    }
    return { gleich: null, nummer: n };
  };
  /** The paths found in the folder, when the caller listed it: a record not among them is missing. */
  const found = options.vorhandenePfade ? new Set(options.vorhandenePfade.map(keyText)) : null;

  const create = (sentence: ManifestFile, data: Uint8Array, reason: string) => {
    processes.push({
      art: 'anlegen',
      pfad: sentence.pfad,
      daten: data,
      sha256: sentence.sha256,
      geaendert: sentence.eingang,
      grund: reason,
    });
    manifest.dateien.push(sentence);
    occupied.add(keyText(sentence.pfad));
  };

  for (const entry of newOnes) {
    const data =
      entry.bytes ?? (entry.text !== undefined ? encoder.encode(entry.text) : null);
    if (data === null) {
      hints.push(`„${entry.name}" hat keinen Inhalt und wurde nicht abgelegt.`);
      continue;
    }
    const sha = await sha256(data);
    if (entry.pruefsumme && entry.pruefsumme.toLowerCase() !== sha) {
      hints.push(
        `„${entry.name}": angegebene Datei-ID weicht vom Inhalt ab, abgelegt mit der berechneten.`,
      );
    }
    if (entry.gewerk?.trim() && isTradeKind(entry.art)) {
      manifest.gewerkOrdner[entry.gewerk] ??= tradeFolderName(entry.gewerk, entry.losNr);
    }

    if (entry.art === 'projekt') {
      planProjectState(entry, data, sha);
      continue;
    }

    const { pfad: basis, hinweise: pfadHinweise } = filingPathWithHints(entry, {
      gewerkOrdner: manifest.gewerkOrdner,
    });
    hints.push(...pfadHinweise);
    const place = freePlace(basis, sha);
    if (place.gleich) {
      place.gleich.verwendetVon = withUse(
        place.gleich.verwendetVon,
        entry.verwendetVon ?? [],
      );
      if (found && !found.has(keyText(place.gleich.pfad))) {
        // Listed and not there: the same content goes back to its own place. Nothing is there to
        // overwrite, and the record already says this content lies here.
        processes.push({
          art: 'anlegen',
          pfad: place.gleich.pfad,
          daten: data,
          sha256: sha,
          geaendert: entry.eingang,
          grund: 'Fehlte im Ordner, mit gleichem Inhalt wieder angelegt.',
        });
        continue;
      }
      processes.push({
        art: 'ueberspringen',
        pfad: place.gleich.pfad,
        grund: 'Bereits abgelegt, gleiche Datei-ID.',
      });
      continue;
    }
    const path = versionPath(basis, place.nummer);
    const elsewhere = manifest.dateien.find((d) => d.sha256 === sha && !d.entfernt);
    if (elsewhere) {
      hints.push(`„${entry.name}" ist inhaltsgleich mit ${elsewhere.pfad}, trotzdem abgelegt.`);
    }
    create(
      record(entry, path, place.nummer, sha, data.byteLength, now),
      data,
      place.nummer > 1
        ? `Neue Fassung F${place.nummer}: gleicher Name, anderer Inhalt.`
        : 'Neu abgelegt.',
    );
  }

  function planProjectState(entry: FilingEntry, data: Uint8Array, sha: string) {
    const current = manifest.dateien.find((d) => d.pfad === PROJECT_FILE && !d.entfernt);
    if (current && current.sha256 === sha) {
      processes.push({
        art: 'ueberspringen',
        pfad: PROJECT_FILE,
        grund: 'Projektstand unverändert.',
      });
      return;
    }
    const backupBase = (atTime: string) =>
      filingPathWithHints({ ...entry, art: 'sicherung', eingang: atTime }).pfad;
    // The state being replaced must exist somewhere else first.
    if (current) {
      const backedUp = manifest.dateien.some(
        (d) => d.art === 'sicherung' && d.sha256 === current.sha256 && !d.entfernt,
      );
      if (!backedUp) {
        const place = freePlace(backupBase(current.eingang), current.sha256);
        const after = versionPath(backupBase(current.eingang), place.nummer);
        processes.push({
          art: 'kopieren',
          von: PROJECT_FILE,
          nach: after,
          grund: 'Bisheriger Projektstand wird vor dem Ersetzen gesichert.',
        });
        manifest.dateien.push({
          ...current,
          pfad: after,
          art: 'sicherung',
          ablagefassung: place.nummer,
          abgelegt: now,
        });
        occupied.add(keyText(after));
      }
    }
    // A project file lies there that the Ablage does not know (listed, no record): it is copied into a
    // backup first and never lost; the copy stays without a record, so the check names it „unbekannt“.
    if (!current && found?.has(keyText(PROJECT_FILE))) {
      const place = freePlace(backupBase(now), '');
      const after = versionPath(backupBase(now), place.nummer);
      processes.push({
        art: 'kopieren',
        von: PROJECT_FILE,
        nach: after,
        grund: 'Eine Projektdatei, die die Ablage nicht kannte, wird vor dem Ersetzen gesichert.',
      });
      occupied.add(keyText(after));
      hints.push(`${PROJECT_FILE} lag schon im Ordner und war der Ablage unbekannt; gesichert als ${after}.`);
    }
    const isNew = record(entry, PROJECT_FILE, 1, sha, data.byteLength, now);
    processes.push({
      art: current ? 'ersetzen' : 'anlegen',
      pfad: PROJECT_FILE,
      daten: data,
      sha256: sha,
      geaendert: entry.eingang,
      grund: current
        ? 'Aktueller Projektstand, ersetzt den bisherigen.'
        : 'Aktueller Projektstand.',
    });
    if (current) manifest.dateien[manifest.dateien.indexOf(current)] = isNew;
    else manifest.dateien.push(isNew);
    occupied.add(keyText(PROJECT_FILE));

    const base = backupBase(entry.eingang);
    const place = freePlace(base, sha);
    if (!place.gleich) {
      const path = versionPath(base, place.nummer);
      create(
        { ...isNew, pfad: path, art: 'sicherung', ablagefassung: place.nummer },
        data,
        'Sicherung dieser Speicherung.',
      );
    }
  }

  // The log: append what is new; it never shrinks.
  if (options.protokoll) {
    const from = manifest.protokollZeilen;
    if (options.protokoll.length < from) {
      hints.push(
        `Das Projektprotokoll hat ${options.protokoll.length} Einträge, die Ablage schon ${from}. Nichts angehängt; das Protokoll wird nie gekürzt.`,
      );
    } else if (options.protokoll.length > from) {
      const data = encoder.encode(protocolRows(options.protokoll, from));
      const newFile = from === 0 && !occupied.has(keyText(PROTOCOL_PATH));
      processes.push(
        newFile
          ? {
              art: 'anlegen',
              pfad: PROTOCOL_PATH,
              daten: data,
              sha256: await sha256(data),
              geaendert: now,
              grund: 'Protokoll angelegt.',
            }
          : {
              art: 'anhaengen',
              pfad: PROTOCOL_PATH,
              daten: data,
              abZeile: from,
              geaendert: now,
              grund: `${options.protokoll.length - from} neue Protokollzeilen.`,
            },
      );
      manifest.protokollZeilen = options.protokoll.length;
    }
  }

  const changed = processes.some((v) => v.art !== 'ueberspringen');
  if (stock === null || changed) {
    manifest.geschrieben = now;
    const directory: [string, string, string][] = [
      [REGISTER_PATH, foundationsRegisterCsv(manifest), 'Register der Grundlagen.'],
      [INDEX_PATH, indexHtml(manifest), 'Übersicht für den Browser.'],
      [README_PATH, readmeText(manifest.projekt, now), 'Erklärung der Ablage.'],
      // Last, so an interrupted run leaves the old manifest: then the new files
      // show up as unknown extras, never as missing.
      [MANIFEST_PATH, writeManifest(manifest), 'Verzeichnis aller Dateien.'],
    ];
    // A directory file lying in a folder the tool has not written (no manifest of it there) is
    // someone's own: copied into a backup before it is replaced, never lost. Without a
    // listing nothing is known about the folder, as before.
    const toolsFolder = stock !== null && found?.has(keyText(MANIFEST_PATH)) === true;
    const backupDir = `${FOLDER.sicherung.ordner}/${timestampOf(new Date(now))}`;
    for (const [path] of directory) {
      if (toolsFolder || !found?.has(keyText(path))) continue;
      const base = `${backupDir}/${path.split('/').pop() as string}`;
      const after = versionPath(base, freePlace(base, '').nummer);
      processes.push({
        art: 'kopieren',
        von: path,
        nach: after,
        grund: 'Eine Verzeichnisdatei, die nicht von LV-Studio stammt, wird vor dem Ersetzen gesichert.',
      });
      occupied.add(keyText(after));
      hints.push(`${path} lag schon im Ordner und stammt nicht von LV-Studio; gesichert als ${after}.`);
    }
    for (const [path, text, reason] of directory) {
      const data = encoder.encode(text);
      processes.push({
        art: stock === null && !occupied.has(keyText(path)) ? 'anlegen' : 'ersetzen',
        pfad: path,
        daten: data,
        sha256: await sha256(data),
        geaendert: now,
        grund: reason,
      });
    }
  }

  return {
    projekt: manifest.projekt,
    projektordner: manifest.projektordner,
    erstellt: now,
    vorgaenge: processes,
    manifest,
    hinweise: hints,
  };
}

/** The backups in a manifest, for `sicherungsplan`. */
export function backupsFrom(manifest: Manifest): { pfad: string; am: Date }[] {
  return manifest.dateien
    .filter((d) => d.art === 'sicherung' && !d.entfernt)
    .map((d) => ({ pfad: d.pfad, am: new Date(d.eingang) }))
    .filter((s) => !Number.isNaN(s.am.getTime()));
}
