import {
  extensionOf,
  MAX_PROJECT_FOLDER,
  MAX_RELATIVE_PATH,
  pathPart,
  dayFromText,
  timestampOf,
} from './names.js';

/**
 * The folder layout on the office server.
 *
 * One folder per project, numbered so it sorts the same in every file manager, and readable
 * without LV-Studio: `00_Projekt/LIESMICH.txt` explains every folder, `00_Projekt/index.html`
 * lists every file. The Gewerk comes first: what serves every
 * Gewerk lies once in `01_Grundlagen`, each Gewerk has its own folder (`tradeFolderName`) with her
 * four phases inside (`1_Ausschreibung`, `2_Vergabe`, `3_Nachtraege`, `4_Abrechnung`), and the
 * project-wide folders follow as 80 to 83, then `90_Sicherungen`:
 *
 * ```
 * 00_Projekt/  01_Grundlagen/<Plaene|Raumlisten|Modelle|Kostenberechnung|Bauzeitenplan|Sonstiges>/
 * <Los>_<Gewerk>/1_Ausschreibung/<Mengenermittlung|Preisermittlung|Vorlagen/…|Vortexte|Produkte|LV/<Datum_Fassung>|Lese-LV/<Datum_Fassung>>
 * <Los>_<Gewerk>/2_Vergabe/<Angebote|Ruecklaeufe|Preisspiegel|Auftrag>, …/3_Nachtraege, …/4_Abrechnung/<Aufmass|Rechnungen>
 * 80_Termine  81_Offene_Punkte  82_BIM-Pruefung  83_Korrespondenz  90_Sicherungen
 * ```
 *
 * A manifest written with the older numbered folders (`04_LV`, `07_Vergabe` …) is still read: its
 * paths record where files lie and are never rewritten.
 */

/** Same keys as `PhaseKey` in @lv-studio/stapel, kept structural on purpose. */
export type Phase =
  | 'grundlagen'
  | 'produkte'
  | 'vorlagen'
  | 'mengen'
  | 'texte'
  | 'uebergeordnet'
  | 'export'
  | 'leselv'
  | 'offen';

/** Kinds filed in a folder of the project itself (stored values, German). */
export type ProjectFilingKind =
  | 'projekt'
  | 'grundlage'
  | 'termine'
  | 'offene-punkte'
  | 'bim-pruefung'
  | 'korrespondenz'
  | 'sicherung';

/** Kinds filed in the folder of a Gewerk (stored values, German); without a Gewerk under `Projektweit`. */
export type TradeFilingKind =
  | 'mengenermittlung'
  | 'preisermittlung'
  | 'vorlage'
  | 'vortext'
  | 'produkt'
  | 'lv'
  | 'leselv'
  | 'vergabe'
  | 'nachtrag'
  | 'abrechnung';

export type FilingKind = ProjectFilingKind | TradeFilingKind;

export const FOUNDATIONS_KINDS = [
  'Plaene',
  'Raumlisten',
  'Modelle',
  'Kostenberechnung',
  'Bauzeitenplan',
  'Sonstiges',
] as const;
export const TEMPLATES_KINDS = ['Eigene-LV', 'Fremd-LV', 'Herstellertexte'] as const;
/**
 * Sub-folder names of an older layout and the name that took their place (maintainer,
 * 14.12.2026: „Büro“ is „eigen“). A folder of the old name on disk is never renamed: the manifest
 * keeps its paths as the record of where the files lie, and only a new file goes to the new name.
 */
export const OLD_SUBFOLDER_NAMES: Readonly<Record<string, string>> = { 'Buero-LV': 'Eigene-LV' };
export const PROOF_LV_KINDS = ['ausgang', 'eingang', 'hinweise'] as const;
export const AWARD_KINDS = ['Angebote', 'Ruecklaeufe', 'Preisspiegel', 'Auftrag'] as const;
export const BILLING_KINDS = ['Aufmass', 'Rechnungen'] as const;

