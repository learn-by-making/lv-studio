import { PDFArray, PDFDict, PDFDocument, PDFName, type PDFRef } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { type PlannedPage, unprovenPages } from './cover.js';
import { hiddenTextCopy, markedTextCopy, PROOF_HIDE_TAG, PROOF_TAG } from './proof-copy.js';
import { writeRedacted } from './redact.js';
import { jpegFixture, withPdfJs } from './test-read.js';

/* The copies of the pixel proof (Schwärzen, third review), and the writer's demand for the proof. Fictional names only. */

const N = (s: string) => PDFName.of(s);
const SECRET = 'Mustermann';

interface Src {
  doc: PDFDocument;
  c: PDFDocument['context'];
  helv: PDFRef;
  page: ReturnType<PDFDocument['addPage']>;
}

async function source(): Promise<Src> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const helv = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  return { doc, c, helv, page: doc.addPage([595.28, 841.89]) };
}

function content(s: Src, ops: string, res: Record<string, unknown> = {}): void {
  s.page.node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv }, ...res }));
  s.page.node.set(N('Contents'), s.c.register(s.c.flateStream(ops)));
}

const save = (s: Src) => s.doc.save({ useObjectStreams: false });

interface Item {
  str?: string;
  transform?: number[];
  type?: string;
  tag?: string;
  id?: string;
}

/** pdf.js's text content of page 1, with marked content. */
const textOf = (bytes: Uint8Array): Promise<Item[]> => withPdfJs(bytes, async (d) => (await (await d.getPage(1)).getTextContent({ includeMarkedContent: true })).items as Item[]);

/** Each text item's string with the index of the copy's marked section it stands in (tag `LVSop<page>`). */
function numbered(items: Item[], page = 1): [string, number | null][] {
  const open: (number | null)[] = [];
  const out: [string, number | null][] = [];
  for (const it of items) {
    if (it.type === 'beginMarkedContentProps' || it.type === 'beginMarkedContent') open.push(it.tag === `${PROOF_TAG}${page}` ? Number(/_mc(\d+)$/.exec(it.id ?? '')?.[1]) : null);
    else if (it.type === 'endMarkedContent') open.pop();
    else if (typeof it.str === 'string' && it.str.trim() !== '') out.push([it.str.trim(), [...open].reverse().find((x) => x !== null) ?? null]);
  }
  return out;
}

