import {
  isDict,
  isName,
  isRef,
  isString,
  latin1,
  type PdfDict,
  PdfDocument,
  type PdfRef,
  type PdfValue,
  pdfText,
} from '@lv-studio/leselv';
import type { PdfField, PdfFieldType } from './types.js';

/**
 * Fillable PDF forms (AcroForm, ISO 32000-1 section 12.7), read and filled
 * locally without a library.
 *
 * **Reading** lists every terminal field with its fully qualified name, kind,
 * stored value and — for a checkbox — the name of its „on" state, so the
 * office can make a Formblatt from its own PDF instead of typing the fields.
 *
 * **Filling** never rewrites the file. It appends an *incremental update*
 * (section 7.5.6): new versions of the changed field objects with `/V` (and
 * `/AS` for a checkbox), the AcroForm with `/NeedAppearances true`, and a new
 * cross-reference section pointing back with `/Prev`. The original bytes stay
 * untouched in front, so the update can always be cut off again, and a viewer
 * draws the new values itself (`/NeedAppearances`; the old appearance of a
 * changed text field is dropped so no stale value shows).
 *
 * Refused, with the reason: encrypted files (we cannot write them), XFA-only
 * forms (no AcroForm fields), and — per field — read-only fields, signature
 * fields and push buttons, which are never touched.
 */

export type FormRead =
  | { ok: true; felder: PdfField[]; seiten: number; hinweise: string[] }
  | { ok: false; fehler: string };

/** Ff bits (section 12.7.3.1, 12.7.4.2). */
const FF_ONLY_READ = 1;
const FF_RADIO = 1 << 15;
const FF_PUSHBUTTON = 1 << 16;

interface FieldNode {
  ref: PdfRef;
  dict: PdfDict;
  name: string;
  ft: string | null;
  ff: number;
  /** Widget annotations of a terminal field (the field itself when merged). */
  widgets: { ref: PdfRef; dict: PdfDict }[];
}

function text(w: PdfValue | undefined): string | null {
  if (isString(w)) return pdfText(w.b).text;
  if (isName(w)) return w.v;
  return null;
}

async function fieldTree(doc: PdfDocument): Promise<
  | {
      ok: true;
      knoten: FieldNode[];
      acro: { ref: PdfRef | null; dict: PdfDict };
      katalog: { ref: PdfRef; dict: PdfDict };
      hinweise: string[];
    }
  | { ok: false; fehler: string }
> {
  const rootRef = doc.trailer.d.get('Root');
  const catalogue = await doc.objekt(rootRef);
  if (!isRef(rootRef) || !isDict(catalogue))
    return { ok: false, fehler: 'Katalog (/Root) unlesbar.' };
  const acroW = catalogue.d.get('AcroForm');
  const acro = await doc.objekt(acroW);
  if (!isDict(acro))
    return { ok: false, fehler: 'Die PDF-Datei hat keine ausfüllbaren Felder (kein AcroForm).' };
  const hints: string[] = [];
  if (acro.d.has('XFA')) {
    hints.push(
      'Die Datei enthält auch ein XFA-Formular; gelesen und gefüllt werden nur die AcroForm-Felder.',
    );
  }
  const fields = await doc.objekt(acro.d.get('Fields'));
  if (!Array.isArray(fields) || fields.length === 0) {
    return { ok: false, fehler: 'Das Formular der PDF-Datei hat keine Felder.' };
  }
  const node: FieldNode[] = [];
  const seen = new Set<number>();
  const go = async (w: PdfValue, parents: string, ft: string | null, ff: number, depth: number) => {
    if (!isRef(w) || seen.has(w.n) || depth > 32) return;
    seen.add(w.n);
    const d = await doc.objekt(w);
    if (!isDict(d)) return;
    const part = text(d.d.get('T'));
    const name = part === null ? parents : parents ? `${parents}.${part}` : part;
    const ownFt = isName(d.d.get('FT')) ? (d.d.get('FT') as { v: string }).v : ft;
    const ffW = await doc.objekt(d.d.get('Ff'));
    const ownFf = typeof ffW === 'number' ? ffW : ff;
    const kids = await doc.objekt(d.d.get('Kids'));
    const children: { ref: PdfRef; dict: PdfDict }[] = [];
    if (Array.isArray(kids)) {
      for (const k of kids) {
        if (!isRef(k)) continue;
        const kd = await doc.objekt(k);
        if (isDict(kd)) children.push({ ref: k, dict: kd });
      }
    }
    const fieldChildren = children.filter((k) => k.dict.d.has('T'));
    if (fieldChildren.length > 0) {
      for (const k of fieldChildren) await go(k.ref, name, ownFt, ownFf, depth + 1);
      return;
    }
    const widgets = children.length > 0 ? children : [{ ref: w, dict: d }];
    node.push({ ref: w, dict: d, name, ft: ownFt, ff: ownFf, widgets });
  };
  for (const f of fields) await go(f, '', null, 0, 0);
  return {
    ok: true,
    knoten: node,
    acro: { ref: isRef(acroW) ? acroW : null, dict: acro },
    katalog: { ref: rootRef, dict: catalogue },
    hinweise: hints,
  };
}

