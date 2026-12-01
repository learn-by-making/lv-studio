import {
  kindOf,
  eur,
  fmt,
  hasQuantityAndPrice,
  isLumpSumOverRooms,
  isContingencyWithoutTotalPrice,
  longTextOf,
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
  countsInSum,
} from '@lv-studio/lv-model';
import { type DocumentInfo, PAGE_WIDTH, Page, render } from './document.js';
import { textWidth, wrap } from './metrics.js';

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
   * Extra document information entries (0042): the Wandler writes its marker
   * and the LV as a table here, so the PDF is read back without guessing.
   * Absent = the file is byte-for-byte what it was before this option existed.
   */
  info?: Readonly<Record<string, string>>;
  /**
   * Which kinds enter the sums (0047). Absent: the defaults — Bedarf ohne GP
   * and Wahl alternativ never, the rest in.
   */
  sumRule?: SumRule;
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
  title: PdfTitle;
  positions: Position[];
  sum: number;
  page: number;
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
}[] {
  const lines: { text: string; bold: boolean; size: number }[] = [];
  // The Positionsart as a word above the text („Bedarfsposition ohne GP",
  // „Alternativposition, Gruppe A"). A Grundposition and a Dokument (a text
  // block, 0047) say nothing.
  const kindWord = kindOf(position) === 'dokument' ? '' : positionKindWord(position);
  if (kindWord !== '') lines.push({ text: kindWord, bold: false, size: 8.5 });
  // „Zulage zu 01.0010", „Ausführung wie AB 01.0010" — current OZ, read by key.
  for (const reference of referenceLines(position, all)) {
    lines.push({ text: reference, bold: false, size: 8.5 });
  }
  const head = `${removed ? '(entfallen) ' : ''}${shortTextOf(position)}`;
  for (const line of wrap(head, width, true, 9.5))
    lines.push({ text: line, bold: true, size: 9.5 });
  for (const raw of String(longTextOf(position)).split(/\r?\n/)) {
    if (raw.trim() === '') continue;
    for (const line of wrap(raw, width, false, 9)) lines.push({ text: line, bold: false, size: 9 });
  }
  return lines;
}

export function buildLvPdf(
  titles: readonly PdfTitle[],
  positions: readonly Position[],
  options: PdfOptions,
): PdfResult {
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
    block('Aufstellendes Büro', cover.planer);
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

  for (const group of groups) {
    newPage('positions', group.title, false);
    carried = 0;
    group.page = page.number;
    page.text(LEFT, y - 6, `${group.title.oz}   ${group.title.name}`, { bold: true, size: 11 });
    y += 22;

    for (const position of group.positions) {
      const removed = position.flags.isRemoved === true;
      const lines = positionLines(position, textWidthAvailable, removed, positions);
      if (y + LINE_HEIGHT * Math.min(lines.length, 4) + 26 > limit) breakPage(group.title);

      // A Dokument (Vortext) is a text block in the LV order: no OZ printed.
      if (kindOf(position) !== 'dokument') {
        page.text(LEFT, y, position.oz, { bold: true, size: 9.5 });
      }
      lines.forEach((line, index) => {
        const last = index === lines.length - 1;
        if (index > 0 && y + LINE_HEIGHT + (last ? 28 : 0) > limit) breakPage(group.title);
        page.text(TEXT_X, y, line.text, { bold: line.bold, size: line.size });
        y += LINE_HEIGHT;
      });
      y += 13;

      // A Hinweistext and a Dokument are words only: no quantity, no price,
      // nothing in a sum. An Ausführungsbeschreibung has an OZ but no quantity
      // and no price either — „—", never 0 (0047).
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

    if (y + 30 > limit) breakPage(group.title);
    page.line(LEFT, y - 8, RIGHT, y - 8, { width: 0.5 });
    const sumLabel = `Summe ${group.title.oz} ${group.title.name}, netto`;
    if (prices) {
      page.text(TEXT_X, y + 8, sumLabel, { bold: true, size: 9.5 });
      page.text(RIGHT, y + 8, eur(group.sum), { bold: true, size: 9.5, align: 'right' });
    } else {
      // The label is wrapped so the line to write on keeps its length.
      wrap(sumLabel, 400 - TEXT_X, true, 9.5).forEach((line, index) => {
        if (index > 0) y += LINE_HEIGHT;
        page.text(TEXT_X, y + 8, line, { bold: true, size: 9.5 });
      });
      page.line(410, y + 9.5, RIGHT, y + 9.5, { dashed: true, width: 0.7 });
    }
    y += 24;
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
