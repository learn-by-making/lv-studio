import { GaebImportError, importGaeb, parseXmlNumber } from '@lv-studio/gaeb';
import { parseOz } from '@lv-studio/lv-model';
import {
  type AvaFile,
  type FilePosition,
  DRAFT_HINT,
  type ReadResult,
  type Meldung,
  PHASE_NAME,
  type ReimportPhase,
} from './types.js';

/**
 * Reading a returned GAEB file (X84 Angebot, X86 Auftrag, X82).
 *
 * `packages/gaeb`'s reader refuses everything but 82 and 83 („Nur X82 und X83
 * werden unterstützt"). This is a **thin adapter**, not a second parser:
 *
 * 1. The phase is read here, in the reader's own order — `<DP>`, then the
 *    namespace `…/GAEB_DA_XML/DA8x/…`, then the file extension.
 * 2. For 84 and 86 a copy of the text is handed to `importGaeb` with the
 *    phase marker set to 82 in all three places (the `<DP>` value, the `DA8x`
 *    namespace segment, the extension of the file name). Nothing else of the
 *    file is touched. 82 is the phase in which the reader reads `<UP>`.
 * 3. `<IT>` (the item total) is not read by `importGaeb`; it is read here per
 *    `<Item>` and paired with the reader's positions only when the sequence of
 *    item numbers is identical — otherwise it is left out and reported.
 *
 * **Assumption, not knowledge:** that X84 and X86 have the structure of
 * X82/X83. The demo files are built that way (`beispiele/feuerwache-nordtor`,
 * LIESMICH „X84 und X86 sind ungeprüfte Testdateien"); whether a real AVA
 * writes them so is open in `docs/open-questions-gaeb.md`.
 * Every result therefore carries `ENTWURF_HINWEIS`.
 */

/**
 * Lines of the long text read as a bidder's comment.
 *
 * **Assumption from the demo file only:** `02_Angebot_….X84`, item 02.0020,
 * carries „Bieterhinweis: …" as the last line of its `<DetailTxt>`. No GAEB
 * element for a bidder comment is read, because none has been verified (open
 * question 6). A line starting with one of these words, followed by a colon,
 * is taken out of the long text and shown as the comment.
 */
export const BIDDER_COMMENT_PATTERN =
  /^\s*(Bieterhinweis|Bieterkommentar|Hinweis des Bieters)\s*:/i;

function detectReimportPhase(
  xml: string,
  fileName: string,
): { phase: string | null; quelle: string; widerspruch: string | null } {
  const dp = /<(?:[\w-]+:)?DP>\s*(\d+)\s*<\/(?:[\w-]+:)?DP>/.exec(xml)?.[1] ?? null;
  const ns = /GAEB_DA_XML\/DA(8\d)/.exec(xml)?.[1] ?? null;
  const ext = /\.x(8\d)$/i.exec(fileName)?.[1] ?? null;
  const found = [
    ['<DP>', dp],
    ['Namensraum', ns],
    ['Dateiendung', ext],
  ].filter((e): e is [string, string] => e[1] !== null);
  const differing = new Set(found.map(([, v]) => v));
  const contradiction =
    differing.size > 1
      ? `Phasenkennzeichen widersprechen sich: ${found.map(([w, v]) => `${w} ${v}`).join(', ')}.`
      : null;
  const firstOne = found[0];
  return { phase: firstOne?.[1] ?? null, quelle: firstOne?.[0] ?? '', widerspruch: contradiction };
}

/** The copy handed to `importGaeb`: phase marker 82 in DP, namespace and name. */
function asPhase82(xml: string, fileName: string): { xml: string; name: string } {
  const text = xml
    .replace(/(<(?:[\w-]+:)?DP>\s*)\d+(\s*<\/(?:[\w-]+:)?DP>)/, '$182$2')
    .replace(/(GAEB_DA_XML\/DA)8\d/g, '$182');
  const name = /\.x8\d$/i.test(fileName)
    ? fileName.replace(/\.x8\d$/i, '.X82')
    : `${fileName}.X82`;
  return { xml: text, name };
}