describe('the marked copy: every text operator numbered, in a fixed order', () => {
  it('the page’s operators in order, then a form drawn twice (one number, both drawings); pdf.js reads the numbers back', async () => {
    const s = await source();
    const form = s.c.register(s.c.flateStream(`BT /F1 9 Tf 0 0 Td (Kundin ${SECRET}) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 20], Resources: { Font: { F1: s.helv } } }));
    content(s, `BT /F1 12 Tf 60 700 Td (Bauherr) Tj ( Erika) Tj [(Muster) -20 (mann)] TJ ET q 1 0 0 1 60 500 cm /Fm Do Q q 1 0 0 1 300 400 cm /Fm Do Q`, { XObject: { Fm: form } });
    const src = await save(s);
    const marked = await markedTextCopy(src, [1]);
    if (!marked.ok) throw new Error(marked.reason);
    expect(marked.ops).toBe(4);
    expect(numbered(await textOf(marked.bytes))).toEqual([
      ['Bauherr', 0],
      ['Erika', 1],
      [SECRET, 2],
      [`Kundin ${SECRET}`, 3],
      [`Kundin ${SECRET}`, 3],
    ]);
  });

  it('a content stream that cannot be decoded keeps its bytes: its text has no number', async () => {
    const s = await source();
    s.page.node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv } }));
    s.page.node.set(N('Contents'), s.c.register(s.c.stream(`BT /F1 12 Tf 60 700 Td (${SECRET}) Tj ET`, { Filter: 'JBIG2Decode' })));
    const marked = await markedTextCopy(await save(s), [1]);
    expect(marked.ok && marked.ops).toBe(0);
    // what pdf.js must see on the page cannot be said: the proof of the page is refused
    expect(marked.ok && marked.pages).toEqual([{ page: 1, ops: 0, sections: null, reach: [], unpainted: [] }]);
    const hidden = await hiddenTextCopy(await save(s), [1], [{ page: 1, index: 0 }]);
    expect(hidden.ok && hidden.unwrapped).toEqual([{ page: 1, index: 0 }]);
  });

  it('per page (fourth review, N): an operator’s pair does not depend on the other pages named; a form shared by two pages keeps the pair of the first, and counts on both', async () => {
    const doc = await PDFDocument.create({ updateMetadata: false });
    const c = doc.context;
    const helv = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
    const form = c.register(c.flateStream('BT /F1 9 Tf 0 0 Td (Plankopf) Tj ET', { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 20], Resources: { Font: { F1: helv } } }));
    const texts = ['BT /F1 12 Tf 60 700 Td (Blatt eins) Tj (Zeile) Tj ET', `BT /F1 12 Tf 60 700 Td (${SECRET}) Tj ET BT /F1 12 Tf 60 300 Td (Anlage) Tj ET q /Fm Do Q q 1 0 0 1 0 50 cm /Fm Do Q`, `q /Fm Do Q BT /F1 12 Tf 60 700 Td (Drei) Tj ET`];
    for (const t of texts) {
      const p = doc.addPage([595.28, 841.89]);
      p.node.set(N('Resources'), c.obj({ Font: { F1: helv }, XObject: { Fm: form } }));
      p.node.set(N('Contents'), c.register(c.flateStream(t)));
    }
    const src = await doc.save({ useObjectStreams: false });
    const all = await markedTextCopy(src, [1, 2, 3]);
    const two = await markedTextCopy(src, [2, 3]);
    if (!all.ok || !two.ok) throw new Error('no copy');
    // page 2 numbers from 0 whether or not page 1 is named
    for (const m of [all, two]) {
      const text = await withPdfJs(m.bytes, async (d) => (await (await d.getPage(2)).getTextContent({ includeMarkedContent: true })).items as Item[]);
      expect(numbered(text, 2)).toEqual([
        [SECRET, 0],
        ['Anlage', 1],
        ['Plankopf', 2],
        ['Plankopf', 2],
      ]);
      expect(m.pages.find((p) => p.page === 2)).toMatchObject({ ops: 3, sections: 4, reach: ['2:0', '2:1', '2:2'] });
      // page 3 draws the form first reached from page 2: its pair is page 2's, counted on page 3
      expect(m.pages.find((p) => p.page === 3)).toMatchObject({ ops: 1, sections: 2, reach: ['3:0', '2:2'] });
    }
    // the hidden copy names the same operator by the same pair, whatever pages it is made for
    const hidden = await hiddenTextCopy(src, [2, 3], [{ page: 2, index: 0 }]);
    if (!hidden.ok) throw new Error(hidden.reason);
    expect(hidden.unwrapped).toEqual([]);
    expect(hidden.ops).toBe(1);
    // a pair no page named draws: not wrapped, said
    const stray = await hiddenTextCopy(src, [2, 3], [{ page: 1, index: 0 }, { page: 2, index: 9 }]);
    expect(stray.ok && stray.unwrapped).toEqual([{ page: 1, index: 0 }, { page: 2, index: 9 }]);
  });

  it('an operator that paints nothing as its stream says: rendering mode 3 or 7, font size 0 (a form starts unknown)', async () => {
    const s = await source();
    const form = s.c.register(s.c.flateStream(`BT /F1 9 Tf 0 0 Td (Form) Tj 3 Tr (Unsichtbar) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 20], Resources: { Font: { F1: s.helv } } }));
    content(s, `BT /F1 12 Tf 60 700 Td (A) Tj 3 Tr (B) Tj q 0 Tr (C) Tj Q (D) Tj 7 Tr (E) Tj 0 Tr /F1 0 Tf (F) Tj ET q 1 0 0 1 60 500 cm /Fm Do Q`, { XObject: { Fm: form } });
    const m = await markedTextCopy(await save(s), [1]);
    if (!m.ok) throw new Error(m.reason);
    expect(m.pages[0]?.unpainted.sort()).toEqual(['1:1', '1:3', '1:4', '1:5', '1:7']);
  });
});

