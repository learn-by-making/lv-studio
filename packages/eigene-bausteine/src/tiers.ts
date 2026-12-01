/**
 * Teilen in drei Stufen (decision 0043, section „Teilen in drei Stufen").
 *
 * - **privat** („nur für mich, nur in diesem Browser"): the block lives in this browser's own
 *   library. Exporting stays possible, but the review page of whoever receives
 *   the file says „privat — nicht zum Weitergeben gedacht".
 * - **team** (the own team or office): one file for a shared folder,
 *   `<Ablage>/12_Bausteine/<id>-<version>.lvbaustein.json`.
 * - **oeffentlich** (for everyone, shared via GitHub): a ZIP with the definition, a
 *   generated LIESMICH.md, an invented example table and checksums — built
 *   only after `veroeffentlichungsCheck()` passed.
 *
 * Nothing here sends anything anywhere: the app makes no network request.
 * Submitting a public package (a pull request to the public GitHub repository
 * for LV-Studio blocks, reviewed by a second person — it does not exist yet)
 * is the author's own step.
 *
 * Old level names (`buero`, `intern`, `gemeinschaft`) are read for one more
 * release, see `SICHTBARKEIT_ALT`. Public ids still suggest the namespace
 * `gemeinschaft.` (decision 0043, 22.10.).
 *
 * The check is a reporter, not a guarantee: the patterns for personal data
 * catch the usual slips (an e-mail address in a template, a client's name in
 * the description), not every way a person can be named. That is why the
 * author confirms the example table is invented, in addition to the scan.
 */
import { writeZip } from '@lv-studio/datei';
import { tableToCsv, tableToXlsx } from '@lv-studio/wandler';
import { checkDefinition } from './editor.js';
import {
  writeBlock,
  type OwnBlock,
  LICENCES,
  type Visibility,
  PART_LABEL,
  type Sharing,
} from './format.js';
import { execute } from './interpreter.js';
import { type Ingest, inLibrary } from './register.js';
import type { Tabelle } from './table.js';
import {
  blockFileName,
  exportBlock,
  resetConfirmation,
  checkImport,
  NO_CODE,
  LICENCE_TEXT,
  PRIVATE_HINT,
  VISIBILITY_TEXT,
} from './sharing.js';

/** The folder for `team` blocks (next to the project folders of the shared Ablage). */
export const TEAM_FOLDER = '12_Bausteine';

/**
 * The namespace suggested for a public block: `gemeinschaft.<kurzname>`. Kept
 * when the level was renamed to `oeffentlich` — an id is permanent, and it
 * names who maintains the block, not how it travels.
 */
export const COMMUNITY_NAMESPACE = 'gemeinschaft';

/** `12_Bausteine/<id>-<version>.lvbaustein.json` (relative to the office Ablage). */
export function teamPath(b: Pick<OwnBlock, 'id' | 'version'>): string {
  return `${TEAM_FOLDER}/${blockFileName(b)}`;
}

/** `gemeinschaft.<letzter Teil der Kennung>`. */
export function communityId(id: string): string {
  const short = id.split('.').pop() ?? id;
  return `${COMMUNITY_NAMESPACE}.${short}`;
}

/**
 * Set the sharing level (and optional details). Fields passed as `undefined`
 * keep their value; an empty list removes the field.
 */
export function setSharing(
  b: OwnBlock,
  visibility: Visibility,
  details: Partial<Omit<Sharing, 'sichtbarkeit'>> = {},
): OwnBlock {
  const old = b.teilen ?? { sichtbarkeit: visibility };
  const fresh: Sharing = { ...old, sichtbarkeit: visibility };
  for (const k of ['lizenz', 'schlagworte', 'gewerke', 'kontakt', 'beispiel'] as const) {
    const v = details[k];
    if (v === undefined) continue;
    const empty = (Array.isArray(v) && v.length === 0) || (typeof v === 'string' && v.trim() === '');
    if (empty) delete fresh[k];
    else (fresh as unknown as Record<string, unknown>)[k] = v;
  }
  return { ...b, teilen: fresh };
}

/* ---------------- the checks ---------------- */

export interface Found {
  text: string;
  /** Where: „Baustein › beschreibung", „Teil 2 (Textvorlage) › langtext", „Beispiel, Zeile 4, Spalte „Bemerkung"". */
  place?: string;
}

