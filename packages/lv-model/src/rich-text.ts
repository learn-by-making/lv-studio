/**
 * The formatted text (NE12.2): paragraphs with runs (bold), lists, fields and references, as far as GAEB
 * carries them (`docs/open-questions-gaeb.md`, „Formatierter Text“: bold as `style="font-weight:bold"` on a
 * `span`, `ul` / `ol` nested in an `li`, both in the long text).
 *
 * **A text stays a string.** A text without formatting is exactly the plain string it was before, so every
 * reader of texts keeps working; a formatted text carries a few tokens in that string, the same way a
 * reference does (`{{Pos:<key>}}`, `text-ref.ts`):
 *
 *  - a line is a paragraph (an empty line an empty paragraph), as before;
 *  - `{{ul}}` or `{{ol}}` at the start of a line makes it a list item (`{{ul:2}}`, `{{ol:3}}`: level 2 or 3);
 *  - `{{b}}` … `{{/b}}` inside a line is bold;
 *  - `{{Feld:<key>}}` is a named field of the project (its key URI-encoded): its value is read whenever the
 *    text is shown or written, so it stays current; a field without a value is said in words
 *    (`fieldMissingWords`), never written as empty text.
 *
 * Nothing outside this file reads the tokens' shape: a view parses a text into blocks (`parseText`), a writer
 * asks for the resolved blocks (`resolveText`) or the plain words (`plainText`), an editor serialises its
 * blocks back (`serializeText`).
 */
import { longTextOf, shortTextOf } from './position.js';
import type { Position } from './schema.js';
import { TEXT_REF_MISSING, textRefTarget, textRefToken } from './text-ref.js';

/** One run of a paragraph: text, a field of the project, or a reference to a position (by key). */
export type TextRun =
  | { text: string; bold?: true }
  | { field: string; bold?: true }
  | { ref: string; bold?: true };

/** The list levels a text may have (GAEB nests lists in an `li`; three are enough for an LV). */
export const MAX_LIST_LEVEL = 3;

/** One block of a text: a paragraph, or an item of a bulleted (`ul`) or numbered (`ol`) list. */
export interface TextBlock {
  list: 'ul' | 'ol' | null;
  /** 1 for a paragraph; 1–3 for a list item. */
  level: number;
  runs: TextRun[];
}

/** A field's name and value, as the project has it now. An empty value is a missing one. */
export interface TextFieldValue {
  label: string;
  value: string;
}

/** The fields a text can name, by key (`textFieldsOf` in `@lv-studio/projekt` gives the project's). */
export type TextFields = Readonly<Record<string, TextFieldValue>>;

/** What a text is resolved with: the LV for references, the project for fields, the depth of its outline. */
export interface TextContext {
  positions?: readonly Position[];
  fields?: TextFields;
  /** How many levels a numbered item's number shows (`outlineDepthOf`); without it `OUTLINE_DEPTH_DEFAULT`. */
  outlineDepth?: number;
}

/**
 * The outline of a text (NF5c): its numbered list items carry numbers by their path. The depth says how many
 * levels a number shows: 1 counts every level on its own („1.“, under it again „1.“), 2 shows the parent's
 * number too („1.1.“), 3 the whole path („1.1.1.“). A text without the setting reads with depth 1, the
 * numbering it always had.
 */
export const OUTLINE_DEPTH_DEFAULT = 1;
export const MAX_TEXT_OUTLINE_DEPTH = MAX_LIST_LEVEL;

/** A stored outline depth read back: 1 to 3; anything else (missing, older text, nonsense) is the default. */
export function outlineDepthOf(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : Number.NaN;
  return Number.isInteger(n) && n >= 1 && n <= MAX_TEXT_OUTLINE_DEPTH ? n : OUTLINE_DEPTH_DEFAULT;
}

/**
 * The lead of every block, the one authority for the numbers of a text (the editor, every writer): null for a
 * paragraph, „•“ for a bulleted item, the number for a numbered one. Numbers count per level inside one list;
 * a paragraph ends the list, a higher level starts its count anew under its parent. A number shows up to
 * `depth` levels of its path, as far as the levels above it are numbered items („1.2.“); computed anew from
 * the blocks each time, so an item inserted, moved or changed renumbers the whole text.
 */
