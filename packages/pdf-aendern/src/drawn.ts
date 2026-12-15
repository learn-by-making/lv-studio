/**
 * The text pdf.js would paint on a page, read from its operator list (`page.getOperatorList({ intent: 'any',
 * annotationMode: 1 })`: the page's content and **every** annotation's appearance, whatever its flags, optional content
 * switched on or off): the `unicode` of every glyph of every text-showing operation, in drawing order, the page's own and
 * each annotation's apart (pdf.js brackets an appearance by `beginAnnotation` … `endAnnotation`, with its id and
 * rectangle). Operator lists nested in arguments (a tiling pattern's) are read too. Text outside the crop box or under a
 * clip is in the list as well: pdf.js culls nothing there, unlike `getTextContent`.
 *
 * The one source of drawn text for the search that decides which pages a term touches (the same lines in
 * `@lv-studio/plaene`, proven equal there) and for the self-check of the written file (`readBackWith`). Pure: the caller
 * hands in the list.
 */

/** pdf.js's operator codes (`OPS`) read here; `drawn.test.ts` proves them equal to pdf.js's. */
export const PDFJS_OPS = { showText: 44, showSpacedText: 45, nextLineShowText: 46, nextLineSetSpacingShowText: 47, beginAnnotation: 80, endAnnotation: 81 } as const;

/** The intent and annotation mode the drawn text is read with: every annotation, its appearance drawn (pdf.js's `AnnotationMode.ENABLE`). */
export const DRAWN_TEXT_OPTIONS = { intent: 'any', annotationMode: 1 } as const;

export interface DrawnAnnotation {
  /** pdf.js's id of the annotation („12R“). */
  id: string;
  /** Its rectangle `[x0, y0, x1, y1]` (page units), as pdf.js has it. */
  rect: number[];
  text: string;
}

export interface DrawnText {
  /** The page's own content. */
  content: string;
  annotations: DrawnAnnotation[];
}

export interface OperatorListLike {
  fnArray: ArrayLike<number>;
  argsArray: ArrayLike<unknown>;
}

const isOpList = (v: unknown): v is OperatorListLike => !!v && typeof v === 'object' && 'fnArray' in v && 'argsArray' in v;

/** The glyphs' text in `v` (a glyph is an object with a string `unicode`), nested. */
function glyphs(v: unknown, depth = 0): string {
  if (depth > 4 || !v || typeof v !== 'object') return '';
  if (Array.isArray(v)) return v.map((x) => glyphs(x, depth + 1)).join('');
  const u = (v as { unicode?: unknown }).unicode;
  return typeof u === 'string' ? u : '';
}

/** Operator lists nested in `v` (a pattern's), not descending into glyphs. */
function nested(v: unknown, out: OperatorListLike[], depth = 0): void {
  if (depth > 6 || !v || typeof v !== 'object' || ArrayBuffer.isView(v)) return;
  if (isOpList(v)) {
    out.push(v);
    return;
  }
  if (Array.isArray(v)) for (const x of v) nested(x, out, depth + 1);
}

/** The text drawn by an operator list (see the file's comment). */
export function drawnTextOf(list: OperatorListLike, depth = 0): DrawnText {
  const out: DrawnText = { content: '', annotations: [] };
  let open: DrawnAnnotation | null = null;
  const show = new Set<number>([PDFJS_OPS.showText, PDFJS_OPS.showSpacedText, PDFJS_OPS.nextLineShowText, PDFJS_OPS.nextLineSetSpacingShowText]);
  for (let i = 0; i < list.fnArray.length; i += 1) {
    const fn = list.fnArray[i] as number;
    const args = list.argsArray[i];
    if (fn === PDFJS_OPS.beginAnnotation) {
      const a = Array.isArray(args) ? args : [];
      open = { id: String(a[0] ?? ''), rect: Array.isArray(a[1]) || ArrayBuffer.isView(a[1]) ? Array.from(a[1] as ArrayLike<number>) : [], text: '' };
      continue;
    }
    if (fn === PDFJS_OPS.endAnnotation) {
      if (open) out.annotations.push(open);
      open = null;
      continue;
    }
    let text = show.has(fn) ? glyphs(args) : '';
    if (depth < 4) {
      const inner: OperatorListLike[] = [];
      nested(args, inner);
      for (const l of inner) {
        const d = drawnTextOf(l, depth + 1);
        text += d.content + d.annotations.map((x) => x.text).join('');
      }
    }
    if (text === '') continue;
    if (open) open.text += text;
    else out.content += text;
  }
  if (open) out.annotations.push(open);
  return out;
}