export interface Folder {
  ordner: string;
  titel: string;
  /** Plain German, for LIESMICH.txt and index.html. */
  erklaerung: string;
}

/** The folders on the project's top level, in the order of their numbers. */
export const FOLDER = {
  projekt: {
    ordner: '00_Projekt',
    titel: 'Projekt',
    erklaerung:
      'Aktueller Projektstand (projekt.lvstudio), diese Erklärung, das Protokoll aller Schritte (protokoll.jsonl, wird nur ergänzt), das Verzeichnis aller Dateien mit Datei-ID (manifest.json) und eine Übersicht zum Öffnen im Browser (index.html).',
  },
  grundlage: {
    ordner: '01_Grundlagen',
    titel: 'Grundlagen',
    erklaerung:
      'Alles, was von außen kam und dem LV zugrunde liegt, für alle Gewerke: Pläne, Raumlisten, Modelle, Kostenberechnung, Bauzeitenplan, Sonstiges. Eine Datei, die mehreren Gewerken dient, liegt hier einmal. Jede Datei mit Datum im Namen. grundlagenregister.csv nennt Stand, Eingang, Datei-ID und welcher Workflow sie verwendet.',
  },
  termine: {
    ordner: '80_Termine',
    titel: 'Termine',
    erklaerung:
      'Vergabeterminplan und LV-Terminplan als Tabelle (CSV/XLSX) und als Kalenderdatei (.ics), jede Fassung mit Datum.',
  },
  'offene-punkte': {
    ordner: '81_Offene_Punkte',
    titel: 'Offene Punkte',
    erklaerung:
      'Eingefrorene Zwischenstände der offenen Punkte, zum Beispiel vor einer Besprechung mit der Bauherrschaft.',
  },
  'bim-pruefung': {
    ordner: '82_BIM-Pruefung',
    titel: 'BIM-Pruefung',
    erklaerung:
      'Prüfberichte zum Gebäudemodell und BCF-Dateien für die Rückmeldung an die Planung.',
  },
  korrespondenz: {
    ordner: '83_Korrespondenz',
    titel: 'Korrespondenz',
    erklaerung:
      'E-Mails, wie sie kamen (.eml oder .msg, nicht umgewandelt), je E-Mail ein Ordner mit Datum, Absender und Betreff, die Anhänge daneben. Ein übernommener Plan aus einem Anhang liegt zusätzlich unter Grundlagen.',
  },
  sicherung: {
    ordner: '90_Sicherungen',
    titel: 'Sicherungen',
    erklaerung:
      'Je Speicherung ein Ordner mit Datum und Uhrzeit, darin der damalige Projektstand. Alte Sicherungen werden nur nach Rückfrage entfernt.',
  },
} as const satisfies Record<ProjectFilingKind, Folder>;

/** The folder of a per-Gewerk file without a Gewerk, beside the Gewerk folders (as before). */
export const PROJECT_WIDE_TRADE_FOLDER = 'Projektweit';

/** The four phases inside a Gewerk folder, in their words and order. */
export const TRADE_PHASE_FOLDERS = [
  {
    ordner: '1_Ausschreibung',
    titel: 'Ausschreibung',
    erklaerung:
      'Mengenermittlung (auch ein Regelsatz für dieses Projekt und die Messliste), Preisermittlung (Preisspiegel früherer Vergaben und alles, worauf die geschätzten Preise beruhen), Vorlagen (Eigene-LV, Fremd-LV, Herstellertexte), Vortexte, Produkte, LV je Fassung (GAEB, PDF, XLSX und herkunft.json) und Lese-LV je Fassung (ausgang, eingang, Hinweistabelle).',
  },
  {
    ordner: '2_Vergabe',
    titel: 'Vergabe',
    erklaerung:
      'Angebote (X84), Ruecklaeufe (Rückfragen, Nachreichungen), Preisspiegel und Auftrag (X86).',
  },
  {
    ordner: '3_Nachtraege',
    titel: 'Nachträge',
    erklaerung: 'Nachtragsangebote und ihre Unterlagen, jede Datei mit Datum.',
  },
  {
    ordner: '4_Abrechnung',
    titel: 'Abrechnung',
    erklaerung: 'Aufmass (auch DA11) und Rechnungen.',
  },
] as const satisfies readonly Folder[];