export function listLeads(blocks: readonly Pick<TextBlock, 'list' | 'level'>[], depth: number = OUTLINE_DEPTH_DEFAULT): (string | null)[] {
  const show = outlineDepthOf(depth);
  const counters: number[] = [];
  const kinds: ('ul' | 'ol')[] = [];
  return blocks.map((b) => {
    if (b.list === null) {
      counters.length = 0;
      kinds.length = 0;
      return null;
    }
    const level = Math.min(MAX_LIST_LEVEL, Math.max(1, b.level));
    counters.length = Math.min(counters.length, level);
    kinds.length = Math.min(kinds.length, level);
    while (counters.length < level) {
      counters.push(0);
      kinds.push('ul');
    }
    kinds[level - 1] = b.list;
    if (b.list !== 'ol') return '•';
    counters[level - 1] = (counters[level - 1] ?? 0) + 1;
    const path: number[] = [counters[level - 1] ?? 1];
    for (let at = level - 2; at >= 0 && path.length < show; at -= 1) {
      if (kinds[at] !== 'ol' || (counters[at] ?? 0) === 0) break;
      path.unshift(counters[at] ?? 1);
    }
    return `${path.join('.')}.`;
  });
}

const LIST = /^\{\{(ul|ol)(?::([1-9]))?\}\}/;
const INLINE = /\{\{(b|\/b|Feld:[^}]*|Pos:[^}]*)\}\}/g;
const ANY_TOKEN = /\{\{(?:ul|ol)(?::[1-9])?\}\}|\{\{(?:b|\/b)\}\}|\{\{Feld:[^}]*\}\}/;

function decode(encoded: string): string {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

/** The stored form of a field. */
export function textFieldToken(key: string): string {
  return `{{Feld:${encodeURIComponent(key)}}}`;
}

/** Whether a text carries formatting or a field (a plain text, with or without references, does not). */
export function isFormattedText(text: string): boolean {
  return text.includes('{{') && ANY_TOKEN.test(text);
}

/** The words a field without a value reads as, wherever the text is shown or written. */
export function fieldMissingWords(label: string): string {
  return `[${label} fehlt]`;
}

/** The words of a field the reader has no value for (no project at hand): its name in brackets. */
function fieldUnknownWords(key: string, fields: TextFields | undefined): string {
  return `[${fields?.[key]?.label ?? key}]`;
}

/** The blocks of a stored text. A plain text gives one paragraph per line with one run each. */
export function parseText(text: string): TextBlock[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => {
      const head = LIST.exec(line);
      const list = head ? (head[1] as 'ul' | 'ol') : null;
      const level = head ? Math.min(MAX_LIST_LEVEL, Math.max(1, Number(head[2] ?? 1))) : 1;
      const rest = head ? line.slice(head[0].length) : line;
      const runs: TextRun[] = [];
      let bold = false;
      let at = 0;
      const push = (s: string) => {
        if (s === '') return;
        const last = runs.at(-1);
        if (last && 'text' in last && (last.bold === true) === bold) last.text += s;
        else runs.push(bold ? { text: s, bold: true } : { text: s });
      };
      for (const m of rest.matchAll(INLINE)) {
        const start = m.index ?? 0;
        push(rest.slice(at, start));
        const token = m[1] ?? '';
        if (token === 'b') bold = true;
        else if (token === '/b') bold = false;
        else if (token.startsWith('Feld:')) runs.push(bold ? { field: decode(token.slice(5)), bold: true } : { field: decode(token.slice(5)) });
        else runs.push(bold ? { ref: decode(token.slice(4)), bold: true } : { ref: decode(token.slice(4)) });
        at = start + m[0].length;
      }
      push(rest.slice(at));
      return { list, level: list ? level : 1, runs };
    });
}

/** The stored text of blocks: the inverse of `parseText` (a text without formatting is the plain string). */
export function serializeText(blocks: readonly TextBlock[]): string {
  return blocks
    .map((block) => {
      const level = Math.min(MAX_LIST_LEVEL, Math.max(1, block.level));
      const head = block.list ? `{{${block.list}${level > 1 ? `:${level}` : ''}}}` : '';
      let out = '';
      let bold = false;
      for (const run of block.runs) {
        const wants = run.bold === true;
        const body = 'text' in run ? run.text.replace(/\n/g, ' ') : 'field' in run ? textFieldToken(run.field) : textRefToken(run.ref);
        if (body === '') continue;
        if (wants !== bold) {
          out += wants ? '{{b}}' : '{{/b}}';
          bold = wants;
        }
        out += body;
      }
      if (bold) out += '{{/b}}';
      return head + out;
    })
    .join('\n');
}

/** The keys of the fields a text names, in order, each once. */
export function textFieldKeys(text: string): string[] {
  if (!text.includes('{{Feld:')) return [];
  const keys = parseText(text).flatMap((b) => b.runs.flatMap((r) => ('field' in r ? [r.field] : [])));
  return [...new Set(keys)];
}