async function onName(doc: PdfDocument, k: FieldNode): Promise<string | undefined> {
  for (const w of k.widgets) {
    const ap = await doc.objekt(w.dict.d.get('AP'));
    if (!isDict(ap)) continue;
    const n = await doc.objekt(ap.d.get('N'));
    if (!isDict(n)) continue;
    const on = [...n.d.keys()].find((s) => s !== 'Off');
    if (on) return on;
  }
  return undefined;
}

function typeOf(k: FieldNode): PdfFieldType {
  if (k.ft === 'Tx') return 'text';
  if (k.ft === 'Ch') return 'auswahl';
  if (k.ft === 'Sig') return 'unterschrift';
  if (k.ft === 'Btn') return k.ff & FF_PUSHBUTTON ? 'schaltflaeche' : 'ankreuzen';
  return 'unbekannt';
}

/** The fields of a fillable PDF. */
export async function readFormFields(bytes: Uint8Array): Promise<FormRead> {
  let doc: PdfDocument;
  try {
    doc = await PdfDocument.laden(bytes);
  } catch (error) {
    const m = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      fehler: m.includes('verschlüsselt')
        ? 'Die PDF-Datei ist verschlüsselt; ihre Felder können nicht gelesen werden.'
        : m,
    };
  }
  const tree = await fieldTree(doc);
  if (!tree.ok) return tree;
  const fields: PdfField[] = [];
  const hints = [...tree.hinweise, ...doc.bericht.map((m) => m.text)];
  for (const k of tree.knoten) {
    const type = typeOf(k);
    if (type === 'ankreuzen' && k.ff & FF_RADIO) {
      hints.push(
        `„${k.name}“ ist eine Optionsfeld-Gruppe; gelesen wird nur ihr erster Zustand — bitte im Formblatt prüfen.`,
      );
    }
    const on = type === 'ankreuzen' ? await onName(doc, k) : undefined;
    const opt = await doc.objekt(k.dict.d.get('Opt'));
    const options = Array.isArray(opt)
      ? opt
          .map((o) => (Array.isArray(o) ? text(o[1]) : text(o)))
          .filter((o): o is string => o !== null)
      : undefined;
    fields.push({
      name: k.name,
      typ: type,
      wert: text(await doc.objekt(k.dict.d.get('V'))),
      ...(on ? { ein: on } : {}),
      ...(options && options.length > 0 ? { optionen: options } : {}),
      nurLesen: (k.ff & FF_ONLY_READ) !== 0,
      objekt: k.ref.n,
    });
  }
  const pages = (await doc.seiten()).length;
  return { ok: true, felder: fields, seiten: pages, hinweise: hints };
}

/* ------------------------------------------------------------------ writing */

const ENC = new TextEncoder();

function nameRaw(v: string): string {
  let out = '/';
  for (const ch of v) {
    const c = ch.charCodeAt(0);
    if (c < 0x21 || c > 0x7e || '()<>[]{}/%#'.includes(ch))
      out += `#${c.toString(16).padStart(2, '0')}`;
    else out += ch;
  }
  return out;
}

/** A text string: literal when plain ASCII, else UTF-16BE with BOM as hex (section 7.9.2.2). */
export function pdfTextString(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s)) return `(${s.replace(/[\\()]/g, (c) => `\\${c}`)})`;
  let hex = 'FEFF';
  for (let i = 0; i < s.length; i += 1)
    hex += s.charCodeAt(i).toString(16).padStart(4, '0').toUpperCase();
  return `<${hex}>`;
}

function number(n: number): string {
  if (Number.isInteger(n)) return String(n);
  return n.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
}

function raw(b: Uint8Array): string {
  let hex = '';
  for (const x of b) hex += x.toString(16).padStart(2, '0');
  return `<${hex}>`;
}

