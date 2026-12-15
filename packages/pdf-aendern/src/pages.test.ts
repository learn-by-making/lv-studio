import { PDFDocument, PDFHexString, PDFName, PDFString } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { labelRanges, labelText, readOutline, readPageLabels, writeOutline, writePageLabels } from './outline.js';
import { type PlanPageIn, writePagePlan } from './pages.js';
import { readLabelsJs, readLinksJs, readOutlineJs, readPagesJs, sheetsPdf } from './test-read.js';

const sheets = sheetsPdf;

/**
 * The sheets with what a real plan set brings along, built by hand with the library's low-level dictionaries (the
 * shapes of ISO 32000-1's examples, not the writer under test): an outline (Table 153) of „Grundrisse“ → page 1 with
 * the child „Detail“ → page 2 by a go-to action (Table 199), „Schnitte“ → page 3 by a named destination in the name
 * tree (12.3.2.3, Table 36), „Webseite“ with a URI action; page labels i, ii, A-8 (the example of 12.4.2); a link on
 * page 1 to page 3, a link on page 2 to page 1 by a go-to action, a URI link on page 1; page 2 turned by `/Rotate 90`.
 */
async function richSource(): Promise<Uint8Array> {
  const doc = await PDFDocument.load(sheets('Werkplan', 3));
  const c = doc.context;
  const [p1, p2, p3] = doc.getPages();
  if (!p1 || !p2 || !p3) throw new Error('drei Seiten');
  p2.node.set(PDFName.of('Rotate'), c.obj(90));
  const root = c.nextRef();
  const [a, b, s, w] = [c.nextRef(), c.nextRef(), c.nextRef(), c.nextRef()];
  c.assign(a, c.obj({ Title: PDFHexString.fromText('Grundrisse'), Parent: root, Next: s, First: b, Last: b, Count: 1, Dest: [p1.ref, 'XYZ', 0, 842, 0] }));
  c.assign(b, c.obj({ Title: PDFHexString.fromText('Detail'), Parent: a, A: { S: 'GoTo', D: [p2.ref, 'Fit'] } }));
  c.assign(s, c.obj({ Title: PDFHexString.fromText('Schnitte'), Parent: root, Prev: a, Next: w, Dest: PDFString.of('schnitte') }));
  c.assign(w, c.obj({ Title: PDFHexString.fromText('Webseite'), Parent: root, Prev: s, A: { S: 'URI', URI: PDFString.of('https://example.invalid/') } }));
  c.assign(root, c.obj({ Type: 'Outlines', First: a, Last: w, Count: 4 }));
  doc.catalog.set(PDFName.of('Outlines'), root);
  doc.catalog.set(PDFName.of('Names'), c.obj({ Dests: { Names: [PDFString.of('schnitte'), [p3.ref, 'Fit']] } }));
  doc.catalog.set(PDFName.of('PageLabels'), c.obj({ Nums: [0, { S: 'r' }, 2, { S: 'D', P: PDFString.of('A-'), St: 8 }] }));
  const link = (from: typeof p1, entries: Record<string, unknown>) => from.node.addAnnot(c.register(c.obj({ Type: 'Annot', Subtype: 'Link', Rect: [60, 760, 200, 780], Border: [0, 0, 0], P: from.ref, ...entries } as never)));
  link(p1, { Dest: [p3.ref, 'Fit'] });
  link(p2, { A: { S: 'GoTo', D: [p1.ref, 'Fit'] } });
  link(p1, { A: { S: 'URI', URI: PDFString.of('https://example.invalid/plan') } });
  return doc.save();
}

const plan = (doc: string, ...pages: [number, number?][]): PlanPageIn[] => pages.map(([page, turn]) => ({ doc, page, turn: turn ?? 0 }));

