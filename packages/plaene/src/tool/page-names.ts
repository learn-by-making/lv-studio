import { type XlsxWriteSheet, writeXlsx } from '@lv-studio/datei';
import type { PageModel } from '../view/types.js';
import type { PageRect } from './comment.js';
import type { MarkingState } from './history.js';
import type { PagePlan, PlanSource } from './page-plan.js';
import { hasArea } from './region.js';
import type { PdfTextItem } from './text-select.js';

/**
 * Seiten benennen (PW11): page names and bookmarks read from the title block. On one page the planner draws a field
 * each for the Plannummer, the Titel and (if there is one) the Index; the text inside these fields is read on every
 * page of the same size and gives each page a proposed name, which she confirms or changes before it is applied.
 * Pure: the viewer hands in each page's text runs (pdf.js's text content, `fieldRunsOfPdfJs`, or the own vector
 * model, `fieldRunsOfModel`) and its box; the proposal, its misses in words, the name and the Planliste come back.
 *
 * **Where the names live.** Beside the pages, keyed by the page of the file they were read on (`MarkingState.pageNames`),
 * with the fields (`MarkingState.nameFields`): undo covers both, the marking file (version 4) carries both. Because
 * a name is keyed by its source page, it follows its page through the working copy of „Seiten bearbeiten“ (turn,
 * delete, reorder, insert another PDF's named pages) without being moved: `namedPlan` fills the plan's `name` from each
 * page's own document when the new PDF is written (bookmarks and page labels, `writePagePlan`), and `planMarkings`
 * carries the names to the pages' new numbers in the new marking file.
 *
 * **Never a guessed name.** A page whose Plannummer or Titel field holds no text, a page of another size and a page
 * without any text (a scan) get no name; each is named with its reason. An empty Index field is no miss: the Index
 * can be empty (a first issue).
 */

/** The three fields of the title block, in the order they are drawn. */
export type NameFieldKind = 'plannummer' | 'titel' | 'index';
export const NAME_FIELD_KINDS: readonly NameFieldKind[] = ['plannummer', 'titel', 'index'];
/** The fields in words, as the planner reads them (also in the sentences of the misses). */
export const NAME_FIELD_WORD: Readonly<Record<NameFieldKind, string>> = { plannummer: 'Plannummer', titel: 'Titel', index: 'Index' };
/** The fields a name needs: without text in one of them a page stays without a name. */
const NEEDED: readonly NameFieldKind[] = ['plannummer', 'titel'];

/** The fields drawn on one page (page units, normalised), and that page's box: they are read on every page of its size. */
export interface NameFields {
  /** The page they were drawn on (1-based). */
  seite: number;
  /** That page's box (pdf.js's `view`: the visible box, page units). */
  box: PageRect;
  plannummer?: PageRect;
  titel?: PageRect;
  index?: PageRect;
}

/** A page's name and the parts it was made of (as read or as the planner typed them). */
export interface PageName {
  seite: number;
  /** The name: the bookmark and the page label in a new PDF. Never empty. */
  name: string;
  plannummer?: string;
  titel?: string;
  index?: string;
}

/* ---------- the name ---------- */

const clean = (s: string | null | undefined): string => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * The one way a page name is made of its parts: „<Plannummer> <Titel>“, and „ · Index <x>“ when there is an index
 * („A-5-GR-EG-001 Grundriss Erdgeschoss · Index a“). Without a Plannummer and a Titel there is no name (`''`): an
 * index alone names nothing. The planner can change the name freely afterwards.
 */
export function composePageName(parts: { plannummer?: string | null; titel?: string | null; index?: string | null }): string {
  const head = [clean(parts.plannummer), clean(parts.titel)].filter((x) => x !== '').join(' ');
  if (head === '') return '';
  const index = clean(parts.index);
  return index === '' ? head : `${head} · Index ${index}`;
}

/* ---------- text in a field ---------- */

/** A run of text in page units, in any direction: where its baseline starts, its direction (a unit vector), its advance and its height. */
export interface FieldRun {
  text: string;
  x: number;
  y: number;
  dx: number;
  dy: number;
  width: number;
  height: number;
}

