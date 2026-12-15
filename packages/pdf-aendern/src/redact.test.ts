import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRawStream, StandardFonts } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { writePagePlan } from './pages.js';
import { readBackWith, verifyRedacted } from './redact-check.js';
import { imageMatrix, redactionFacts, unreachableObjects, viewTransform, writeRedacted } from './redact.js';
import { byteForms, bytesHold, decodedStreams, jpegFixture, PRIVATE, privatePdf, readLabelsJs, readLinksJs, readOutlineJs, readPagesJs, withPdfJs } from './test-read.js';

/*
 * Schwärzen (PW12) in pdf-aendern: the new PDF whose redacted pages are pictures, read back by pdf.js (the reader the
 * tool shows with) and by the library, and the self-check that guards the download. The source is fictional and holds
 * redactable text in every place it can hide (`privatePdf`).
 */

const readBack = (bytes: Uint8Array) => withPdfJs(bytes, (doc) => readBackWith(doc as never));
const image = (page: number, upright = true) => ({ page, jpeg: jpegFixture(upright) });

/** Every text of page 1 and of the document level that must be gone after page 1 is redacted (the area's line and all it carries). */
const PAGE_ONE_PRIVATE = [PRIVATE.areaLine, PRIVATE.encoded, PRIVATE.note, PRIVATE.freeText, PRIVATE.richText, PRIVATE.fieldValue, PRIVATE.piece, PRIVATE.bead, PRIVATE.actualText, PRIVATE.alt, PRIVATE.script, PRIVATE.attachment, PRIVATE.layer];

/** The decoded content of every page, joined (to compare untouched pages). */
async function pageContents(bytes: Uint8Array): Promise<string[]> {
  const doc = await PDFDocument.load(bytes.slice());
  return doc.getPages().map((p) => {
    const c = doc.context.lookup(p.node.get(PDFName.of('Contents')));
    const list = c instanceof PDFArray ? c.asArray().map((x) => doc.context.lookup(x)) : [c];
    return list.map((s) => (s instanceof PDFRawStream ? new TextDecoder('latin1').decode(decodePDFRawStream(s).decode()) : '')).join('\n');
  });
}

/** Whether `text` stands anywhere in `bytes`: raw, or in a decoded stream, in any of the check's byte forms. */
async function anywhere(bytes: Uint8Array, text: string): Promise<boolean> {
  const hay = [bytes, ...(await decodedStreams(bytes))];
  return hay.some((h) => bytesHold(h, text) || byteForms(text).some((f) => new TextDecoder('latin1').decode(h).includes(new TextDecoder('latin1').decode(f))));
}

describe('the source built for these tests holds its text where it is meant to', () => {
  it('pdf.js reads every line, the encoded run too, and the annotations; the raw bytes show none of it', async () => {
    const src = await privatePdf();
    const pages = await readPagesJs(src);
    expect(pages[0]?.text).toContain(PRIVATE.areaLine);
    expect(pages[0]?.text).toContain(PRIVATE.encoded);
    expect(pages[1]?.text).toContain(PRIVATE.page2Line);
    const back = await readBack(src);
    expect(back.pages[0]?.annotations).toBeGreaterThanOrEqual(4);
    expect(back.outline).toEqual(['Grundriss EG', 'Unterlagen Mustermann', 'Ansicht']);
    expect(back.labels).toEqual(['A-101', 'Mustermann', 'A-301']);
    expect(back.info.join(' ')).toContain('Erika Mustermann');
    expect(back.xmp).toContain('Erika Mustermann');
    // the pages' content is compressed: its lines are not in the plain bytes, a decoder is needed to find them
    expect(bytesHold(src, PRIVATE.areaLine)).toBe(false);
    expect(bytesHold(src, PRIVATE.page2Line)).toBe(false);
    // the encoded run is not its letters even decoded: only a reader finds it
    expect((await decodedStreams(src)).some((d) => bytesHold(d, PRIVATE.encoded))).toBe(false);
  });

  it('redactionFacts names the outline, the labels, the information, the XMP and the document-level parts', async () => {
    const r = await redactionFacts(await privatePdf());
    if (!r.ok) throw new Error(r.reason);
    const f = r.facts;
    expect(f.outline.map((o) => [o.index, o.title, o.page])).toEqual([
      [0, 'Grundriss EG', 0],
      [1, 'Unterlagen Mustermann', 1],
      [2, 'Ansicht', 2],
    ]);
    expect(f.labels).toEqual(['A-101', 'Mustermann', 'A-301']);
    expect(f.info.find((e) => e.key === 'Author')?.value).toBe('Erika Mustermann');
    expect(f.xmp).toBe(true);
    expect(f.xmpText).toContain('Erika Mustermann');
    expect(f.pages[0]?.annotations).toBe(4);
    expect(f.pages[0]?.widgets).toBe(1);
    for (const part of ['AcroForm', 'StructTreeRoot', 'Metadata', 'OCProperties', 'Threads', 'EmbeddedFiles', 'JavaScript']) expect(f.documentParts, part).toContain(part);
  });
});

