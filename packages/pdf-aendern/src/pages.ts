import { degrees, EncryptedPDFError, PDFArray, PDFDict, PDFDocument, PDFName, PDFNumber, type PDFPage } from '@cantoo/pdf-lib';
import { destinationOf, destinationPage, explicitDestination, labelRanges, type OutlineEntry, type PageLabel, pageIndexOf, type ReadOutlineItem, readOutline, readPageLabels, writeOutline, writePageLabels } from './outline.js';

/**
 * Seiten bearbeiten (PW10): a **new** PDF from a plan of pages — pages of one or several source PDFs in a chosen
 * order, each turned by a multiple of 90° — and a plain report of what came along and what did not. The sources'
 * bytes are copied and never changed.
 *
 * The library copies page objects (`copyPages`) and nothing of the catalog, and it copies everything a page refers
 * to. So, before copying, in its own loaded copy of each source:
 * - each annotation's `P` (Table 164: optional, the page it belongs to) is taken away and set again to its new page
 *   afterwards, and a page's beads `B` (articles, 12.4.3) are dropped — otherwise each would drag a copy of another
 *   page into the file, outside the page tree;
 * - a link's destination (Table 173 `Dest`, or the `D` of a go-to action, Table 199; a named destination looked up,
 *   12.3.2.3) is replaced by an explicit one holding the target's page index; after copying, the index becomes the
 *   reference of that page in the new PDF (Table 151). A link whose page is not in the plan is removed and counted;
 *   one whose destination is in no page of the source (or names none that is there) is left as it was and counted
 *   as not followed. Links to the web (URI) and other actions stay as they are.
 * The outline (Tables 152, 153) is read from each source and written anew (`outline.ts`): an item whose page is in
 * the plan opens its new page, an item whose page is not is left out (its children take its place). Page labels
 * (Table 159) come along per page when a source has them; a page of a source without labels is labelled by its new
 * number. Page names (PW11) replace both: each named page gets its name as bookmark and label. Form fields
 * (AcroForm, a catalog entry) are not carried: their widgets stay on the page as annotations, no longer a form —
 * counted. Producer and dates are left as the library writes a new document (no metadata update).
 */

/** One page of the plan: the source (by id), its page (1-based), the turn (clockwise) added to its `/Rotate`, and its name (PW11). */
export interface PlanPageIn {
  doc: string;
  page: number;
  turn: number;
  name?: string;
}

/** A source PDF: its id in the plan, its name (for the report) and its bytes. */
export interface PlanSourceIn {
  id: string;
  name: string;
  bytes: Uint8Array;
}

/** What came into the new PDF and what did not, as plain counts (the sentences are the caller's). */
export interface PagePlanReport {
  pages: number;
  outline: {
    /** Items in the sources' outlines (of the documents in the plan). */
    inSources: number;
    /** Written into the new PDF, opening their new page. */
    kept: number;
    /** Left out: their page is not in the new PDF. */
    pageGone: number;
    /** Left out: they open no page of their PDF (an action, a destination not found). */
    noPage: number;
    /** Written from page names (PW11); when there are names, the sources' items are not written. */
    fromNames: number;
  };
  labels: {
    /** Sources (in the plan) that have page labels. */
    sourcesWithLabels: number;
    /** Labels were written into the new PDF. */
    written: boolean;
  };
  links: {
    /** Links to a page that is in the new PDF: they open it there. */
    kept: number;
    /** Removed: their page is not in the new PDF. */
    pageGone: number;
    /** Left as they were: their destination was not found in their PDF. */
    notFollowed: number;
  };
  /** Form fields' widgets on the pages written whose source had a form: no longer a form in the new PDF. */
  formWidgets: number;
}

export type PagePlanResult = { ok: true; bytes: Uint8Array; report: PagePlanReport } | { ok: false; reason: string };

const LINK = PDFName.of('Link');
const WIDGET = PDFName.of('Widget');

interface Loaded {
  source: PlanSourceIn;
  doc: PDFDocument;
  hasForm: boolean;
  outline: ReadOutlineItem[];
  labels: PageLabel[] | null;
  /** Links whose destination was not found, by page index. */
  notFollowed: Map<number, number>;
}

const annotsOf = (page: PDFPage): PDFArray | undefined => page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);