describe('the source built for these tests reads as meant', () => {
  it('pdf.js and the reader see its outline, labels and links', async () => {
    const src = await richSource();
    expect(await readOutlineJs(src)).toEqual([
      { title: 'Grundrisse', page: 1, items: [{ title: 'Detail', page: 2, items: [] }] },
      { title: 'Schnitte', page: 3, items: [] },
      { title: 'Webseite', page: null, items: [] },
    ]);
    expect(await readLabelsJs(src)).toEqual(['i', 'ii', 'A-8']);
    const doc = await PDFDocument.load(src);
    expect(readOutline(doc).map((i) => [i.title, i.page])).toEqual([
      ['Grundrisse', 0],
      ['Schnitte', 2],
      ['Webseite', null],
    ]);
    expect(readPageLabels(doc)?.map(labelText)).toEqual(['i', 'ii', 'A-8']);
    expect((await readLinksJs(src)).map((l) => l.map((x) => x.page ?? x.url))).toEqual([[3, 'https://example.invalid/plan'], [1], []]);
  });
});

describe('writePagePlan: a new PDF from a plan of pages, read back by pdf.js', () => {
  it('reorders, turns and deletes; the turn adds to the page’s own /Rotate; the source bytes stay as they were', async () => {
    const src = await richSource();
    const before = src.slice();
    // page 3, page 2 turned right, page 1 turned left; nothing deleted yet
    const r = await writePagePlan([{ id: 'a', name: 'Werkplan.pdf', bytes: src }], plan('a', [3], [2, 90], [1, 270]));
    if (!r.ok) throw new Error(r.reason);
    expect(src).toEqual(before);
    const pages = await readPagesJs(r.bytes);
    expect(pages.map((p) => p.text.match(/Blatt \d/)?.[0])).toEqual(['Blatt 3', 'Blatt 2', 'Blatt 1']);
    // page 2 had /Rotate 90 of its own: +90 makes 180
    expect(pages.map((p) => p.rotate)).toEqual([0, 180, 270]);
    expect(r.report.pages).toBe(3);
  });

  it('keeps the outline on the pages’ new places, with its levels; an item without a page is left out and counted', async () => {
    const r = await writePagePlan([{ id: 'a', name: 'Werkplan.pdf', bytes: await richSource() }], plan('a', [3], [1], [2]));
    if (!r.ok) throw new Error(r.reason);
    expect(await readOutlineJs(r.bytes)).toEqual([
      { title: 'Grundrisse', page: 2, items: [{ title: 'Detail', page: 3, items: [] }] },
      { title: 'Schnitte', page: 1, items: [] },
    ]);
    expect(r.report.outline).toEqual({ inSources: 4, kept: 3, pageGone: 0, noPage: 1, fromNames: 0 });
  });

  it('an item whose page is deleted is left out, its children take its place; the labels go with their pages', async () => {
    const r = await writePagePlan([{ id: 'a', name: 'Werkplan.pdf', bytes: await richSource() }], plan('a', [2], [3]));
    if (!r.ok) throw new Error(r.reason);
    expect(await readOutlineJs(r.bytes)).toEqual([
      { title: 'Detail', page: 1, items: [] },
      { title: 'Schnitte', page: 2, items: [] },
    ]);
    expect(r.report.outline).toMatchObject({ kept: 2, pageGone: 1, noPage: 1 });
    expect(await readLabelsJs(r.bytes)).toEqual(['ii', 'A-8']);
    expect(r.report.labels).toEqual({ sourcesWithLabels: 1, written: true });
  });

  it('links open their page’s new place; a link to a deleted page is removed and counted; a URI link stays', async () => {
    const r = await writePagePlan([{ id: 'a', name: 'Werkplan.pdf', bytes: await richSource() }], plan('a', [3], [1]));
    if (!r.ok) throw new Error(r.reason);
    // page 1 (now 2) linked to page 3 (now 1); page 2 is gone with its link
    expect((await readLinksJs(r.bytes)).map((l) => l.map((x) => x.page ?? x.url))).toEqual([[], [1, 'https://example.invalid/plan']]);
    expect(r.report.links).toEqual({ kept: 1, pageGone: 0, notFollowed: 0 });
    const without = await writePagePlan([{ id: 'a', name: 'Werkplan.pdf', bytes: await richSource() }], plan('a', [1], [2]));
    if (!without.ok) throw new Error(without.reason);
    expect((await readLinksJs(without.bytes)).map((l) => l.map((x) => x.page ?? x.url))).toEqual([['https://example.invalid/plan'], [1]]);
    expect(without.report.links).toEqual({ kept: 1, pageGone: 1, notFollowed: 0 });
  });

  it('copies no page twice into the file: a link and an annotation’s page do not drag a copy of another page along', async () => {
    const r = await writePagePlan([{ id: 'a', name: 'Werkplan.pdf', bytes: await richSource() }], plan('a', [1]));
    if (!r.ok) throw new Error(r.reason);
    const pageObjects = async (bytes: Uint8Array) =>
      (await PDFDocument.load(bytes)).context.enumerateIndirectObjects().filter(([, o]) => o instanceof Object && 'get' in o && (o as { get(k: PDFName): unknown }).get(PDFName.of('Type')) === PDFName.of('Page')).length;
    expect(await pageObjects(r.bytes)).toBe(1);
    // the library alone would: its copy follows the link and the annotations' P to pages 1 and 3
    const naive = await PDFDocument.create();
    const [copy] = await naive.copyPages(await PDFDocument.load(await richSource()), [0]);
    if (copy) naive.addPage(copy);
    expect(await pageObjects(await naive.save())).toBeGreaterThan(1);
  });

  it('merges two PDFs: pages of both in the plan’s order, each source’s outline on its pages, labels per page', async () => {
    const other = sheets('Ansichten', 2);
    const r = await writePagePlan(
      [
        { id: 'a', name: 'Werkplan.pdf', bytes: await richSource() },
        { id: 'b', name: 'Ansichten.pdf', bytes: other },
      ],
      [...plan('a', [1], [2], [3]), ...plan('b', [1], [2])],
    );
    if (!r.ok) throw new Error(r.reason);
    const pages = await readPagesJs(r.bytes);
    expect(pages.map((p) => p.text.match(/(\w+) Blatt (\d)/)?.slice(1).join(' '))).toEqual(['Werkplan 1', 'Werkplan 2', 'Werkplan 3', 'Ansichten 1', 'Ansichten 2']);
    // the source without labels is labelled by the pages' new numbers
    expect(await readLabelsJs(r.bytes)).toEqual(['i', 'ii', 'A-8', '4', '5']);
    expect((await readOutlineJs(r.bytes)).map((i) => [i.title, i.page])).toEqual([
      ['Grundrisse', 1],
      ['Schnitte', 3],
    ]);
  });

  it('writes page names (PW11) as a flat outline and as labels in place of the sources’ own', async () => {
    const r = await writePagePlan([{ id: 'a', name: 'Werkplan.pdf', bytes: await richSource() }], [
      { doc: 'a', page: 1, turn: 0, name: 'A-101 Grundriss EG' },
      { doc: 'a', page: 2, turn: 0 },
      { doc: 'a', page: 3, turn: 0, name: 'A-301 Schnitt A-A' },
    ]);
    if (!r.ok) throw new Error(r.reason);
    expect(await readOutlineJs(r.bytes)).toEqual([
      { title: 'A-101 Grundriss EG', page: 1, items: [] },
      { title: 'A-301 Schnitt A-A', page: 3, items: [] },
    ]);
    expect(await readLabelsJs(r.bytes)).toEqual(['A-101 Grundriss EG', 'ii', 'A-301 Schnitt A-A']);
    expect(r.report.outline).toMatchObject({ inSources: 4, kept: 0, fromNames: 2 });
  });

  it('refuses an encrypted source, an empty plan and a page that is not there, in words', async () => {
    const doc = await PDFDocument.load(sheets('Geheim', 1));
    doc.encrypt({ userPassword: 'nutzer', ownerPassword: 'eigner' });
    const locked = await doc.save();
    const r = await writePagePlan([{ id: 'x', name: 'Geheim.pdf', bytes: locked }], plan('x', [1]));
    expect(r).toEqual({ ok: false, reason: '„Geheim.pdf“ ist verschlüsselt; aus ihr schreibt das Werkzeug keine neue PDF.' });
    expect(await writePagePlan([], [])).toEqual({ ok: false, reason: 'Die neue PDF hätte keine Seite.' });
    const missing = await writePagePlan([{ id: 'a', name: 'A.pdf', bytes: sheets('A', 1) }], plan('a', [4]));
    expect(missing).toEqual({ ok: false, reason: 'Seite 4 gibt es in „A.pdf“ nicht.' });
  });
});

