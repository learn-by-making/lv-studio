import {
  compareOz,
  fmt,
  formatFieldValue,
  type ManualChange,
  type OverridableField,
  overridableFields,
  type Position,
  type Room,
  round2,
  value,
} from '@lv-studio/lv-model';
import type { ProposalResult } from '@lv-studio/module-api';
import type { LogDetails } from './log.js';
import {
  kindFromProposal,
  kindAfterRegeneration,
  keepManualValue,
  type MergeOptions,
  markHistoryReplaced,
  withPriceLayer,
  positionFromProposal,
  takeSourceValue,
} from './merge.js';

/**
 * Updating an LV from a changed source list.
 *
 * The contract, in one place:
 *  - a position is matched by key, never by position in the list;
 *  - a manual value is never overwritten; if the source value under it changed,
 *    that is a conflict the planner decides;
 *  - a position whose rooms are all gone becomes "entfallen" (quantity 0) and
 *    stays in the LV, because a position that silently disappears takes its OZ
 *    and its history with it;
 *  - nothing is applied until the planner has seen the preview.
 */

/** German field labels. They end up in stored log text, so they live with the data. */
export const FIELD_LABEL: Record<OverridableField, string> = {
  shortText: 'Kurztext',
  longText: 'Langtext',
  quantity: 'Menge',
};

const ROOM_FIELD_LABEL = {
  floorArea: 'Fläche',
  perimeter: 'Umfang',
  height: 'LH',
  finishFloor: 'Boden',
  finishWall: 'Wand',
  finishCeiling: 'Decke',
  finishSkirting: 'Sockel',
  openingsRaw: 'Öffnungen',
  section: 'Bauabschnitt',
} as const;

type ComparedRoomField = keyof typeof ROOM_FIELD_LABEL;

export interface RoomFieldChange {
  field: string;
  before: string;
  after: string;
}

export interface RoomChange {
  id: string;
  name: string;
  fields: RoomFieldChange[];
}

export interface RoomDiff {
  added: Room[];
  removed: Room[];
  changed: RoomChange[];
  unchanged: number;
}

function showRoomField(field: ComparedRoomField, raw: unknown): string {
  if (field === 'floorArea' || field === 'perimeter' || field === 'height') {
    return raw == null ? 'fehlt' : fmt(raw as number);
  }
  return String(raw ?? '');
}

/** Diff two room lists by room id. Row order is irrelevant and deliberately ignored. */
export function diffRooms(before: readonly Room[], after: readonly Room[]): RoomDiff {
  const byIdBefore = new Map(before.map((r) => [r.id, r]));
  const byIdAfter = new Map(after.map((r) => [r.id, r]));

  const added = after.filter((r) => !byIdBefore.has(r.id));
  const removed = before.filter((r) => !byIdAfter.has(r.id));
  const changed: RoomChange[] = [];
  let unchanged = 0;

  for (const room of after) {
    const old = byIdBefore.get(room.id);
    if (!old) continue;
    const fields = (Object.keys(ROOM_FIELD_LABEL) as ComparedRoomField[])
      .filter((f) => old[f] !== room[f])
      .map((f) => ({
        field: ROOM_FIELD_LABEL[f],
        before: showRoomField(f, old[f]),
        after: showRoomField(f, room[f]),
      }));
    if (fields.length > 0) changed.push({ id: room.id, name: room.name, fields });
    else unchanged += 1;
  }

  return { added, removed, changed, unchanged };
}

export type EffectKind = 'changed' | 'removed' | 'new';

export interface PositionEffect {
  key: string;
  oz: string;
  shortText: string;
  kind: EffectKind;
  before: string;
  after: string;
  /** Which fields change, as a readable list. */
  fields: string;
}

export interface ConflictItem {
  /** `positionKey.field`, the id a decision is keyed by. */
  id: string;
  positionKey: string;
  field: OverridableField;
  oz: string;
  shortText: string;
  fieldLabel: string;
  /** The new value from the source. */
  sourceValue: string;
  /** The manual value standing in its way. */
  manualValue: string;
  /** The source value the manual value had replaced. */
  previousValue: string;
  reason: string;
  date: string;
  isText: boolean;
}

export interface UpdatePlan {
  rooms: RoomDiff;
  effects: PositionEffect[];
  conflicts: ConflictItem[];
}