/** Where each per-Gewerk kind lies inside the Gewerk folder (`ordner` is relative to it). */
export const TRADE_FOLDER = {
  mengenermittlung: {
    ordner: '1_Ausschreibung/Mengenermittlung',
    titel: 'Mengenermittlung',
    erklaerung:
      'Bauteillisten der Mengenermittlung, ein Regelsatz für dieses Projekt, die Messliste.',
  },
  preisermittlung: {
    ordner: '1_Ausschreibung/Preisermittlung',
    titel: 'Preisermittlung',
    erklaerung:
      'Preisspiegel früherer Vergaben und alles, worauf die geschätzten Preise beruhen.',
  },
  vorlage: {
    ordner: '1_Ausschreibung/Vorlagen',
    titel: 'Vorlagen',
    erklaerung:
      'Texte, aus denen das LV gebaut wird: Eigene-LV (eigene Standard-LVs; in älteren Projekten heißt der Ordner Buero-LV und bleibt so), Fremd-LV (übernommene LV anderer), Herstellertexte.',
  },
  vortext: {
    ordner: '1_Ausschreibung/Vortexte',
    titel: 'Vortexte',
    erklaerung: 'Vorbemerkungen und Ausführungsbeschreibungen, als Text, Markdown oder HTML.',
  },
  produkt: {
    ordner: '1_Ausschreibung/Produkte',
    titel: 'Produkte',
    erklaerung:
      'Leitfabrikate, Datenblätter und Produktlisten. Ein Fabrikat hier ist eine Unterlage, keine Festlegung im LV.',
  },
  lv: {
    ordner: '1_Ausschreibung/LV',
    titel: 'Leistungsverzeichnisse',
    erklaerung:
      'Je Fassung ein Ordner mit Datum: GAEB-Dateien (X83, X82), PDF, Mengenermittlung (XLSX) und herkunft.json (aus welchem Projektstand die Dateien stammen).',
  },
  leselv: {
    ordner: '1_Ausschreibung/Lese-LV',
    titel: 'Lese-LV',
    erklaerung:
      'Je Fassung ein Ordner: ausgang (was zum Lesen verschickt wurde), eingang (was mit Kommentaren zurückkam) und die Hinweistabelle.',
  },
  vergabe: {
    ordner: '2_Vergabe',
    titel: 'Vergabe',
    erklaerung: 'Angebote (X84), Ruecklaeufe, Preisspiegel und Auftrag (X86).',
  },
  nachtrag: {
    ordner: '3_Nachtraege',
    titel: 'Nachträge',
    erklaerung: 'Nachtragsangebote und ihre Unterlagen.',
  },
  abrechnung: {
    ordner: '4_Abrechnung',
    titel: 'Abrechnung',
    erklaerung: 'Aufmass (auch DA11) und Rechnungen.',
  },
} as const satisfies Record<TradeFilingKind, Folder>;

/** Is this kind filed in the folder of a Gewerk (or under `Projektweit` without one)? */
export function isTradeKind(kind: string): kind is TradeFilingKind {
  return Object.hasOwn(TRADE_FOLDER, kind);
}

/** Files the tool rewrites itself. Everything else is written once, never replaced. */
export const PROJECT_FILE = `${FOLDER.projekt.ordner}/projekt.lvstudio`;
export const MANIFEST_PATH = `${FOLDER.projekt.ordner}/manifest.json`;
export const README_PATH = `${FOLDER.projekt.ordner}/LIESMICH.txt`;
export const INDEX_PATH = `${FOLDER.projekt.ordner}/index.html`;
export const PROTOCOL_PATH = `${FOLDER.projekt.ordner}/protokoll.jsonl`;
export const REGISTER_PATH = `${FOLDER.grundlage.ordner}/grundlagenregister.csv`;

