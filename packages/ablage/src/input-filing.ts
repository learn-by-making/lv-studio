/**
 * Where a loaded file goes in the project folder, and the `FilingEntry` that puts it there. One
 * table, `INPUT_FOLDERS`, says for every kind of source
 * which folder it lies in and what it is called in words; `inputFilingEntry` turns one load into the
 * entry `planFiling` takes. Pure: the caller hands over the facts it has, the bytes included.
 *
 * The kind of a file is told from facts only: the source it was loaded for (a slot of the project,
 * a rule set, an Aufmaß) or the block whose file it is, and for a block that takes several kinds the
 * file's extension (X84 an offer, X86 an order). The name of a file is never read for meaning;
 * what cannot be told lies in `01_Grundlagen/Sonstiges`.
 *
 * Plain strings on purpose: `packages/ablage` does not depend on `@lv-studio/lv-model` or
 * `@lv-studio/workflow`. The slot kinds are `slotSourceKinds` of `lv-model`, the block ids those of
 * the catalogue in `packages/workflow`.
 */
import {
  DEFAULT_INPUT_NAME_PATTERN,
  inputFileName,
  inputNamePatternProblem,
  splitFileName,
} from './input-name.js';
import { type FilingEntry, type FilingKind, isTradeKind, PROJECT_WIDE_TRADE_FOLDER } from './layout.js';
import { dayFromText } from './names.js';

/** The slots of a project that hold one source each (`slotSourceKinds` in `@lv-studio/lv-model`). */
export type InputSlotKind = 'raumliste' | 'tuerliste' | 'einbauten' | 'liste' | 'mengenfaecher' | 'ifc';

/** What a file was loaded for. */
export type InputOrigin =
  | { kind: InputSlotKind }
  /** A file at a block: `definition` is the block's type (its id in the catalogue), when known. */
  | { kind: 'bausteindatei'; definition?: string | null }
  /** A rule set that came for this project. */
  | { kind: 'regelsatz' }
  /** An Aufmaß or a DA11 file for the Abrechnung. */
  | { kind: 'aufmass' };

/** One way into a row: a source kind, or a block type (with the extensions it must have). */
export type InputMatch =
  | { kind: Exclude<InputOrigin['kind'], 'bausteindatei'> }
  | { block: string; extensions?: readonly string[] };

export interface InputFolderRow {
  /** What the file is, in German: `{art}` of the naming rule. */
  word: string;
  art: FilingKind;
  unterart?: string;
  /** The facts that send a file here. */
  from: readonly InputMatch[];
}

const GAEB = (phase: string) => [`x${phase}`, `d${phase}`, `p${phase}`];

/**
 * Source → folder, the one table. The first row that matches wins; a
 * file no row takes is `INPUT_FALLBACK` (`01_Grundlagen/Sonstiges`). Rows of a per-Gewerk kind lie
 * in `<Los>_<Gewerk>/…`, without a Gewerk under `Projektweit`.
 */
export const INPUT_FOLDERS: readonly InputFolderRow[] = [
  // 01_Grundlagen: one place for every Gewerk.
  { word: 'Raumliste', art: 'grundlage', unterart: 'Raumlisten', from: [{ kind: 'raumliste' }] },
  { word: 'Türliste', art: 'grundlage', unterart: 'Raumlisten', from: [{ kind: 'tuerliste' }] },
  { word: 'Einbauliste', art: 'grundlage', unterart: 'Raumlisten', from: [{ kind: 'einbauten' }] },
  // The block „Liste“ (KA2) holds every table: room, door and fixture lists, a Kostenberechnung,
  // a list of Leitfabrikate. Filed by the block, it lies with the lists.
  { word: 'Liste', art: 'grundlage', unterart: 'Raumlisten', from: [{ kind: 'liste' }, { block: 'liste' }] },
  {
    word: 'Modell',
    art: 'grundlage',
    unterart: 'Modelle',
    from: [
      { kind: 'ifc' },
      // Blocks whose declared file input is an IFC model.
      ...['ifc-ansicht', 'bim-pruefung', 'modell-liste', 'modell-lesen', 'kostengruppen-din276'].map(
        (block) => ({ block, extensions: ['ifc'] }),
      ),
    ],
  },
  {
    word: 'Plan',
    art: 'grundlage',
    unterart: 'Plaene',
    from: [
      { block: 'plan-ansicht-pdf', extensions: ['pdf'] },
      { block: 'mengen-aus-pdf', extensions: ['pdf'] },
    ],
  },
  {
    word: 'Bauzeitenplan',
    art: 'grundlage',
    unterart: 'Bauzeitenplan',
    from: [{ block: 'vergabeterminplan' }, { block: 'termine-lesen' }],
  },
  // <Gewerk>/1_Ausschreibung
  { word: 'Mengenliste', art: 'mengenermittlung', from: [{ kind: 'mengenfaecher' }] },
  { word: 'Regelsatz', art: 'mengenermittlung', from: [{ kind: 'regelsatz' }] },
  { word: 'Preisgrundlage', art: 'preisermittlung', from: [{ block: 'schaetzpreise' }] },
  {
    word: 'Fremd-LV',
    art: 'vorlage',
    unterart: 'Fremd-LV',
    // A printed LV read by „LV aus PDF lesen“ is a Fremd-LV as well.
    from: [{ block: 'uebernehmen-bewerten' }, { block: 'lv-vergleich' }, { block: 'lv-aus-pdf', extensions: ['pdf'] }],
  },
  { word: 'Herstellertext', art: 'vorlage', unterart: 'Herstellertexte', from: [{ block: 'herstellertexte-neutralisieren' }] },
  { word: 'Kommentare', art: 'leselv', unterart: 'eingang', from: [{ block: 'pdf-kommentare' }] },
  // <Gewerk>/2_Vergabe
  {
    word: 'Angebot',
    art: 'vergabe',
    unterart: 'Angebote',
    from: [{ block: 'preisspiegel' }, { block: 'ava-rueckimport', extensions: GAEB('84') }],
  },
  { word: 'Auftrag', art: 'vergabe', unterart: 'Auftrag', from: [{ block: 'ava-rueckimport', extensions: GAEB('86') }] },
  { word: 'Rücklauf', art: 'vergabe', unterart: 'Ruecklaeufe', from: [{ block: 'ava-rueckimport', extensions: GAEB('82') }] },
  // <Gewerk>/4_Abrechnung
  { word: 'Aufmaß', art: 'abrechnung', unterart: 'Aufmass', from: [{ kind: 'aufmass' }] },
];