/** A run without a width of its own: half the height per character, about the average letter. */
const guessedWidth = (text: string, height: number): number => [...text].length * height * 0.5;

/** The runs of pdf.js's text items (page units, y up), in any direction; items without text or without a direction are left out. */
export function fieldRunsOfPdfJs(items: readonly PdfTextItem[]): FieldRun[] {
  const out: FieldRun[] = [];
  for (const it of items) {
    const t = it.transform;
    const text = it.str ?? '';
    if (!t || t.length < 6 || text === '') continue;
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = t;
    const len = Math.hypot(a, b);
    if (!(len > 0) || ![e, f].every(Number.isFinite)) continue;
    const height = typeof it.height === 'number' && it.height > 0 ? it.height : Math.hypot(c, d);
    if (!(height > 0)) continue;
    const width = typeof it.width === 'number' && it.width > 0 ? it.width : guessedWidth(text, height);
    out.push({ text, x: e, y: f, dx: a / len, dy: b / len, width, height });
  }
  return out;
}

/** The runs of the own vector model of a page (`planView`): the same reading, from LV-Studio's own PDF reader. */
export function fieldRunsOfModel(model: Pick<PageModel, 'texte'>): FieldRun[] {
  return model.texte
    .filter((t) => t.text !== '' && t.groesse > 0)
    .map((t) => {
      const rad = (t.winkel * Math.PI) / 180;
      return { text: t.text, x: t.x, y: t.y, dx: Math.cos(rad), dy: Math.sin(rad), width: t.breite ?? guessedWidth(t.text, t.groesse), height: t.groesse };
    });
}

const normal = (r: PageRect): PageRect => ({ x0: Math.min(r.x0, r.x1), y0: Math.min(r.y0, r.y1), x1: Math.max(r.x0, r.x1), y1: Math.max(r.y0, r.y1) });

/** A piece of a run inside the field: its characters, where it starts and ends along the text and where its baseline lies across. */
interface Piece {
  text: string;
  /** Start and end of the piece's characters on the run's baseline. */
  from: { x: number; y: number };
  to: { x: number; y: number };
  dx: number;
  dy: number;
  height: number;
}

/**
 * The text inside a field: every character whose middle lies in the rectangle (the characters of a run share its
 * advance evenly, so a run that crosses the field's edge gives only its part inside), in reading order — lines from
 * top to bottom in the text's own direction, each from its start — the runs of a line joined by a space where there
 * is a gap, the lines by a space; whitespace collapsed, trimmed. `''` when nothing lies inside.
 */
export function textInField(runs: readonly FieldRun[], rect: PageRect): string {
  const r = normal(rect);
  const inside = (x: number, y: number) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
  const pieces: Piece[] = [];
  for (const run of runs) {
    const chars = [...run.text];
    const step = run.width / chars.length;
    // the middle of a character: half its advance along, a third of the height above the baseline
    const up = { x: -run.dy * run.height * 0.35, y: run.dx * run.height * 0.35 };
    let start = -1;
    const close = (end: number) => {
      if (start < 0) return;
      const at = (k: number) => ({ x: run.x + run.dx * step * k, y: run.y + run.dy * step * k });
      pieces.push({ text: chars.slice(start, end).join(''), from: at(start), to: at(end), dx: run.dx, dy: run.dy, height: run.height });
      start = -1;
    };
    chars.forEach((_, i) => {
      const mx = run.x + run.dx * step * (i + 0.5) + up.x;
      const my = run.y + run.dy * step * (i + 0.5) + up.y;
      if (inside(mx, my)) {
        if (start < 0) start = i;
      } else close(i);
    });
    close(chars.length);
  }
  const shown = pieces.filter((p) => p.text.trim() !== '');
  if (shown.length === 0) return '';
  // the reading frame: the direction of the longest piece
  const main = shown.reduce((a, b) => ([...b.text].length > [...a.text].length ? b : a));
  const along = (p: { x: number; y: number }) => p.x * main.dx + p.y * main.dy;
  const across = (p: { x: number; y: number }) => -p.x * main.dy + p.y * main.dx;
  const lines: { across: number; height: number; pieces: Piece[] }[] = [];
  for (const p of [...shown].sort((a, b) => across(b.from) - across(a.from))) {
    const line = lines.find((l) => Math.abs(l.across - across(p.from)) <= Math.min(l.height, p.height) * 0.5);
    if (line) {
      line.pieces.push(p);
      line.height = Math.max(line.height, p.height);
    } else lines.push({ across: across(p.from), height: p.height, pieces: [p] });
  }
  const text = lines
    .map((l) => {
      const sorted = [...l.pieces].sort((a, b) => along(a.from) - along(b.from));
      let out = '';
      let end: number | null = null;
      for (const p of sorted) {
        if (end !== null && along(p.from) - end > p.height * 0.15) out += ' ';
        out += p.text;
        end = along(p.to);
      }
      return out;
    })
    .join(' ');
  return clean(text);
}