/** A value in PDF syntax. Streams are never rewritten here. */
export function pdfSyntax(w: PdfValue): string {
  if (w === null) return 'null';
  if (typeof w === 'boolean') return w ? 'true' : 'false';
  if (typeof w === 'number') return number(w);
  if (Array.isArray(w)) return `[${w.map(pdfSyntax).join(' ')}]`;
  switch (w.t) {
    case 'name':
      return nameRaw(w.v);
    case 'str':
      return raw(w.b);
    case 'ref':
      return `${w.n} ${w.g} R`;
    case 'dict':
      return `<<${[...w.d.entries()].map(([k, v]) => `${nameRaw(k)} ${pdfSyntax(v)}`).join(' ')}>>`;
    case 'kw':
      return w.v;
    case 'stream':
      throw new Error('Ein Stream wird beim Ausfüllen nicht neu geschrieben.');
  }
}

/** A raw piece of syntax as a value (for a string we write ourselves). */
function rawValue(syntax: string): PdfValue {
  return { t: 'kw', v: syntax };
}

export interface FillResult {
  bytes: Uint8Array;
  /** Fields written, by name. */
  gefuellt: string[];
  /** What was not written, and why — one line each. */
  bericht: string[];
}

export type Fill = ({ ok: true } & FillResult) | { ok: false; fehler: string };

/**
 * Fill a PDF form: `werte` maps a field name to its text, or to `true`/`false`
 * for a checkbox. A name the form does not have is reported; a `null` value
 * leaves the field as it is.
 */
export async function fillForm(
  bytes: Uint8Array,
  values: Readonly<Record<string, string | boolean | null>>,
): Promise<Fill> {
  let doc: PdfDocument;
  try {
    doc = await PdfDocument.laden(bytes);
  } catch (error) {
    const m = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      fehler: m.includes('verschlüsselt')
        ? 'Die PDF-Datei ist verschlüsselt und kann nicht ausgefüllt werden.'
        : m,
    };
  }
  if (doc.verzeichnis === 'scan') {
    return {
      ok: false,
      fehler: 'Das Querverweisverzeichnis der PDF-Datei ist beschädigt; sie wird nicht ausgefüllt.',
    };
  }
  const tree = await fieldTree(doc);
  if (!tree.ok) return tree;
  const report: string[] = [...tree.hinweise];
  const filled: string[] = [];
  /** Object number → [generation, new dictionary]. */
  const fresh = new Map<number, { g: number; dict: PdfDict }>();
  const copy = (ref: PdfRef, dict: PdfDict): PdfDict => {
    const existing = fresh.get(ref.n);
    if (existing) return existing.dict;
    const d: PdfDict = { t: 'dict', d: new Map(dict.d) };
    fresh.set(ref.n, { g: ref.g, dict: d });
    return d;
  };
  const toName = new Map(tree.knoten.map((k) => [k.name, k]));
  for (const [name, value] of Object.entries(values)) {
    if (value === null) continue;
    const kn = toName.get(name);
    if (!kn) {
      report.push(`„${name}“: dieses Feld hat das PDF-Formular nicht — nicht geschrieben.`);
      continue;
    }
    const type = typeOf(kn);
    if (kn.ff & FF_ONLY_READ) {
      report.push(`„${name}“: schreibgeschützt — nicht geschrieben.`);
      continue;
    }
    if (type === 'unterschrift' || type === 'schaltflaeche' || type === 'unbekannt') {
      report.push(
        `„${name}“: ${type === 'unterschrift' ? 'Unterschriftsfeld' : 'kein Eingabefeld'} — nicht angefasst.`,
      );
      continue;
    }
    if (type === 'ankreuzen') {
      const on = await onName(doc, kn);
      if (typeof value !== 'boolean' || !on) {
        report.push(
          `„${name}“: Ankreuzfeld ${on ? 'braucht ja/nein' : 'ohne erkennbaren Ein-Zustand'} — nicht geschrieben.`,
        );
        continue;
      }
      if (kn.ff & FF_RADIO) {
        report.push(
          `„${name}“: Optionsfeld-Gruppe — nur der erste Zustand „${on}“ wird gesetzt; bitte prüfen.`,
        );
      }
      const state: PdfValue = { t: 'name', v: value ? on : 'Off' };
      copy(kn.ref, kn.dict).d.set('V', state);
      for (const w of kn.widgets) copy(w.ref, w.dict).d.set('AS', state);
      filled.push(name);
      continue;
    }
    const s = typeof value === 'boolean' ? (value ? 'ja' : 'nein') : value;
    const field = copy(kn.ref, kn.dict);
    field.d.set('V', rawValue(pdfTextString(s)));
    // The old appearance shows the old value; without it the viewer draws the new one.
    for (const w of kn.widgets) copy(w.ref, w.dict).d.delete('AP');
    filled.push(name);
  }
  if (filled.length === 0) {
    return { ok: false, fehler: ['Kein Feld geschrieben.', ...report].join(' ') };
  }
  // NeedAppearances: the viewer draws the fields from their values.
  if (tree.acro.ref) {
    copy(tree.acro.ref, tree.acro.dict).d.set('NeedAppearances', true);
  } else {
    const acro: PdfDict = { t: 'dict', d: new Map(tree.acro.dict.d) };
    acro.d.set('NeedAppearances', true);
    copy(tree.katalog.ref, tree.katalog.dict).d.set('AcroForm', acro);
  }
  return { ok: true, bytes: attach(bytes, doc, fresh), gefuellt: filled, bericht: report };
}