export interface TierCheck {
  tier: Visibility;
  /** No blocking issue and nothing „auffällig" left unconfirmed. */
  ok: boolean;
  /** Must be fixed before this level. */
  blocking: Found[];
  /** Allowed only with the licence-holder's confirmation (product names). */
  notable: Found[];
  hints: Found[];
  /** Where the block lives or goes, in words. */
  target: string;
}

export interface CheckOptions {
  /** The licence-holder confirms that ticked product columns may travel. */
  productNamesConfirmed?: boolean;
}

interface Pattern {
  name: string;
  re: RegExp;
  /** Extra test on the match (e.g. enough digits). */
  also?: (hit: string) => boolean;
}

const digits = (s: string) => (s.match(/\d/g) ?? []).length;

/**
 * Patterns for personal and project data. Deliberately plain: each reports
 * with its location, and a false alarm costs one edit, while a client's name
 * in a published block cannot be taken back.
 */
const PATTERN: readonly Pattern[] = [
  { name: 'E-Mail-Adresse', re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g },
  {
    name: 'Telefonnummer',
    re: /(?:\+\d{2,3}|\b0)[\d ()/-]{6,}\d/g,
    also: (t) => digits(t) >= 8,
  },
  {
    name: 'IBAN',
    re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g,
    also: (t) => digits(t) >= 10,
  },
  {
    name: 'Straße mit Hausnummer',
    re: /[A-ZÄÖÜ][A-Za-zÄÖÜäöüß-]*(?:straße|strasse|str\.|weg|allee|platz|gasse|ring|damm|ufer|chaussee)\s+\d{1,4}\s?[a-z]?\b/g,
  },
  {
    name: 'Straße mit Hausnummer',
    re: /\b(?:Straße|Strasse|Str\.|Weg|Allee|Platz|Gasse|Ring|Damm|Ufer)\s+\d{1,4}\s?[a-z]?\b/g,
  },
  {
    name: 'Name einer Person oder eines Auftraggebers',
    re: /\b(?:Bauherr(?:in|schaft|en)?|Auftraggeber(?:in)?|Eigentümer(?:in)?|Herr|Frau|Familie)\s*[:–-]?\s+(?:(?:Dr|Prof|Dipl)\.(?:-Ing\.)?\s+)?[A-ZÄÖÜ][a-zäöüß]+/g,
  },
  {
    name: 'Projektname',
    re: /\b(?:Projekt|Bauvorhaben|BV)\s*:\s*[A-ZÄÖÜ][\wäöüß-]+/g,
  },
];

/** Every match of a personal-data pattern in one text. */
export function personalDataIn(text: string): string[] {
  const out: string[] = [];
  for (const m of PATTERN) {
    for (const t of text.matchAll(m.re)) {
      const hit = t[0].trim();
      if (m.also && !m.also(hit)) continue;
      out.push(`${m.name}: „${hit}“`);
    }
  }
  return [...new Set(out)];
}

/** Every text of a definition with its location in words (teilen.kontakt excluded: deliberately published). */
function textsOfDefinition(b: OwnBlock): { place: string; text: string }[] {
  const out: { place: string; text: string }[] = [];
  const run = (v: unknown, place: string) => {
    if (typeof v === 'string') out.push({ place, text: v });
    else if (Array.isArray(v))
      v.forEach((x, i) => {
        run(x, `${place} › ${i + 1}`);
      });
    else if (v && typeof v === 'object') {
      for (const [k, x] of Object.entries(v)) run(x, `${place} › ${k}`);
    }
  };
  for (const [k, v] of Object.entries(b)) {
    if (k === 'format' || k === 'teile' || k === 'teilen') continue;
    run(v, `Baustein › ${k}`);
  }
  if (b.teilen) {
    for (const [k, v] of Object.entries(b.teilen)) if (k !== 'kontakt') run(v, `Teilen › ${k}`);
  }
  b.teile.forEach((t, i) => {
    for (const [k, v] of Object.entries(t)) {
      if (k !== 'art') run(v, `Teil ${i + 1} (${PART_LABEL[t.art]}) › ${k}`);
    }
  });
  return out;
}