describe('inline images: what pdf.js reads against the walk (fourth review)', () => {
  /** pdf.js's count of the copy's sections on page 1, and the items without one. */
  async function seen(bytes: Uint8Array): Promise<{ sections: number; unmarked: string[] }> {
    const items = await textOf(bytes);
    const open: boolean[] = [];
    const unmarked: string[] = [];
    let sections = 0;
    for (const it of items) {
      if (it.type === 'beginMarkedContentProps' || it.type === 'beginMarkedContent') {
        const ours = it.tag === `${PROOF_TAG}1`;
        if (ours) sections += 1;
        open.push(ours);
      } else if (it.type === 'endMarkedContent') open.pop();
      else if (typeof it.str === 'string' && it.str.trim() !== '' && !open.includes(true)) unmarked.push(it.str.trim());
    }
    return { sections, unmarked };
  }
  const enc = new TextEncoder();
  // [name, content, the walk reads as pdf.js reads]
  const cases: [string, Uint8Array, boolean][] = [
    // the reviewer's trigger (N): pdf.js ends the data at `<01>EI`; the dictionary's length (1 byte) says the same now
    ['<01>EI: data of one byte, EI right after it', new Uint8Array([...enc.encode('BT /F1 12 Tf 60 760 Td (Blatt) Tj ET\nBI /W 1 /H 1 /BPC 8 /CS /G ID '), 0x01, ...enc.encode(`EI\nBT /F1 12 Tf 60 700 Td (${SECRET}) Tj ET\n% EI\n`)]), true],
    // `xEI ` in filtered data followed by bytes pdf.js takes for data (not ASCII): pdf.js reads on to the next EI, the
    // walk ends at the first one and takes the bytes after it for operators — the counts differ, the proof is refused
    ['xEI followed by binary bytes in filtered data', new Uint8Array([...enc.encode('BT /F1 12 Tf 60 760 Td (Blatt) Tj ET\nBI /W 4 /H 1 /BPC 8 /CS /G /F /Fl ID xEI '), 0x80, 0x81, ...enc.encode(` BT /F1 12 Tf 60 650 Td (Fake) Tj ET EI\nBT /F1 12 Tf 60 700 Td (${SECRET}) Tj ET\n`)]), false],
    // `xEI ` inside ASCIIHex data: its end marker `>` ends it, for pdf.js and the walk
    ['xEI inside ASCIIHex data', enc.encode(`BT /F1 12 Tf 60 760 Td (Blatt) Tj ET\nBI /W 4 /H 1 /BPC 8 /CS /G /F /AHx ID xEI BT /F1 12 Tf 60 700 Td (${SECRET}) Tj ET 41424344> EI\nBT /F1 12 Tf 60 600 Td (Ende) Tj ET\n`), true],
    ['EI at the very end of the stream (the data itself is „EI“)', new Uint8Array([...enc.encode('BT /F1 12 Tf 60 760 Td (Blatt) Tj ET\nBI /W 2 /H 1 /BPC 8 /CS /G ID '), 0x45, 0x49, ...enc.encode(' EI')]), true],
  ];
  for (const [name, bytes, agrees] of cases) {
    it(`${name}: ${agrees ? 'the walk’s count of sections and pdf.js’s agree, every text marked' : 'the counts differ — the view refuses the proof of the page (`abschnitte`)'}`, async () => {
      const s = await source();
      s.page.node.set(N('Resources'), s.c.obj({ Font: { F1: s.helv } }));
      s.page.node.set(N('Contents'), s.c.register(s.c.stream(bytes)));
      const m = await markedTextCopy(await save(s), [1]);
      if (!m.ok) throw new Error(m.reason);
      const r = await seen(m.bytes);
      expect(r.sections === m.pages[0]?.sections && r.unmarked.length === 0).toBe(agrees);
    });
  }
});

