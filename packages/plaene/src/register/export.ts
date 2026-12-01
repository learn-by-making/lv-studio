import type { ConvertedTable } from '@lv-studio/wandler';
import { filingSubkind, type FoundationsRegister, type RegisterEntry } from './register.js';

/**
 * The register as a table (for `tabelleZuXlsx` / `tabelleZuCsv`) and in the
 * Ablage format of `01_Grundlagen/grundlagenregister.csv`.
 *
 * Ablage compatibility (packages/ablage/src/darstellung.ts,
 * `grundlagenregisterCsv`): the same eleven columns first and in the same
 * order — Art, Name, Fassung, Ablagefassung, Stand, Eingang, Quelle,
 * Datei_ID_SHA256, Bytes, Pfad, Verwendet_von — then this register's own
 * columns appended, so a reader keyed by heading reads both. Same writing:
 * BOM, `;`, CRLF, quotes where needed, formula starts defused with `'`.
 * (Duplicated here, not imported: plaene does not depend on ablage.)
 */

const BOM = '﻿';
const CRLF = '\r\n';

/** As `csvZelle` in packages/ablage. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  if (/^[=+@\t\r]/.test(text) || (/^-/.test(text) && !/^-?\d+([.,]\d+)?$/.test(text)))
    text = `'${text}`;
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export const FILING_COLUMNS = [
  'Art',
  'Name',
  'Fassung',
  'Ablagefassung',
  'Stand',
  'Eingang',
  'Quelle',
  'Datei_ID_SHA256',
  'Bytes',
  'Pfad',
  'Verwendet_von',
] as const;

export const REGISTER_COLUMNS = [
  'Planart',
  'Plannummer',
  'Index',
  'Plannummer_Herkunft',
  'Massstab',
  'Planverfasser',
  'Status',
  'Ueberholt_durch',
  'Gesichtet_von',
  'Gesichtet_am',
] as const;

const use = (e: RegisterEntry) =>
  e.verwendetVon.map((v) => (v.lvFassung ? `${v.spur} (${v.lvFassung})` : v.spur)).join(', ');

const provenance = (e: RegisterEntry) =>
  e.plannummerHerkunft === null
    ? ''
    : e.plannummerHerkunft.art === 'dateiname'
      ? `Dateiname (Regel ${e.plannummerHerkunft.regel})`
      : e.plannummerHerkunft.art === 'planer'
        ? 'Planer'
        : 'Plankopf';

function values(e: RegisterEntry, all: readonly RegisterEntry[]): (string | number | null)[] {
  const through = e.ueberholtDurch ? all.find((x) => x.id === e.ueberholtDurch) : null;
  return [
    filingSubkind(e.planart),
    e.name,
    `F${e.fassung}`,
    null, // Ablagefassung: set by packages/ablage when filed
    e.stand,
    e.eingang,
    e.quelle,
    e.pruefsumme,
    e.bytes,
    e.pfad,
    use(e),
    e.planart,
    e.plannummer,
    e.index,
    provenance(e),
    e.massstab === null ? null : `1:${e.massstab}`,
    e.planverfasser,
    e.status === 'ueberholt' ? 'überholt' : 'aktuell',
    through ? through.name : null,
    e.pruefvermerk?.von ?? null,
    e.pruefvermerk?.am ?? null,
  ];
}

const sorted = (r: FoundationsRegister) =>
  [...r.eintraege].sort(
    (a, b) => (a.pfad ?? a.name).localeCompare(b.pfad ?? b.name) || a.fassung - b.fassung,
  );

export function registerFilingCsv(register: FoundationsRegister): string {
  const header = [...FILING_COLUMNS, ...REGISTER_COLUMNS];
  const lines = sorted(register).map((e) =>
    values(e, register.eintraege).map(csvCell).join(';'),
  );
  return BOM + [header.join(';'), ...lines].join(CRLF) + CRLF;
}

/** The register as a wandler table; empty stays `null`, never „" or 0. */
export function registerTable(
  register: FoundationsRegister,
  name = 'Grundlagenregister',
): ConvertedTable {
  const header = [...FILING_COLUMNS, ...REGISTER_COLUMNS];
  const keys = header.map((k) => k.toLowerCase());
  return {
    name,
    spalten: header.map((label, i) => ({ key: keys[i] as string, label })),
    zeilen: sorted(register).map((e) => {
      const w = values(e, register.eintraege);
      return Object.fromEntries(keys.map((k, i) => [k, w[i] === '' ? null : (w[i] ?? null)]));
    }),
    hinweise: [
      'Grundlagenregister: Stand, Eingang, Datei-ID, Prüfvermerk und Verwendung je Datei. Datei-ID: SHA-256 des Dateiinhalts. Leere Zellen: nicht angegeben.',
    ],
  };
}