function textsOfTable(t: Tabelle): { place: string; text: string }[] {
  const out: { place: string; text: string }[] = [];
  for (const s of t.spalten) out.push({ place: `Beispiel, Überschrift „${s.label}“`, text: s.label });
  t.zeilen.forEach((z, i) => {
    const num = t.zeilennummern?.[i] ?? i + 1;
    for (const s of t.spalten) {
      const v = z[s.key];
      if (typeof v === 'string') {
        out.push({ place: `Beispiel, Zeile ${num}, Spalte „${s.label}“`, text: v });
      }
    }
  });
  return out;
}

const READS = /\b(liest|nimmt|aus (?:der|einer|dem|einem|den)|eingang|tabelle|liste|raumliste)/i;
const GENERATED = /(erzeugt|liefert|ergibt|macht daraus|schlägt|meldet|position|befund)/i;

/** Blocking issues of the definition itself (the reader's and the editor's errors). */
function definitionError(b: OwnBlock, example?: Tabelle): Found[] {
  return checkDefinition(b, example ? [example] : undefined)
    .filter((m) => m.kind === 'fehler')
    .map((m) => ({
      text: m.text,
      ...(m.part ? { ort: `Teil ${m.part}` } : {}),
    }));
}

function confirmedFactors(b: OwnBlock): string[] {
  return b.teile.flatMap((t) => (t.art === 'faktor' && t.faktor.confirmed ? [t.faktor.label] : []));
}

/**
 * Must pass before a community package is built. German, with locations.
 * `beispielTabelle` is the invented example that travels with the package.
 */
export function publicationCheck(
  b: OwnBlock,
  exampleTable?: Tabelle,
  options: CheckOptions = {},
): TierCheck {
  const blocking: Found[] = definitionError(b, exampleTable);
  const notable: Found[] = [];
  const hints: Found[] = [];
  const sharing = b.teilen;

  if (!sharing?.lizenz) {
    blocking.push({
      place: 'Teilen › lizenz',
      text: `Keine Lizenz gewählt — ohne Lizenz darf niemand den Baustein verwenden. Möglich: ${LICENCES.join(', ')}.`,
    });
  }

  const description = b.beschreibung.trim();
  if (description.length < 80) {
    blocking.push({
      place: 'Baustein › beschreibung',
      text: `Beschreibung zu kurz (${description.length} von mindestens 80 Zeichen): sagen, was der Baustein liest und was er erzeugt.`,
    });
  } else {
    if (!READS.test(description)) {
      blocking.push({
        place: 'Baustein › beschreibung',
        text: 'Die Beschreibung sagt nicht, was der Baustein liest (z. B. „liest eine Türliste …“).',
      });
    }
    if (!GENERATED.test(description)) {
      blocking.push({
        place: 'Baustein › beschreibung',
        text: 'Die Beschreibung sagt nicht, was der Baustein erzeugt (z. B. „… erzeugt LV-Positionen“ oder „meldet Befunde“).',
      });
    }
  }

  if (!b.id.startsWith(`${COMMUNITY_NAMESPACE}.`)) {
    hints.push({
      place: 'Baustein › id',
      text: `Kennung „${b.id}“ steht im Namensraum eines Büros. Für einen öffentlichen Baustein besser „${communityId(b.id)}“ (neue Kennung = neuer Baustein).`,
    });
  }

  if (b.autor.trim() === '') {
    blocking.push({
      place: 'Baustein › autor',
      text: 'Autor fehlt — ein Pseudonym genügt.',
    });
  }
  if (sharing?.kontakt) {
    hints.push({
      place: 'Teilen › kontakt',
      text: 'Der Kontakt wird mit veröffentlicht. Besser eine Projektseite oder Funktionsadresse als eine persönliche Adresse.',
    });
  }

  for (const { place, text } of textsOfDefinition(b)) {
    for (const f of personalDataIn(text)) {
      blocking.push({ place, text: `Persönliche oder Projektdaten: ${f}.` });
    }
  }

  if (!exampleTable) {
    blocking.push({
      place: 'Teilen › beispiel',
      text: 'Keine Beispieltabelle angehängt — wer ihn findet, muss den Baustein ausprobieren können.',
    });
  } else {
    if (sharing?.beispiel?.fiktiv !== true) {
      blocking.push({
        place: 'Teilen › beispiel',
        text: 'Die Beispieltabelle ist nicht als frei erfunden (fiktiv) bestätigt. Nur erfundene Daten dürfen mitgehen.',
      });
    }
    for (const { place, text } of textsOfTable(exampleTable)) {
      for (const f of personalDataIn(text)) {
        blocking.push({ place, text: `Persönliche oder Projektdaten: ${f}.` });
      }
    }
    if (blocking.length === 0) {
      const run = execute(b, [exampleTable]);
      hints.push({ place: 'Beispiel', text: run.summary });
      const empty =
        (run.positions && run.positions.proposals.length === 0) ||
        (run.findings && run.findings.length === 0 && run.notChecked.length === 0) ||
        (run.list && run.list.zeilen.length === 0);
      if (empty) {
        hints.push({
          place: 'Beispiel',
          text: 'Mit dem Beispiel entsteht kein Ergebnis — ein Beispiel, das etwas zeigt, hilft beim Ausprobieren.',
        });
      }
    }
  }

  const products = b.teile.flatMap((t) => (t.art === 'vorlage' ? (t.produktNennen ?? []) : []));
  if (products.length > 0) {
    if (options.productNamesConfirmed) {
      hints.push({
        place: 'Textvorlage › produktNennen',
        text: `Produktspalten im Text (${products.join(', ')}): vom Lizenzgeber bestätigt.`,
      });
    } else {
      notable.push({
        place: 'Textvorlage › produktNennen',
        text: `Auffällig: Produktspalten im Text angehakt (${products.join(', ')}). Ein öffentlicher Baustein nennt keine Produkte, außer der Lizenzgeber bestätigt es ausdrücklich.`,
      });
    }
  }

  const confirmed = confirmedFactors(b);
  if (confirmed.length > 0) {
    hints.push({
      place: 'Faktoren',
      text: `Bestätigung reist nicht mit: ${confirmed.join(', ')} wird im Paket unbestätigt veröffentlicht.`,
    });
  }

  return {
    tier: 'oeffentlich',
    ok: blocking.length === 0 && notable.length === 0,
    blocking,
    notable,
    hints,
    target: `Paket ${bundleName(b)} — zum Einreichen per Pull Request an das öffentliche GitHub-Repository für LV-Studio-Bausteine (gibt es noch nicht); eine zweite Person prüft. LV-Studio sendet nichts.`,
  };
}

