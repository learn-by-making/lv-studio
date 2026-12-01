import { changesSince } from '@lv-studio/archive';
import {
  compareOz,
  type OutputRecord,
  POSITION_KIND_LABEL,
  type Position,
  type PositionKind,
} from '@lv-studio/lv-model';
import { avaFingerprint } from './fingerprint.js';
import type { ExchangeProcess, AvaFingerprint, LvVersion } from './types.js';

/**
 * What the AVA does not know yet: the LV now against the Fassung of the last
 * dispatch.
 *
 * Matching is by OZ, because that is the identity the AVA sees — a renumbered
 * position reads as one removed and one added, which is exactly what it is for
 * the receiving program. Menge, Einheit and Kurztext come from `changesSince`
 * of `packages/archive` (the same comparison every output uses); Positionsart
 * and Langtext are this module's additions.
 */

export type ChangeField = 'Menge' | 'Einheit' | 'Kurztext' | 'Langtext' | 'Positionsart';

export interface Change {
  art: 'neu' | 'entfallen' | 'geaendert';
  oz: string;
  kurztext: string;
  felder: ChangeField[];
  /** Readable before/after per field (the long text only as „geändert“). */
  vorher: Partial<Record<ChangeField, string>>;
  nachher: Partial<Record<ChangeField, string>>;
}

export interface ChangesSinceDispatch {
  /** The dispatch compared against. */
  versand: { id: string; datei: string; am: string; phase: string } | null;
  neu: Change[];
  entfallen: Change[];
  geaendert: Change[];
  unveraendert: number;
  /** „3 geändert, 1 neu“ — or „unverändert seit dem Versand“, or that nothing was sent. */
  zusammenfassung: string;
}

function quantityValue(f: AvaFingerprint): string {
  return f.mengeFehlt
    ? 'fehlt'
    : f.quantity.toFixed(3).replace(/0+$/, '').replace(/\.$/, '').replace('.', ',');
}

function kindWord(kindValue: PositionKind): string {
  return POSITION_KIND_LABEL[kindValue];
}

/** A record the shape `changesSince` reads; only `origin.positions` is used by it. */
function asOutput(versionEntry: LvVersion): OutputRecord {
  return {
    id: 'ava-fassung',
    fileName: '',
    folder: null,
    purpose: 'versendet',
    kind: 'ava',
    createdAt: '',
    checksum: versionEntry.pruefsumme,
    byteLength: 0,
    origin: {
      sourceFile: '',
      sourceRevision: 0,
      unconfirmedRules: 0,
      manualValues: 0,
      openConflicts: 0,
      positions: versionEntry.positionen.map(({ oz, quantity, unit, shortText }) => ({
        oz,
        quantity,
        unit,
        shortText,
      })),
    },
  };
}

export function changesAgainst(
  versionEntry: LvVersion,
  positions: readonly Position[],
): Omit<ChangesSinceDispatch, 'versand' | 'zusammenfassung'> {
  const baseValue = changesSince(asOutput(versionEntry), positions);
  const then = new Map(versionEntry.positionen.map((f) => [f.oz, f]));
  const now = new Map(avaFingerprint(positions).map((f) => [f.oz, f]));
  const baseFields = new Map(baseValue.changed.map((c) => [c.oz, c.fields as ChangeField[]]));

  const changed: Change[] = [];
  let unchanged = 0;
  for (const [oz, n] of now) {
    const v = then.get(oz);
    if (!v) continue;
    const fields = [...(baseFields.get(oz) ?? [])];
    // The archive fingerprint reads a missing quantity as 0; the flag tells them apart.
    if (v.mengeFehlt !== n.mengeFehlt && !fields.includes('Menge')) fields.push('Menge');
    if (v.langtext !== n.langtext) fields.push('Langtext');
    if (v.art !== n.art) fields.push('Positionsart');
    if (fields.length === 0) {
      unchanged += 1;
      continue;
    }
    const before: Change['vorher'] = {};
    const after: Change['nachher'] = {};
    for (const field of fields) {
      if (field === 'Menge') {
        before.Menge = quantityValue(v);
        after.Menge = quantityValue(n);
      } else if (field === 'Einheit') {
        before.Einheit = v.unit || '—';
        after.Einheit = n.unit || '—';
      } else if (field === 'Kurztext') {
        before.Kurztext = v.shortText;
        after.Kurztext = n.shortText;
      } else if (field === 'Positionsart') {
        before.Positionsart = kindWord(v.art);
        after.Positionsart = kindWord(n.art);
      } else {
        before.Langtext = 'wie versandt';
        after.Langtext = 'geändert';
      }
    }
    changed.push({ art: 'geaendert', oz, kurztext: n.shortText, felder: fields, vorher: before, nachher: after });
  }

  const fresh: Change[] = baseValue.added.map((c) => {
    const f = now.get(c.oz) as AvaFingerprint;
    return {
      art: 'neu',
      oz: c.oz,
      kurztext: c.shortText,
      felder: [],
      vorher: {},
      nachher: { Menge: quantityValue(f), Einheit: f.unit || '—', Positionsart: kindWord(f.art) },
    };
  });
  const omittedRows: Change[] = baseValue.removed.map((c) => {
    const f = then.get(c.oz) as AvaFingerprint;
    return {
      art: 'entfallen',
      oz: c.oz,
      kurztext: c.shortText,
      felder: [],
      vorher: { Menge: quantityValue(f), Einheit: f.unit || '—', Positionsart: kindWord(f.art) },
      nachher: {},
    };
  });
  const byOz = (a: Change, b: Change) => compareOz(a.oz, b.oz);
  return {
    neu: fresh.sort(byOz),
    entfallen: omittedRows.sort(byOz),
    geaendert: changed.sort(byOz),
    unveraendert: unchanged,
  };
}

/** Changes of the LV since the dispatch `versand` (its `lvFassung`). */
export function changesSinceDispatch(
  positions: readonly Position[],
  dispatch: ExchangeProcess | null,
): ChangesSinceDispatch {
  if (!dispatch?.lvFassung) {
    const n = positions.filter((p) => !p.flags.isRemoved).length;
    return {
      versand: null,
      neu: [],
      entfallen: [],
      geaendert: [],
      unveraendert: 0,
      zusammenfassung: `Noch nicht an eine AVA versandt — ${n} Position(en) nur in LV-Studio.`,
    };
  }
  const r = changesAgainst(dispatch.lvFassung, positions);
  const parts: string[] = [];
  if (r.geaendert.length > 0) parts.push(`${r.geaendert.length} geändert`);
  if (r.neu.length > 0) parts.push(`${r.neu.length} neu`);
  if (r.entfallen.length > 0) parts.push(`${r.entfallen.length} entfallen`);
  return {
    versand: { id: dispatch.id, datei: dispatch.datei, am: dispatch.am, phase: dispatch.phase },
    ...r,
    zusammenfassung:
      parts.length === 0
        ? `Unverändert seit dem Versand von ${dispatch.datei}.`
        : `Seit dem Versand von ${dispatch.datei}: ${parts.join(', ')} — die AVA kennt das noch nicht.`,
  };
}