/** Generated by the tool, regenerated every time, not listed in the manifest. */
export const DIRECTORY_FILES = [
  MANIFEST_PATH,
  README_PATH,
  INDEX_PATH,
  PROTOCOL_PATH,
  REGISTER_PATH,
] as const;

/** The only paths a plan may replace. */
export const REPLACEABLE_PATHS: readonly string[] = [PROJECT_FILE, ...DIRECTORY_FILES];

/** Where a Spur's phase files its output. */
export function kindForPhase(phase: Phase): FilingKind {
  switch (phase) {
    case 'grundlagen':
      return 'grundlage';
    case 'produkte':
      return 'produkt';
    case 'vorlagen':
      return 'vorlage';
    case 'texte':
      return 'vortext';
    case 'leselv':
      return 'leselv';
    case 'offen':
      return 'offene-punkte';
    default:
      // mengen, uebergeordnet, export: all end in the LV of the Gewerk.
      return 'lv';
  }
}

export interface Use {
  /** Spur id from the project stack. */
  spur: string;
  /** The LV-Fassung that used the file, if known. */
  lvFassung?: string;
}

/** One file to be filed. */
export interface FilingEntry {
  art: FilingKind;
  /**
   * Sub-folder: one of FOUNDATIONS_KINDS, TEMPLATES_KINDS, PROOF_LV_KINDS, AWARD_KINDS or
   * BILLING_KINDS, depending on `art`. Unknown values are reported and filed under the fallback
   * (Sonstiges, Fremd-LV, hinweise, Ruecklaeufe; for `abrechnung` directly in `4_Abrechnung`).
   * For `korrespondenz` it is the mail's own folder
   * (`<JJJJ-MM-TT>_<Absender>_<Betreff>`, see `korrespondenzOrdnerName`).
   */
  unterart?: string;
  phase?: Phase;
  /** Spur id that produced the file. */
  spur?: string;
  /** Gewerk name as the planner wrote it. Missing for project-wide files. */
  gewerk?: string;
  losNr?: string;
  /** What the file is („Grundriss EG", „LV Bodenbelag"). */
  name: string;
  /**
   * The file's name without extension when a naming rule already made it (`inputFileName`); it
   * then stands instead of `<Datum>_<Name>_<Fassung>`, shortened like a name when the path would
   * pass MAX_RELATIVE_PATH. Not stored: the manifest keeps the path.
   */
  dateiname?: string;
  endung: string;
  /** The Fassung as people say it: „Index C", „Ausschreibung", „Vorabzug". */
  fassung?: string;
  /** Date of the content (plan date, Stand of a list), ISO. */
  stand?: string;
  /** When it arrived or was produced, ISO timestamp. */
  eingang: string;
  /** Where it came from: „E-Mail Tragwerksplanung", „erzeugt", „Import". */
  quelle: string;
  /** SHA-256, computed from the content when missing. */
  pruefsumme?: string;
  bytes?: Uint8Array;
  text?: string;
  verwendetVon?: Use[];
}

export interface PathOptions {
  /** Folder name already given to a Gewerk (manifest.gewerkOrdner). */
  gewerkOrdner?: Record<string, string>;
}

export interface PathResult {
  pfad: string;
  hinweise: string[];
}

/** `<Losnr>_<Gewerk>` or `Los-offen_<Gewerk>`; once given, a name stays. */
export function tradeFolderName(trade: string, lotNo?: string): string {
  const lotValue = lotNo?.trim() ? pathPart(lotNo, 12) : 'Los-offen';
  return pathPart(`${lotValue}_${trade}`, 48);
}