/** The check for one level. privat and team need a valid definition; oeffentlich runs `veroeffentlichungsCheck`. */
export function tierCheck(
  b: OwnBlock,
  tier: Visibility,
  exampleTable?: Tabelle,
  options: CheckOptions = {},
): TierCheck {
  if (tier === 'oeffentlich') return publicationCheck(b, exampleTable, options);
  const blocking = definitionError(b, exampleTable);
  const hints: Found[] = [];
  if (tier === 'privat') {
    hints.push({
      text: `Nur in diesem Browser gespeichert. Ein Export bleibt möglich; wer die Datei bekommt, liest „${PRIVATE_HINT}“.`,
    });
    return {
      tier,
      ok: blocking.length === 0,
      blocking,
      notable: [],
      hints,
      target: 'Eigene Bibliothek in diesem Browser',
    };
  }
  if (!b.buero?.trim()) {
    hints.push({
      place: 'Baustein › buero',
      text: 'Kein Büro angegeben — die Kollegen sehen nur den Autor.',
    });
  }
  if (b.id.startsWith(`${COMMUNITY_NAMESPACE}.`)) {
    hints.push({
      place: 'Baustein › id',
      text: `Kennung im Namensraum „${COMMUNITY_NAMESPACE}.“ — für einen internen Baustein ist der Namensraum des Teams oder Büros üblich.`,
    });
  }
  const confirmed = confirmedFactors(b);
  if (confirmed.length > 0) {
    hints.push({
      place: 'Faktoren',
      text: `Bestätigung reist nicht mit: ${confirmed.join(', ')} kommt bei den Kollegen unbestätigt an.`,
    });
  }
  hints.push({
    text: `Datei in die gemeinsame Ablage legen: <Ablage>/${teamPath(b)}. Kollegen lesen sie über „Baustein aus Datei laden …“ ein.`,
  });
  return {
    tier,
    ok: blocking.length === 0,
    blocking,
    notable: [],
    hints,
    target: `<Ablage>/${teamPath(b)}`,
  };
}

