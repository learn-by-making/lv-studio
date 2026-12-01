import type { SourceTable } from '@lv-studio/lv-model';
import type { PlanMeasurement } from './measure.js';
import type { SymbolCount } from './symbols.js';
import { cellNumber } from './count.js';

/**
 * The takeoff list: what was measured or counted on a plan, row by row, each
 * with its formula in words — handed to „Listen → LV" as a plain
 * `SourceTable`, the same shape `elementTable()` in modules/bim gives it.
 *
 * One table **per unit**: Listen → LV takes the unit from the heading of the
 * quantity column and leaves out (and names) a row without a value in it, so
 * m², m and Stk in one column would be a wrong unit on two of three kinds.
 * No position, no price — the list module does that.
 */

export interface MeasurementRow {
  art: 'Fläche' | 'Länge' | 'Anzahl';
  bezeichnung: string;
  raumnummer: string | null;
  raumname: string | null;
  menge: number;
  einheit: 'm²' | 'm' | 'Stk';
  formel: string;
  /** „07_Grundriss_EG_Vektor.pdf, Seite 1". */
  quelle: string;
}

export function rowFromMeasurement(
  m: Extract<PlanMeasurement, { ok: true }>,
  designation: string,
  source: string,
  room: { nummer: string | null; name: string | null } = { nummer: null, name: null },
): MeasurementRow {
  return {
    art: m.einheit === 'm²' ? 'Fläche' : 'Länge',
    bezeichnung: designation,
    raumnummer: room.nummer,
    raumname: room.name,
    menge: m.wert,
    einheit: m.einheit,
    formel: m.formel,
    quelle: source,
  };
}

export function rowsFromCount(
  counting: readonly SymbolCount[],
  source: string,
  page: number,
): MeasurementRow[] {
  return counting.map((z) => ({
    art: 'Anzahl',
    bezeichnung: z.symbol,
    raumnummer: z.raumnummer,
    raumname: z.raumname,
    menge: z.anzahl,
    einheit: 'Stk',
    formel: `${z.anzahl} × ${z.symbol} gezählt (gleiche Form), Seite ${page}${z.raumnummer ? `, in Raum ${z.raumnummer}` : ', in keinem eindeutigen Raum'}: ${z.kandidaten.join(', ')}`,
    quelle: source,
  }));
}

export interface MeasurementTable {
  einheit: 'm²' | 'm' | 'Stk';
  table: SourceTable;
  count: number;
  note: string;
}

const QUANTITY: Record<MeasurementRow['einheit'], string> = {
  'm²': 'Fläche [m²]',
  m: 'Länge [m]',
  Stk: 'Anzahl [Stk]',
};

export function measurementTables(
  lines: readonly MeasurementRow[],
  fileName: string,
): MeasurementTable[] {
  const out: MeasurementTable[] = [];
  for (const unit of ['m²', 'm', 'Stk'] as const) {
    const part = lines.filter((z) => z.einheit === unit);
    if (part.length === 0) continue;
    const header = [
      'Nr',
      'Bezeichnung',
      'Raumnummer',
      'Raumname',
      QUANTITY[unit],
      'Formel',
      'Quelle',
    ];
    const rows = part.map((z, i) => [
      String(i + 1),
      z.bezeichnung,
      z.raumnummer ?? '',
      z.raumname ?? '',
      unit === 'Stk' ? String(z.menge) : cellNumber(z.menge, unit === 'm²' ? 2 : 3),
      z.formel,
      z.quelle,
    ]);
    out.push({
      einheit: unit,
      table: { header, rows },
      count: part.length,
      note: `${part.length} × ${part[0]?.art} aus ${fileName} (Mengen aus PDF-Plan)`,
    });
  }
  return out;
}
