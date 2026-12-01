import { fmt, parseDe, round2, type SourceTable } from '@lv-studio/lv-model';
import type { PositionProposal, ProposalResult, Warning } from '@lv-studio/module-api';
import type { ComponentMapping, QuantityColumn } from './columns.js';
import { type FactorTable, factorFor } from './factors.js';

/**
 * One takeoff, several services.
 *
 * A row is a component. Each quantity column on it becomes its own position in
 * its own unit, because concrete in m³ and formwork in m² are different work at
 * different prices. Where a quantity covers several parts that are billed
 * differently — the two faces of a wall — it is divided and each part gets its
 * own position.
 *
 * Three things it refuses to do:
 *
 * **It invents no factor.** A derived column (m³ from m² and a thickness) is
 * calculated only where the planner's factor table has a value. No value means
 * the row is left out of that position **with a reason**, never multiplied by
 * something plausible.
 *
 * **It divides nothing silently.** Equal parts is a placeholder, it is marked
 * as one, and the calculation path says so in words.
 *
 * **It makes nothing zero.** An empty cell is a missing quantity, not 0,00.
 */

export interface DerivedColumn {
  /** What the position is called. */
  label: string;
  /** Billing unit of the result, e.g. `m³`. */
  unit: string;
  /** The quantity column it is derived from, by heading. */
  from: string;
  /** The property column whose value selects the factor, e.g. the designation. */
  by: string;
  /** Factor per distinct value of `by`. */
  factors: FactorTable;
  /** How the factor enters the calculation path: „Dicke". */
  factorLabel: string;
  /** Unit of the factor itself, for the text: `m`. */
  factorUnit: string;
}

export interface QuantityFanSettings {
  mapping: ComponentMapping;
  derived: DerivedColumn[];
  /** Title the positions land in. */
  titleKey?: string;
  titleName?: string;
}

interface ComponentRow {
  id: string;
  values: Record<string, string>;
  /** Index in the table, for an id nobody gave. */
  index: number;
}

function readRows(table: SourceTable, mapping: ComponentMapping): ComponentRow[] {
  const at = new Map(table.header.map((heading, index) => [heading, index]));
  return table.rows
    .map((raw, index) => {
      const values: Record<string, string> = {};
      for (const [heading, column] of at) values[heading] = (raw[column] ?? '').trim();
      const own = mapping.id === '' ? '' : (values[mapping.id] ?? '');
      return { id: own === '' ? `Zeile ${index + 1}` : own, values, index };
    })
    .filter((row) => Object.values(row.values).some((value) => value !== ''));
}

/** The property values that make two components *different* positions. */
function identityOf(
  row: ComponentRow,
  mapping: ComponentMapping,
  except: readonly string[],
): string {
  return mapping.groupBy
    .filter((property) => !except.includes(property))
    .map((property) => `${property}=${row.values[property] ?? ''}`)
    .join('|');
}

/** What the grouping values say, for the short text: `EG · SB2`. */
function groupLabel(
  row: ComponentRow,
  mapping: ComponentMapping,
  except: readonly string[],
): string {
  return mapping.groupBy
    .filter((property) => !except.includes(property))
    .map((property) => row.values[property] ?? '')
    .filter((value) => value !== '')
    .join(' · ');
}

/**
 * The long text of a position, from what the **whole group** shares.
 *
 * A property that differs between the components in a position is left out
 * rather than shown with the first row's value: a position covering walls in
 * three storeys must not say „Geschoss: KG". If the planner wants it in the
 * text, they group by it, and then it is true.
 */
function describe(
  members: readonly ComponentRow[],
  mapping: ComponentMapping,
  except: readonly string[],
): string {
  const first = members[0];
  if (!first) return '';
  return mapping.properties
    .filter((property) => !except.includes(property))
    .map((property) => {
      const value = first.values[property] ?? '';
      if (value === '') return '';
      const shared = members.every((row) => (row.values[property] ?? '') === value);
      return shared ? `${property}: ${value}` : '';
    })
    .filter((line) => line !== '')
    .join('\n');
}

/**
 * A factor as it is used: at least two decimals, and every further decimal it
 * has. `fmt()` rounds to two, which turned 0,175 into „0,18" in a calculation
 * path whose numbers were multiplied by 0,175.
 */
const FACTOR = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 6,
});

function factorText(value: number): string {
  return FACTOR.format(value);
}

/**
 * The part line of a long text. A position holds all pieces with the same part
 * value; when they came from different part columns (inner and outer face both
 * SB2), every column is named — naming the first would call outer faces inner.
 */
function partLine(pieces: readonly Piece[], part: string): string {
  if (part === '') return '';
  const columns = [...new Set(pieces.map((piece) => piece.partColumn))];
  return `${columns.join(' / ')}: ${part}`;
}

function pad(value: number, width: number): string {
  return String(value).padStart(width, '0');
}

interface Piece {
  /** Quantity for this row and this part. */
  quantity: number;
  /** The property value describing the part, or `''` when undivided. */
  part: string;
  /** The property column the part came from. */
  partColumn: string;
}