/** The project folder: `Buerohaus_Lindenhof`. */
export function projectFolderName(project: string): string {
  return pathPart(project, MAX_PROJECT_FOLDER);
}

function subfolder(
  value: string | undefined,
  allowed: readonly string[],
  substitute: string,
  hints: string[],
): string {
  if (value === undefined || value === '') return substitute;
  const key = pathPart(value).toLowerCase();
  const hits = allowed.find((e) => e.toLowerCase() === key);
  if (hits) return hits;
  // A stored sub-kind of an older name: a new file goes to the folder of the new name.
  const renamed = Object.entries(OLD_SUBFOLDER_NAMES).find(([old]) => old.toLowerCase() === key)?.[1];
  if (renamed && allowed.includes(renamed)) return renamed;
  hints.push(
    substitute === ''
      ? `Unterart „${value}" ist nicht vorgesehen, ohne Unterordner abgelegt.`
      : `Unterart „${value}" ist nicht vorgesehen, abgelegt unter ${substitute}.`,
  );
  return substitute;
}

function datePart(entry: FilingEntry): string {
  return dayFromText(entry.stand) ?? dayFromText(entry.eingang) ?? 'ohne-Datum';
}

/** `<YYYY-MM-DD>_<Name>[_<Fassung>]` without extension, or the name a naming rule gave. */
function datedStemName(entry: FilingEntry, maxName: number): string {
  if (entry.dateiname?.trim()) return pathPart(entry.dateiname, namedMax(maxName));
  const pieces = [datePart(entry), pathPart(entry.name, maxName)];
  if (entry.fassung?.trim()) pieces.push(pathPart(entry.fassung, 20));
  return pieces.join('_');
}

/**
 * A name a rule made holds the date and more besides the name: it gets twice the room of a plain
 * name (100 characters, `INPUT_NAME_MAX`), and shrinks with it when the path is long.
 */
const namedMax = (maxName: number) => 2 * maxName;

/** The file's own name in a Fassung folder (LV, Lese-LV) or a mail folder. */
function plainStemName(entry: FilingEntry, maxName: number): string {
  return entry.dateiname?.trim()
    ? pathPart(entry.dateiname, namedMax(maxName))
    : pathPart(entry.name, maxName);
}

function versionFolder(entry: FilingEntry): string {
  const f = entry.fassung?.trim() ? pathPart(entry.fassung, 24) : 'ohne-Fassung';
  return `${datePart(entry)}_${f}`;
}