/** The fields a text names that have no value now (their labels), for a report: „Feld … ohne Wert“. */
export function missingTextFields(text: string, fields: TextFields): string[] {
  return textFieldKeys(text)
    .filter((key) => (fields[key]?.value ?? '').trim() === '')
    .map((key) => fields[key]?.label ?? key);
}

/** One run as a writer gets it: words, bold or not; `missing` marks a field without value or a gone reference. */
export interface ResolvedRun {
  text: string;
  bold: boolean;
  missing?: true;
}

/** A block as a writer gets it; a numbered item carries its number. */
export interface ResolvedBlock {
  list: 'ul' | 'ol' | null;
  level: number;
  /** The number of an item of a numbered list (counted per level inside one list), else null. */
  number: number | null;
  /** The lead as `listLeads` gives it at the text's outline depth („•“, „2.“, „1.2.“); null for a paragraph. */
  lead?: string | null;
  runs: ResolvedRun[];
}

function resolveRun(run: TextRun, ctx: TextContext): ResolvedRun {
  const bold = run.bold === true;
  if ('text' in run) return { text: run.text, bold };
  if ('field' in run) {
    const known = ctx.fields?.[run.field];
    if (!ctx.fields) return { text: fieldUnknownWords(run.field, undefined), bold };
    const value = (known?.value ?? '').trim();
    return value === '' ? { text: fieldMissingWords(known?.label ?? run.field), bold, missing: true } : { text: value, bold };
  }
  if (!ctx.positions) return { text: '[Bezugsposition]', bold };
  const oz = textRefTarget(run.ref, ctx.positions)?.oz;
  return oz ? { text: oz, bold } : { text: `[${TEXT_REF_MISSING}]`, bold, missing: true };
}

/** The blocks of a text with every field and reference resolved, for a writer that formats (GAEB, PDF). */
export function resolveText(text: string, ctx: TextContext = {}): ResolvedBlock[] {
  const blocks = parseText(text);
  const own = listLeads(blocks, 1);
  const leads = listLeads(blocks, ctx.outlineDepth ?? OUTLINE_DEPTH_DEFAULT);
  return blocks.map((b, i) => {
    const runs: ResolvedRun[] = [];
    for (const r of b.runs.map((run) => resolveRun(run, ctx))) {
      const last = runs.at(-1);
      if (last && last.bold === r.bold && !last.missing && !r.missing) last.text += r.text;
      else runs.push({ ...r });
    }
    // The item's own count (depth 1), for a writer that numbers by itself (GAEB's nested `ol`).
    const number = b.list === 'ol' ? Number.parseInt(own[i] ?? '1', 10) : null;
    return { list: b.list, level: b.level, number, lead: leads[i] ?? null, runs };
  });
}

/** The lead of a list item in plain words: „• “, „2. “ or „1.2. “, indented by its level. */
export function listLead(block: Pick<ResolvedBlock, 'list' | 'level' | 'number' | 'lead'>): string {
  if (block.list === null) return '';
  const lead = block.lead ?? (block.list === 'ol' ? `${block.number ?? 1}.` : '•');
  return `${'  '.repeat(Math.max(0, block.level - 1))}${lead} `;
}

/**
 * A text in plain words: one line per paragraph, a list item with „• “ or its number, bold left out, every
 * field and reference resolved (a missing value said in words). What a check, a comparison, a Stand, a table
 * and every writer without formatting reads. A plain text without references comes back as it is.
 */
export function plainText(text: string, ctx: TextContext = {}): string {
  if (!text.includes('{{')) return text;
  return resolveText(text, ctx)
    .map((b) => listLead(b) + b.runs.map((r) => r.text).join(''))
    .join('\n');
}

