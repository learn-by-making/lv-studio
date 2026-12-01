import { GROUP_LABEL, PROJECT_FIELDS, type ProjectInfo } from '@lv-studio/projekt';
import type { DataField, DataValue, FieldKind } from './types.js';

/**
 * The Datenliste: every value a form can ask for, listed once.
 *
 * Three sources, in this order: the project's master data (the fields of
 * `packages/projekt`, which already live per Gewerk, so per award), the values
 * LV-Studio derives from the LV (read-only, with how they were obtained), and
 * the office's own fields. Nothing here has a default: an empty master-data
 * field is `null`, a derived value that cannot be formed (an LV without prices)
 * is `null` with the reason in `wie`.
 */

/** Values derived from the LV, computed by the app (it has the LV and the sum rule). */
export const DERIVED_FIELDS: readonly DataField[] = [
  {
    key: 'lvNetto',
    label: 'Kostenschätzung netto (aus dem LV)',
    gruppe: 'Aus dem LV',
    art: 'betrag',
    herkunft: 'abgeleitet',
    hinweis: 'Summe des LV nach der Summenregel des Projekts. Ohne Preise: leer.',
  },
  {
    key: 'lvPositionen',
    label: 'Anzahl Positionen',
    gruppe: 'Aus dem LV',
    art: 'zahl',
    herkunft: 'abgeleitet',
  },
  {
    key: 'lvTitel',
    label: 'Titel des LV',
    gruppe: 'Aus dem LV',
    art: 'mehrzeilig',
    herkunft: 'abgeleitet',
    hinweis: 'Die Titel des LV mit Nummer, eine Zeile je Titel.',
  },
];

function kindOf(kind: string): FieldKind {
  if (kind === 'datum') return 'datum';
  if (kind === 'mehrzeilig') return 'mehrzeilig';
  return 'text';
}

/** The project's master-data fields as Datenliste fields. */
export function projectFields(): DataField[] {
  return PROJECT_FIELDS.map((f) => ({
    key: f.key,
    label: f.label,
    gruppe: GROUP_LABEL[f.group],
    art: kindOf(f.kind),
    herkunft: 'projekt' as const,
    ...(f.hint ? { hinweis: f.hint } : {}),
  }));
}

/** Prefix of an office field's key, so it never collides with a project field. */
export const OWN_PREFIX = 'eigen:';

/** The whole list: master data, derived values, the office's own fields. */
export function dataList(
  ownOnes: readonly DataField[] = [],
  fromLists: readonly DataField[] = [],
): DataField[] {
  return [...projectFields(), ...DERIVED_FIELDS, ...ownOnes, ...fromLists];
}

/** A new own field: key from the label, unique among `vorhandene`. */
export function ownField(
  label: string,
  kindValue: FieldKind,
  existingOnes: readonly DataField[],
  group = 'Eigene Angaben',
): DataField {
  const base =
    label
      .trim()
      .toLowerCase()
      .replace(/ä/g, 'ae')
      .replace(/ö/g, 'oe')
      .replace(/ü/g, 'ue')
      .replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'feld';
  const taken = new Set(existingOnes.map((f) => f.key));
  let key = `${OWN_PREFIX}${base}`;
  for (let i = 2; taken.has(key); i += 1) key = `${OWN_PREFIX}${base}-${i}`;
  return { key, label: label.trim() || 'Eigenes Feld', gruppe: group, art: kindValue, herkunft: 'eigen' };
}

export interface DataContext {
  /** The Vergabe's master data (`project.info`). */
  info: ProjectInfo;
  /** Derived values; a key that is missing here is `null` („nicht ermittelt"). */
  abgeleitet: Readonly<Record<string, { wert: string | null; wie: string }>>;
  /** Values of the office's own fields for this project. */
  eigene: Readonly<Record<string, string>>;
  /** Values from read-in lists (`quellenWerte`), with how each was found. */
  listen?: Readonly<Record<string, { wert: string | null; wie: string }>>;
}

/** Every value of the list for one Vergabe. Empty text is `null`. */
export function dataValues(
  list: readonly DataField[],
  context: DataContext,
): Map<string, DataValue> {
  const out = new Map<string, DataValue>();
  const empty = (v: string | undefined) => (v === undefined || v.trim() === '' ? null : v.trim());
  for (const f of list) {
    if (f.herkunft === 'projekt') {
      out.set(f.key, { wert: empty(context.info[f.key]), herkunft: 'projekt' });
    } else if (f.herkunft === 'abgeleitet') {
      const a = context.abgeleitet[f.key];
      out.set(f.key, {
        wert: a ? empty(a.wert ?? undefined) : null,
        herkunft: 'abgeleitet',
        wie: a?.wie ?? 'nicht ermittelt',
      });
    } else if (f.herkunft === 'liste') {
      const a = context.listen?.[f.key];
      out.set(f.key, {
        wert: a ? empty(a.wert ?? undefined) : null,
        herkunft: 'liste',
        wie: a?.wie ?? 'Liste nicht geladen',
      });
    } else {
      out.set(f.key, { wert: empty(context.eigene[f.key]), herkunft: 'eigen' });
    }
  }
  return out;
}

const MONEY = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * A value as a form shows it. A date `2026-11-20` → `20.11.2026`; a sum
 * `12345.6` → `12.345,60 €`; `ja-nein` → „ja"/„nein". Anything that does not
 * parse as its kind is passed through unchanged — reformatting a guess would
 * make it look checked.
 */
export function formatted(value: string, kindValue: FieldKind): string {
  const w = value.trim();
  if (kindValue === 'datum') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(w);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : w;
  }
  if (kindValue === 'betrag') {
    const n = Number(w);
    return w !== '' && Number.isFinite(n) ? `${MONEY.format(n)} €` : w;
  }
  if (kindValue === 'ja-nein') {
    const f = w.toLowerCase();
    if (['ja', 'yes', 'true', '1', 'x'].includes(f)) return 'ja';
    if (['nein', 'no', 'false', '0'].includes(f)) return 'nein';
    return w;
  }
  return w;
}