/** Append the changed objects and a cross-reference section (table or stream, as the file has). */
function attach(
  bytes: Uint8Array,
  doc: PdfDocument,
  fresh: ReadonlyMap<number, { g: number; dict: PdfDict }>,
): Uint8Array {
  const sx = latin1(bytes).lastIndexOf('startxref');
  const prev = Number(/startxref\s+(\d+)/.exec(latin1(bytes, sx))?.[1] ?? 0);
  const asStream =
    latin1(bytes, prev, prev + 20)
      .trimStart()
      .slice(0, 4) !== 'xref';
  const parts: string[] = [];
  let pos = bytes.length;
  const write = (s: string) => {
    parts.push(s);
    pos += ENC.encode(s).length;
  };
  write(bytes[bytes.length - 1] === 0x0a ? '' : '\n');
  const offsets: [number, number, number][] = [];
  for (const [n, { g, dict }] of [...fresh.entries()].sort((a, b) => a[0] - b[0])) {
    offsets.push([n, g, pos]);
    write(`${n} ${g} obj\n${pdfSyntax(dict)}\nendobj\n`);
  }
  const oldSize =
    typeof doc.trailer.d.get('Size') === 'number' ? (doc.trailer.d.get('Size') as number) : 0;
  const keep = ['Root', 'Info', 'ID']
    .filter((k) => doc.trailer.d.has(k))
    .map((k) => `/${k} ${pdfSyntax(doc.trailer.d.get(k) as PdfValue)}`)
    .join(' ');
  if (!asStream) {
    const size = Math.max(oldSize, ...offsets.map((o) => o[0] + 1));
    const xrefPos = pos;
    let x = 'xref\n';
    for (const [n, g, off] of offsets)
      x += `${n} 1\n${String(off).padStart(10, '0')} ${String(g).padStart(5, '0')} n\r\n`;
    write(
      `${x}trailer\n<</Size ${size} ${keep} /Prev ${prev}>>\nstartxref\n${xrefPos}\n%%EOF\n`,
    );
  } else {
    const xrefNo = Math.max(oldSize, ...offsets.map((o) => o[0] + 1));
    const xrefPos = pos;
    const entries = [...offsets, [xrefNo, 0, xrefPos] as [number, number, number]];
    const data = new Uint8Array(entries.length * 7);
    entries.forEach(([, g, off], i) => {
      const o = i * 7;
      data[o] = 1;
      data[o + 1] = (off >>> 24) & 0xff;
      data[o + 2] = (off >>> 16) & 0xff;
      data[o + 3] = (off >>> 8) & 0xff;
      data[o + 4] = off & 0xff;
      data[o + 5] = (g >>> 8) & 0xff;
      data[o + 6] = g & 0xff;
    });
    const index = entries.map(([n]) => `${n} 1`).join(' ');
    const header = `${xrefNo} 0 obj\n<</Type /XRef /Size ${xrefNo + 1} /W [1 4 2] /Index [${index}] ${keep} /Prev ${prev} /Length ${data.length}>>\nstream\n`;
    const footer = `\nendstream\nendobj\nstartxref\n${xrefPos}\n%%EOF\n`;
    const a = ENC.encode(parts.join('') + header);
    const b = ENC.encode(footer);
    const out = new Uint8Array(bytes.length + a.length + data.length + b.length);
    out.set(bytes, 0);
    out.set(a, bytes.length);
    out.set(data, bytes.length + a.length);
    out.set(b, bytes.length + a.length + data.length);
    return out;
  }
  const attachment = ENC.encode(parts.join(''));
  const out = new Uint8Array(bytes.length + attachment.length);
  out.set(bytes, 0);
  out.set(attachment, bytes.length);
  return out;
}