describe('the hidden copy: the operators named are not drawn, and nothing else moves', () => {
  it('a run in the middle of a line hidden: every run keeps its place (the text position still advances), the group is off', async () => {
    const s = await source();
    content(s, `BT /F1 12 Tf 60 700 Td (Bauherr ) Tj (${SECRET}) Tj ( Musterstadt) Tj 0 -14 Td [(Zeile) -300 (zwei)] TJ ET`);
    const src = await save(s);
    const hidden = await hiddenTextCopy(src, [1], [{ page: 1, index: 1 }]);
    if (!hidden.ok) throw new Error(hidden.reason);
    expect(hidden.unwrapped).toEqual([]);
    // against the marked copy (marked content draws nothing and moves nothing; pdf.js splits its runs at each section, as in the hidden copy)
    const marked = await markedTextCopy(src, [1]);
    if (!marked.ok) throw new Error(marked.reason);
    const place = (items: Item[]) => items.filter((i) => typeof i.str === 'string' && i.str.trim() !== '').map((i) => [i.str?.trim(), ...(i.transform ?? []).map((x) => Math.round(x * 100) / 100)]);
    const after = place(await textOf(hidden.bytes));
    expect(after).toEqual(place(await textOf(marked.bytes)));
    // the run after the hidden one starts where the hidden one ends (no gap, no jump back)
    expect(after.map((a) => a[0])).toEqual(['Bauherr', SECRET, 'Musterstadt', 'Zeile zwei']);
    expect((after[2]?.[5] as number) > (after[1]?.[5] as number) + 50).toBe(true);
    // pdf.js's configuration has the group off; the operator stands in an `OC` section
    await withPdfJs(hidden.bytes, async (d) => {
      const config = (await d.getOptionalContentConfig()) as unknown as { getGroup(id: string): { visible: boolean } | null };
      expect(config.getGroup(hidden.group as string)?.visible).toBe(false);
      const ops = await (await d.getPage(1)).getOperatorList();
      const oc = [...ops.fnArray].findIndex((f, i) => f === 70 && (ops.argsArray[i] as unknown[])[0] === 'OC');
      expect(oc).toBeGreaterThan(-1);
      // pdf.js reads exactly the operator named as hidden (inside the tool's hiding, `LVShide`)
      const text = (await (await d.getPage(1)).getTextContent({ includeMarkedContent: true })).items as Item[];
      const tags = text.filter((i) => i.type === 'beginMarkedContent' || i.type === 'beginMarkedContentProps').map((i) => i.tag);
      expect(tags).toEqual([`${PROOF_TAG}1`, PROOF_HIDE_TAG, 'OC', `${PROOF_TAG}1`, `${PROOF_TAG}1`, `${PROOF_TAG}1`]);
    });
  });

  it('a PDF with layers of its own: the group joins them and is off; theirs stay as they were', async () => {
    const s = await source();
    const layer = s.c.register(s.c.obj({ Type: 'OCG', Name: 'Möblierung' }));
    s.doc.catalog.set(N('OCProperties'), s.c.obj({ OCGs: [layer], D: { ON: [layer] } }));
    content(s, `BT /F1 12 Tf 60 700 Td (${SECRET}) Tj ET`);
    const hidden = await hiddenTextCopy(await save(s), [1], [{ page: 1, index: 0 }]);
    if (!hidden.ok) throw new Error(hidden.reason);
    const doc = await PDFDocument.load(hidden.bytes);
    const props = doc.catalog.lookup(N('OCProperties'), PDFDict);
    expect(props.lookup(N('OCGs'), PDFArray).size()).toBe(2);
    expect(props.lookup(N('D'), PDFDict).lookup(N('OFF'), PDFArray).size()).toBe(1);
    expect(props.lookup(N('D'), PDFDict).lookup(N('ON'), PDFArray).size()).toBe(1);
  });

  it('a page without resources of its own gets them; a form that inherits its page’s resources draws with the group too', async () => {
    const s = await source();
    const form = s.c.register(s.c.flateStream(`BT /F1 9 Tf 0 0 Td (${SECRET}) Tj ET`, { Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 200, 20] }));
    content(s, `q 1 0 0 1 60 500 cm /Fm Do Q`, { XObject: { Fm: form } });
    const hidden = await hiddenTextCopy(await save(s), [1], [{ page: 1, index: 0 }]);
    if (!hidden.ok) throw new Error(hidden.reason);
    await withPdfJs(hidden.bytes, async (d) => {
      const ops = await (await d.getPage(1)).getOperatorList();
      const oc = [...ops.fnArray].findIndex((f, i) => f === 70 && (ops.argsArray[i] as unknown[])[0] === 'OC');
      // the group resolved (not `null`: a name pdf.js could not find)
      expect((ops.argsArray[oc] as unknown[])[1]).not.toBeNull();
    });
  });
});

