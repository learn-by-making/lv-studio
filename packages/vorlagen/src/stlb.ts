/**
 * STLB-Bau-Schnittstelle — references only, no content.
 *
 * STLB-Bau is licensed; this package ships none of its texts, features or ID
 * tables. What it does:
 *
 *  - keeps an **opaque reference** on a position: catalogue, edition,
 *    Leistungsbereich, group and the list of feature/value IDs, exactly as
 *    the file or the planner gave them. Nothing here interprets an ID.
 *  - **reads** that reference out of a GAEB DA XML file. The element structure
 *    (`Item/Description/STLBBau` with `STLBBauCtlg` and `STLBBauID`, or
 *    `StLNo` with `Type`) is taken from the official GAEB DA XML 3.3 XSD as
 *    recorded in own research (read 22.10.2026) — not
 *    from memory. It has **not** been checked against a real AVA export, so
 *    every read says „ungeprüft" and the exporter does not write it back.
 *  - accepts a reference **entered by the planner** (Leistungsbereich, edition,
 *    key as written in their STLB-Bau software).
 *
 * `packages/gaeb`'s reader does not keep these elements, and `Position` has no
 * field for them, so references live beside the LV, keyed by position key
 * (`StlbVerweise`). Both belong elsewhere: a `Position.stlb` field (with a format bump
 * and migration) and reading in `packages/gaeb`.
 */

import type { ImportedLv } from '@lv-studio/gaeb';
import { parseOz } from '@lv-studio/lv-model';

export interface StlbIdentifier {
  /** `ArtChrIdent` — feature ID. */
  merkmal: string;
  /** `ArtChIdx`, where given. */
  index: string | null;
  /** `ChVIdent` — value ID, where given (absent for text complements). */
  auspraegung: string | null;
}

export interface StlbReference {
  /** `datei`: read from a GAEB file. `planer`: typed in. */
  herkunft: 'datei' | 'planer';
  /** `STLBBau` / `StLNo` as read, `eingetragen` for a planner's entry. */
  form: 'STLBBau' | 'StLNo' | 'eingetragen';
  /** `CtlgName`. */
  katalog: string | null;
  /** `VersDate` (e.g. 2024-04) or the edition the planner names. */
  ausgabe: string | null;
  /** `WCtg` — Leistungsbereich. */
  leistungsbereich: string | null;
  /** `Group`. */
  gruppe: string | null;
  /** `CostGrp`. */
  kostengruppe: string | null;
  kennungen: StlbIdentifier[];
  /** `StLNo` text, where the file used that form. */
  nummer: string | null;
  /** `StLNo/@Type` (STLB-BauZ, StLB, StLK). */
  nummerTyp: string | null;
  /** The key as the planner's STLB-Bau software shows it — opaque text. */
  schluessel: string | null;
}

/** References by position key. */
export type StlbReferences = Record<string, StlbReference>;

/** One line for the planner: „STLB-Bau LB 034, Ausgabe 2024-04, Gruppe 120, 3 Merkmale (aus Datei, ungeprüft)". */
export function stlbReferenceText(ref: StlbReference): string {
  const parts: string[] = [ref.form === 'StLNo' ? (ref.nummerTyp ?? 'StL-Nr.') : 'STLB-Bau'];
  if (ref.katalog && ref.katalog !== 'STLB-Bau') parts.push(`Katalog ${ref.katalog}`);
  if (ref.leistungsbereich) parts.push(`LB ${ref.leistungsbereich}`);
  if (ref.ausgabe) parts.push(`Ausgabe ${ref.ausgabe}`);
  else parts.push('Ausgabe fehlt');
  if (ref.gruppe) parts.push(`Gruppe ${ref.gruppe}`);
  if (ref.nummer) parts.push(`Nr. ${ref.nummer}`);
  if (ref.schluessel) parts.push(`Schlüssel ${ref.schluessel}`);
  if (ref.kennungen.length > 0) parts.push(`${ref.kennungen.length} Merkmale`);
  const provenance = ref.herkunft === 'datei' ? 'aus Datei, ungeprüft' : 'vom Planer eingetragen';
  return `${parts.join(', ')} (${provenance})`;
}

/* ---------- entered by the planner ---------- */

export interface StlbInput {
  leistungsbereich?: string;
  ausgabe?: string;
  schluessel?: string;
}

/**
 * A reference the planner types in. The edition is required — the same key
 * means different things in different editions, as with rule citations.
 */
export function enterStlbReference(
  input: StlbInput,
): { ok: true; referenz: StlbReference } | { ok: false; grund: string } {
  const lb = input.leistungsbereich?.trim() ?? '';
  const output = input.ausgabe?.trim() ?? '';
  const keyText = input.schluessel?.trim() ?? '';
  if (output === '') {
    return {
      ok: false,
      grund: 'Ausgabe fehlt — ein STLB-Bau-Schlüssel gilt nur mit seiner Ausgabe.',
    };
  }
  if (lb === '' && keyText === '') {
    return { ok: false, grund: 'Leistungsbereich oder Schlüssel eintragen.' };
  }
  return {
    ok: true,
    referenz: {
      herkunft: 'planer',
      form: 'eingetragen',
      katalog: null,
      ausgabe: output,
      leistungsbereich: lb || null,
      gruppe: null,
      kostengruppe: null,
      kennungen: [],
      nummer: null,
      nummerTyp: null,
      schluessel: keyText || null,
    },
  };
}

export function setStlb(references: StlbReferences, key: string, ref: StlbReference): StlbReferences {
  return { ...references, [key]: ref };
}

export function removeStlb(references: StlbReferences, key: string): StlbReferences {
  const { [key]: _weg, ...rest } = references;
  return rest;
}

