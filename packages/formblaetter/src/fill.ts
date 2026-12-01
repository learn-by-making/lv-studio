import { formatted } from './data-list.js';
import { evaluateFormula } from './formula.js';
import type { DataField, DataValue, FormSheet, FormFieldEntry, AwardFolder } from './types.js';

/**
 * Filling a form from the Datenliste, and the check list of an award.
 *
 * Nothing is ticked by the program. A form whose required fields all have a
 * value and whose assignments a person has seen is **proposed** for ticking,
 * with the reason; ticking is the planner's act and stores the values it was
 * ticked with. A later change to one of them is reported („abgehakt, seitdem
 * geändert"), never silently kept as done.
 */

export type RowStage =
  /** A value from the Datenliste or a fixed text. */
  | 'gefuellt'
  /** The source has no value. */
  | 'fehlt'
  /** Left for the hand (signature, stamp). */
  | 'hand'
  /** Not assigned yet. */
  | 'offen'
  /** Assigned to a key the Datenliste does not have (a removed own field). */
  | 'unbekannt';

export interface FillRow {
  feld: FormFieldEntry;
  label: string;
  /** What goes into the form: text, or for a checkbox `true`/`false`; `null` when nothing does. */
  wert: string | boolean | null;
  /** The value as a person reads it („angekreuzt", „20.11.2026", „— fehlt"). */
  anzeige: string;
  stand: RowStage;
  /** „Projekt: Vergabenummer", „aus dem LV: …", „fester Text", „vorgeschlagen, nicht bestätigt". */
  herkunft: string;
}

export interface Filling {
  formblatt: FormSheet;
  zeilen: FillRow[];
  /** Labels of required fields without a value (`fehlt`, `offen`, `unbekannt`). */
  fehlend: string[];
  /** Fields whose assignment was proposed by a name match and not confirmed. */
  unbestaetigt: string[];
  /** Every required field has a value and no assignment is left unconfirmed. */
  vollstaendig: boolean;
  /** One sentence: why the form is or is not proposed for ticking. */
  grund: string;
  /** Hash of the values that went in — what a tick is stored with. */
  fingerabdruck: string;
}

const PROVENANCE_WORD: Readonly<Record<DataValue['herkunft'], string>> = {
  projekt: 'Projektdaten',
  abgeleitet: 'aus dem LV',
  eigen: 'eigene Angabe',
  liste: 'aus Liste',
};

/** FNV-1a over the text, as hex — stable, no crypto needed for „did it change". */
export function fingerprintOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function fill(
  formSheet: FormSheet,
  list: readonly DataField[],
  values: ReadonlyMap<string, DataValue>,
): Filling {
  const fields = new Map(list.map((f) => [f.key, f]));
  const rows: FillRow[] = formSheet.felder.map((field) => {
    const label = field.label?.trim() || field.name;
    const q = field.quelle;
    const reservation = field.zuordnung === 'vorgeschlagen' ? ' · vorgeschlagen, nicht bestätigt' : '';
    if (q.art === 'fest') {
      return {
        feld: field,
        label,
        wert: q.text,
        anzeige: q.text,
        stand: q.text.trim() === '' ? 'fehlt' : 'gefuellt',
        herkunft: `fester Text${reservation}`,
      };
    }
    if (q.art === 'hand') {
      return {
        feld: field,
        label,
        wert: null,
        anzeige: '— von Hand',
        stand: 'hand',
        herkunft: 'von Hand',
      };
    }
    if (q.art === 'formel') {
      const r = evaluateFormula(q.formel, list, values, q.format);
      const origin = `Formel ${q.formel.trim()}${reservation}`;
      if (r.ok)
        return { feld: field, label, wert: r.wert, anzeige: r.wert, stand: 'gefuellt', herkunft: origin };
      if (r.fehler !== null) {
        return {
          feld: field,
          label,
          wert: null,
          anzeige: `— Formel: ${r.fehler}`,
          stand: 'unbekannt',
          herkunft: origin,
        };
      }
      return {
        feld: field,
        label,
        wert: null,
        anzeige: `— fehlt: ${r.fehlt.join(', ')}`,
        stand: 'fehlt',
        herkunft: origin,
      };
    }
    if (q.art === 'offen') {
      return {
        feld: field,
        label,
        wert: null,
        anzeige: '— nicht zugeordnet',
        stand: 'offen',
        herkunft: 'nicht zugeordnet',
      };
    }
    const df = fields.get(q.key);
    const dw = values.get(q.key);
    if (!df || !dw) {
      return {
        feld: field,
        label,
        wert: null,
        anzeige: `— „${q.key}“ gibt es in der Datenliste nicht`,
        stand: 'unbekannt',
        herkunft: 'unbekanntes Feld',
      };
    }
    const origin = `${PROVENANCE_WORD[dw.herkunft]}: ${df.label}${dw.wie && dw.herkunft === 'abgeleitet' ? ` (${dw.wie})` : ''}${reservation}`;
    if (q.art === 'ankreuzen') {
      if (dw.wert === null) {
        return { feld: field, label, wert: null, anzeige: '— fehlt', stand: 'fehlt', herkunft: origin };
      }
      const onValue =
        q.gleich !== undefined
          ? dw.wert.trim().toLowerCase() === q.gleich.trim().toLowerCase()
          : formatted(dw.wert, 'ja-nein') === 'ja';
      return {
        feld: field,
        label,
        wert: onValue,
        anzeige: onValue ? 'angekreuzt' : 'nicht angekreuzt',
        stand: 'gefuellt',
        herkunft: `${origin}${q.gleich !== undefined ? ` = „${q.gleich}“` : ''}`,
      };
    }
    if (dw.wert === null) {
      return { feld: field, label, wert: null, anzeige: '— fehlt', stand: 'fehlt', herkunft: origin };
    }
    const text = formatted(dw.wert, df.art);
    return { feld: field, label, wert: text, anzeige: text, stand: 'gefuellt', herkunft: origin };
  });

  const missing = rows
    .filter(
      (z) =>
        z.feld.pflicht && (z.stand === 'fehlt' || z.stand === 'offen' || z.stand === 'unbekannt'),
    )
    .map((z) => z.label);
  const unconfirmed = rows
    .filter((z) => z.feld.zuordnung === 'vorgeschlagen' && z.feld.quelle.art !== 'offen')
    .map((z) => z.label);
  const required = rows.filter((z) => z.feld.pflicht).length;
  // A form without fields is not complete: nothing has been checked.
  const empty = rows.length === 0;
  const complete = !empty && missing.length === 0 && unconfirmed.length === 0;
  const reason = empty
    ? 'Das Formblatt hat noch keine Felder.'
    : complete
      ? `Alle ${required} Pflichtfelder haben einen Wert — zum Abhaken vorgeschlagen.`
      : [
          missing.length > 0
            ? `${missing.length} Pflichtfeld(er) ohne Wert: ${missing.join(', ')}`
            : '',
          unconfirmed.length > 0
            ? `${unconfirmed.length} Zuordnung(en) nur vorgeschlagen: ${unconfirmed.join(', ')}`
            : '',
        ]
          .filter(Boolean)
          .join(' · ');
  const fingerprint = fingerprintOf(
    rows.map((z) => `${z.feld.name}=${z.wert === null ? '∅' : String(z.wert)}`).join('\u0001'),
  );
  return { formblatt: formSheet, zeilen: rows, fehlend: missing, unbestaetigt: unconfirmed, vollstaendig: complete, grund: reason, fingerabdruck: fingerprint };
}