describe('viewTransform is pdf.js’s view, for every turn and a crop box away from the origin', () => {
  it('equals pdf.js’s viewport transform; the image matrix lays the picture over the whole box', async () => {
    const doc = await PDFDocument.create();
    for (const rotate of [0, 90, 180, 270]) {
      const p = doc.addPage([595.28, 841.89]);
      p.node.set(PDFName.of('CropBox'), doc.context.obj([20, 30, 440, 624]));
      p.node.set(PDFName.of('Rotate'), doc.context.obj(rotate));
    }
    const bytes = await doc.save();
    await withPdfJs(bytes, async (js) => {
      for (const [i, rotate] of ([0, 90, 180, 270] as const).entries()) {
        const vp = (await js.getPage(i + 1)).getViewport({ scale: 1 });
        const ours = viewTransform([20, 30, 440, 624], rotate);
        expect(ours.transform.map((x) => Math.round(x * 1000) / 1000), `${rotate}°`).toEqual(vp.transform.map((x: number) => Math.round(x * 1000) / 1000));
        expect([ours.width, ours.height]).toEqual([vp.width, vp.height]);
        // the unit square's corners land on the box's corners
        const [a, b, c, d, e, f] = imageMatrix([20, 30, 440, 624], rotate);
        const corners = [
          [0, 0],
          [1, 0],
          [0, 1],
          [1, 1],
        ].map(([s = 0, t = 0]) => `${Math.round(a * s + c * t + e)},${Math.round(b * s + d * t + f)}`);
        expect(new Set(corners)).toEqual(new Set(['20,30', '440,30', '20,624', '440,624']));
      }
    });
  });
});