/** The check as plain lines (CLI, notifications). */
export function tierReport(p: TierCheck): string[] {
  const row = (f: Found) => (f.place ? `${f.place}: ${f.text}` : f.text);
  return [
    `Stufe: ${VISIBILITY_TEXT[p.tier]} — ${p.ok ? 'bestanden' : 'nicht bestanden'}`,
    `Ziel: ${p.target}`,
    ...p.blocking.map((f) => `FEHLER    ${row(f)}`),
    ...p.notable.map((f) => `AUFFÄLLIG ${row(f)}`),
    ...p.hints.map((f) => `Hinweis   ${row(f)}`),
  ];
}

/* ---------------- saving with a level ---------------- */

/**
 * Save a definition with its sharing level into the own library. Changing
 * only the level (or licence, tags) of a saved version replaces it in place —
 * the parts are what a version promises, and they did not change. Anything
 * else follows `inBibliothek` (a higher version is an update).
 */
export function withTierInLibrary(
  lib: readonly OwnBlock[],
  b: OwnBlock,
): Ingest {
  const without = (x: OwnBlock) => writeBlock({ ...x, teilen: undefined });
  const existing = lib.find((x) => x.id === b.id && x.version === b.version);
  if (existing && without(existing) === without(b)) {
    const same = JSON.stringify(existing.teilen) === JSON.stringify(b.teilen);
    return {
      status: same ? 'gleich' : 'update',
      library: lib.map((x) => (x === existing ? b : x)),
      text: same
        ? `v${b.version} ist bereits so in der Bibliothek.`
        : `„${b.name}“ v${b.version}: jetzt ${VISIBILITY_TEXT[b.teilen?.sichtbarkeit ?? 'privat']}.`,
    };
  }
  return inLibrary(lib, b, true);
}

/* ---------------- the team file ---------------- */

/** The file for the shared folder: sharing level `team`, name and suggested path. */
export function teamFile(b: OwnBlock): {
  name: string;
  filePath: string;
  content: string;
  block: OwnBlock;
} {
  const block = setSharing(b, 'team');
  const d = exportBlock(block);
  return { ...d, filePath: teamPath(block), block };
}

/* ---------------- the public package ---------------- */

export function bundleName(b: Pick<OwnBlock, 'id' | 'version'>): string {
  return `${b.id}-${b.version}.lvbaustein.zip`;
}

export interface BundleOptions extends CheckOptions {
  /** Format of `beispiel.*`; default csv. The table is always written fresh — no metadata rides along. */
  format?: 'csv' | 'xlsx';
}

export type BundleResult =
  | {
      ok: true;
      name: string;
      bytes: Uint8Array;
      /** Files in the ZIP with their SHA-256. */
      files: { name: string; sha256: string }[];
      block: OwnBlock;
      check: TierCheck;
    }
  | { ok: false; check: TierCheck };

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', bytes.slice().buffer as ArrayBuffer);
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

