/**
 * The LV as rows: shared by the Excel and the Word export.
 *
 * Neither is GAEB, and both say so in their first lines. A missing quantity is
 * the word „fehlt", a missing price an empty cell — never 0. The Positionsart
 * is written as the word a printed LV uses (`positionsartWort`), because these
 * formats can carry it and the unvalidated GAEB export cannot (0025).
 * A kind without quantity and price (Ausführungsbeschreibung, Hinweistext,
 * Dokument — 0047) has „—" in the quantity, never 0 and never „fehlt"; a GP
 * the sum leaves out says so in words (`gpVermerk`), and the references
 * („Zulage zu …", „Ausführung wie AB …") are written with current OZ.
 */

import {
  kindOf,
  hasQuantityAndPrice,
  isContingencyWithoutTotalPrice,
  longTextOf,
  quantityMissing,
  type Position,
  positionKindWord,
  quantityOf,
  shortTextOf,
  type Title,
  totalOf,
  referenceLines,
  countsInSum,
} from '@lv-studio/lv-model';

export interface LvData {
  /** Project or LV name for the head. */
  name: string;
  titles: readonly Title[];
  positions: readonly Position[];
}

export interface LvExportOptions {
  /** Long texts in their own column / paragraph. Default true. */
  langtexte?: boolean;
  /** `mit`: EP and GP filled where known; `ohne`: empty price columns (to be filled). Default `ohne`. */
  preise?: 'mit' | 'ohne';
}

export interface LvRow {
  art: 'titel' | 'position';
  oz: string;
  kurztext: string;
  langtext: string;
  /** `null` = missing (shown „fehlt"), never 0. */
  menge: number | null;
  einheit: string;
  ep: number | null;
  gp: number | null;
  positionsart: string;
  /** `false` for an Ausführungsbeschreibung and text elements: quantity „—", no price (0047). */
  mitMengeUndPreis: boolean;
  /** A Dokument (Vortext): a text block, no OZ semantics. */
  dokument: boolean;
  /** „ohne GP" (Bedarf ohne GP), „nicht in der Summe" (e.g. Wahl alternativ) or `''`. */
  gpVermerk: string;
  /** „Zulage zu 01.0010 · Ausführung wie AB 01.0100", or `''`. */
  verweis: string;
}

/** Titles in their order, each followed by its live positions in OZ order. */
export function lvRows(lv: LvData): LvRow[] {
  const live = lv.positions.filter((p) => !p.flags.isRemoved);
  const sorted = [...live].sort((a, b) => a.oz.localeCompare(b.oz, 'de', { numeric: true }));
  const titleRow = [...lv.titles];
  for (const p of sorted) {
    if (!titleRow.some((t) => t.key === p.title)) titleRow.push({ key: p.title, name: '' });
  }
  const out: LvRow[] = [];
  for (const t of titleRow) {
    const inTitle = sorted.filter((p) => p.title === t.key);
    out.push({
      art: 'titel',
      oz: t.key,
      kurztext: t.name || t.key,
      langtext: '',
      menge: null,
      einheit: '',
      ep: null,
      gp: null,
      positionsart: '',
      mitMengeUndPreis: false,
      dokument: false,
      gpVermerk: '',
      verweis: '',
    });
    for (const p of inTitle) {
      const withPart = hasQuantityAndPrice(p);
      out.push({
        art: 'position',
        oz: p.oz,
        kurztext: shortTextOf(p),
        langtext: longTextOf(p),
        menge: !withPart || quantityMissing(p) ? null : quantityOf(p),
        einheit: withPart ? p.unit : '',
        ep: withPart ? p.unitPrice : null,
        gp: totalOf(p),
        positionsart: positionKindWord(p),
        mitMengeUndPreis: withPart,
        dokument: kindOf(p) === 'dokument',
        gpVermerk: !withPart
          ? ''
          : isContingencyWithoutTotalPrice(p)
            ? 'ohne GP'
            : countsInSum(p)
              ? ''
              : 'nicht in der Summe',
        verweis: referenceLines(p, lv.positions).join(' · '),
      });
    }
  }
  return out;
}

/** The quantity cell as text: „—" for a kind without quantity, „fehlt" when missing, else the number. */
export function quantityCell(
  z: Pick<LvRow, 'menge' | 'mitMengeUndPreis'>,
  number: (n: number) => string,
): string {
  if (!z.mitMengeUndPreis) return '—';
  return z.menge == null ? 'fehlt' : number(z.menge);
}

export const NO_GAEB_HINT =
  'Kein GAEB: diese Datei ist ein Arbeitsstand aus LV-Studio und ersetzt keine GAEB-Datei.';
