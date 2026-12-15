import { PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFRef, PDFString } from '@cantoo/pdf-lib';

/**
 * The names (`NM`, ISO 32000-1 Table 164) of a PDF's annotations, by the id pdf.js gives each annotation („12R“:
 * its object number, and the generation after the R when it is not 0 — pdf.js's `Ref.toString`). pdf.js's
 * `getAnnotations` does not hand out `NM`; the PDF tool needs it only to know the annotations it wrote itself
 * (`lvstudio:` and the id of a marking or comment). Read from a copy of the bytes; nothing is written. An
 * annotation that stands directly in `Annots` (no object of its own) has no pdf.js id to match and is left out;
 * an encrypted PDF gives no names (its strings are encrypted).
 */
export async function annotationNames(bytes: Uint8Array): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false, ignoreEncryption: true });
  } catch {
    return names;
  }
  if (doc.isEncrypted) return names;
  for (const page of doc.getPages()) {
    const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (!annots) continue;
    for (let i = 0; i < annots.size(); i += 1) {
      const raw = annots.get(i);
      if (!(raw instanceof PDFRef)) continue;
      const dict = doc.context.lookupMaybe(raw, PDFDict);
      const nm = dict?.lookup(PDFName.of('NM'));
      if (nm instanceof PDFString || nm instanceof PDFHexString) names.set(pdfJsId(raw), nm.decodeText());
    }
  }
  return names;
}

/** pdf.js's id of an annotation from its object reference: „12R“, with the generation after the R when it is not 0. */
export const pdfJsId = (ref: PDFRef): string => (ref.generationNumber === 0 ? `${ref.objectNumber}R` : `${ref.objectNumber}R${ref.generationNumber}`);