export type CheckStage =
  /** Ticked, and the values are still the ones it was ticked with. */
  | 'abgehakt'
  /** Ticked, but a value changed since. */
  | 'geaendert'
  /** Complete, not ticked yet. */
  | 'vorgeschlagen'
  /** Something is missing. */
  | 'offen'
  /** The award lists a form that is no longer in the collection. */
  | 'fehlt';

export interface CheckRow {
  id: string;
  name: string;
  stand: CheckStage;
  text: string;
  ausfuellung: Filling | null;
}

export const CHECK_WORD: Readonly<Record<CheckStage, string>> = {
  abgehakt: 'abgehakt',
  geaendert: 'abgehakt, seitdem geändert',
  vorgeschlagen: 'vollständig — zum Abhaken vorgeschlagen',
  offen: 'offen',
  fehlt: 'Formblatt nicht vorhanden',
};

function germanDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
}

/** The award's check list: one row per form it needs, in its order. */
export function checklist(
  folder: AwardFolder,
  formSheets: readonly FormSheet[],
  list: readonly DataField[],
  values: ReadonlyMap<string, DataValue>,
): CheckRow[] {
  return folder.formblaetter.map((id) => {
    const fb = formSheets.find((f) => f.id === id);
    if (!fb) {
      return {
        id,
        name: id,
        stand: 'fehlt',
        text: 'Dieses Formblatt ist nicht mehr in der Sammlung.',
        ausfuellung: null,
      };
    }
    const a = fill(fb, list, values);
    const tick = folder.abgehakt[id];
    if (tick) {
      if (tick.fingerabdruck === a.fingerabdruck) {
        return {
          id,
          name: fb.name,
          stand: 'abgehakt',
          text: `abgehakt am ${germanDate(tick.am)}`,
          ausfuellung: a,
        };
      }
      return {
        id,
        name: fb.name,
        stand: 'geaendert',
        text: `abgehakt am ${germanDate(tick.am)}, seitdem hat sich ein Wert geändert — bitte prüfen und neu abhaken.`,
        ausfuellung: a,
      };
    }
    return {
      id,
      name: fb.name,
      stand: a.vollstaendig ? 'vorgeschlagen' : 'offen',
      text: a.grund,
      ausfuellung: a,
    };
  });
}

/** One line for the award: „3 Formblätter: 1 abgehakt, 1 vorgeschlagen, 1 offen". */
export function checklistSentence(rows: readonly CheckRow[]): string {
  if (rows.length === 0) return 'Keine Formblätter für diese Vergabe ausgewählt.';
  const n = (s: CheckStage) => rows.filter((z) => z.stand === s).length;
  const parts = (['abgehakt', 'geaendert', 'vorgeschlagen', 'offen', 'fehlt'] as const)
    .filter((s) => n(s) > 0)
    .map((s) => `${n(s)} ${CHECK_WORD[s].split(' —')[0]}`);
  return `${rows.length} ${rows.length === 1 ? 'Formblatt' : 'Formblätter'}: ${parts.join(', ')}`;
}