/** LIESMICH.md of a public package: generated from the definition, nothing hand-written. */
export function readme(b: OwnBlock, exampleFile: string, example: Tabelle): string {
  const r = checkImport(exportBlock(b).content, []);
  const run = execute(b, [example]);
  const t = b.teilen;
  const list = (xs: readonly string[]) => (xs.length ? xs.map((x) => `- ${x}`).join('\n') : '- —');
  const rows = [
    `# ${b.name} (v${b.version})`,
    '',
    `Ein eigener Baustein für LV-Studio im Format \`lvstudio-baustein/1\`, Kennung \`${b.id}\`.`,
    '',
    b.beschreibung.trim(),
    '',
    '## Was er liest',
    '',
    list(r.ok ? r.liest : b.eingaenge),
    '',
    '## Welche Spalten er sucht',
    '',
    list(r.ok ? r.spalten : []),
    '',
    '## Was er erzeugt',
    '',
    list(r.ok ? r.erzeugt : b.ausgaenge),
    '',
    '## Die Teile in Worten',
    '',
    ...(r.ok ? r.teile.map((x) => `${x.nummer}. **${x.titel}** — ${x.beschreibung}`) : []),
    '',
    '## Enthält keinen Programmcode',
    '',
    NO_CODE,
    '',
    '## Lizenz und Autor',
    '',
    `- Lizenz: ${t?.lizenz ? LICENCE_TEXT[t.lizenz] : '—'}`,
    `- Autor: ${b.autor}`,
    ...(t?.kontakt ? [`- Kontakt: ${t.kontakt}`] : []),
    ...(t?.schlagworte?.length ? [`- Schlagworte: ${t.schlagworte.join(', ')}`] : []),
    ...(t?.gewerke?.length ? [`- Gewerke: ${t.gewerke.join(', ')}`] : []),
    '',
    '## Beispiel',
    '',
    `\`${exampleFile}\` — frei erfundene Daten (fiktiv), ${example.zeilen.length} Zeile(n).`,
    `Mit diesem Beispiel: ${run.summary}`,
    '',
    '## Faktoren',
    '',
    'Alle Faktoren kommen unbestätigt an: wer veröffentlicht, stand für die eigenen Projekte hinter den Zahlen, nicht für deine. Ein leerer Faktor bleibt leer und ergibt keine Menge.',
    '',
    '## Einlesen',
    '',
    `1. In LV-Studio „Eigene Bausteine“ öffnen und „Baustein aus Datei laden …“ wählen: \`${blockFileName(b)}\`.`,
    '2. Die Prüfseite zeigt, was der Baustein liest, sucht und erzeugt — erst „übernehmen“ legt ihn in die eigene Bibliothek.',
    `3. Zum Ausprobieren \`${exampleFile}\` im Baustein-Editor als Beispieltabelle wählen.`,
    '',
    'Die Datei-ID jeder Datei steht in `datei-ids.txt` (Datei-ID: SHA-256 des Dateiinhalts); prüfen z. B. mit `sha256sum -c datei-ids.txt`.',
    '',
    '## Einreichen',
    '',
    'Öffentliche Bausteine werden über GitHub geteilt: im öffentlichen Repository für LV-Studio-Bausteine einen Pull Request mit den Dateien dieses Pakets anlegen. Eine zweite Person prüft ihn, bevor er aufgenommen wird. Das Repository gibt es noch nicht. LV-Studio sendet nichts selbst.',
    '',
  ];
  return rows.join('\n');
}

/**
 * The public package: `<id>-<version>.lvbaustein.json`, `LIESMICH.md`,
 * `beispiel.<csv|xlsx>`, `datei-ids.txt`. Built only when the check passes;
 * factors are reset to unconfirmed in the packaged definition.
 */
export async function publicBundle(
  b: OwnBlock,
  example: Tabelle,
  options: BundleOptions = {},
): Promise<BundleResult> {
  const format = options.format ?? 'csv';
  const exampleFile = `beispiel.${format}`;
  const fictitious = b.teilen?.beispiel?.fiktiv === true;
  const withTier = setSharing(b, 'oeffentlich', { beispiel: { datei: exampleFile, fiktiv: fictitious } });
  const check = publicationCheck(withTier, example, options);
  const def = resetConfirmation(withTier).block;
  if (!check.ok) return { ok: false, check };

  const clean: Tabelle = { ...example, name: 'beispiel', hinweise: [] };
  let exampleBytes: Uint8Array;
  if (format === 'xlsx') {
    const x = tableToXlsx(clean);
    if (!x.ok) {
      return {
        ok: false,
        check: { ...check, ok: false, blocking: [{ place: 'Beispiel', text: x.fehler }] },
      };
    }
    exampleBytes = x.ergebnis.bytes;
  } else {
    const c = tableToCsv(clean);
    if (!c.ok) {
      return {
        ok: false,
        check: { ...check, ok: false, blocking: [{ place: 'Beispiel', text: c.fehler }] },
      };
    }
    exampleBytes = new TextEncoder().encode(c.ergebnis.text);
  }

  const enc = new TextEncoder();
  const content: { name: string; bytes: Uint8Array }[] = [
    { name: blockFileName(def), bytes: enc.encode(exportBlock(def).content) },
    { name: 'LIESMICH.md', bytes: enc.encode(readme(def, exampleFile, example)) },
    { name: exampleFile, bytes: exampleBytes },
  ];
  const files = await Promise.all(
    content.map(async (d) => ({ name: d.name, sha256: await sha256(d.bytes) })),
  );
  const sums = `${files.map((d) => `${d.sha256}  ${d.name}`).join('\n')}\n`;
  const bytes = writeZip([
    ...content.map((d) => ({ name: d.name, daten: d.bytes })),
    { name: 'datei-ids.txt', daten: sums },
  ]);
  return { ok: true, name: bundleName(def), bytes, files, block: def, check };
}

/** @deprecated The old name of `oeffentlichesPaket` (level `gemeinschaft`), kept for one release. */
export const communityBundle = publicBundle;
