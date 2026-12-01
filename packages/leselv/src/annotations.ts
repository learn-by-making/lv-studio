import { isOzText, ozFromComment } from './oz.js';
import { PdfDocument, PdfError } from './pdf/document.js';
import { isDict, isName, isRef, isString, type PdfDict, type PdfValue } from './pdf/objects.js';
import { type PageText, pageText, type TextChunk } from './pdf/page-text.js';
import { pdfDate, pdfText } from './pdf/text.js';
import {
  type AnnotationKind,
  COMMENT_KINDS,
  type ReadResult,
  type ReadComment,
  type Meldung,
  OZ_FROM_PAGE_TEXT,
} from './types.js';

/**
 * Comments out of an annotated Lese-LV PDF.
 *
 * Reads `/Annots` of every page and keeps `/Subtype` Text, FreeText,
 * Highlight, StrikeOut, Underline and Square with `/Contents`, `/T`, `/M`
 * (falling back to `/CreationDate`), `/Rect` and `/IRT`. Every other subtype
 * is counted and named in the report (a Popup belongs to its parent, a Link is
 * no comment) — nothing disappears without a line saying so. An annotation
 * that cannot be read is reported with its page and reason.
 *
 * The OZ comes from the comment text („1.01.0030: …") or, best effort, from
 * the page text: the nearest OZ printed at or above the annotation's top edge
 * — marked `OZ_AUS_SEITENTEXT` („zu prüfen"). Otherwise none.
 */

export interface AnnotationOptions {
  /**
   * OZ that exist (as printed or as in the LV). When given, an OZ in the page
   * text counts only if it matches one of them, so a stray number like
   * `12.10` is not taken for a position.
   */
  bekannteOz?: readonly string[];
  /** Points of tolerance below the annotation's lower edge. Default 6. */
  toleranz?: number;
}

const COMMENT_KINDS_ALL = new Set<string>(COMMENT_KINDS);

function textOf(w: PdfValue | undefined): { text: string; unlesbar: number } | null {
  if (!isString(w)) return null;
  const d = pdfText(w.b);
  return { text: d.text, unlesbar: d.unlesbar };
}

function rectOf(w: PdfValue | undefined): [number, number, number, number] | null {
  if (!Array.isArray(w) || w.length !== 4 || !w.every((x) => typeof x === 'number')) return null;
  const [a, b, c, d] = w as number[];
  return [Math.min(a!, c!), Math.min(b!, d!), Math.max(a!, c!), Math.max(b!, d!)];
}

function standardOz(oz: string): string {
  return oz.split('.').map(Number).join('.');
}

function ozFromPage(
  rect: [number, number, number, number],
  chunks: readonly TextChunk[],
  known: Set<string> | null,
  tolerance: number,
): string | null {
  const bottom = rect[1] - tolerance;
  let best: { oz: string; y: number } | null = null;
  for (const s of chunks) {
    const oz = isOzText(s.text);
    if (!oz) continue;
    if (known && !known.has(standardOz(oz)) && !knownShort(known, oz)) continue;
    if (s.y < bottom) continue;
    if (!best || s.y < best.y) best = { oz, y: s.y };
  }
  return best?.oz ?? null;
}

function knownShort(known: Set<string>, oz: string): boolean {
  const short = standardOz(oz);
  for (const b of known) if (b.endsWith(`.${short}`)) return true;
  return false;
}

function marked(rect: [number, number, number, number], chunks: readonly TextChunk[]): string {
  return chunks
    .filter((s) => s.x >= rect[0] - 1 && s.x <= rect[2] && s.y >= rect[1] - 1 && s.y <= rect[3])
    .sort((a, b) => b.y - a.y || a.x - b.x)
    .map((s) => s.text)
    .join(' ')
    .trim();
}