/** Where a file goes that no row takes. */
export const INPUT_FALLBACK: InputFolderRow = {
  word: 'Datei',
  art: 'grundlage',
  unterart: 'Sonstiges',
  from: [],
};

/** The row of `INPUT_FOLDERS` for a file loaded for `origin`; `INPUT_FALLBACK` when none matches. */
export function inputFolderRow(origin: InputOrigin, fileName: string): InputFolderRow {
  const ext = splitFileName(fileName).ext.toLowerCase();
  const matches = (m: InputMatch): boolean => {
    if ('kind' in m) return origin.kind === m.kind;
    if (origin.kind !== 'bausteindatei' || origin.definition !== m.block) return false;
    return m.extensions === undefined || m.extensions.includes(ext);
  };
  return INPUT_FOLDERS.find((row) => row.from.some(matches)) ?? INPUT_FALLBACK;
}

/** One load, as the entry that brought it in knows it. */
export interface LoadedInput {
  origin: InputOrigin;
  /** The file's name as loaded, with its extension. */
  fileName: string;
  /** When it was loaded, ISO timestamp. */
  loadedAt: string;
  /** The date of the content as the planner stated it (ISO date). */
  contentDate?: string;
  /** The Stand's number. */
  standNumber?: number;
  /** The Gewerk the load belongs to; a per-Gewerk file without one lies under `Projektweit`. */
  trade?: string;
  lotNo?: string;
  project?: string;
  /** The Spur (track id) that loaded it: recorded as a use of the file. */
  track?: string;
  /** The naming rule; `DEFAULT_INPUT_NAME_PATTERN` when absent. */
  pattern?: string;
  /** Where it came from, for the manifest („Import“ when absent). */
  source?: string;
  /** The bytes as loaded: what is copied, and what its Datei-ID is taken of. */
  bytes: Uint8Array;
}

export interface InputFiling {
  entry: FilingEntry;
  row: InputFolderRow;
  /** What was decided on the way and should be said (a broken pattern, no Gewerk). */
  hints: string[];
}

/**
 * The `FilingEntry` for one load. Files in `01_Grundlagen` carry no Gewerk — they serve every one,
 * so the same content loaded for two Gewerke has one place and `planFiling` writes it once and
 * notes the second use. A naming rule that cannot be used gives way to the default, and says so.
 */
export function inputFilingEntry(input: LoadedInput): InputFiling {
  const row = inputFolderRow(input.origin, input.fileName);
  const hints: string[] = [];
  const trade = input.trade?.trim() || undefined;
  const perTrade = isTradeKind(row.art);
  let pattern = input.pattern ?? DEFAULT_INPUT_NAME_PATTERN;
  const problem = inputNamePatternProblem(pattern);
  if (problem) {
    hints.push(`Namensregel „${pattern}“ nicht verwendbar (${problem}), ${DEFAULT_INPUT_NAME_PATTERN} genommen.`);
    pattern = DEFAULT_INPUT_NAME_PATTERN;
  }
  const contentDate = dayFromText(input.contentDate ?? null) ?? undefined;
  const parts = {
    fileName: input.fileName,
    contentDate: contentDate ?? null,
    loadedAt: input.loadedAt,
    version: input.standNumber ?? null,
    kind: row.word,
    trade: trade ?? null,
    project: input.project ?? null,
  };
  let named = inputFileName(pattern, parts);
  if ('reason' in named) {
    hints.push(`Namensregel „${pattern}“ ergibt keinen Namen, ${DEFAULT_INPUT_NAME_PATTERN} genommen.`);
    named = inputFileName(DEFAULT_INPUT_NAME_PATTERN, parts);
  }
  const { stem: own, ext } = splitFileName(input.fileName);
  if (perTrade && !trade) {
    hints.push(`„${input.fileName}“ ohne Gewerk, abgelegt unter ${PROJECT_WIDE_TRADE_FOLDER}.`);
  }
  const entry: FilingEntry = {
    art: row.art,
    ...(row.unterart ? { unterart: row.unterart } : {}),
    ...(perTrade && trade ? { gewerk: trade } : {}),
    ...(perTrade && trade && input.lotNo?.trim() ? { losNr: input.lotNo.trim() } : {}),
    ...(input.track ? { spur: input.track, verwendetVon: [{ spur: input.track }] } : {}),
    name: own.trim() || input.fileName,
    ...('name' in named ? { dateiname: named.stem } : {}),
    endung: ext,
    ...(contentDate ? { stand: contentDate } : {}),
    eingang: input.loadedAt,
    quelle: input.source?.trim() || 'Import',
    bytes: input.bytes,
  };
  return { entry, row, hints };
}
