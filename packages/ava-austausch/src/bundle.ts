import { writeZip } from '@lv-studio/datei';
import { phaseName } from './protocol.js';
import type { ExchangeProcess, AvaPhase } from './types.js';
import { VIEWER_HINT } from './types.js';

/**
 * The Austausch-Paket: everything that goes to the AVA (or with the file to
 * whoever imports it) in one ZIP, plus the entries for the office's Ablage.
 *
 * The cover note (`Begleittext`) is impersonal and built from a template with
 * placeholders. **A line whose placeholder has no value is dropped whole**
 * (half a sentence is worse than none) and the dropped lines are reported. The
 * office replaces the template with its own wording; what ships is a neutral
 * placeholder text, not an office's letter.
 */

export interface BundleFile {
  name: string;
  inhalt: Uint8Array | string;
  /** What it is, for the Begleittext's list. */
  beschreibung: string;
}

/** `{name}` placeholders; one line per array entry. */
export const DEFAULT_COVER_TEXT: readonly string[] = [
  'Begleitschreiben zur Datenübergabe',
  '',
  'Bauvorhaben: {bauvorhaben}',
  'Leistungsverzeichnis: {lv}',
  'Gewerk: {gewerk}',
  'Los: {los}',
  'Übergabe an: {empfaenger}',
  'Anlass: {anlass}',
  'Datum: {datum}',
  '',
  'Austauschphase: {phase}, GAEB DA XML {version}',
  'Datei: {gaebDatei}',
  'Datei-ID (SHA-256 des Dateiinhalts): {pruefsumme}',
  'Positionen: {positionen}',
  '',
  'Enthaltene Dateien:',
  '{dateiliste}',
  '',
  '{positionsartSatz}',
  '{viewerSatz}',
  '',
  'Rückfragen: {kontakt}',
  '{absender}',
];

export interface CoverTextResult {
  text: string;
  /** Template lines left out because a placeholder had no value. */
  ausgelassen: string[];
}

/**
 * Fill the template. `{dateiliste}` expands to one line per file. Values are
 * taken as given; an empty or missing value drops its line.
 */
export function coverText(
  values: Readonly<Record<string, string | undefined>>,
  files: readonly Pick<BundleFile, 'name' | 'beschreibung'>[],
  template: readonly string[] = DEFAULT_COVER_TEXT,
): CoverTextResult {
  const omitted: string[] = [];
  const lines: string[] = [];
  for (const line of template) {
    if (line.trim() === '{dateiliste}') {
      lines.push(...files.map((d) => `- ${d.name} — ${d.beschreibung}`));
      continue;
    }
    const names = [...line.matchAll(/\{(\w+)\}/g)].map((m) => m[1] as string);
    const empty = names.filter((n) => !values[n]?.trim());
    if (empty.length > 0) {
      omitted.push(`${line} (ohne ${empty.join(', ')})`);
      continue;
    }
    lines.push(line.replace(/\{(\w+)\}/g, (_, n: string) => (values[n] ?? '').trim()));
  }
  // No two blank lines in a row, none at the end.
  const clean = lines.filter((z, i) => !(z === '' && (i === 0 || lines[i - 1] === '')));
  while (clean.at(-1) === '') clean.pop();
  return { text: `﻿${clean.join('\r\n')}\r\n`, ausgelassen: omitted };
}

/** The standard sentences that go into `{positionsartSatz}` / `{viewerSatz}`. */
export function coverSentences(specialKinds: number): Record<string, string> {
  return {
    positionsartSatz:
      specialKinds > 0
        ? `${specialKinds} Position(en) haben eine Positionsart (Bedarf, Wahl, Zulage, Hinweistext), die in der GAEB-Datei nicht gekennzeichnet ist; maßgeblich ist die Angabe im PDF.`
        : '',
    viewerSatz: `Die GAEB-Datei wurde mit LV-Studio geschrieben. ${VIEWER_HINT}`,
  };
}

/** `2026-10-22_Trockenbau_AVA-Versand-1.zip` (ASCII, no blanks). */
export function bundleName(date: string, lvName: string, nr: number): string {
  const tag = /^\d{4}-\d{2}-\d{2}/.exec(date)?.[0] ?? 'ohne-Datum';
  const name =
    lvName
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/Ä/g, 'Ae')
      .replace(/Ö/g, 'Oe')
      .replace(/Ü/g, 'Ue')
      .replace(/ß/g, 'ss')
      .replace(/[^A-Za-z0-9-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40) || 'LV';
  return `${tag}_${name}_AVA-Versand-${nr}.zip`;
}