interface RawItem {
  nummer: string;
  gp: number | null;
}

/**
 * `RNoPart` and `<IT>` of every `<Item>` in document order.
 *
 * An item may be written empty, `<Item … />` — an AVA program did so for a position without quantity
 * and price (seen 15 Nov 2026). Read as an element with content it would swallow the next item.
 */
function rawItems(xml: string): RawItem[] {
  const out: RawItem[] = [];
  const re = /<(?:[\w-]+:)?Item\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?Item>)/g;
  for (let m = re.exec(xml); m !== null; m = re.exec(xml)) {
    const number = /RNoPart\s*=\s*"([^"]*)"/.exec(m[1] ?? '')?.[1]?.trim() ?? '';
    const it = /<(?:[\w-]+:)?IT>([^<]*)<\/(?:[\w-]+:)?IT>/.exec(m[2] ?? '')?.[1];
    out.push({ nummer: number, gp: it === undefined ? null : parseXmlNumber(it) });
  }
  return out;
}

function splitComment(longText: string): { text: string; kommentar: string | null } {
  const lines = longText.split(/\r?\n/);
  const comment: string[] = [];
  const rest: string[] = [];
  for (const line of lines) {
    if (BIDDER_COMMENT_PATTERN.test(line)) comment.push(line.trim());
    else rest.push(line);
  }
  return {
    text: rest.join('\n').trim(),
    kommentar: comment.length > 0 ? comment.join('\n') : null,
  };
}

function programOf(xml: string): string {
  const m = /<(?:[\w-]+:)?ProgSystem>([\s\S]*?)<\/(?:[\w-]+:)?ProgSystem>/.exec(xml);
  return m?.[1]?.trim() ?? '';
}

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/**
 * The bidder's name in an X84/X86: `<CTR><Address><Name1>`, entities resolved, or `null` when the
 * file names none. The Preisspiegel calls a bidder by it, before the file name.
 */
export function bidderNameOf(xml: string): string | null {
  const ctr = /<(?:[\w-]+:)?CTR\b[^>]*>([\s\S]*?)<\/(?:[\w-]+:)?CTR>/.exec(xml)?.[1];
  const raw = ctr ? /<(?:[\w-]+:)?Name1>([\s\S]*?)<\/(?:[\w-]+:)?Name1>/.exec(ctr)?.[1] : undefined;
  const name = raw
    ?.replace(/&(amp|lt|gt|quot|apos);|&#(\d+);|&#x([0-9a-f]+);/gi, (m, e: string | undefined, d: string | undefined, h: string | undefined) =>
      e ? (ENTITIES[e.toLowerCase()] ?? m) : String.fromCodePoint(d ? Number(d) : Number.parseInt(h ?? '0', 16)),
    )
    .replace(/\s+/g, ' ')
    .trim();
  return name ? name : null;
}

/** A returned GAEB file → `AvaDatei`. Never throws for a bad file. */
export function readAvaFile(xml: string, fileName: string): ReadResult {
  const report: Meldung[] = [];
  const { phase, quelle: source, widerspruch: contradiction } = detectReimportPhase(xml, fileName);
  if (contradiction) report.push({ art: 'unklar', text: `${contradiction} Gelesen nach ${source}.` });
  if (phase === null) {
    return {
      ok: false,
      fehler:
        'Die Austauschphase konnte nicht erkannt werden (<DP>, Namensraum, Dateiendung). Gelesen werden X82, X84 und X86.',
      bericht: report,
    };
  }
  if (phase === '83') {
    return {
      ok: false,
      fehler:
        'X83 enthält keine Preise und ist kein Rückläufer. Gelesen werden X82, X84 (Angebot) und X86 (Auftrag).',
      bericht: report,
    };
  }
  if (phase !== '82' && phase !== '84' && phase !== '86') {
    return {
      ok: false,
      fehler: `X${phase} wird nicht gelesen. Gelesen werden X82, X84 (Angebot) und X86 (Auftrag).`,
      bericht: report,
    };
  }
  const r = readWithReader(xml, fileName, phase, report);
  return r.ok ? { ok: true, datei: r.datei, bericht: report } : { ok: false, fehler: r.fehler, bericht: report };
}