describe('writeRedacted: page 1 by an area', () => {
  it('page 1 is a picture without text or annotations; pages 2 and 3 are as they were; the check finds nothing of page 1 anywhere', async () => {
    const src = await privatePdf();
    const before = src.slice();
    const r = await writeRedacted(src, { images: [image(1)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [PRIVATE.areaLine], withoutPlanForTestsOnly: true });
    if (!r.ok) throw new Error(r.reason);
    expect(src).toEqual(before);
    const pages = await readPagesJs(r.bytes);
    expect(pages.map((p) => p.text.trim() === '')).toEqual([true, false, false]);
    // the name stays where it was not marked
    expect(pages[1]?.text).toContain(PRIVATE.page2Line);
    const back = await readBack(r.bytes);
    expect(back.pages.map((p) => p.annotations)).toEqual([0, 0, 1]);
    expect(r.report).toMatchObject({ pages: 3, imagePages: [1], annotationsRemoved: 4, info: 'geleert', outline: { kept: 3, dropped: 0 } });
    expect(r.report.notCarried).toEqual(expect.arrayContaining(['AcroForm', 'StructTreeRoot', 'Metadata', 'OCProperties', 'Threads', 'EmbeddedFiles', 'JavaScript']));
    const v = await verifyRedacted(r.bytes, { pages: 3, redacted: [1], terms: [], areaTexts: PAGE_ONE_PRIVATE, infoCleared: true }, back);
    expect(v.findings).toEqual([]);
    expect(v.ok).toBe(true);
    // and by a search of its own, beside the check: none of page 1's texts, nor its thumbnail, in any byte
    for (const t of [...PAGE_ONE_PRIVATE, PRIVATE.thumb]) expect(await anywhere(r.bytes, t), t).toBe(false);
  });

  it('the old page’s objects are neither reachable nor lying unreferenced in the file; the untouched pages’ content is byte for byte the same', async () => {
    const src = await privatePdf();
    const r = await writeRedacted(src, { images: [image(1)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [PRIVATE.areaLine], withoutPlanForTestsOnly: true });
    if (!r.ok) throw new Error(r.reason);
    const out = await PDFDocument.load(r.bytes);
    expect(unreachableObjects(out)).toEqual([]);
    const pageObjects = out.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFDict && o.lookup(PDFName.of('Type')) === PDFName.of('Page'));
    expect(pageObjects).toHaveLength(3);
    // page 1 now: one image, drawn once; no font, no annotation, no thumbnail, no page piece
    const p1 = out.getPage(0).node;
    for (const k of ['Annots', 'Thumb', 'PieceInfo', 'B', 'StructParents', 'Metadata']) expect(p1.has(PDFName.of(k)), k).toBe(false);
    const xo = p1.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
    expect(xo?.keys()).toHaveLength(1);
    expect(p1.Resources()?.has(PDFName.of('Font'))).toBe(false);
    const [oldContents, newContents] = [await pageContents(src), await pageContents(r.bytes)];
    expect(newContents[0]).toMatch(/^q\s+[-\d.\s]+cm\s+\/Bild\S*\s+Do\s+Q\s*$/);
    // no stream of the file is page 1's old content
    expect((await decodedStreams(r.bytes)).map((d) => new TextDecoder('latin1').decode(d))).not.toContain(oldContents[0]);
    expect(newContents.slice(1)).toEqual(oldContents.slice(1));
  });

  it('a link to the redacted page stays a plain jump to its picture; the outline and the labels stay', async () => {
    const r = await writeRedacted(await privatePdf(), { images: [image(1)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [PRIVATE.areaLine], withoutPlanForTestsOnly: true });
    if (!r.ok) throw new Error(r.reason);
    expect((await readLinksJs(r.bytes)).map((l) => l.map((x) => x.page))).toEqual([[], [], [1]]);
    expect((await readOutlineJs(r.bytes)).map((o) => [o.title, o.page])).toEqual([
      ['Grundriss EG', 1],
      ['Unterlagen Mustermann', 2],
      ['Ansicht', 3],
    ]);
    expect(await readLabelsJs(r.bytes)).toEqual(['A-101', 'Mustermann', 'A-301']);
    expect(r.report.links).toEqual({ kept: 1, notFollowed: 0 });
  });

  it('kept, the document information carries its eight standard entries and nothing of the library; the XMP never comes along', async () => {
    const r = await writeRedacted(await privatePdf(), { images: [image(1)], dropOutline: [], dropLabels: [], clearInfo: false, terms: [PRIVATE.areaLine], withoutPlanForTestsOnly: true });
    if (!r.ok) throw new Error(r.reason);
    expect(r.report.info).toBe('uebernommen');
    const out = await PDFDocument.load(r.bytes, { updateMetadata: false });
    expect(out.getTitle()).toBe('Wohnhaus Mustermann (erfunden)');
    expect(out.getProducer()).toBe('Testwerkzeug 1.0');
    expect(out.catalog.has(PDFName.of('Metadata'))).toBe(false);
    expect(await anywhere(r.bytes, 'pdf-lib')).toBe(false);
  });

  it('cleared, there is no document information at all, and the library wrote no Producer of its own', async () => {
    const r = await writeRedacted(await privatePdf(), { images: [image(1)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [PRIVATE.areaLine], withoutPlanForTestsOnly: true });
    if (!r.ok) throw new Error(r.reason);
    const out = await PDFDocument.load(r.bytes, { updateMetadata: false });
    expect(out.context.trailerInfo.Info).toBeUndefined();
    for (const t of ['Producer', 'Creator', 'CreationDate', 'ModDate', 'pdf-lib', 'Testwerkzeug']) expect(await anywhere(r.bytes, t), t).toBe(false);
  });
});

describe('writeRedacted: every hit of a search term, on every page', () => {
  const write = async (over: Partial<Parameters<typeof writeRedacted>[1]> = {}) =>
    writeRedacted(await privatePdf(), { images: [image(1), image(2)], dropOutline: [1], dropLabels: [1], clearInfo: true, terms: [PRIVATE.term], withoutPlanForTestsOnly: true, ...over });

  it('pages 1 and 2 are pictures; the term is in no byte of the file, raw or decompressed, in no encoding; the self-check agrees', async () => {
    const r = await write();
    if (!r.ok) throw new Error(r.reason);
    const back = await readBack(r.bytes);
    expect(back.pages.map((p) => p.text.trim() === '')).toEqual([true, true, false]);
    expect(back.outline).toEqual(['Grundriss EG', 'Ansicht']);
    expect(back.labels).toEqual(['A-101', '2', 'A-301']);
    // the acceptance: not in the raw bytes, not in any stream after decompressing, as UTF-8, UTF-16 or Latin-1
    expect(await anywhere(r.bytes, PRIVATE.term)).toBe(false);
    expect(await anywhere(r.bytes, PRIVATE.term.toUpperCase())).toBe(false);
    const v = await verifyRedacted(r.bytes, { pages: 3, redacted: [1, 2], terms: [PRIVATE.term], areaTexts: [], infoCleared: true }, back);
    expect(v).toMatchObject({ ok: true, findings: [], searched: 1, tooShort: 0 });
  });

  it('refuses to keep a bookmark, a page label or the document information that holds the term', async () => {
    const outline = await write({ dropOutline: [] });
    expect(outline).toEqual({ ok: false, reason: 'Das Lesezeichen „Unterlagen Mustermann“ enthält „Mustermann“ und ist nicht zum Entfernen gewählt.' });
    const label = await write({ dropLabels: [] });
    expect(label).toEqual({ ok: false, reason: 'Der Seitenname der Seite 2 enthält „Mustermann“ und ist nicht zum Entfernen gewählt.' });
    const info = await write({ clearInfo: false });
    expect(info.ok).toBe(false);
    if (!info.ok) expect(info.reason).toMatch(/^Die Dokumentinformationen \(\w+\) enthalten „Mustermann“\. Bitte „Dokumentinformationen leeren“ wählen\.$/);
  });
});

describe('the self-check refuses what is not redacted', () => {
  it('an unredacted copy of the source: text and annotations on page 1, the term everywhere, in decompressed streams too', async () => {
    const src = await privatePdf();
    const copy = await writePagePlan([{ id: 'a', name: 'Quelle.pdf', bytes: src }], [1, 2, 3].map((page) => ({ doc: 'a', page, turn: 0 })));
    if (!copy.ok) throw new Error(copy.reason);
    const back = await readBack(copy.bytes);
    const v = await verifyRedacted(copy.bytes, { pages: 3, redacted: [1, 2], terms: [PRIVATE.term], areaTexts: [PRIVATE.areaLine], infoCleared: true }, back);
    expect(v.ok).toBe(false);
    expect(v.findings).toEqual(
      expect.arrayContaining([
        'Auf der geschwärzten Seite 1 steht noch Text.',
        'Die geschwärzte Seite 1 hat noch 4 Anmerkungen.',
        '„Mustermann“ steht noch im Text der Seite 2.',
        '„Mustermann“ steht noch im Lesezeichen „Unterlagen Mustermann“.',
        '„Mustermann“ steht noch im Seitennamen der Seite 2.',
        'Die geschwärzte Seite 1 hat noch Schriften.',
      ]),
    );
    // the content of page 2, read as tokens through its font, draws it
    expect(v.findings.some((f) => /^„Mustermann“ steht im gezeichneten Inhalt \(Objekt \d+\) der neuen PDF\.$/.test(f))).toBe(true);
    // the note's words, in its dictionary
    expect(v.findings.some((f) => /^„Mustermann“ steht als Text in Objekt \d+ der neuen PDF\.$/.test(f))).toBe(true);
  });

  it('a term hidden in a compressed stream that nothing refers to: only decompressing finds it, and the check does', async () => {
    const r = await writeRedacted(await privatePdf(), { images: [image(1), image(2)], dropOutline: [1], dropLabels: [1], clearInfo: true, terms: [PRIVATE.term], withoutPlanForTestsOnly: true });
    if (!r.ok) throw new Error(r.reason);
    // a deliberately bad output: the clean file with one compressed stream more, holding the term
    const bad = await PDFDocument.load(r.bytes, { updateMetadata: false });
    bad.context.register(bad.context.flateStream(`BT /F1 12 Tf (Bauherr Erika ${PRIVATE.term}) Tj ET`));
    const badBytes = await bad.save({ useObjectStreams: false });
    expect(byteForms(PRIVATE.term).some((f) => bytesHold(badBytes, new TextDecoder('latin1').decode(f)))).toBe(false);
    const v = await verifyRedacted(badBytes, { pages: 3, redacted: [1, 2], terms: [PRIVATE.term], areaTexts: [], infoCleared: true }, await readBack(badBytes));
    expect(v.ok).toBe(false);
    expect(v.findings.some((f) => /^„Mustermann“ steht in einem entpackten Datenstrom \(Objekt \d+\) der neuen PDF\.$/.test(f))).toBe(true);
    expect(v.findings.some((f) => /auf das nichts verweist/.test(f))).toBe(true);
  });

  it('a term in a hex string of the dictionaries, and in a name (a key or a value, as a part of it) — not inside a part of a name', async () => {
    const r = await writeRedacted(await privatePdf(), { images: [image(1), image(2)], dropOutline: [1], dropLabels: [1], clearInfo: true, terms: [PRIVATE.term], withoutPlanForTestsOnly: true });
    if (!r.ok) throw new Error(r.reason);
    const doc = await PDFDocument.load(r.bytes, { updateMetadata: false });
    doc.catalog.set(PDFName.of('LVSNotiz'), PDFHexString.fromText(`Notiz ${PRIVATE.term}`));
    const withString = await doc.save({ useObjectStreams: false });
    const v = await verifyRedacted(withString, { pages: 3, redacted: [1, 2], terms: [PRIVATE.term], areaTexts: [], infoCleared: true }, await readBack(withString));
    expect(v.findings.some((f) => /^„Mustermann“ steht als Text in Objekt \d+ der neuen PDF\.$/.test(f))).toBe(true);
    // a name is searched too, by its parts (`/MustermannSchluessel` holds „Mustermann“; first version: not counted)
    const named = await PDFDocument.load(r.bytes, { updateMetadata: false });
    named.catalog.set(PDFName.of(`${PRIVATE.term}Schluessel`), PDFName.of('ja'));
    const namedBytes = await named.save({ useObjectStreams: false });
    const w = await verifyRedacted(namedBytes, { pages: 3, redacted: [1, 2], terms: [PRIVATE.term], areaTexts: [], infoCleared: true }, await readBack(namedBytes));
    expect(w.findings.some((f) => /^„Mustermann“ steht als Name in Objekt \d+ der neuen PDF\.$/.test(f))).toBe(true);
    // but a part of a name's part is the PDF's vocabulary („Ann“ in „Annots“): not a finding
    const x = await verifyRedacted(r.bytes, { pages: 3, redacted: [1, 2], terms: ['Ann', 'Pat'], areaTexts: [], infoCleared: true }, await readBack(r.bytes));
    expect(x.findings).toEqual([]);
  });

  it('a short text of an area is looked for on the redacted pages only, and counted; numbers are looked for everywhere', async () => {
    const r = await writeRedacted(await privatePdf(), { images: [image(1)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [], withoutPlanForTestsOnly: true });
    if (!r.ok) throw new Error(r.reason);
    const v = await verifyRedacted(r.bytes, { pages: 3, redacted: [1], terms: [], areaTexts: ['EG', '0.21', 'Raum 0.21 Flur'], infoCleared: true }, await readBack(r.bytes));
    expect(v).toMatchObject({ ok: true, searched: 1, tooShort: 2 });
    // „Schnitt“ stands on page 2, not redacted: as a text of an area it is a finding (first version: only on redacted pages when short, never in content)
    const w = await verifyRedacted(r.bytes, { pages: 3, redacted: [1], terms: [], areaTexts: ['Schnitt A-A'], infoCleared: true }, await readBack(r.bytes));
    expect(w.findings).toContain('„Schnitt A-A“ steht noch im Text der Seite 2.');
    // unless the planner chose to keep it there
    const k = await verifyRedacted(r.bytes, { pages: 3, redacted: [1], terms: [], areaTexts: ['Schnitt A-A'], infoCleared: true, kept: [{ text: 'Schnitt A-A', page: 2 }] }, await readBack(r.bytes));
    expect(k.findings).toEqual([]);
  });
});

/** Two pages sharing one resource dictionary: a form only page 1 draws (with a secret line) and a title block both draw. */
async function sharedResourcesPdf(openAction = false): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const c = doc.context;
  const font = await doc.embedFont(StandardFonts.Helvetica);
  // a form XObject (Table 95) drawing one line of text in Helvetica
  const form = (line: string) => c.register(c.flateStream(`BT /F1 12 Tf 10 10 Td (${line}) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 400, 40], Resources: { Font: { F1: font.ref } } }));
  const secret = form('Geheimformular Musterhaus');
  const block = form('Plankopf Werkplan');
  const resources = c.register(c.obj({ XObject: { Fa: secret, Fb: block } }));
  const p1 = doc.addPage([595.28, 841.89]);
  const p2 = doc.addPage([595.28, 841.89]);
  p1.node.set(PDFName.of('Resources'), resources);
  p2.node.set(PDFName.of('Resources'), resources);
  p1.node.set(PDFName.of('Contents'), c.register(c.flateStream('q 1 0 0 1 50 700 cm /Fa Do Q q 1 0 0 1 50 50 cm /Fb Do Q')));
  p2.node.set(PDFName.of('Contents'), c.register(c.flateStream('q 1 0 0 1 50 50 cm /Fb Do Q')));
  if (openAction) p2.node.set(PDFName.of('AA'), c.obj({ O: { S: 'GoTo', D: [p1.ref, 'Fit'] } }));
  return doc.save();
}

describe('nothing of a redacted page comes along with an untouched one', () => {
  it('a resource dictionary shared with the redacted page: page 2 keeps only what it draws, the secret form stays behind', async () => {
    const src = await sharedResourcesPdf();
    expect((await readPagesJs(src))[0]?.text).toContain('Geheimformular');
    const r = await writeRedacted(src, { images: [image(1)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [], withoutPlanForTestsOnly: true });
    if (!r.ok) throw new Error(r.reason);
    expect(r.report.prunedResources).toBe(1);
    expect(await anywhere(r.bytes, 'Geheimformular')).toBe(false);
    expect((await readPagesJs(r.bytes))[1]?.text).toContain('Plankopf Werkplan');
    const v = await verifyRedacted(r.bytes, { pages: 2, redacted: [1], terms: [], areaTexts: ['Geheimformular Musterhaus'], infoCleared: true }, await readBack(r.bytes));
    expect(v.findings).toEqual([]);
  });

  it('an untouched page’s own actions go (first version: refused); an annotation of it that names the redacted page would drag it along: refused, nothing written', async () => {
    const withAction = await writeRedacted(await sharedResourcesPdf(true), { images: [image(1)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [], withoutPlanForTestsOnly: true });
    if (!withAction.ok) throw new Error(withAction.reason);
    expect(withAction.report.untouchedRemoved.actions).toBe(1);
    const doc = await PDFDocument.load(await sharedResourcesPdf());
    doc.getPage(1).node.addAnnot(doc.context.register(doc.context.obj({ Type: 'Annot', Subtype: 'Square', Rect: [10, 10, 20, 20], LVSZiel: doc.getPage(0).ref })));
    const r = await writeRedacted(await doc.save(), { images: [image(1)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [], withoutPlanForTestsOnly: true });
    expect(r).toEqual({ ok: false, reason: 'Seite 2 verweist auf eine andere Seite der PDF (über eine Anmerkung, eine Aktion oder ein Lesezeichen). So lässt sich nicht sicher schwärzen; es wurde nichts geschrieben.' });
  });
});

describe('writeRedacted: the page keeps its size, turn and crop box as pdf.js shows them', () => {
  it('a page turned by 90° with a crop box away from the origin: the picture page has the same view', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p = doc.addPage([595.28, 841.89]);
    p.drawText('Lageplan (erfunden)', { x: 60, y: 400, size: 14, font });
    p.node.set(PDFName.of('CropBox'), doc.context.obj([20, 30, 440, 624]));
    p.node.set(PDFName.of('Rotate'), doc.context.obj(90));
    const src = await doc.save();
    // turned, the page lies: the lying picture fits, the upright one does not
    const wrong = await writeRedacted(src, { images: [image(1, true)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [], withoutPlanForTestsOnly: true });
    expect(wrong.ok).toBe(false);
    if (!wrong.ok) expect(wrong.reason).toBe('Das Bild der Seite 1 passt nicht zur Seite (70 × 99 Bildpunkte für 594 × 420 pt).');
    const r = await writeRedacted(src, { images: [image(1, false)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [], withoutPlanForTestsOnly: true });
    if (!r.ok) throw new Error(r.reason);
    const views = async (bytes: Uint8Array) => withPdfJs(bytes, async (js) => (await js.getPage(1)).getViewport({ scale: 1 }));
    const [a, b] = [await views(src), await views(r.bytes)];
    expect([b.width, b.height, b.rotation]).toEqual([a.width, a.height, a.rotation]);
    expect(b.transform).toEqual(a.transform);
    expect((await readPagesJs(r.bytes))[0]?.text.trim()).toBe('');
  });
});

describe('writeRedacted refuses, in words', () => {
  it('an encrypted source, a page that is not there, a picture that is no JPEG, no page at all', async () => {
    const doc = await PDFDocument.load(await privatePdf());
    doc.encrypt({ userPassword: 'nutzer', ownerPassword: 'eigner' });
    const locked = await doc.save();
    const r = await writeRedacted(locked, { images: [image(1)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [], withoutPlanForTestsOnly: true });
    expect(r).toEqual({ ok: false, reason: 'Die PDF ist verschlüsselt; aus ihr schreibt das Werkzeug keine geschwärzte Fassung. Bitte zuerst eine unverschlüsselte Fassung öffnen.' });
    expect(await redactionFacts(locked)).toEqual({ ok: false, reason: 'Die PDF ist verschlüsselt; aus ihr schreibt das Werkzeug keine geschwärzte Fassung. Bitte zuerst eine unverschlüsselte Fassung öffnen.' });
    const src = await privatePdf();
    expect(await writeRedacted(src, { images: [image(7)], dropOutline: [], dropLabels: [], clearInfo: true, terms: [], withoutPlanForTestsOnly: true })).toEqual({ ok: false, reason: 'Seite 7 gibt es in dieser PDF nicht.' });
    expect(await writeRedacted(src, { images: [{ page: 1, jpeg: new TextEncoder().encode('kein Bild') }], dropOutline: [], dropLabels: [], clearInfo: true, terms: [], withoutPlanForTestsOnly: true })).toEqual({ ok: false, reason: 'Das Bild der Seite 1 ist kein JPEG.' });
    expect(await writeRedacted(src, { images: [], dropOutline: [], dropLabels: [], clearInfo: true, terms: [], withoutPlanForTestsOnly: true })).toEqual({ ok: false, reason: 'Es ist keine Seite zum Schwärzen vorgemerkt.' });
  });
});