function changedFields(position: Position, next: Position['source']): OverridableField[] {
  return overridableFields.filter((f) =>
    f === 'quantity'
      ? round2(position.source.quantity) !== round2(next.quantity)
      : position.source[f] !== next[f],
  );
}

/**
 * What a re-run would do, without doing it. Feeds the preview dialog; the
 * planner sees counts, lists and conflicts before anything is applied.
 */
export function planUpdate(
  positions: readonly Position[],
  roomsBefore: readonly Room[],
  roomsAfter: readonly Room[],
  result: ProposalResult,
  options: MergeOptions,
): UpdatePlan {
  const rooms = diffRooms(roomsBefore, roomsAfter);
  const proposals = new Map(result.proposals.map((p) => [p.key, p]));
  const effects: PositionEffect[] = [];
  const conflicts: ConflictItem[] = [];

  for (const position of positions) {
    if (position.manual) continue; // manual positions are not the module's business
    const proposal = proposals.get(position.key);

    if (!proposal) {
      if (!position.flags.isRemoved) {
        effects.push({
          key: position.key,
          oz: position.oz,
          shortText: value(position, 'shortText'),
          kind: 'removed',
          before: formatFieldValue(position, 'quantity', position.source.quantity),
          after: `${fmt(0)} ${position.unit}`,
          fields: 'keine Räume mehr',
        });
      }
      continue;
    }

    const next = {
      shortText: proposal.shortText,
      longText: proposal.longText,
      quantity: proposal.quantity,
    };
    const fields = changedFields(position, next);
    if (fields.length === 0) continue;

    effects.push({
      key: position.key,
      oz: position.oz,
      shortText: value(position, 'shortText'),
      kind: 'changed',
      before: formatFieldValue(position, 'quantity', position.source.quantity),
      after: formatFieldValue(position, 'quantity', next.quantity),
      fields: fields.map((f) => FIELD_LABEL[f]).join(', '),
    });

    for (const field of fields) {
      const override = position.overrides[field];
      if (!override) continue;
      conflicts.push({
        id: `${position.key}.${field}`,
        positionKey: position.key,
        field,
        oz: position.oz,
        shortText: value(position, 'shortText'),
        fieldLabel: FIELD_LABEL[field],
        sourceValue: formatFieldValue(position, field, next[field]),
        manualValue: formatFieldValue(position, field, override.value),
        previousValue: formatFieldValue(position, field, position.source[field]),
        reason: override.reason,
        date: override.date,
        isText: field !== 'quantity',
      });
    }
  }

  const known = new Set(positions.map((p) => p.key));
  for (const proposal of result.proposals) {
    if (known.has(proposal.key)) continue;
    const seated = positionFromProposal(proposal, options);
    effects.push({
      key: proposal.key,
      oz: seated.oz,
      shortText: proposal.shortText,
      kind: 'new',
      before: '—',
      after: `${fmt(proposal.quantity)} ${proposal.unit}`,
      fields: 'neue Position',
    });
  }

  return { rooms, effects, conflicts };
}

/** What the planner decided for one conflict. `defer` keeps it open and visible. */
export type Decision = 'source' | 'manual' | 'defer';

export interface AppliedUpdate {
  positions: Position[];
  manualHistory: ManualChange[];
  /** Expandable detail for the log entry. */
  details: LogDetails;
  /** Conflicts the planner left open. */
  openConflicts: number;
}

/**
 * Apply the update. Undecided conflicts are recorded as open rather than
 * resolved either way — guessing here would destroy either the planner's work
 * or the link to the source.
 */