export interface ExchangeBundle {
  name: string;
  bytes: Uint8Array;
  dateien: string[];
}

/** One ZIP (stored, deterministic — `packages/datei`). Duplicate names are refused. */
export function exchangeBundle(name: string, files: readonly BundleFile[]): ExchangeBundle {
  const names = files.map((d) => d.name);
  const duplicate = names.filter((n, i) => names.indexOf(n) !== i);
  if (duplicate.length > 0) throw new Error(`Doppelter Dateiname im Paket: ${duplicate.join(', ')}`);
  return {
    name,
    bytes: writeZip(files.map((d) => ({ name: d.name, daten: d.inhalt }))),
    dateien: names,
  };
}

/* ------------------------------------------------------------------ Ablage */

/**
 * The shape of `Ablageeintrag` in `packages/ablage`, copied structurally (this
 * package does not depend on ablage; app-state checks the two stay assignable).
 */
export interface AvaFilingEntry {
  art: 'lv' | 'vergabe';
  unterart?: string;
  phase?: 'export';
  spur?: string;
  gewerk?: string;
  losNr?: string;
  name: string;
  endung: string;
  fassung?: string;
  stand?: string;
  eingang: string;
  quelle: string;
  pruefsumme?: string;
  bytes?: Uint8Array;
  text?: string;
}

function parts(fileNameText: string): { name: string; endung: string } {
  const item = fileNameText.lastIndexOf('.');
  return item > 0
    ? { name: fileNameText.slice(0, item), endung: fileNameText.slice(item + 1) }
    : { name: fileNameText, endung: 'dat' };
}

/** `<Gewerk>/2_Vergabe` has sub-folders (0016, Gewerk first since 2026-11-19); a returned file goes to the one of its phase. */
export function awardSubkind(phase: AvaPhase): 'Angebote' | 'Auftrag' | 'Ruecklaeufe' {
  if (phase === 'X84') return 'Angebote';
  if (phase === 'X86') return 'Auftrag';
  return 'Ruecklaeufe';
}

function content(i: Uint8Array | string): { bytes?: Uint8Array; text?: string } {
  return typeof i === 'string' ? { text: i } : { bytes: i };
}

function shared(v: ExchangeProcess, lotNo?: string) {
  return {
    ...(v.gewerk ? { gewerk: v.gewerk } : {}),
    ...(v.spur ? { spur: v.spur } : {}),
    ...(lotNo ? { losNr: lotNo } : {}),
    phase: 'export' as const,
    eingang: v.am,
  };
}

/**
 * The files of a dispatch as one new Fassung `AVA-Versand-<n>` under `<Gewerk>/1_Ausschreibung/LV` —
 * where 0016 files the X83/X82, PDF and XLSX of each Fassung — with the
 * exchange log as CSV beside them. 2_Vergabe has no sub-folder for outgoing
 * files (open point of 0046).
 */
export function filingForDispatch(
  v: ExchangeProcess,
  dispatchNo: number,
  files: readonly BundleFile[],
  protocol: string,
  lotNo?: string,
): AvaFilingEntry[] {
  const versionEntry = `AVA-Versand-${dispatchNo}`;
  return [
    ...files.map((d) => ({
      art: 'lv' as const,
      ...shared(v, lotNo),
      ...parts(d.name),
      fassung: versionEntry,
      quelle: 'erzeugt',
      ...content(d.inhalt),
    })),
    {
      art: 'lv' as const,
      ...shared(v, lotNo),
      name: 'AVA-Austauschprotokoll',
      endung: 'csv',
      fassung: versionEntry,
      quelle: 'erzeugt',
      text: protocol,
    },
  ];
}

/** A returned file under `<Gewerk>/2_Vergabe/<Angebote|Auftrag|Ruecklaeufe>`, with the log as CSV beside it. */
export function filingForReturn(
  v: ExchangeProcess,
  file: Uint8Array | string,
  protocol: string,
  lotNo?: string,
): AvaFilingEntry[] {
  const subkind = awardSubkind(v.phase);
  return [
    {
      art: 'vergabe',
      unterart: subkind,
      ...shared(v, lotNo),
      ...parts(v.datei),
      fassung: phaseName(v.phase).split(' ')[0] as string,
      quelle: `AVA-Rücklauf ${phaseName(v.phase)}`,
      pruefsumme: v.pruefsumme,
      ...content(file),
    },
    {
      art: 'vergabe',
      unterart: subkind,
      ...shared(v, lotNo),
      name: 'AVA-Austauschprotokoll',
      endung: 'csv',
      quelle: 'erzeugt',
      text: protocol,
    },
  ];
}
