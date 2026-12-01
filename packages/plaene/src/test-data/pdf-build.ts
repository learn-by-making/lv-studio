/**
 * A minimal PDF writer for test fixtures — hand-written objects, a correct
 * xref table, no compression unless a stream's bytes are passed in already
 * compressed. Test data only; the app writes PDFs through packages/pdf.
 */

export type PlanPdfObject = string | { dict: string; daten: Uint8Array | string };

/** A string as Latin-1 bytes (WinAnsi agrees for ä ö ü ß ² é). */
export function latin1Bytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c > 255) throw new Error(`Zeichen ${s[i]} nicht in Latin-1`);
    out[i] = c;
  }
  return out;
}

/** Objects numbered 1…n in the order given; object 1 is the catalog. */
export function buildPdf(objects: readonly PlanPdfObject[]): Uint8Array {
  const pieces: Uint8Array[] = [];
  let lengthValue = 0;
  const write = (b: Uint8Array | string) => {
    const bytes = typeof b === 'string' ? latin1Bytes(b) : b;
    pieces.push(bytes);
    lengthValue += bytes.length;
  };
  write('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n');
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(lengthValue);
    write(`${i + 1} 0 obj\n`);
    if (typeof o === 'string') write(`${o}\n`);
    else {
      const data = typeof o.daten === 'string' ? latin1Bytes(o.daten) : o.daten;
      const dict = o.dict.replace(/>>\s*$/, '');
      write(`${dict} /Length ${data.length} >>\nstream\n`);
      write(data);
      write('\nendstream\n');
    }
    write('endobj\n');
  });
  const xref = lengthValue;
  write(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (const off of offsets) write(`${String(off).padStart(10, '0')} 00000 n \n`);
  write(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(lengthValue);
  let p = 0;
  for (const t of pieces) {
    out.set(t, p);
    p += t.length;
  }
  return out;
}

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