/** Prepare a loaded source for copying (see above): `P` and `B` taken away, links' destinations made explicit with the page index. */
function prepare(l: Loaded): void {
  const { doc } = l;
  const pages = pageIndexOf(doc);
  const count = doc.getPageCount();
  doc.getPages().forEach((page, i) => {
    page.node.delete(PDFName.of('B'));
    const annots = annotsOf(page);
    for (let k = 0; annots && k < annots.size(); k += 1) {
      const a = annots.lookupMaybe(k, PDFDict);
      if (!a) continue;
      a.delete(PDFName.of('P'));
      if (a.lookup(PDFName.of('Subtype')) !== LINK) continue;
      const d = destinationOf(a);
      if (!d) continue;
      const explicit = explicitDestination(doc, d.dest);
      const target = destinationPage(explicit, pages, count);
      if (target === null || !explicit) {
        // a destination in none of this PDF's pages: the link is left as it was (what it names is no page of the
        // page tree, so copying it drags no page along) and counted
        l.notFollowed.set(i, (l.notFollowed.get(i) ?? 0) + 1);
        continue;
      }
      d.holder.set(PDFName.of(d.key), doc.context.obj([PDFNumber.of(target), ...explicit.asArray().slice(1)]));
    }
  });
}

/** Load a source for writing; encrypted or unreadable: the reason. */
async function load(source: PlanSourceIn): Promise<Loaded | string> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(source.bytes.slice(), { updateMetadata: false });
  } catch (e) {
    if (e instanceof EncryptedPDFError) return `„${source.name}“ ist verschlüsselt; aus ihr schreibt das Werkzeug keine neue PDF.`;
    return `„${source.name}“ ließ sich nicht zum Schreiben öffnen (${e instanceof Error ? e.message : String(e)}).`;
  }
  // read before preparing: the outline and the labels name the source's own pages
  const l: Loaded = { source, doc, hasForm: doc.catalog.has(PDFName.of('AcroForm')), outline: readOutline(doc), labels: readPageLabels(doc), notFollowed: new Map() };
  prepare(l);
  return l;
}

const countItems = (items: readonly ReadOutlineItem[]): number => items.reduce((n, i) => n + 1 + countItems(i.children), 0);

/**
 * Write the new PDF of `plan` from `sources`. Never throws; the sources' bytes are not changed. Refused: a plan
 * without pages, a page or source that is not there, a source that is encrypted or unreadable.
 */