/* ---------- the pages of one size ---------- */

const MM_PER_PT = 25.4 / 72;
const mm = (pt: number): number => Math.round(pt * MM_PER_PT);

/** A box's size in millimetres, „594 × 420 mm“. */
export const boxSizeWords = (b: PageRect): string => `${mm(Math.abs(b.x1 - b.x0))} × ${mm(Math.abs(b.y1 - b.y0))} mm`;

/** Whether two boxes have the same size (within 2 page units or 0,2 %: the same paper written twice). */
export function sameSize(a: PageRect, b: PageRect): boolean {
  const close = (u: number, v: number) => Math.abs(u - v) <= Math.max(2, Math.abs(u) * 0.002);
  return close(Math.abs(a.x1 - a.x0), Math.abs(b.x1 - b.x0)) && close(Math.abs(a.y1 - a.y0), Math.abs(b.y1 - b.y0));
}

/**
 * The fields where they lie on a page with the box `box`: moved by the difference of the boxes' corners (a page whose
 * box starts elsewhere has its title block there too); `null` when the page has another size.
 */
export function fieldsOnPage(fields: NameFields, box: PageRect): Partial<Record<NameFieldKind, PageRect>> | null {
  if (!sameSize(fields.box, box)) return null;
  const a = normal(fields.box);
  const b = normal(box);
  const dx = b.x0 - a.x0;
  const dy = b.y0 - a.y0;
  const out: Partial<Record<NameFieldKind, PageRect>> = {};
  for (const k of NAME_FIELD_KINDS) {
    const f = fields[k];
    if (f) out[k] = { x0: f.x0 + dx, y0: f.y0 + dy, x1: f.x1 + dx, y1: f.y1 + dy };
  }
  return out;
}

/** Whether the fields are enough to read names: a Plannummer and a Titel. */
export const fieldsReady = (f: NameFields | undefined): f is NameFields & { plannummer: PageRect; titel: PageRect } => f?.plannummer !== undefined && f.titel !== undefined;

/* ---------- the proposal ---------- */

/** One page as the viewer read it: its box and its text runs (`null`: it could not be read). */
export interface NamePage {
  seite: number;
  box: PageRect | null;
  runs: readonly FieldRun[] | null;
  /** The runs are recognised text of a scan (PW15): the row says „erkannt, nicht geprüft“. */
  erkannt?: boolean;
}

/** A row of the proposal, the planner's to change before it is applied. */
export interface NameRow {
  seite: number;
  plannummer: string;
  titel: string;
  index: string;
  /** The page's name; `''`: none. */
  name: string;
  /** The planner typed the name herself: a change of a part leaves it. */
  byHand: boolean;
  /** Why the page got no name from the reading, in words („kein Text im Feld „Plannummer““), or `null`. */
  problem: string | null;
  /** Read from recognised text of a scan (PW15): „erkannt, nicht geprüft“ until the planner applies it. */
  erkannt?: true;
}