/** A title of the file as the reader understood it (`BoQCtgy` with its own `Itemlist`). */
export interface FileTitle {
  key: string;
  name: string;
}

export type EditedRead =
  | { ok: true; datei: AvaFile; titel: FileTitle[]; bericht: Meldung[] }
  | { ok: false; fehler: string; bericht: Meldung[] };

/**
 * An LV coming **back** from an AVA program after the office worked on it
 * there (decision 0048): X83 — read by `importGaeb` as it is — and X82, X84,
 * X86 as `leseAvaDatei` reads them. The titles come along for the
 * three-way comparison.
 *
 * X81 is **refused** here: `importGaeb` reads X81 like X83 since 5 Nov 2026
 * (checked against the 81 XSD), but whether an AVA hands an edited LV back as
 * X81, and what the comparison should do with it, is open (question 7 of
 * 22 Oct). X85 likewise.
 */
export function readEditedLv(xml: string, fileName: string): EditedRead {
  const report: Meldung[] = [];
  const { phase, quelle: source, widerspruch: contradiction } = detectReimportPhase(xml, fileName);
  if (contradiction) report.push({ art: 'unklar', text: `${contradiction} Gelesen nach ${source}.` });
  if (phase === null) {
    return {
      ok: false,
      fehler:
        'Die Austauschphase konnte nicht erkannt werden (<DP>, Namensraum, Dateiendung). Als bearbeitetes LV gelesen werden X83, X82, X84 und X86.',
      bericht: report,
    };
  }
  if (phase === '81') {
    return {
      ok: false,
      fehler:
        'X81 wird als bearbeitetes LV nicht gelesen: der Abgleich ist für ein LV gebaut, das aus der AVA als X83 zurückkommt (offene Frage 7 vom 22.10.). Bitte das LV in der AVA als X83 ausgeben.',
      bericht: report,
    };
  }
  if (phase !== '82' && phase !== '83' && phase !== '84' && phase !== '86') {
    return {
      ok: false,
      fehler: `X${phase} wird nicht gelesen. Als bearbeitetes LV gelesen werden X83, X82, X84 und X86.`,
      bericht: report,
    };
  }
  const r = readWithReader(xml, fileName, phase, report);
  return r.ok
    ? { ok: true, datei: r.datei, titel: r.titel, bericht: report }
    : { ok: false, fehler: r.fehler, bericht: report };
}

/**
 * An X84 or X86 as an LV to **read** (a reference LV beside the own one): the same thin
 * adapter as above — a copy marked 82 handed to `importGaeb` —, nothing else. Same assumption
 * (structure of X82), so the result says `ENTWURF_HINWEIS`. Any other phase is not this
 * function's: `null`, and the caller reads it with `importGaeb` itself.
 */
export function readX84X86AsLv(
  xml: string,
  fileName: string,
): { phase: '84' | '86'; lv: ReturnType<typeof importGaeb>; hinweis: string } | null {
  const { phase } = detectReimportPhase(xml, fileName);
  if (phase !== '84' && phase !== '86') return null;
  const copy = asPhase82(xml, fileName);
  return {
    phase,
    lv: importGaeb(copy.xml, copy.name),
    hinweis: `${PHASE_NAME[phase]}: mit dem X82-Leser gelesen. ${DRAFT_HINT}`,
  };
}