/* ---------- read from GAEB DA XML ---------- */

function entities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

function element(block: string, name: string): string | null {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`).exec(block);
  if (!m) return null;
  const value = entities(m[1] as string);
  return value === '' ? null : value;
}

function referenceFromItem(item: string): StlbReference | null {
  const description = /<Description(?:\s[^>]*)?>([\s\S]*?)<\/Description>/.exec(item)?.[1] ?? '';
  const stlb = /<STLBBau(?:\s[^>]*)?>([\s\S]*?)<\/STLBBau>/.exec(description)?.[1];
  if (stlb !== undefined) {
    const ctlg = /<STLBBauCtlg(?:\s[^>]*)?>([\s\S]*?)<\/STLBBauCtlg>/.exec(stlb)?.[1] ?? '';
    const identifiers: StlbIdentifier[] = [];
    for (const m of stlb.matchAll(/<STLBBauID(?:\s[^>]*)?>([\s\S]*?)<\/STLBBauID>/g)) {
      const k = m[1] as string;
      const feature = element(k, 'ArtChrIdent');
      if (feature === null) continue;
      identifiers.push({
        merkmal: feature,
        index: element(k, 'ArtChIdx'),
        auspraegung: element(k, 'ChVIdent'),
      });
    }
    return {
      herkunft: 'datei',
      form: 'STLBBau',
      katalog: element(ctlg, 'CtlgName'),
      ausgabe: element(ctlg, 'VersDate'),
      leistungsbereich: element(ctlg, 'WCtg'),
      gruppe: element(ctlg, 'Group'),
      kostengruppe: element(ctlg, 'CostGrp'),
      kennungen: identifiers,
      nummer: null,
      nummerTyp: null,
      schluessel: null,
    };
  }
  const stl = /<StLNo(\s[^>]*)?>([\s\S]*?)<\/StLNo>/.exec(description);
  if (stl) {
    const type = /\bType="([^"]*)"/.exec(stl[1] ?? '')?.[1] ?? null;
    return {
      herkunft: 'datei',
      form: 'StLNo',
      katalog: null,
      ausgabe: null,
      leistungsbereich: null,
      gruppe: null,
      kostengruppe: null,
      kennungen: [],
      nummer: entities(stl[2] as string) || null,
      nummerTyp: type,
      schluessel: null,
    };
  }
  return null;
}

export interface StlbReading {
  verweise: StlbReferences;
  /** Positions with a reference. */
  anzahl: number;
  /** Text complements (`TextComplement`) in the file — read as plain text by the GAEB reader. */
  textergaenzungen: number;
  meldungen: string[];
}

/**
 * Read the STLB-Bau references of a GAEB file and attach them to the positions
 * `importGaeb` made from the same file. Items are matched in document order
 * and checked by their number; if the two sequences differ anywhere, nothing
 * is attached and the report says why — a reference on the wrong position is
 * worse than none.
 */
export function stlbFromGaeb(xml: string, imp: ImportedLv): StlbReading {
  // Namespace prefixes vary; compare by local name, as the GAEB reader does.
  const withoutPrefix = xml.replace(/<(\/?)[A-Za-z_][\w.-]*:/g, '<$1');
  const items = [...withoutPrefix.matchAll(/<Item\b([^>]*)>([\s\S]*?)<\/Item>/g)];
  const textAdditions = (withoutPrefix.match(/<TextComplement\b/g) ?? []).length;
  const messages: string[] = [];
  if (textAdditions > 0) {
    messages.push(
      `${textAdditions} Textergänzung(en) (TextComplement) in der Datei — vom GAEB-Leser als Fließtext gelesen, nicht als Stoppstelle markiert.`,
    );
  }
  const empty: StlbReading = { verweise: {}, anzahl: 0, textergaenzungen: textAdditions, meldungen: messages };
  const withReference = items.filter((m) => /<(STLBBau|StLNo)\b/.test(m[2] as string)).length;
  if (withReference === 0) return empty;

  if (items.length !== imp.positions.length) {
    messages.push(
      `STLB-Bau-Verweise nicht übernommen: ${items.length} <Item> in der Datei, ${imp.positions.length} gelesene Positionen — die Zuordnung wäre geraten.`,
    );
    return empty;
  }
  const references: StlbReferences = {};
  for (const [i, m] of items.entries()) {
    const position = imp.positions[i];
    const number = /\bRNoPart="([^"]*)"/.exec(m[1] as string)?.[1]?.trim() ?? '';
    const expected = position ? parseOz(position.oz)?.position : undefined;
    if (!position || (number !== '' && Number(number) !== Number(expected))) {
      messages.push(
        `STLB-Bau-Verweise nicht übernommen: <Item> Nr. ${i + 1} (${number || 'ohne Nummer'}) passt nicht zur gelesenen Position ${position?.oz ?? '–'}.`,
      );
      return empty;
    }
    const ref = referenceFromItem(m[2] as string);
    if (ref) {
      references[position.key] = ref;
      if (ref.form === 'STLBBau' && !ref.ausgabe) {
        messages.push(
          `${position.oz}: STLB-Bau-Verweis ohne Ausgabe (VersDate) — so übernommen, bitte ergänzen.`,
        );
      }
    }
  }
  const count = Object.keys(references).length;
  messages.push(
    `${count} STLB-Bau-Verweis(e) gelesen (Struktur nach GAEB-XSD 3.3, nicht gegen eine AVA geprüft). Inhalte werden nicht mitgeliefert; der Export schreibt die Verweise nicht.`,
  );
  return { verweise: references, anzahl: count, textergaenzungen: textAdditions, meldungen: messages };
}