/** What a page without any text is told (a scan, not yet read by the text recognition of the second file, PW15). */
export const NO_TEXT_ON_PAGE = 'Die Seite hat keinen Text; ein Scan lässt sich erst nach der Texterkennung lesen.';

const emptyFields = (kinds: readonly NameFieldKind[]): string =>
  kinds.length === 1 ? `kein Text im Feld „${NAME_FIELD_WORD[kinds[0] as NameFieldKind]}“` : `kein Text in den Feldern ${kinds.map((k) => `„${NAME_FIELD_WORD[k]}“`).join(' und ')}`;

/**
 * The proposal for every page: the text of each field on the pages of the fields' size, and the name made of it
 * (`composePageName`). A page of another size, a page without any text, a page that could not be read and a page whose
 * Plannummer or Titel field is empty keep an empty name and say why. `null` when the fields are not enough to read
 * (no Plannummer or no Titel field).
 */
export function proposeNames(pages: readonly NamePage[], fields: NameFields | undefined): NameRow[] | null {
  if (!fieldsReady(fields)) return null;
  return pages.map((p): NameRow => {
    const row: NameRow = { seite: p.seite, plannummer: '', titel: '', index: '', name: '', byHand: false, problem: null, ...(p.erkannt ? { erkannt: true as const } : {}) };
    if (!p.box || !p.runs) return { ...row, problem: 'die Seite ließ sich nicht lesen.' };
    const on = fieldsOnPage(fields, p.box);
    if (!on) return { ...row, problem: `andere Seitengröße (${boxSizeWords(p.box)} statt ${boxSizeWords(fields.box)}); nicht gelesen.` };
    if (p.runs.every((r) => r.text.trim() === '')) return { ...row, problem: NO_TEXT_ON_PAGE };
    const read = { plannummer: '', titel: '', index: '' };
    for (const k of NAME_FIELD_KINDS) {
      const rect = on[k];
      if (rect) read[k] = textInField(p.runs, rect);
    }
    const missing = NEEDED.filter((k) => read[k] === '');
    if (missing.length > 0) return { ...row, ...read, problem: `${emptyFields(missing)}.` };
    return { ...row, ...read, name: composePageName(read) };
  });
}

/** The rows' misses as sentences: „Seite 4: kein Text im Feld „Plannummer“.“ */
export const nameMisses = (rows: readonly NameRow[]): string[] => rows.flatMap((r) => (r.problem ? [`Seite ${r.seite}: ${r.problem}`] : []));

/**
 * The rows with the names applied before: a page that has a name keeps it and its parts (the planner may have typed
 * them), the reading's reason stays beside it. Pages without a name keep the proposal.
 */
export function rowsWithNames(rows: readonly NameRow[], names: readonly PageName[] | undefined): NameRow[] {
  return rows.map((r) => {
    const n = names?.find((x) => x.seite === r.seite);
    if (!n) return r;
    const parts = { plannummer: n.plannummer ?? '', titel: n.titel ?? '', index: n.index ?? '' };
    return { ...r, ...parts, name: n.name, byHand: n.name !== composePageName(parts) };
  });
}

/** A row changed by the planner: a part (the name follows unless she typed it) or the name itself. */
export function editNameRow(row: NameRow, field: NameFieldKind | 'name', value: string): NameRow {
  if (field === 'name') return { ...row, name: value, byHand: clean(value) !== '' };
  const next = { ...row, [field]: value };
  return row.byHand ? next : { ...next, name: composePageName(next) };
}

/** The names the rows give: each row with a name (trimmed), with its parts where it has them. */
export function namesFromRows(rows: readonly NameRow[]): PageName[] {
  return rows.flatMap((r) => {
    const name = clean(r.name);
    if (name === '') return [];
    const n: PageName = { seite: r.seite, name };
    for (const k of NAME_FIELD_KINDS) {
      const v = clean(r[k]);
      if (v !== '') n[k] = v;
    }
    return [n];
  });
}

/* ---------- in the marking state ---------- */