/** The shared reading path: `importGaeb` (on a copy marked 82 for 84/86), `<IT>`, bidder lines. */
function readWithReader(
  xml: string,
  fileName: string,
  rp: ReimportPhase,
  report: Meldung[],
): { ok: true; datei: AvaFile; titel: FileTitle[] } | { ok: false; fehler: string } {
  const copy = rp === '82' || rp === '83' ? { xml, name: fileName } : asPhase82(xml, fileName);
  if (rp === '84' || rp === '86') {
    report.push({
      art: 'unklar',
      text: `${PHASE_NAME[rp]}: mit dem X82-Leser gelesen (Phasenkennzeichen für den Leser auf 82 gesetzt). Annahme: gleicher Aufbau wie X82. ${DRAFT_HINT}`,
    });
  }

  let lv: ReturnType<typeof importGaeb>;
  try {
    lv = importGaeb(copy.xml, copy.name);
  } catch (error) {
    if (error instanceof GaebImportError) return { ok: false, fehler: error.message };
    throw error;
  }
  // An X84 carries no unit and no short text (FD33 S. 78; not in its XSD): one line for all, not
  // two per position. Every other warning stays as the reader gave it.
  const x84WithoutDetail = (w: string) => rp === '84' && /: (Einheit fehlt|kein Kurztext gefunden)/.test(w);
  for (const warning of lv.warnings) if (!x84WithoutDetail(warning)) report.push({ art: 'unklar', text: warning });
  const withoutDetail = lv.warnings.filter(x84WithoutDetail).length;
  if (withoutDetail > 0) {
    report.push({
      art: 'info',
      text: `X84 ohne Einheit bzw. Kurztext (${withoutDetail} Angaben) — in X84 erlaubt; abgeglichen wird über die OZ mit dem eigenen LV.`,
    });
  }

  const rawValue = rawItems(xml);
  const numbersFit =
    rawValue.length === lv.positions.length &&
    rawValue.every((r, i) => {
      const part = parseOz(lv.positions[i]?.oz ?? '')?.position ?? '';
      return Number(r.nummer || '10') === Number(part);
    });
  if (!numbersFit && rawValue.some((r) => r.gp !== null)) {
    report.push({
      art: 'verworfen',
      text: `<IT> (Gesamtbetrag) nicht übernommen: die Positionen der Datei ließen sich nicht eindeutig zuordnen (${rawValue.length} <Item>, ${lv.positions.length} gelesen). GP wird aus Menge × EP gerechnet.`,
    });
  }

  const missingQuantity = new Set(lv.missingQuantity);
  const positionEntries: FilePosition[] = lv.positions.map((p, i) => {
    const { text, kommentar: comment } = splitComment(p.source.longText);
    return {
      oz: p.oz,
      titel: p.title,
      kurztext: p.source.shortText,
      langtext: text,
      langtextRoh: p.source.longText,
      menge: missingQuantity.has(p.key) ? null : p.source.quantity,
      einheit: p.unit,
      ep: p.unitPrice,
      gp: numbersFit ? (rawValue[i]?.gp ?? null) : null,
      bieterkommentar: comment,
      doppelt: p.key.includes('#'),
    };
  });

  const comments = positionEntries.filter((p) => p.bieterkommentar !== null);
  if (comments.length > 0) {
    report.push({
      art: 'info',
      text: `${comments.length} Bieterkommentar(e) im Langtext gefunden (${comments.map((p) => p.oz).join(', ')}). Fundort ist eine Annahme: Zeile „Bieterhinweis: …“ im <DetailTxt>.`,
    });
  }
  const noPrice = positionEntries.filter((p) => p.ep === null);
  if (noPrice.length > 0 && rp !== '83') {
    report.push({
      art: 'unklar',
      text: `${noPrice.length} Position(en) ohne <UP>: ${noPrice.map((p) => p.oz).join(', ')} — bleiben ohne Preis.`,
    });
  }

  const file: AvaFile = {
    dateiName: fileName,
    phase: rp,
    name: lv.projectName,
    programm: programOf(xml),
    positionen: positionEntries,
    bericht: report,
    hinweis: DRAFT_HINT,
  };
  return { ok: true, datei: file, titel: lv.titles.map((t) => ({ key: t.key, name: t.name })) };
}