describe('writeOutline and writePageLabels (for PW11): plain data in, read back by pdf.js', () => {
  it('an outline with levels: titles (with umlauts), pages, order', async () => {
    const doc = await PDFDocument.load(sheets('Plansatz', 4));
    const n = writeOutline(doc, [
      { title: 'Grundrisse', page: 1, children: [{ title: 'Erdgeschoss', page: 1 }, { title: 'Obergeschoss', page: 2 }] },
      { title: 'Schnitte und Ansichten', page: 3, children: [{ title: 'Ansicht Süd', page: 4 }] },
      { title: 'Seite gibt es nicht', page: 9 },
    ]);
    expect(n).toBe(5);
    const bytes = await doc.save();
    expect(await readOutlineJs(bytes)).toEqual([
      { title: 'Grundrisse', page: 1, items: [{ title: 'Erdgeschoss', page: 1, items: [] }, { title: 'Obergeschoss', page: 2, items: [] }] },
      { title: 'Schnitte und Ansichten', page: 3, items: [{ title: 'Ansicht Süd', page: 4, items: [] }] },
    ]);
    // Table 152: Count = the visible items at all levels; Table 153: an open item's Count = its visible descendants
    const back = await PDFDocument.load(bytes);
    const root = back.catalog.lookup(PDFName.of('Outlines')) as unknown as { get(k: PDFName): { asNumber(): number } };
    expect(root.get(PDFName.of('Count')).asNumber()).toBe(5);
  });

  it('labels from plain per-page labels, as ranges; pdf.js reads them back in every style', async () => {
    const doc = await PDFDocument.load(sheets('Plansatz', 7));
    const labels = [{ style: 'r' as const, number: 1 }, { style: 'r' as const, number: 2 }, { prefix: 'A-101' }, { style: 'D' as const, prefix: 'B-', number: 8 }, { style: 'D' as const, prefix: 'B-', number: 9 }, { style: 'A' as const, number: 27 }, { style: 'a' as const, number: 3 }];
    const ranges = labelRanges(labels);
    expect(ranges).toEqual([
      { start: 0, style: 'r', first: 1 },
      { start: 2, prefix: 'A-101' },
      { start: 3, style: 'D', first: 8, prefix: 'B-' },
      { start: 5, style: 'A', first: 27 },
      { start: 6, style: 'a', first: 3 },
    ]);
    writePageLabels(doc, ranges);
    const read = await readLabelsJs(await doc.save());
    expect(read).toEqual(['i', 'ii', 'A-101', 'B-8', 'B-9', 'AA', 'c']);
    expect(labels.map(labelText)).toEqual(read);
  });

  it('a first range that does not start at page 0 gets one there (Table 159)', async () => {
    const doc = await PDFDocument.load(sheets('Plansatz', 3));
    writePageLabels(doc, [{ start: 1, prefix: 'Anlage ' , style: 'D' }]);
    expect(await readLabelsJs(await doc.save())).toEqual(['1', 'Anlage 1', 'Anlage 2']);
  });
});