export function applyUpdate(
  positions: readonly Position[],
  manualHistory: readonly ManualChange[],
  plan: UpdatePlan,
  result: ProposalResult,
  decisions: Readonly<Record<string, Decision>>,
  options: MergeOptions,
): AppliedUpdate {
  const proposals = new Map(result.proposals.map((p) => [p.key, p]));
  let history = [...manualHistory];
  const decisionRows: LogDetails['sections'][number]['rows'] = [];
  const out: Position[] = [];

  for (const position of positions) {
    if (position.manual) {
      out.push(position);
      continue;
    }
    const proposal = proposals.get(position.key);

    if (!proposal) {
      out.push({
        ...position,
        source: { ...position.source, quantity: 0 },
        contributions: [],
        skipped: [],
        changes: { quantity: { from: position.source.quantity, to: 0 } },
        flags: { isRemoved: true },
      });
      continue;
    }

    const next = {
      shortText: proposal.shortText,
      longText: proposal.longText,
      quantity: proposal.quantity,
    };
    const fields = changedFields(position, next);

    const { quantityMissing: _alt, ...withoutMarker } = position;
    let updated: Position = withPriceLayer(
      {
        ...withoutMarker,
        source: next,
        contributions: proposal.contributions,
        skipped: proposal.skipped,
        formula: proposal.formula,
        unitPrice: proposal.unitPrice,
        changes: Object.fromEntries(
          fields.map((f) => [f, { from: position.source[f], to: next[f] }]),
        ),
        flags: fields.length > 0 ? { isChanged: true } : {},
        ...(proposal.mengeFehlt ? { quantityMissing: true } : {}),
      },
      position,
    );
    // Positionsart (gbn/10): the generator's word, unless the planner chose one.
    {
      const {
        kind: _a,
        alternativeGroup: _w,
        alternativeRole: _r,
        withTotal: _g,
        kindSource: _q,
        kindConflict: _k,
        ...withoutKind
      } = updated;
      updated = kindAfterRegeneration({ ...withoutKind, ...kindFromProposal(proposal) }, position);
    }

    for (const field of fields) {
      const override = position.overrides[field];
      if (!override) continue;
      const decision = decisions[`${position.key}.${field}`] ?? 'defer';
      const label = `${position.oz} ${FIELD_LABEL[field]}`;
      const comparison = `Quelle ${formatFieldValue(position, field, next[field])} / Manuell ${formatFieldValue(position, field, override.value)}`;

      if (decision === 'source') {
        updated = takeSourceValue(updated, field);
        history = markHistoryReplaced(history, position.key, field, 'durch Quellwert ersetzt');
        decisionRows.push({
          kind: 'Konflikt',
          subject: label,
          before: comparison,
          after: 'neuer Quellwert übernommen',
        });
      } else if (decision === 'manual') {
        updated = keepManualValue(updated, field);
        decisionRows.push({
          kind: 'Konflikt',
          subject: label,
          before: comparison,
          after: 'manueller Wert behalten',
        });
      } else {
        updated = {
          ...updated,
          conflicts: {
            ...updated.conflicts,
            [field]: { source: next[field], manual: override.value },
          },
        };
        decisionRows.push({
          kind: 'Konflikt',
          subject: label,
          before: comparison,
          after: 'offen – später entscheiden',
        });
      }
    }

    // A field with no manual value left has nothing to keep unlocked.
    const unlocked = { ...updated.unlocked };
    for (const field of Object.keys(unlocked) as OverridableField[]) {
      if (!updated.overrides[field]) delete unlocked[field];
    }
    out.push({ ...updated, unlocked });
  }

  const known = new Set(positions.map((p) => p.key));
  for (const proposal of result.proposals) {
    if (known.has(proposal.key)) continue;
    out.push({ ...positionFromProposal(proposal, options), flags: { isNew: true } });
  }

  out.sort((a, b) => compareOz(a.oz, b.oz));

  const details: LogDetails = {
    sections: [
      {
        title: 'Räume',
        rows: [
          ...plan.rooms.added.map((r) => ({
            kind: 'neu',
            subject: `${r.id} ${r.name}`,
            before: '—',
            after: `${fmt(r.floorArea)} m², ${r.finishFloor}`,
          })),
          ...plan.rooms.changed.flatMap((r) =>
            r.fields.map((f) => ({
              kind: 'geändert',
              subject: `${r.id} ${r.name} · ${f.field}`,
              before: f.before,
              after: f.after,
            })),
          ),
          ...plan.rooms.removed.map((r) => ({
            kind: 'entfernt',
            subject: `${r.id} ${r.name}`,
            before: `${fmt(r.floorArea)} m²`,
            after: '—',
          })),
        ],
      },
      {
        title: 'Positionen',
        rows: plan.effects.map((e) => ({
          kind: e.kind === 'changed' ? 'geändert' : e.kind === 'new' ? 'neu' : 'entfallen',
          subject: `${e.oz} ${e.shortText}`,
          before: e.before,
          after: e.after,
        })),
      },
      ...(decisionRows.length > 0
        ? [{ title: 'Konflikte und Entscheidungen', rows: decisionRows }]
        : []),
    ],
  };

  return {
    positions: out,
    manualHistory: history,
    details,
    openConflicts: decisionRows.filter((r) => r.after.startsWith('offen')).length,
  };
}
