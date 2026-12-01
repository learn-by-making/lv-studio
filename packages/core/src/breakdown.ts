import {
  fmt,
  isLumpSumOverRooms,
  type Position,
  quantityOf,
  type SubjectKind,
  shortTextOf,
  subjectOf,
} from '@lv-studio/lv-model';

/**
 * Quantity breakdown export.
 *
 * This is the file a planner forwards when someone asks "where does that
 * quantity come from" — one row per room per position, with base, deduction and
 * result, so the number can be checked by hand.
 *
 * CSV rather than real xlsx on purpose: semicolon-separated with a BOM opens
 * directly in a German Excel, and it keeps a spreadsheet library (and its
 * license question) out of the dependency list. The export dialog therefore
 * calls it "Excel – Mengenermittlung (CSV)".
 */

const HEADER = [
  'OZ',
  'Kurztext',
  // One file holds rows about rooms and rows about doors, so the column is
  // named for both and a further column says which this row is.
  'Raum/Tür',
  'Bezug',
  'Bezeichnung',
  'Geschoss',
  'Rechenweg',
  'Basis',
  'Abzug',
  'Menge',
  'Einheit',
];

/** The German word for what a row is about, for the `Bezug` column. */
const SUBJECT_LABEL: Record<SubjectKind, string> = {
  raum: 'Raum',
  tuer: 'Tür',
  einbau: 'Einbau',
  bauteil: 'Bauteil',
};

function cell(value: string): string {
  return /[";\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
}

export function quantityBreakdownCsv(positions: readonly Position[]): string {
  // Component and section columns only when a row has one (gbn/13): a room list has neither,
  // and two always-empty columns would ask the reader what is missing.
  const withComponent = positions.some((p) =>
    p.contributions.some((c) => c.elementId !== undefined || c.section !== undefined),
  );
  const extra = (valueList: [string, string]): string[] => (withComponent ? valueList : []);
  const rows: string[] = [[...HEADER, ...extra(['Bauteil-ID', 'Bauabschnitt'])].join(';')];

  for (const position of positions) {
    if (position.flags.isRemoved) continue;
    const shortText = shortTextOf(position);

    if (position.contributions.length === 0) {
      // Manual and imported positions have no breakdown; the row still belongs
      // in the file so the sum matches the LV.
      rows.push(
        [
          position.oz,
          shortText,
          '',
          '',
          '',
          '',
          position.formula,
          '',
          '',
          fmt(quantityOf(position)),
          position.unit,
          ...extra(['', '']),
        ]
          .map(cell)
          .join(';'),
      );
      continue;
    }

    // For a lump sum the rooms are measured in the basis unit, not in `psch`.
    // Writing the position unit on those rows would label an area as a lump
    // sum; the formula names the basis, and the unit column stays empty.
    const lumpSum = isLumpSumOverRooms(position);

    for (const c of position.contributions) {
      rows.push(
        [
          position.oz,
          shortText,
          c.roomId,
          SUBJECT_LABEL[c.subjectKind],
          c.roomName,
          c.storey,
          position.formula,
          fmt(c.base),
          fmt(c.deduction),
          fmt(c.quantity),
          lumpSum ? '' : position.unit,
          ...extra([c.elementId ?? '', c.section ?? '']),
        ]
          .map(cell)
          .join(';'),
      );
    }

    rows.push(
      [
        position.oz,
        `${shortText} — ${lumpSum ? 'pauschal' : 'Summe'}`,
        '',
        SUBJECT_LABEL[subjectOf(position)],
        '',
        '',
        '',
        '',
        '',
        fmt(quantityOf(position)),
        position.unit,
        ...extra(['', '']),
      ]
        .map(cell)
        .join(';'),
    );
  }

  return `﻿${rows.join('\r\n')}\r\n`;
}

export function breakdownFileName(projectName: string): string {
  const base = projectName.trim().replace(/[^\wäöüÄÖÜß-]+/g, '_') || 'LV';
  return `${base}_Mengenermittlung.csv`;
}