/** The state with `names` as its page names (one per page, by page; none: no names). */
export function withPageNames(s: MarkingState, names: readonly PageName[]): MarkingState {
  const byPage = new Map<number, PageName>();
  for (const n of names) if (clean(n.name) !== '' && !byPage.has(n.seite)) byPage.set(n.seite, n);
  if (byPage.size === 0) {
    if (s.pageNames === undefined) return s;
    const { pageNames: _, ...without } = s;
    return without;
  }
  return { ...s, pageNames: [...byPage.values()].sort((a, b) => a.seite - b.seite) };
}

/** The name of page `page` of the state's PDF, or `null`. */
export const pageNameOf = (s: MarkingState | null | undefined, page: number): string | null => s?.pageNames?.find((n) => n.seite === page)?.name ?? null;

/**
 * The state with field `kind` drawn as `rect` on page `seite` whose box is `box`. Fields of a page of another size
 * are dropped: the fields always belong to one size.
 */
export function withNameField(s: MarkingState, kind: NameFieldKind, rect: PageRect, seite: number, box: PageRect): MarkingState {
  const before = s.nameFields && sameSize(s.nameFields.box, box) ? fieldsOnPage(s.nameFields, box) : null;
  const fields: NameFields = { seite, box: normal(box), ...(before ?? {}), [kind]: normal(rect) };
  return { ...s, nameFields: fields };
}

/** The state without field `kind` (the last field gone: no fields). */
export function withoutNameField(s: MarkingState, kind: NameFieldKind): MarkingState {
  const f = s.nameFields;
  if (!f?.[kind]) return s;
  const rest: NameFields = { seite: f.seite, box: f.box };
  for (const k of NAME_FIELD_KINDS) {
    const r = f[k];
    if (k !== kind && r) rest[k] = r;
  }
  if (NAME_FIELD_KINDS.every((k) => rest[k] === undefined)) {
    const { nameFields: __, ...without } = s;
    return without;
  }
  return { ...s, nameFields: rest };
}

/** Whether a field rectangle can be read (it has area). */
export const fieldHasArea = (r: PageRect): boolean => hasArea(normal(r));

/**
 * The plan with each page's name from its own document (`PlanSource.state`), for the new PDF's bookmarks and page
 * labels. A name the plan already carries stays.
 */
export function namedPlan(plan: PagePlan, sources: readonly PlanSource[]): PagePlan {
  const byDoc = new Map(sources.map((s) => [s.id, s.state]));
  let changed = false;
  const out = plan.map((p) => {
    if (p.name !== undefined) return p;
    const name = pageNameOf(byDoc.get(p.doc), p.page);
    if (name === null) return p;
    changed = true;
    return { ...p, name };
  });
  return changed ? out : plan;
}

/* ---------- the Planliste ---------- */

/**
 * The headings of the Planliste, as the register's reader of a plan list (`planListFromTable` in
 * `register/plan-list.ts`) knows them: Plannummer, Index and Titel by their first synonym, so the list goes back into
 * the register's comparison as it is; then the page, the name and the file, which the reader passes over.
 */
export const PLAN_LIST_HEADINGS = ['Plannummer', 'Index', 'Titel', 'Seite', 'Seitenname', 'Datei'] as const;

/** The Planliste's rows: one per named page, in page order; a part not known stays empty (`null`), never guessed. */
export function planListRows(names: readonly PageName[], fileName: string): (string | number | null)[][] {
  return [...names].sort((a, b) => a.seite - b.seite).map((n) => [n.plannummer ?? null, n.index ?? null, n.titel ?? null, n.seite, n.name, fileName]);
}

/** The Planliste as an Excel workbook: one sheet „Planliste“, the headings in its first row. */
export function planListXlsx(names: readonly PageName[], fileName: string): Uint8Array {
  const sheet: XlsxWriteSheet = { name: 'Planliste', zeilen: [[...PLAN_LIST_HEADINGS], ...planListRows(names, fileName)] };
  return writeXlsx([sheet]);
}

/** „Grundriss EG_Planliste.xlsx“. */
export const planListName = (pdfName: string): string => `${pdfName.replace(/\.pdf$/i, '')}_Planliste.xlsx`;