/**
 * One row and one quantity column into its pieces.
 *
 * Undivided: one piece. Divided: one per part, each carrying the share and the
 * property value that describes it.
 */
function piecesOf(row: ComponentRow, quantity: QuantityColumn): Piece[] | null {
  const raw = parseDe(row.values[quantity.column] ?? '');
  if (raw == null) return null;

  if (quantity.parts.length <= 1) {
    const part = quantity.parts[0];
    return [
      {
        quantity: round2(raw),
        part: part === undefined ? '' : (row.values[part] ?? ''),
        partColumn: part ?? '',
      },
    ];
  }

  const shares = quantity.shares ?? quantity.parts.map(() => 1 / quantity.parts.length);
  return quantity.parts.map((part, index) => ({
    quantity: round2(raw * (shares[index] ?? 0)),
    part: row.values[part] ?? '',
    partColumn: part,
  }));
}

function shareText(quantity: QuantityColumn): string {
  if (quantity.parts.length <= 1) return '';
  if (quantity.shares) {
    return ` × Anteil ${quantity.shares.map((share) => fmt(round2(share * 100))).join(' / ')} %`;
  }
  return ` ÷ ${quantity.parts.length} (gleichmäßig, vom Planer zu bestätigen)`;
}

/**
 * Turn a component list into positions.
 *
 * The grouping is the same idea „Listen → LV" uses: components whose describing
 * properties are identical become one position with a summed quantity. What is
 * different is that this happens **once per quantity column**, so one row
 * reaches several positions in several units.
 */
