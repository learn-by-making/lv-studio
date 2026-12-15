/**
 * A minimal PDF writer for test fixtures — hand-written objects, a correct
 * xref table, no compression unless a stream's bytes are passed in already
 * compressed. The writer itself ships with the example plan of the PDF tool
 * (`example-plan/pdf-writer.ts`); the app writes its own PDFs through packages/pdf.
 */
import { buildPdf, type PlanPdfObject } from '../example-plan/pdf-writer.js';

export { buildPdf, latin1Bytes, type PlanPdfObject } from '../example-plan/pdf-writer.js';

/** One page with the given content, resources and box. */
export function simplePage(
  content: string | Uint8Array,
  resources = '<< >>',
  extra: PlanPdfObject[] = [],
  page = '/MediaBox [0 0 595 842]',
  contentDict = '<< >>',
): Uint8Array {
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R ${page} /Resources ${resources} /Contents 4 0 R >>`,
    { dict: contentDict, daten: content },
    ...extra,
  ]);
}