export async function writePagePlan(sources: readonly PlanSourceIn[], plan: readonly PlanPageIn[]): Promise<PagePlanResult> {
  if (plan.length === 0) return { ok: false, reason: 'Die neue PDF hätte keine Seite.' };
  const loaded = new Map<string, Loaded>();
  for (const id of new Set(plan.map((p) => p.doc))) {
    const source = sources.find((s) => s.id === id);
    if (!source) return { ok: false, reason: 'Eine PDF des Plans ist nicht mehr geöffnet.' };
    const l = await load(source);
    if (typeof l === 'string') return { ok: false, reason: l };
    loaded.set(id, l);
  }
  for (const p of plan) {
    const l = loaded.get(p.doc) as Loaded;
    if (!Number.isInteger(p.page) || p.page < 1 || p.page > l.doc.getPageCount()) return { ok: false, reason: `Seite ${p.page} gibt es in „${l.source.name}“ nicht.` };
    if (!Number.isInteger(p.turn / 90)) return { ok: false, reason: `Eine Seite lässt sich nur um ein Vielfaches von 90° drehen, nicht um ${p.turn}°.` };
  }
  try {
    const out = await PDFDocument.create({ updateMetadata: false });
    // one copy per source, all its pages at once (shared fonts and images are copied once)
    const copied = new Map<string, PDFPage[]>();
    for (const [id, l] of loaded) {
      copied.set(
        id,
        await out.copyPages(
          l.doc,
          plan.filter((p) => p.doc === id).map((p) => p.page - 1),
        ),
      );
    }
    const taken = new Map<string, number>();
    const first = new Map<string, number>();
    const written: PDFPage[] = plan.map((p, i) => {
      const k = taken.get(p.doc) ?? 0;
      taken.set(p.doc, k + 1);
      const page = (copied.get(p.doc) as PDFPage[])[k] as PDFPage;
      const own = page.getRotation().angle;
      page.setRotation(degrees((((Math.round(own / 90) * 90 + p.turn) % 360) + 360) % 360));
      out.addPage(page);
      const key = `${p.doc}\u0000${p.page - 1}`;
      if (!first.has(key)) first.set(key, i);
      return page;
    });
    const newPageOf = (doc: string, index: number): number | null => first.get(`${doc}\u0000${index}`) ?? null;
    const report: PagePlanReport = {
      pages: plan.length,
      outline: { inSources: 0, kept: 0, pageGone: 0, noPage: 0, fromNames: 0 },
      labels: { sourcesWithLabels: 0, written: false },
      links: { kept: 0, pageGone: 0, notFollowed: 0 },
      formWidgets: 0,
    };
    // annotations: their page again, links to their page's new place
    written.forEach((page, i) => {
      const p = plan[i] as PlanPageIn;
      const l = loaded.get(p.doc) as Loaded;
      report.links.notFollowed += l.notFollowed.get(p.page - 1) ?? 0;
      const annots = annotsOf(page);
      if (!annots) return;
      for (let k = annots.size() - 1; k >= 0; k -= 1) {
        const a = annots.lookupMaybe(k, PDFDict);
        if (!a) continue;
        a.set(PDFName.of('P'), page.ref);
        const subtype = a.lookup(PDFName.of('Subtype'));
        if (subtype === WIDGET && l.hasForm) report.formWidgets += 1;
        if (subtype !== LINK) continue;
        const d = destinationOf(a);
        const dest = d?.dest instanceof PDFArray ? d.dest : null;
        const index = dest?.get(0);
        if (!d || !dest || !(index instanceof PDFNumber) || index.asNumber() < 0) continue;
        const target = newPageOf(p.doc, index.asNumber());
        if (target === null) {
          annots.remove(k);
          report.links.pageGone += 1;
          continue;
        }
        d.holder.set(PDFName.of(d.key), out.context.obj([(written[target] as PDFPage).ref, ...dest.asArray().slice(1)]));
        report.links.kept += 1;
      }
    });
    // the outline: page names, or the sources' items on their new pages
    const docsInOrder = [...new Set(plan.map((p) => p.doc))].map((id) => loaded.get(id) as Loaded);
    report.outline.inSources = docsInOrder.reduce((n, l) => n + countItems(l.outline), 0);
    const named = plan.some((p) => (p.name ?? '').trim() !== '');
    if (named) {
      const entries: OutlineEntry[] = plan.flatMap((p, i) => ((p.name ?? '').trim() !== '' ? [{ title: (p.name as string).trim(), page: i + 1 }] : []));
      report.outline.fromNames = writeOutline(out, entries);
    } else {
      const carry = (doc: string, items: readonly ReadOutlineItem[]): OutlineEntry[] =>
        items.flatMap((item) => {
          const children = carry(doc, item.children);
          if (item.page === null) {
            report.outline.noPage += 1;
            return children;
          }
          const target = newPageOf(doc, item.page);
          if (target === null) {
            report.outline.pageGone += 1;
            return children;
          }
          return [{ title: item.title, page: target + 1, children }];
        });
      report.outline.kept = writeOutline(
        out,
        docsInOrder.flatMap((l) => carry(l.source.id, l.outline)),
      );
    }
    // page labels: a name, the source's label, or the page's new number
    report.labels.sourcesWithLabels = docsInOrder.filter((l) => l.labels !== null).length;
    if (named || report.labels.sourcesWithLabels > 0) {
      const labels: PageLabel[] = plan.map((p, i) => {
        const name = (p.name ?? '').trim();
        if (name !== '') return { prefix: name };
        const own = (loaded.get(p.doc) as Loaded).labels;
        return own?.[p.page - 1] ?? { style: 'D', number: i + 1 };
      });
      writePageLabels(out, labelRanges(labels));
      report.labels.written = true;
    }
    const bytes = await out.save();
    return { ok: true, bytes, report };
  } catch (e) {
    return { ok: false, reason: `Die neue PDF ließ sich nicht schreiben (${e instanceof Error ? e.message : String(e)}).` };
  }
}