/** Characters Markdown would read as formatting, escaped where they stand in words. */
function markdownWords(text: string): string {
  return text.replace(/([\\`*_[\]#<>|])/g, '\\$1');
}

/**
 * A text as Markdown (NF5c, „als Datei ausgeben“): a paragraph per line with an empty line between, bold as
 * `**…**`, a bulleted item as `- `, a numbered item with its number at the text's outline depth (`listLeads`),
 * indented by its level; every field and reference resolved, a missing value said in words. A number that
 * shows a path („1.2.“) is written as it stands after `- `, so the file keeps the numbers of the text.
 */
export function textAsMarkdown(text: string, ctx: TextContext = {}): string {
  const blocks = resolveText(text, ctx);
  const lines: string[] = [];
  blocks.forEach((b, i) => {
    const words = b.runs.map((r) => (r.bold && r.text.trim() !== '' ? `**${markdownWords(r.text)}**` : markdownWords(r.text))).join('');
    if (b.list === null) {
      if (i > 0) lines.push('');
      lines.push(words);
      return;
    }
    if (i > 0 && blocks[i - 1]?.list === null) lines.push('');
    const indent = '   '.repeat(Math.max(0, b.level - 1));
    const lead = b.lead ?? (b.list === 'ol' ? `${b.number ?? 1}.` : '•');
    // A count of its own is Markdown's numbered item; a path („1.2.“) has no Markdown form: an item with its number.
    const marker = b.list === 'ul' ? '-' : /^\d+\.$/.test(lead) ? lead : `- ${lead}`;
    lines.push(`${indent}${marker} ${words}`);
  });
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/**
 * The stored text with every field replaced by its value now (a missing one by its words), formatting and
 * references kept: what a writer that formats gets from the place where the project is at hand.
 */
export function withResolvedFields(text: string, fields: TextFields): string {
  if (!text.includes('{{Feld:')) return text;
  const blocks = parseText(text).map((b) => ({
    ...b,
    runs: b.runs.map((r): TextRun => {
      if (!('field' in r)) return r;
      const known = fields[r.field];
      const value = (known?.value ?? '').trim();
      const words = value === '' ? fieldMissingWords(known?.label ?? r.field) : value;
      return r.bold ? { text: words, bold: true } : { text: words };
    }),
  }));
  return serializeText(blocks);
}

/** The text with bold and list marks left out (fields and references kept): what a Kurztext holds. */
export function withoutFormatting(text: string): string {
  if (!isFormattedText(text)) return text;
  return serializeText(parseText(text).map((b) => ({ list: null, level: 1, runs: b.runs.map((r) => ('text' in r ? { text: r.text } : 'field' in r ? { field: r.field } : { ref: r.ref })) })));
}

/** Whether a text has bold or a list (what a writer without formatting writes as plain words). */
export function hasTextFormatting(text: string): boolean {
  if (!text.includes('{{')) return false;
  return parseText(text).some((b) => b.list !== null || b.runs.some((r) => r.bold === true));
}

/* ---------- an LV for a writer ---------- */

/** Every text of a position that may hold a field: its source and manual Kurz- and Langtext, a conflict. */
function positionTexts(p: Position): string[] {
  const out = [p.source.shortText, p.source.longText];
  for (const field of ['shortText', 'longText'] as const) {
    const o = p.overrides[field];
    if (o) out.push(String(o.value), String(o.original));
    const c = p.conflicts[field];
    if (c) out.push(String(c.source), String(c.manual));
  }
  return out;
}

/**
 * The positions with every field in their texts replaced by its value now (a missing one by its words),
 * formatting and references kept: what the writers get from the place where the project is at hand
 * (NE12.4). A position without a field is passed on as it is.
 */
export function positionsWithFields(positions: readonly Position[], fields: TextFields): Position[] {
  const fill = (v: string | number) => (typeof v === 'string' ? withResolvedFields(v, fields) : v);
  return positions.map((p) => {
    if (!positionTexts(p).some((t) => t.includes('{{Feld:'))) return p;
    const overrides = { ...p.overrides };
    const conflicts = { ...p.conflicts };
    for (const field of ['shortText', 'longText'] as const) {
      const o = overrides[field];
      if (o) overrides[field] = { ...o, value: fill(o.value), original: fill(o.original) };
      const c = conflicts[field];
      if (c) conflicts[field] = { source: fill(c.source), manual: fill(c.manual) };
    }
    return {
      ...p,
      source: { ...p.source, shortText: withResolvedFields(p.source.shortText, fields), longText: withResolvedFields(p.source.longText, fields) },
      overrides,
      conflicts,
    };
  });
}

/** What a writer reports about the texts it writes: the fields without value, and whether any text is formatted. */
export interface TextsReport {
  /** Labels of the fields without value, each once. */
  missing: string[];
  /** Some text has bold or a list. */
  formatted: boolean;
}

/** The report over the texts of an LV (its positions' Kurz- and Langtexte and the texts beside Gliederungspunkte). */
export function textsReport(texts: readonly string[], fields: TextFields): TextsReport {
  const missing = [...new Set(texts.flatMap((t) => missingTextFields(t, fields)))];
  return { missing, formatted: texts.some(hasTextFormatting) };
}

/** The texts of a position as its writer reads them (live value), for `textsReport`. */
export function positionTextsNow(p: Position): string[] {
  return [shortTextOf(p), String(longTextOf(p))];
}