/** Annotations of a PDF → comments. Async because compressed streams are inflated by the platform. */
export async function readAnnotations(
  bytes: Uint8Array,
  options: AnnotationOptions = {},
): Promise<ReadResult> {
  let doc: PdfDocument;
  try {
    doc = await PdfDocument.laden(bytes);
  } catch (error) {
    return {
      ok: false,
      fehler: error instanceof Error ? error.message : String(error),
      bericht: [],
    };
  }
  const report: Meldung[] = [...doc.bericht];
  let pages: PdfDict[];
  try {
    pages = await doc.seiten();
  } catch (error) {
    return {
      ok: false,
      fehler: error instanceof PdfError ? error.message : `Seiten nicht lesbar: ${String(error)}`,
      bericht: report,
    };
  }
  const known = options.bekannteOz ? new Set(options.bekannteOz.map(standardOz)) : null;
  const tolerance = options.toleranz ?? 6;
  const comments: ReadComment[] = [];
  const other = new Map<string, number>();
  const idOfObject = new Map<number, string>();
  const answers: { k: ReadComment; irt: number }[] = [];

  for (let s = 0; s < pages.length; s += 1) {
    const page = pages[s] as PdfDict;
    const no = s + 1;
    const annotsW = await doc.objekt(page.d.get('Annots'));
    if (annotsW === null) continue;
    if (!Array.isArray(annotsW)) {
      report.push({
        art: 'verworfen',
        text: `Seite ${no}: /Annots ist keine Liste — Anmerkungen nicht gelesen.`,
      });
      continue;
    }
    let text: PageText | null = null;
    for (let i = 0; i < annotsW.length; i += 1) {
      const entry = annotsW[i];
      const objNo = isRef(entry) ? entry.n : null;
      let a: PdfValue;
      try {
        a = await doc.objekt(entry);
      } catch (error) {
        report.push({
          art: 'verworfen',
          text: `Seite ${no}: Anmerkung ${objNo ?? `#${i + 1}`} nicht lesbar (${error instanceof Error ? error.message : String(error)}).`,
        });
        continue;
      }
      if (!isDict(a)) {
        report.push({
          art: 'verworfen',
          text: `Seite ${no}: Anmerkung ${objNo ?? `#${i + 1}`} fehlt oder ist kein Dictionary.`,
        });
        continue;
      }
      const sub = a.d.get('Subtype');
      const kindValue = isName(sub) ? sub.v : '?';
      if (!COMMENT_KINDS_ALL.has(kindValue)) {
        other.set(kindValue, (other.get(kindValue) ?? 0) + 1);
        continue;
      }
      const id = objNo !== null ? `pdf:${no}:${objNo}` : `pdf:${no}:#${i + 1}`;
      if (objNo !== null) idOfObject.set(objNo, id);

      const content = textOf(await doc.objekt(a.d.get('Contents')));
      const rc = textOf(await doc.objekt(a.d.get('RC')));
      const author = textOf(await doc.objekt(a.d.get('T')));
      const dateW =
        textOf(await doc.objekt(a.d.get('M'))) ??
        textOf(await doc.objekt(a.d.get('CreationDate')));
      const rect = rectOf(await doc.objekt(a.d.get('Rect')));
      let commentText = content?.text ?? '';
      if (commentText.trim() === '' && rc) {
        commentText = rc.text
          .replace(/<[^>]*>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (commentText !== '') {
          report.push({
            art: 'info',
            text: `Seite ${no}: Text von ${id} aus /RC (Rich Text) gelesen, Formatierung entfernt.`,
          });
        }
      }
      const unreadable = (content?.unlesbar ?? 0) + (author?.unlesbar ?? 0);
      if (unreadable > 0) {
        report.push({
          art: 'unklar',
          text: `Seite ${no}: ${id} enthält ${unreadable} nicht darstellbare(s) Zeichen (als � übernommen).`,
        });
      }
      const date = dateW ? pdfDate(dateW.text) : null;
      if (dateW && date === null) {
        report.push({
          art: 'unklar',
          text: `Seite ${no}: Datum „${dateW.text}“ von ${id} nicht lesbar — roh übernommen.`,
        });
      }
      if (rect === null)
        report.push({ art: 'unklar', text: `Seite ${no}: ${id} ohne lesbares /Rect.` });

      const k: ReadComment = {
        id,
        quelle: 'pdf',
        art: kindValue as AnnotationKind,
        seite: no,
        text: commentText.trim(),
        verfasser: author ? author.text.trim() || null : null,
        datum: date,
        datumRoh: dateW && date === null ? dateW.text : null,
        rect,
        oz: null,
        ozHerkunft: null,
        ozHinweis: '',
      };

      const fromText = ozFromComment(k.text);
      const needsPage = !fromText || kindValue !== 'Text';
      if (needsPage && rect && text === null) {
        text = await pageText(doc, page);
        for (const p of text.probleme) report.push({ art: 'unklar', text: `Seite ${no}: ${p}` });
      }
      if (kindValue !== 'Text' && kindValue !== 'FreeText' && rect && text) {
        const m = marked(rect, text.stuecke);
        if (m !== '') k.markierterText = m;
      }
      if (fromText) {
        k.oz = fromText;
        k.ozHerkunft = 'kommentartext';
        k.ozHinweis = 'aus dem Kommentartext';
      } else if (rect && text) {
        const oz = ozFromPage(rect, text.stuecke, known, tolerance);
        if (oz) {
          k.oz = oz;
          k.ozHerkunft = 'seitentext';
          k.ozHinweis = OZ_FROM_PAGE_TEXT;
        } else {
          k.ozHinweis =
            text.stuecke.length === 0
              ? 'keine OZ: Seitentext nicht lesbar'
              : 'keine OZ: keine OZ auf Höhe oder oberhalb der Markierung';
        }
      } else {
        k.ozHinweis = 'keine OZ: ohne Position auf der Seite';
      }
      if (k.text === '' && !k.markierterText) {
        report.push({ art: 'unklar', text: `Seite ${no}: ${id} (${kindValue}) ohne Text.` });
      }
      const irt = a.d.get('IRT');
      if (isRef(irt)) answers.push({ k, irt: irt.n });
      comments.push(k);
    }
  }

  for (const { k, irt } of answers) {
    const target = idOfObject.get(irt);
    if (target) k.antwortAuf = target;
    else
      report.push({
        art: 'unklar',
        text: `${k.id} antwortet auf Objekt ${irt}, das nicht als Kommentar gelesen wurde.`,
      });
  }
  for (const [kindValue, n] of other) {
    const why =
      kindValue === 'Popup'
        ? 'gehört zu einer Anmerkung, deren Text gelesen wird'
        : kindValue === 'Link' || kindValue === 'Widget'
          ? 'kein Kommentar'
          : 'Art wird nicht als Kommentar gelesen';
    report.push({ art: 'info', text: `${n} Anmerkung(en) /${kindValue} nicht übernommen (${why}).` });
  }
  const assigned = comments.filter((k) => k.oz !== null).length;
  report.push({
    art: 'info',
    text: `${comments.length} Kommentar(e) auf ${pages.length} Seite(n) gelesen, ${assigned} mit OZ (${comments.filter((k) => k.ozHerkunft === 'seitentext').length} aus dem Seitentext, zu prüfen).`,
  });
  return { ok: true, ergebnis: { kommentare: comments, bericht: report } };
}
