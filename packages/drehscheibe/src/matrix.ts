/**
 * Which conversions exist: every pair of file formats, either
 * available — with the chain of steps it runs through — or refused with the
 * reason. The apps render this as a grid; `konvertiere()` asks here first, so
 * the grid and the behaviour cannot drift apart.
 */

export type FileFormat = 'xlsx' | 'csv' | 'pdf' | 'gaeb' | 'docx' | 'ifc' | 'json' | 'txt';

export const FILE_FORMATS: readonly FileFormat[] = [
  'xlsx',
  'csv',
  'pdf',
  'gaeb',
  'docx',
  'ifc',
  'json',
  'txt',
];

export const FORMAT_NAME: Readonly<Record<FileFormat, string>> = {
  xlsx: 'Excel (.xlsx)',
  csv: 'CSV',
  pdf: 'PDF',
  gaeb: 'GAEB (X8x)',
  docx: 'Word (.docx)',
  ifc: 'IFC',
  json: 'LV-Studio-Projekt (JSON)',
  txt: 'Text',
};

export const FORMAT_EXTENSION: Readonly<Record<FileFormat, string>> = {
  xlsx: 'xlsx',
  csv: 'csv',
  pdf: 'pdf',
  gaeb: 'X83',
  docx: 'docx',
  ifc: 'ifc',
  json: 'gbn',
  txt: 'txt',
};

export type Conversion =
  | {
      von: FileFormat;
      nach: FileFormat;
      verfuegbar: true;
      /** The steps, e.g. [„GAEB → Tabelle", „LV → PDF"]. */
      kette: string[];
      /** When it works only for some inputs, the condition in one sentence. */
      bedingung?: string;
    }
  | { von: FileFormat; nach: FileFormat; verfuegbar: false; grund: string };

const READ: Readonly<Record<FileFormat, string | null>> = {
  xlsx: 'Excel → Tabelle',
  csv: 'CSV → Tabelle',
  pdf: 'PDF → Tabelle (LV aus dem Seitentext)',
  gaeb: 'GAEB → Tabelle',
  docx: 'Word-Tabellen → Tabelle',
  ifc: 'IFC → Tabelle',
  json: 'Projekt → LV-Tabelle',
  txt: null,
};

const WRITE: Readonly<Record<FileFormat, string | null>> = {
  xlsx: 'Tabelle → Excel',
  csv: 'Tabelle → CSV',
  pdf: 'LV → PDF (sonst Tabelle → PDF)',
  gaeb: 'LV-Tabelle → GAEB (X83/X82)',
  docx: 'LV → Word (sonst Tabelle → Word)',
  ifc: null,
  json: 'LV-Tabelle → Projekt',
  txt: 'LV → Text (sonst Tabelle → Text)',
};

const NOT_READABLE: Partial<Record<FileFormat, string>> = {
  txt: 'Text hat keine Spalten. Tabulatorgetrennten Text bitte als CSV lesen.',
};

const NOT_WRITABLE: Partial<Record<FileFormat, string>> = {
  ifc: 'IFC wird nur gelesen: ein Bauwerksmodell entsteht nicht aus einer Tabelle.',
};

/** Pairs that are refused although both sides exist. */
const NOT_PAIRS: Readonly<Record<string, string>> = {
  'ifc>gaeb':
    'Räume und Bauteile sind kein LV. Ein LV aus dem Modell entsteht über Raumliste oder „Listen → Positionen“, nicht durch Umwandeln.',
  'ifc>json':
    'Ein LV-Studio-Projekt aus einem Modell entsteht über den IFC-Baustein und den LV-Generator, nicht durch Umwandeln.',
};

const LV_ONLY = 'nur für LV-Tabellen (Spalten OZ, Kurztext, Menge, Einheit)';

function entry(from: FileFormat, to: FileFormat): Conversion {
  const reading = READ[from];
  const writing = WRITE[to];
  if (reading === null) {
    return { von: from, nach: to, verfuegbar: false, grund: NOT_READABLE[from] ?? 'wird nicht gelesen' };
  }
  if (writing === null) {
    return {
      von: from,
      nach: to,
      verfuegbar: false,
      grund: NOT_WRITABLE[to] ?? 'wird nicht geschrieben',
    };
  }
  const pair = NOT_PAIRS[`${from}>${to}`];
  if (pair) return { von: from, nach: to, verfuegbar: false, grund: pair };
  if (from === to && from !== 'gaeb') {
    return { von: from, nach: to, verfuegbar: false, grund: 'Gleiches Format — es gibt nichts zu wandeln.' };
  }
  const lvSource = from === 'pdf' || from === 'gaeb' || from === 'json';
  const out: Conversion = { von: from, nach: to, verfuegbar: true, kette: [reading, writing] };
  if ((to === 'gaeb' || to === 'json') && !lvSource) out.bedingung = LV_ONLY;
  if (from === 'pdf') {
    out.bedingung =
      'nur PDFs mit Text (kein Scan) und dem Aufbau eines LV — oder eigene Tabellen-PDFs mit Kennung';
  }
  if (from === 'gaeb' && to === 'gaeb') {
    out.bedingung =
      'Phase wechseln (z. B. X82 → X83 ohne Preise) über den GAEB-Leser und den ungeprüften Exporter; was der Leser nicht kennt (Los, tiefe Titel, Positionsart), geht verloren und wird gemeldet';
  }
  return out;
}

/** von → nach → entry. */
export const CONVERSIONS: Readonly<
  Record<FileFormat, Readonly<Record<FileFormat, Conversion>>>
> = Object.fromEntries(
  FILE_FORMATS.map((from) => [
    from,
    Object.fromEntries(FILE_FORMATS.map((to) => [to, entry(from, to)])),
  ]),
) as Record<FileFormat, Record<FileFormat, Conversion>>;

export function conversion(from: FileFormat, to: FileFormat): Conversion {
  return CONVERSIONS[from][to];
}

/** The format a file name suggests, or `null`. */
export function formatFromFileName(name: string): FileFormat | null {
  const m = /\.([a-z0-9]+)$/i.exec(name.trim());
  const e = (m?.[1] ?? '').toLowerCase();
  if (e === 'xlsx' || e === 'xlsm') return 'xlsx';
  if (e === 'csv') return 'csv';
  if (e === 'pdf') return 'pdf';
  if (/^[xdp]8\d$/.test(e) || e === 'xml') return 'gaeb';
  if (e === 'docx') return 'docx';
  if (e === 'ifc') return 'ifc';
  if (e === 'json' || e === 'gbn') return 'json';
  if (e === 'txt') return 'txt';
  return null;
}