export function generateQuantityFan(
  table: SourceTable,
  settings: QuantityFanSettings,
  moduleKey = 'mengenfaecher',
): ProposalResult {
  const { mapping } = settings;
  const titleKey = settings.titleKey ?? '01';
  const titleName = settings.titleName ?? 'Bauteile';
  const rows = readRows(table, mapping);
  const warnings: Warning[] = [];
  const proposals: PositionProposal[] = [];

  if (rows.length === 0) {
    warnings.push({
      kind: 'leer',
      text: 'Die Liste enthält keine Zeilen',
      hint: 'Ohne Zeilen entstehen keine Positionen.',
    });
    return { titles: [], proposals, warnings };
  }

  let numbered = 0;

  for (const quantity of settings.mapping.quantities) {
    if (quantity.unit === '') {
      warnings.push({
        kind: 'einheit',
        text: `Spalte „${quantity.column}“ hat keine Einheit`,
        hint: 'Ohne Einheit lässt sich die Menge nicht abrechnen. Die Spalte wird übersprungen, bis eine Einheit eingetragen ist.',
      });
      continue;
    }

    if (quantity.parts.length > 1 && !quantity.confirmed) {
      warnings.push({
        kind: 'aufteilung',
        text: `„${quantity.label}“ wird auf ${quantity.parts.length} Teile verteilt — vom Planer zu bestätigen`,
        hint: quantity.shares
          ? `Anteile ${quantity.shares.map((share) => fmt(round2(share * 100))).join(' / ')} %. Die Aufteilung steht im Rechenweg jeder Position.`
          : 'Gleichmäßig geteilt, weil niemand etwas anderes gesagt hat. Bei einem Bauteil mit ungleichen Teilen stimmt das nicht — Anteile eintragen oder die Liste je Teil führen.',
      });
    }

    const groups = new Map<string, { rows: ComponentRow[]; piece: Piece }[]>();
    const skipped: string[] = [];

    for (const row of rows) {
      const pieces = piecesOf(row, quantity);
      if (pieces === null) {
        skipped.push(`${row.id} (${quantity.label} fehlt)`);
        continue;
      }
      for (const piece of pieces) {
        if (quantity.parts.length > 1 && piece.part === '') {
          skipped.push(`${row.id} (${piece.partColumn} fehlt)`);
          continue;
        }
        const key = `${identityOf(row, mapping, quantity.parts)}|teil=${piece.part}`;
        const bucket = groups.get(key) ?? [];
        bucket.push({ rows: [row], piece });
        groups.set(key, bucket);
      }
    }

    [...groups.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true }))
      .forEach(([, members]) => {
        const first = members[0];
        if (!first) return;
        const total = round2(members.reduce((sum, entry) => sum + entry.piece.quantity, 0));
        const part = first.piece.part;
        numbered += 1;

        const rows_ = members.map((entry) => entry.rows[0] as ComponentRow);
        const description = describe(rows_, mapping, quantity.parts);
        const group = groupLabel(rows_[0] as ComponentRow, mapping, quantity.parts);
        proposals.push({
          key: `${moduleKey}:${quantity.column}:${numbered}`,
          titleKey,
          titleName,
          positionNumber: pad(numbered * 10, 4),
          unit: quantity.unit,
          shortText: [quantity.label, part, group].filter((entry) => entry !== '').join(', '),
          longText: [
            description,
            partLine(
              members.map((entry) => entry.piece),
              part,
            ),
          ]
            .filter((line) => line !== '')
            .join('\n'),
          quantity: total,
          // A list carries no prices, and a derived one carries none either.
          unitPrice: null,
          contributions: members.map((entry) => ({
            subjectKind: 'einbau' as const,
            roomId: (entry.rows[0] as ComponentRow).id,
            // Divided: say which part the row is, so the inner and the outer
            // face of one wall are two rows a reader can tell apart.
            roomName:
              part === ''
                ? quantity.label
                : quantity.parts.length > 1
                  ? `${quantity.label} · ${entry.piece.partColumn}: ${part}`
                  : `${quantity.label} · ${part}`,
            storey: '',
            floorArea: null,
            perimeter: null,
            height: null,
            effectiveHeight: null,
            base: entry.piece.quantity,
            deduction: 0,
            quantity: entry.piece.quantity,
          })),
          skipped: [...new Set(skipped)],
          formula: `${quantity.label} = Spalte „${quantity.column}“${shareText(quantity)}`,
        });
      });
  }

  // ----------------------------------------------------------- derived ----
  for (const derived of settings.derived) {
    const source = mapping.quantities.find((entry) => entry.column === derived.from);
    if (!source) continue;

    const groups = new Map<string, { row: ComponentRow; quantity: number }[]>();
    const skipped: string[] = [];

    for (const row of rows) {
      const raw = parseDe(row.values[derived.from] ?? '');
      if (raw == null) {
        skipped.push(`${row.id} (${source.label} fehlt)`);
        continue;
      }
      const designation = row.values[derived.by] ?? '';
      const factor = factorFor(derived.factors, designation);
      if (factor == null) {
        // The honest outcome: no factor, no quantity. Multiplying by something
        // plausible is how a cubic metre comes out wrong and nobody notices.
        skipped.push(`${row.id} (${derived.factorLabel} für „${designation || '—'}“ fehlt)`);
        continue;
      }
      // Always separated by designation, whatever the planner grouped by: the
      // factor differs, so merging them would put one text on two thicknesses.
      const key = `${identityOf(row, mapping, [])}|b=${designation}`;
      const bucket = groups.get(key) ?? [];
      bucket.push({ row, quantity: round2(raw * factor) });
      groups.set(key, bucket);
    }

    const open = derived.factors.filter((entry) => entry.factor.value == null);
    if (open.length > 0) {
      warnings.push({
        kind: 'faktor',
        text: `${derived.label}: ${open.length} Bezeichnung(en) ohne ${derived.factorLabel}`,
        hint: `Betrifft ${open
          .slice(0, 6)
          .map((entry) => `${entry.value} (${entry.count} Zeilen)`)
          .join(
            ', ',
          )}. Diese Zeilen bleiben in „${derived.label}“ offen — es wird nichts geschätzt.`,
      });
    }

    const unconfirmed = derived.factors.filter(
      (entry) => entry.factor.value != null && !entry.factor.confirmed,
    );
    if (unconfirmed.length > 0) {
      warnings.push({
        kind: 'faktorUnbestaetigt',
        text: `${derived.label}: ${unconfirmed.length} ${derived.factorLabel}-Wert(e) noch nicht bestätigt`,
        hint: `Aus der Bezeichnung gelesen, nicht aus dem Modell: ${unconfirmed
          .slice(0, 4)
          .map((entry) => `${entry.value} → ${entry.reading}`)
          .join('; ')}.`,
      });
    }

    [...groups.entries()]
      .sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true }))
      .forEach(([, members]) => {
        const first = members[0];
        if (!first) return;
        const total = round2(members.reduce((sum, entry) => sum + entry.quantity, 0));
        const designation = first.row.values[derived.by] ?? '';
        const factor = factorFor(derived.factors, designation) ?? 0;
        numbered += 1;

        proposals.push({
          key: `${moduleKey}:${derived.label}:${numbered}`,
          titleKey,
          titleName,
          positionNumber: pad(numbered * 10, 4),
          unit: derived.unit,
          shortText: [derived.label, designation, groupLabel(first.row, mapping, [derived.by])]
            .filter((entry) => entry !== '')
            .join(', '),
          longText: describe(
            members.map((entry) => entry.row),
            mapping,
            [],
          ),
          quantity: total,
          unitPrice: null,
          contributions: members.map((entry) => ({
            subjectKind: 'einbau' as const,
            roomId: entry.row.id,
            roomName: `${derived.label} · ${designation}`,
            storey: '',
            floorArea: null,
            perimeter: null,
            height: null,
            effectiveHeight: null,
            base: entry.quantity,
            deduction: 0,
            quantity: entry.quantity,
          })),
          skipped: [...new Set(skipped)],
          // The factor is in the calculation path, with where it came from.
          formula: `${derived.label} = Spalte „${derived.from}“ × ${derived.factorLabel} ${factorText(
            factor,
          )} ${derived.factorUnit} (aus „${designation}“)`,
        });
      });
  }

  return {
    titles: proposals.length > 0 ? [{ key: titleKey, name: titleName }] : [],
    proposals,
    warnings,
  };
}
