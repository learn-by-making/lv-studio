import {
  kindOf,
  eur,
  fmt,
  hasQuantityAndPrice,
  isLumpSumOverRooms,
  isContingencyWithoutTotalPrice,
  longTextOf,
  type OutlineText,
  outlineEntries,
  type Position,
  positionKindWord,
  quantityOf,
  round2,
  DEFAULT_SUM_RULE,
  type SumRule,
  shortTextOf,
  sumBreakdown,
  totalOf,
  referenceLines,
  withResolvedTextRefs,
  countsInSum,
  isFormattedText,
  listLead,
  resolveText,
} from '@lv-studio/lv-model';
import { type DocumentInfo, PAGE_WIDTH, Page, render } from './document.js';
import { type Segment, textWidth, wrap, wrapRuns } from './metrics.js';

/**
 * A bill of quantities as a printable PDF.
 *
 * The one output a planner can hand to someone who has no AVA software. Which
 * is also why it carries the things a printed LV is read for and a screen does
 * not need: a carry-over at the foot of every page, a summary per title, and a
 * page number on each sheet.
 *
 * Without prices it is the form a bidder fills in by hand: the same columns and
 * the same lines, with a dotted line wherever the priced LV prints an amount —
 * EP and GP per position, the carry-over, the sum per title and the totals.
 *
 * A quantity without a carry-over cannot be checked by hand, and checking by
 * hand is the whole reason this file exists.
 */

const LEFT = 56;
const RIGHT = 540;
const TEXT_X = 108;
const LINE_HEIGHT = 11.6;

export interface PdfTitle {
  oz: string;
  name: string;
}

export interface PdfOptions {
  projectName: string;
  /** Prices are a separate decision: an LV goes out blank or priced. */
  withPrices: boolean;
  /** VAT in percent, for the gross total. Only used with prices. */
  vat: number;
  /** Date on every sheet. Passed in, never read from the clock. */
  date: Date;
  /** What produced the file, for the PDF metadata. */
  producer: string;
  /** Include positions marked as removed. Off by default. */
  includeRemoved?: boolean;
  /**
   * The cover sheet, from the project's master data.
   *
   * Absent means no cover sheet at all — not an empty one. A sheet of labels
   * with nothing after them looks like a document somebody forgot to finish,
   * and this package has no business inventing the client's name.
   */
  cover?: PdfCover;
  /**
   * Extra document information entries: the Wandler writes its marker
   * and the LV as a table here, so the PDF is read back without guessing.
   * Absent = no extra entries; the rest of the file is the same byte for byte.
   */
  info?: Readonly<Record<string, string>>;
  /**
   * Which kinds enter the sums. Absent: the defaults — Bedarf ohne GP
   * and Wahl alternativ never, the rest in.
   */
  sumRule?: SumRule;
  /**
   * The texts beside Gliederungspunkte and at the start of the LV (`Project.outlineTexts`, GL.5). Each is
   * printed where it stands in the reading order (`outlineEntries`): above the next Gliederungspunkt
   * that is printed, the ones after the last behind the last sum on the same sheet. Absent: none.
   */
  outlineTexts?: readonly OutlineText[];
}

/**
 * What the cover sheet prints.
 *
 * Plain strings, already formatted: dates are German, addresses are lines. The
 * PDF knows how to lay out a page and nothing about what a Vergabenummer is.
 */
export interface PdfCover {
  bauvorhaben: string;
  bauort: string;
  gewerk: string;
  los: string;
  auftraggeber: string[];
  planer: string[];
  vergabenummer: string;
  vergabeart: string;
  angebotsfrist: string;
  ausfuehrung: string;
  /** Free text under the headings, e.g. the short description. */
  beschreibung?: string;
}

export interface PdfResult {
  bytes: Uint8Array;
  pages: number;
  /** Net total of what was printed, for the log. */
  net: number;
  /** Positions that had to be printed without a price. */
  unpriced: string[];
}

function germanDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${pad(date.getDate())}.${pad(date.getMonth() + 1)}.${date.getFullYear()}`;
}

interface Group {
  /** The texts beside Gliederungspunkte that stand before it in the reading order. */
  texts: string[];
  title: PdfTitle;
  positions: Position[];
  sum: number;
  page: number;
}

/** How far a list item moves in per level, its lead („•“, „2.“) hanging in front (NE12). */
const LIST_STEP = 12;

/** A line of a formatted text: its pieces in their weight, where it starts, a list item's lead in front. */
interface RichLine {
  segments: Segment[];
  x: number;
  lead: string | null;
  leadX: number;
  /** A little space before it: an empty paragraph stood there. */
  gap: boolean;
}

/**
 * A formatted text (NE12) as lines: paragraphs, bold inside a line, list items indented per level with their
 * lead; a reference with its OZ now. What the editor shows is what is printed.
 */
function richLines(text: string, width: number, size: number, all: readonly Position[], x0: number): RichLine[] {
  const out: RichLine[] = [];
  let gap = false;
  for (const block of resolveText(text, { positions: all })) {
    if (block.runs.every((r) => r.text.trim() === '')) {
      gap = out.length > 0;
      continue;
    }
    const indent = block.list ? block.level * LIST_STEP : 0;
    wrapRuns(block.runs, width - indent, size).forEach((segments, i) => {
      out.push({
        segments,
        x: x0 + indent,
        lead: i === 0 && block.list ? listLead({ ...block, level: 1 }).trim() : null,
        leadX: x0 + indent - LIST_STEP,
        gap: gap && i === 0,
      });
    });
    gap = false;
  }
  return out;
}

/** Draw one line of a formatted text at `y`. */
function drawRich(page: Page, line: RichLine, y: number, size: number): void {
  if (line.lead) page.text(line.leadX, y, line.lead, { size });
  let x = line.x;
  for (const seg of line.segments) {
    page.text(x, y, seg.text, { bold: seg.bold, size });
    x += textWidth(seg.text, seg.bold, size);
  }
}

/**
 * The lines a position prints: its short text in bold, then its long text.
 *
 * The source rooms are not repeated here — the breakdown CSV is where they
 * belong, and a long text already names them where the template says so.
 */
function positionLines(
  position: Position,
  width: number,
  removed: boolean,
  all: readonly Position[],
): {
  text: string;
  bold: boolean;
  size: number;
  rich?: RichLine;
}[] {
  const lines: { text: string; bold: boolean; size: number; rich?: RichLine }[] = [];
  // The Positionsart as a word above the text („Bedarfsposition ohne GP",
  // „Alternativposition, Gruppe A", „Text"). A Grundposition says nothing.
  const kindWord = positionKindWord(position);
  if (kindWord !== '') lines.push({ text: kindWord, bold: false, size: 8.5 });
  // „Zulage zu 01.0010", „Ausführung wie AB 01.0010" — current OZ, read by key.
  for (const reference of referenceLines(position, all)) {
    lines.push({ text: reference, bold: false, size: 8.5 });
  }
  const head = `${removed ? '(entfallen) ' : ''}${shortTextOf(position)}`;
  for (const line of wrap(head, width, true, 9.5))
    lines.push({ text: line, bold: true, size: 9.5 });
  const long = String(longTextOf(position));
  // A formatted long text (NE12, a text between positions) prints with its bold and its lists.
  if (isFormattedText(long)) {
    for (const rich of richLines(long, width, 9, all, TEXT_X)) lines.push({ text: '', bold: false, size: 9, rich });
    return lines;
  }
  for (const raw of long.split(/\r?\n/)) {
    if (raw.trim() === '') continue;
    for (const line of wrap(raw, width, false, 9)) lines.push({ text: line, bold: false, size: 9 });
  }
  return lines;
}

export function buildLvPdf(
  titles: readonly PdfTitle[],
  stored: readonly Position[],
  options: PdfOptions,
): PdfResult {
  // A reference in a text („Ausführung wie Pos. …“) is written with the OZ its target has now (NE11.1).
  const positions = withResolvedTextRefs(stored);
  const prices = options.withPrices;
  const sumRule = options.sumRule ?? DEFAULT_SUM_RULE;
  const date = germanDate(options.date);
  // One layout for both: the blank LV keeps the price columns, empty.
  const quantityX = 372;
  const textWidthAvailable = 372 - 38 - TEXT_X;
  const limit = 738;
  /** An amount, or nothing — `leader` then draws the dotted line to write on. */
  const amount = (value: number): string => (prices ? eur(value) : '');

  const groups: Group[] = titles
    .map((title) => ({
      texts: [] as string[],
      title,
      positions: positions.filter(
        (position) =>
          position.title === title.oz &&
          (options.includeRemoved === true || position.flags.isRemoved !== true),
      ),
      sum: 0,
      page: 0,
    }))
    .filter((group) => group.positions.length > 0);
  // Each text goes above the next printed Gliederungspunkt in the reading order; the rest after the last.
  const trailing: string[] = [];
  if (options.outlineTexts && options.outlineTexts.length > 0) {
    const printed = new Map(groups.map((g) => [g.title.oz, g]));
    let pending: string[] = [];
    const entries = outlineEntries({ titles: titles.map((t) => ({ key: t.oz, name: t.name })), outlineTexts: options.outlineTexts });
    for (const e of entries) {
      if (e.kind === 'text') pending.push(e.text.text);
      else if (printed.has(e.title.key)) {
        printed.get(e.title.key)?.texts.push(...pending);
        pending = [];
      }
    }
    trailing.push(...pending);
  }

  const pages: Page[] = [];
  // Seeded with a page so the type is never „maybe": the first `newPage`
  // replaces it before anything is drawn.
  let page: Page = new Page(0);
  let y = 0;
  let carried = 0;
  const unpriced: string[] = [];

  /**
   * The cover sheet.
   *
   * Every line is omitted when its value is empty, so the sheet is shorter for
   * a project that said less rather than being a form with gaps in it.
   */
  const coverSheetPage = (cover: PdfCover): Page => {
    const sheet = new Page(0);
    let at = 150;

    sheet.text(PAGE_WIDTH / 2, 96, 'Leistungsverzeichnis', {
      bold: true,
      size: 16,
      align: 'center',
    });
    if (cover.gewerk !== '') {
      sheet.text(PAGE_WIDTH / 2, 118, cover.gewerk, { size: 11, align: 'center' });
    }
    sheet.line(LEFT, 134, RIGHT, 134, { width: 0.8 });

    const block = (label: string, lines: readonly string[]) => {
      const content = lines.filter((line) => line.trim() !== '');
      if (content.length === 0) return;
      sheet.text(LEFT, at, label, { size: 7.5, muted: true });
      at += 13;
      for (const line of content) {
        sheet.text(LEFT, at, line, { size: 10 });
        at += 13;
      }
      at += 10;
    };

    block('Bauvorhaben', [cover.bauvorhaben, cover.bauort, cover.los]);
    block('Auftraggeber', cover.auftraggeber);
    block('Ersteller', cover.planer);
    block('Vergabe', [
      cover.vergabenummer === '' ? '' : `Vergabenummer ${cover.vergabenummer}`,
      cover.vergabeart,
    ]);
    block('Termine', [
      cover.angebotsfrist === '' ? '' : `Angebotsfrist ${cover.angebotsfrist}`,
      cover.ausfuehrung === '' ? '' : `Ausführung ${cover.ausfuehrung}`,
    ]);

    if (cover.beschreibung && cover.beschreibung.trim() !== '') {
      sheet.text(LEFT, at, 'Kurzbeschreibung', { size: 7.5, muted: true });
      at += 13;
      for (const paragraph of cover.beschreibung.split('\n')) {
        for (const line of wrap(paragraph, RIGHT - LEFT, false, 9)) {
          sheet.text(LEFT, at, line, { size: 9 });
          at += 12;
        }
      }
    }

    sheet.text(LEFT, 810, germanDate(options.date), { size: 8, muted: true });
    sheet.text(RIGHT, 810, prices ? 'mit Preisen' : 'ohne Preise', {
      size: 8,
      muted: true,
      align: 'right',
    });
    return sheet;
  };

  const header = (mode: 'positions' | 'summary', title?: PdfTitle) => {
    page.text(
      PAGE_WIDTH / 2,
      60,
      prices ? 'Leistungsverzeichnis mit Preisen' : 'Leistungsverzeichnis ohne Preise',
      { bold: true, size: 9, align: 'center' },
    );
    page.text(LEFT, 80, options.projectName, { bold: true, size: 8.5 });
    page.line(LEFT, 86, RIGHT, 86, { width: 0.8 });
    if (mode === 'summary') page.text(LEFT, 100, 'Zusammenstellung', { bold: true, size: 8.5 });
    if (mode === 'positions' && title) {
      page.text(LEFT + 12, 116, title.oz, { size: 8.5 });
      page.text(LEFT + 52, 116, title.name, { size: 8.5 });
    }
    page.text(RIGHT, 116, 'Alle Beträge in EUR, netto', { size: 8.5, align: 'right' });

    const head = 148;
    page.text(LEFT, head, 'OZ', { size: 7.5, muted: true });
    if (mode === 'summary') {
      page.text(TEXT_X, head, 'Titel', { size: 7.5, muted: true });
      page.text(440, head, 'Seite', { size: 7.5, muted: true });
      page.text(RIGHT, head, 'Summe', { size: 7.5, muted: true, align: 'right' });
    } else {
      page.text(TEXT_X, head, 'Leistungsbeschreibung', { size: 7.5, muted: true });
      page.text(quantityX, head, 'Menge / Einheit', { size: 7.5, muted: true, align: 'right' });
      page.text(398, head, 'EP', { size: 7.5, muted: true });
      page.text(RIGHT, head, 'GP', { size: 7.5, muted: true, align: 'right' });
    }
    page.line(LEFT, 153, RIGHT, 153, { width: 0.8 });
  };

  // The cover sheet goes first, before any position page exists, so the page
  // numbering of everything behind it is unaffected by whether there is one.
  if (options.cover) pages.push(coverSheetPage(options.cover));

  const newPage = (mode: 'positions' | 'summary', title?: PdfTitle, carry = false) => {
    page = new Page(pages.length + 1);
    pages.push(page);
    header(mode, title);
    y = 178;
    if (carry) {
      page.leader('Übertrag', TEXT_X, RIGHT, y, amount(carried), { size: 9 });
      y += 18;
    }
  };

  const breakPage = (title: PdfTitle) => {
    // The carry-over is what makes a printed LV checkable by hand: without it
    // the next page's figures stand on nothing.
    page.leader('Übertrag', RIGHT - 170, RIGHT, 756, amount(carried), { size: 9 });
    newPage('positions', title, true);
  };

  /**
   * A text beside Gliederungspunkte: no OZ, its paragraphs in the text column, an empty line between
   * paragraphs kept as a little space. A sheet that runs full goes on on the next one.
   */
  const printText = (text: string, title?: PdfTitle) => {
    // A formatted text, or one with a field or a reference (NE12): bold, lists and the words it resolves to.
    if (text.includes('{{')) {
      const rich = richLines(text, RIGHT - TEXT_X, 9, positions, TEXT_X);
      if (rich.length === 0) return;
      for (const line of rich) {
        if (line.gap) y += 5;
        if (y + LINE_HEIGHT > limit) newPage('positions', title, false);
        drawRich(page, line, y, 9);
        y += LINE_HEIGHT;
      }
      y += 12;
      return;
    }
    const paragraphs = text.split(/\r?\n/);
    const lines: { text: string; gap: boolean }[] = [];
    let gap = false;
    for (const raw of paragraphs) {
      if (raw.trim() === '') {
        gap = lines.length > 0;
        continue;
      }
      wrap(raw, RIGHT - TEXT_X, false, 9).forEach((line, i) => {
        lines.push({ text: line, gap: gap && i === 0 });
      });
      gap = false;
    }
    // An empty text is the planner's draft: the printed LV has nothing to say for it.
    if (lines.length === 0) return;
    for (const line of lines) {
      if (line.gap) y += 5;
      if (y + LINE_HEIGHT > limit) newPage('positions', title, false);
      page.text(TEXT_X, y, line.text, { size: 9 });
      y += LINE_HEIGHT;
    }
    y += 12;
  };

  /**
   * „Summe <OZ> <Name>, netto“ with its amount (or the line to write on) under a rule. `title` is the
   * Gliederungspunkt a page break repeats in the head.
   */
  const printSum = (oz: string, name: string, value: number, title?: PdfTitle) => {
    if (y + 30 > limit) {
      if (title) breakPage(title);
      else newPage('positions', undefined, false);
    }
    page.line(LEFT, y - 8, RIGHT, y - 8, { width: 0.5 });
    const sumLabel = `Summe ${oz} ${name}, netto`;
    if (prices) {
      page.text(TEXT_X, y + 8, sumLabel, { bold: true, size: 9.5 });
      page.text(RIGHT, y + 8, eur(value), { bold: true, size: 9.5, align: 'right' });
    } else {
      // The label is wrapped so the line to write on keeps its length.
      wrap(sumLabel, 400 - TEXT_X, true, 9.5).forEach((line, index) => {
        if (index > 0) y += LINE_HEIGHT;
        page.text(TEXT_X, y + 8, line, { bold: true, size: 9.5 });
      });
      page.line(410, y + 9.5, RIGHT, y + 9.5, { dashed: true, width: 0.7 });
    }
    y += 24;
  };

  // The Gliederungspunkte above the printed ones (NE1.5): each gets its sum after the last printed one in it.
  const names = new Map(titles.map((t) => [t.oz, t.name]));
  const ancestors = (oz: string): string[] => {
    const parts = oz.split('.');
    return parts.slice(1).map((_, i) => parts.slice(0, parts.length - 1 - i).join('.'));
  };
  const under = (parent: string, oz: string) => oz === parent || oz.startsWith(`${parent}.`);

  for (const [index, group] of groups.entries()) {
    newPage('positions', group.title, false);
    carried = 0;
    for (const text of group.texts) printText(text, group.title);
    group.page = page.number;
    page.text(LEFT, y - 6, `${group.title.oz}   ${group.title.name}`, { bold: true, size: 11 });
    y += 22;

    for (const position of group.positions) {
      const removed = position.flags.isRemoved === true;
      const lines = positionLines(position, textWidthAvailable, removed, positions);
      if (y + LINE_HEIGHT * Math.min(lines.length, 4) + 26 > limit) breakPage(group.title);

      page.text(LEFT, y, position.oz, { bold: true, size: 9.5 });
      lines.forEach((line, index) => {
        const last = index === lines.length - 1;
        if (index > 0 && y + LINE_HEIGHT + (last ? 28 : 0) > limit) breakPage(group.title);
        if (line.rich) drawRich(page, line.rich, y, line.size);
        else page.text(TEXT_X, y, line.text, { bold: line.bold, size: line.size });
        y += LINE_HEIGHT;
      });
      y += 13;

      // A text is words only: no quantity, no price,
      // nothing in a sum. An Ausführungsbeschreibung has an OZ but no quantity
      // and no price either — „—", never 0.
      if (!hasQuantityAndPrice(position)) {
        if (kindOf(position) === 'ausfuehrungsbeschreibung') {
          page.text(quantityX, y, '—', { size: 9, align: 'right' });
          y += 22;
        } else {
          y += 9;
        }
        continue;
      }

      const quantity = quantityOf(position);
      page.text(quantityX, y, `${fmt(quantity)} ${position.unit}`, {
        bold: true,
        size: 9,
        align: 'right',
      });

      // A lump sum says what it covers, the same way the breakdown does.
      if (isLumpSumOverRooms(position)) {
        const basis = round2(position.contributions.reduce((sum, row) => sum + row.quantity, 0));
        page.text(
          TEXT_X,
          y,
          `Grundlage: ${fmt(basis)} aus ${position.contributions.length} Räumen`,
          {
            size: 8,
            muted: true,
          },
        );
      }

      const counts = countsInSum(position, sumRule);
      if (prices) {
        const line = totalOf(position);
        if (position.unitPrice == null) {
          page.text(380, y, 'ohne Preis', { size: 8.5, muted: true });
          if (!removed) unpriced.push(position.oz);
        } else {
          page.leader('EP', 380, 440, y, eur(position.unitPrice), { size: 9 });
          const gp = isContingencyWithoutTotalPrice(position)
            ? 'ohne GP'
            : removed || line == null
              ? '—'
              : eur(line);
          page.leader('GP', 452, RIGHT, y, gp, { size: 9 });
          if (!removed && line != null && counts) {
            carried = round2(carried + line);
            group.sum = round2(group.sum + line);
          }
        }
      } else if (!removed) {
        // The lines the bidder writes on. „ohne GP" is printed: that is the
        // planner's statement about the position, not the bidder's.
        const gp = isContingencyWithoutTotalPrice(position) ? 'ohne GP' : '';
        page.leader('EP', 380, 440, y, '', { size: 9 });
        page.leader('GP', 452, RIGHT, y, gp, { size: 9 });
      }
      // A GP the sum leaves out says so in words, not by its absence.
      if (!removed && !counts && !isContingencyWithoutTotalPrice(position)) {
        y += 11;
        page.text(TEXT_X, y, 'GP nicht in der Summe', { size: 8, muted: true });
      }
      y += 22;
    }

    printSum(group.title.oz, group.title.name, group.sum, group.title);
    if (prices) {
      // Each kind's share of the title, inside the sum and kept out of it.
      const breakdown = sumBreakdown(group.positions, sumRule);
      for (const sentence of [breakdown.ofWhich, breakdown.notInSum]) {
        if (sentence === '') continue;
        for (const row of wrap(sentence, RIGHT - TEXT_X, false, 8)) {
          if (y + 12 > limit) breakPage(group.title);
          page.text(TEXT_X, y, row, { size: 8, muted: true });
          y += 11;
        }
      }
    }
    // Every Gliederungspunkt above that ends here: its sum, the deepest first (NE1.5).
    const next = groups[index + 1]?.title.oz;
    for (const parent of ancestors(group.title.oz)) {
      if (next !== undefined && under(parent, next)) break;
      const name = names.get(parent);
      if (name === undefined) continue;
      const sum = round2(groups.filter((g) => under(parent, g.title.oz)).reduce((s, g) => s + g.sum, 0));
      y += 6;
      printSum(parent, name, sum);
    }
  }

  // A text at the end of the LV stands behind the last sum, on the same sheet (10.12.2026); a
  // sheet that runs full goes on on the next one.
  if (trailing.length > 0) {
    if (groups.length === 0) newPage('positions', undefined, false);
    else y += 12;
    for (const text of trailing) printText(text);
  }

  // The summary sheet: one line per title, then the totals.
  newPage('summary', undefined, false);
  y = 176;
  for (const group of groups) {
    if (y > 700) {
      newPage('summary', undefined, false);
      y = 176;
    }
    page.text(LEFT, y, group.title.oz, { bold: true, size: 9 });
    page.text(TEXT_X, y, group.title.name, { bold: true, size: 9 });
    page.text(440, y, String(group.page), { size: 7.5, muted: true });
    if (prices) {
      const value = eur(group.sum);
      page.line(470, y + 1.5, RIGHT - textWidth(value, true, 9.5) - 3, y + 1.5, {
        dashed: true,
        width: 0.7,
      });
      page.text(RIGHT, y, value, { bold: true, size: 9.5, align: 'right' });
    } else {
      page.line(470, y + 1.5, RIGHT, y + 1.5, { dashed: true, width: 0.7 });
    }
    y += 28;
  }

  const net = round2(groups.reduce((sum, group) => sum + group.sum, 0));
  {
    if (y > 640) {
      newPage('summary', undefined, false);
      y = 176;
    }
    const vatAmount = round2((net * options.vat) / 100);
    page.text(LEFT, y, 'Gesamtsumme', { bold: true, size: 11 });
    y += 30;
    const row = (label: string, value: number, bold: boolean) => {
      page.text(395, y, label, { bold, size: 9.5, align: 'right' });
      const text = amount(value);
      page.line(400, y + 1.5, RIGHT - textWidth(text, bold, 9.5) - 3, y + 1.5, {
        dashed: true,
        width: 0.7,
      });
      page.text(RIGHT, y, text, { bold, size: 9.5, align: 'right' });
      y += 28;
    };
    row('Gesamtsumme, netto', net, true);
    row(`zzgl. MwSt. ${fmt(options.vat)} %`, vatAmount, false);
    page.line(RIGHT - 190, y - 16, RIGHT, y - 16, { width: 0.6 });
    row('Gesamtsumme, brutto', round2(net + vatAmount), true);
    const breakdown = sumBreakdown(
      groups.flatMap((g) => g.positions),
      sumRule,
    );
    // The shares per kind are amounts: only where amounts are printed.
    for (const sentence of prices ? [breakdown.ofWhich, breakdown.notInSum] : []) {
      if (sentence === '') continue;
      for (const row of wrap(sentence, RIGHT - LEFT, false, 8.5)) {
        page.text(LEFT, y, row, { size: 8.5 });
        y += 12;
      }
    }
  }

  for (const sheet of pages) {
    sheet.line(LEFT, 794, RIGHT, 794, { width: 0.8 });
    sheet.text(LEFT, 810, options.projectName, { size: 8, muted: true });
    sheet.text(RIGHT, 810, `${date} · Seite ${sheet.number}`, {
      bold: true,
      size: 8,
      align: 'right',
    });
  }

  const info: DocumentInfo = {
    title: `Leistungsverzeichnis ${options.projectName}`,
    producer: options.producer,
    ...(options.info ? { extra: options.info } : {}),
  };
  return { bytes: render(pages, info), pages: pages.length, net, unpriced };
}
