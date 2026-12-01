/**
 * The own-block preview in the finished LV's numbers (0043): which OZ each
 * proposal would get, in which title it lands, and whether it is new, would
 * update an existing generated position, or meets a manual value.
 *
 * It runs the **same core merge** the `lv` block runs (`generateInto` +
 * `carryManual`) on a copy of the open Spur's LV — nothing is written, no
 * state changes. Positions of other generators in that LV are kept as they are
 * and claim their numbers first, so the block's proposals are seated around
 * them the way the next run would seat them.
 *
 * Without an open LV there is nothing to number against: the rows carry the
 * title-qualified numbers the block proposes („01 · 0010") and say so.
 */
import { carryManual, generateInto } from '@lv-studio/core';
import {
  kindOf,
  compareOz,
  type Position,
  type PositionKind,
  type Title,
} from '@lv-studio/lv-model';
import type { ProposalResult } from '@lv-studio/module-api';

export type OzStatus = 'neu' | 'aktualisiert' | 'unveraendert' | 'konflikt' | 'entfernt';

export const OZ_STATUS_TEXT: Readonly<Record<OzStatus, string>> = {
  neu: 'neu',
  aktualisiert: 'aktualisiert eine erzeugte Position',
  unveraendert: 'unverändert',
  konflikt: 'Konflikt mit manuellem Wert',
  entfernt: 'vom Planer entfernt — bleibt entfernt',
};

export interface OzRow {
  key: string;
  /** The OZ the position would get, or „01 · 0010" without an open LV. */
  oz: string;
  titleKey: string;
  titleName: string;
  shortText: string;
  quantity: number;
  quantityMissing: boolean;
  unit: string;
  kind: PositionKind;
  status: OzStatus;
  /** What changes or conflicts, in words; empty when nothing does. */
  reason: string;
}

export interface OzPreview {
  /** True when an open LV was the basis. */
  withLv: boolean;
  rows: OzRow[];
  hint: string;
}

const FIELD: Record<string, string> = {
  shortText: 'Kurztext',
  longText: 'Langtext',
  quantity: 'Menge',
};

function titleName(titles: readonly Title[], key: string, fallback: string): string {
  return titles.find((t) => t.key === key)?.name ?? fallback;
}

/**
 * Where the proposals of one own block would land in `lv`. `blockPraefix`
 * (`eigen:<id>:`) marks the positions this block generated before, so they
 * are replaced by the new proposals rather than counted twice.
 */
export function ozPreview(
  result: ProposalResult,
  lv: { titles: readonly Title[]; positions: readonly Position[] } | null,
  blockPrefix: string,
): OzPreview {
  const blockTitle = new Map(result.titles.map((t) => [t.key, t.name]));
  if (!lv || lv.positions.length === 0) {
    return {
      withLv: false,
      hint:
        'Kein LV offen: Titel · Positionsnummer, wie der Baustein sie vorschlägt. Die OZ wird beim Übernehmen vergeben.',
      rows: result.proposals.map((p) => ({
        key: p.key,
        oz: `${p.titleKey} · ${p.positionNumber}`,
        titleKey: p.titleKey,
        titleName: blockTitle.get(p.titleKey) ?? p.titleName,
        shortText: p.shortText,
        quantity: p.quantity,
        quantityMissing: p.mengeFehlt === true,
        unit: p.unit,
        kind: p.positionsart ?? 'normal',
        status: 'neu',
        reason: '',
      })),
    };
  }

  const created = generateInto(result, { moduleKey: 'eigen' });
  const other = lv.positions.filter(
    (p) => p.manual !== true && p.deleted === undefined && !p.key.startsWith(blockPrefix),
  );
  const title = [...lv.titles];
  for (const t of created.titles) if (!title.some((x) => x.key === t.key)) title.push({ ...t });
  const copy = carryManual(
    // Other generators' positions first: they hold their numbers.
    { titles: title, positions: [...other, ...created.positions] },
    lv.positions,
    lv.titles,
  );
  const before = new Map(lv.positions.map((p) => [p.key, p]));
  const after = new Map(copy.positions.map((p) => [p.key, p]));

  const rows: OzRow[] = result.proposals.map((v) => {
    const p = after.get(v.key) as Position;
    const old = before.get(v.key);
    let status: OzStatus = 'neu';
    let reason = '';
    if (old) {
      const conflicts = [
        ...Object.keys(p.conflicts)
          .filter((f) => !(f in old.conflicts))
          .map((f) => FIELD[f] ?? f),
        ...(p.kindConflict && !old.kindConflict ? ['Positionsart'] : []),
        ...(p.priceConflict && !old.priceConflict ? ['Einheitspreis'] : []),
      ];
      const geaendert = [
        ...(['shortText', 'longText', 'quantity'] as const)
          .filter((f) => String(old.source[f]) !== String(p.source[f]))
          .map((f) => FIELD[f] as string),
        ...(old.unit !== p.unit ? ['Einheit'] : []),
        ...(kindOf(old) !== kindOf(p) ? ['Positionsart'] : []),
      ];
      if (old.deleted) {
        status = 'entfernt';
      } else if (conflicts.length > 0) {
        status = 'konflikt';
        reason = `manueller Wert bleibt, Quelle anders: ${conflicts.join(', ')}`;
      } else if (geaendert.length > 0) {
        status = 'aktualisiert';
        reason = `ändert ${geaendert.join(', ')}`;
      } else {
        status = 'unveraendert';
      }
    }
    return {
      key: v.key,
      oz: p.oz,
      titleKey: p.title,
      titleName: titleName(copy.titles, p.title, v.titleName),
      shortText: v.shortText,
      quantity: v.quantity,
      quantityMissing: v.mengeFehlt === true,
      unit: v.unit,
      kind: kindOf(p),
      status,
      reason: reason,
    };
  });
  rows.sort((a, b) => compareOz(a.oz, b.oz));
  const count = (s: OzStatus) => rows.filter((z) => z.status === s).length;
  return {
    withLv: true,
    rows,
    hint: `Im offenen LV: ${count('neu')} neu, ${count('aktualisiert')} aktualisiert, ${count('unveraendert')} unverändert, ${count('konflikt')} mit Konflikt${count('entfernt') ? `, ${count('entfernt')} entfernt` : ''}. Nichts ist übernommen — das geschieht beim nächsten Lauf der Kette.`,
  };
}