describe('the writer demands the pixel proof', () => {
  const page = (over: Partial<PlannedPage>): PlannedPage => ({ page: 1, whole: false, bars: [{ x0: 50, y0: 690, x1: 200, y1: 720 }], hits: [{ text: SECRET, how: 'text', place: { x0: 60, y0: 696, x1: 160, y1: 712 } }], own: [], looked: false, ...over });

  it('a picture page with a text hit needs it; a page blackened whole, one with no text hit, or her own areas she looked at do not', () => {
    expect(unprovenPages([page({})])).toEqual([1]);
    expect(unprovenPages([page({ pixelProof: false })])).toEqual([1]);
    expect(unprovenPages([page({ pixelProof: true })])).toEqual([]);
    expect(unprovenPages([page({ whole: true })])).toEqual([]);
    expect(unprovenPages([page({ hits: [] })])).toEqual([]);
    expect(unprovenPages([page({ looked: true })])).toEqual([1]);
    expect(unprovenPages([page({ looked: true, own: [{ x0: 0, y0: 0, x1: 10, y1: 10 }] })])).toEqual([]);
  });

  it('a plan without it is refused, nothing written; with it the page is written', async () => {
    const s = await source();
    content(s, `BT /F1 12 Tf 60 700 Td (${SECRET}) Tj ET`);
    const src = await save(s);
    const input = { images: [{ page: 1, jpeg: jpegFixture(true) }], dropOutline: [], dropLabels: [], clearInfo: true, terms: [SECRET] };
    const without = await writeRedacted(src, { ...input, plan: [page({})] });
    expect(without.ok).toBe(false);
    if (!without.ok) expect(without.reason).toBe('Für Seite 1 ist nicht nachgewiesen, dass jeder Bildpunkt des gefundenen Textes unter einem Balken liegt. So wird nicht geschrieben; es wurde nichts geschrieben.');
    expect((await writeRedacted(src, { ...input, plan: [page({ pixelProof: true })] })).ok).toBe(true);
  });

  it('a call without a plan writes no picture page (fourth review); only the tests’ own entry does', async () => {
    const s = await source();
    content(s, `BT /F1 12 Tf 60 700 Td (${SECRET}) Tj ET`);
    const src = await save(s);
    const input = { images: [{ page: 1, jpeg: jpegFixture(true) }], dropOutline: [], dropLabels: [], clearInfo: true, terms: [SECRET] };
    expect(await writeRedacted(src, input)).toEqual({ ok: false, reason: 'Ohne den Plan der geschwärzten Seiten (mit dem Nachweis in Bildpunkten) wird keine Seite als Bild geschrieben; es wurde nichts geschrieben.' });
    expect((await writeRedacted(src, { ...input, withoutPlanForTestsOnly: true })).ok).toBe(true);
  });
});