function buildPath(entry: FilingEntry, maxName: number, options: PathOptions, h: string[]): string {
  const ext = extensionOf(entry.endung);
  const dated = () => `${datedStemName(entry, maxName)}.${ext}`;
  const plain = () => `${plainStemName(entry, maxName)}.${ext}`;
  if (isTradeKind(entry.art)) {
    // Gewerk first: `<Los>_<Gewerk>/<Phase>/…`; without a Gewerk under Projektweit.
    const gewerk = entry.gewerk?.trim();
    const trade = gewerk
      ? (options.gewerkOrdner?.[entry.gewerk as string] ?? tradeFolderName(gewerk, entry.losNr))
      : PROJECT_WIDE_TRADE_FOLDER;
    const here = `${trade}/${TRADE_FOLDER[entry.art].ordner}`;
    switch (entry.art) {
      case 'mengenermittlung':
      case 'preisermittlung':
      case 'vortext':
      case 'produkt':
      case 'nachtrag':
        return `${here}/${dated()}`;
      case 'vorlage': {
        const u = subfolder(entry.unterart, TEMPLATES_KINDS, 'Fremd-LV', h);
        return `${here}/${u}/${dated()}`;
      }
      case 'lv':
        if (!gewerk) h.push('LV ohne Gewerk, abgelegt unter Projektweit.');
        return `${here}/${versionFolder(entry)}/${plain()}`;
      case 'leselv': {
        const u = subfolder(entry.unterart, PROOF_LV_KINDS, 'hinweise', h);
        const base = `${here}/${versionFolder(entry)}`;
        return u === 'hinweise' ? `${base}/${plain()}` : `${base}/${u}/${plain()}`;
      }
      case 'vergabe': {
        const u = subfolder(entry.unterart, AWARD_KINDS, 'Ruecklaeufe', h);
        return `${here}/${u}/${dated()}`;
      }
      case 'abrechnung': {
        // No sub-folder is guessed: without a known one the file lies in 4_Abrechnung itself.
        const u = subfolder(entry.unterart, BILLING_KINDS, '', h);
        return u === '' ? `${here}/${dated()}` : `${here}/${u}/${dated()}`;
      }
    }
  }
  switch (entry.art) {
    case 'projekt':
      return PROJECT_FILE;
    case 'sicherung': {
      const atTime = new Date(entry.eingang);
      const stamp = Number.isNaN(atTime.getTime()) ? 'ohne-Datum' : timestampOf(atTime);
      return `${FOLDER.sicherung.ordner}/${stamp}/projekt.lvstudio`;
    }
    case 'grundlage': {
      const u = subfolder(entry.unterart, FOUNDATIONS_KINDS, 'Sonstiges', h);
      return `${FOLDER.grundlage.ordner}/${u}/${dated()}`;
    }
    case 'termine':
      return `${FOLDER.termine.ordner}/${dated()}`;
    case 'offene-punkte':
      return `${FOLDER['offene-punkte'].ordner}/${dated()}`;
    case 'bim-pruefung':
      return `${FOLDER['bim-pruefung'].ordner}/${dated()}`;
    case 'korrespondenz': {
      // One folder per mail: the mail and its attachments side by side.
      const folder = entry.unterart?.trim()
        ? pathPart(entry.unterart, 60)
        : `${datePart(entry)}_${pathPart(entry.quelle, 16)}`;
      return `${FOLDER.korrespondenz.ordner}/${folder}/${plain()}`;
    }
  }
}

/**
 * The folder of one mail under 83_Korrespondenz: `<JJJJ-MM-TT>_<Absender ≤16>_<Betreff>`,
 * one path segment of at most 60 characters.
 */
export function correspondenceFolderName(day: string, sender: string, subject: string): string {
  const who = pathPart(sender || 'unbekannt', 16);
  return `${day}_${who}_${pathPart(subject || 'ohne Betreff', 60 - day.length - 2 - who.length)}`;
}

/**
 * The path of the first Fassung of a file, relative to the project folder.
 * Paths longer than MAX_RELATIVE_PATH shorten the name, and say so.
 */
export function filingPathWithHints(
  entry: FilingEntry,
  options: PathOptions = {},
): PathResult {
  const hints: string[] = [];
  let maxName = 50;
  let path = buildPath(entry, maxName, options, hints);
  while (path.length > MAX_RELATIVE_PATH && maxName > 8) {
    maxName -= 6;
    path = buildPath(entry, maxName, options, []);
  }
  if (maxName < 50) {
    hints.push(
      `Name „${entry.name}" gekürzt, damit der Pfad unter ${MAX_RELATIVE_PATH} Zeichen bleibt.`,
    );
  }
  return { pfad: path, hinweise: hints };
}

export function filingPath(entry: FilingEntry, options: PathOptions = {}): string {
  return filingPathWithHints(entry, options).pfad;
}

/** `…/Name.pdf` → `…/Name_F2.pdf`. The first Fassung carries no suffix. */
export function versionPath(base: string, number: number): string {
  if (number <= 1) return base;
  const intersection = base.lastIndexOf('/');
  const file = base.slice(intersection + 1);
  const item = file.lastIndexOf('.');
  const stemName = item > 0 ? file.slice(0, item) : file;
  const ext = item > 0 ? file.slice(item) : '';
  return `${base.slice(0, intersection + 1)}${stemName}_F${number}${ext}`;
}
