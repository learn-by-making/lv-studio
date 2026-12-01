import type { ConvertedTable, CellValue } from '@lv-studio/wandler';
import type { Filling, CheckRow } from './fill.js';
import { CHECK_WORD } from './fill.js';
import { formatted } from './data-list.js';
import type { DataField, DataValue } from './types.js';

/**
 * The Ausfüllhilfe as a table — for PDF, XLSX or CSV through `packages/wandler`.
 * One row per form field: what to write, where it comes from, and „fehlt"
 * where nothing is known. Also the way to fill a paper form or one that is
 * not a fillable PDF.
 */

const STAGE_WORD: Readonly<Record<string, string>> = {
  gefuellt: '',
  fehlt: 'fehlt',
  hand: 'von Hand',
  offen: 'nicht zugeordnet',
  unbekannt: 'Feld unbekannt',
};

export function fillAidTable(a: Filling, header: readonly string[] = []): ConvertedTable {
  const rows: Record<string, CellValue>[] = a.zeilen.map((z) => ({
    feld: z.label,
    eintrag: z.stand === 'gefuellt' ? z.anzeige : null,
    stand:
      [STAGE_WORD[z.stand] ?? '', z.feld.pflicht ? 'Pflicht' : ''].filter(Boolean).join(' · ') ||
      null,
    herkunft: z.herkunft,
  }));
  return {
    name: `Ausfüllhilfe ${a.formblatt.kennung ? `${a.formblatt.kennung} ` : ''}${a.formblatt.name}`.trim(),
    spalten: [
      { key: 'feld', label: 'Feld im Formblatt' },
      { key: 'eintrag', label: 'Eintrag' },
      { key: 'stand', label: 'Stand' },
      { key: 'herkunft', label: 'Herkunft' },
    ],
    zeilen: rows,
    hinweise: [
      ...header,
      a.grund,
      ...(a.formblatt.herkunft === 'beispiel'
        ? ['Beispiel-Formblatt (fiktiv) — kein amtliches Formular.']
        : []),
    ],
  };
}

/** The award's check list as a table. */
export function checklistTable(
  rows: readonly CheckRow[],
  header: readonly string[] = [],
): ConvertedTable {
  return {
    name: 'Prüfliste Formblätter',
    spalten: [
      { key: 'formblatt', label: 'Formblatt' },
      { key: 'stand', label: 'Stand' },
      { key: 'text', label: 'Hinweis' },
    ],
    zeilen: rows.map((z) => ({ formblatt: z.name, stand: CHECK_WORD[z.stand], text: z.text })),
    hinweise: [
      ...header,
      'Abgehakt wird von Hand; vorgeschlagen heißt: alle Pflichtfelder haben einen Wert.',
    ],
  };
}

const PROVENANCES: Readonly<Record<DataValue['herkunft'], string>> = {
  projekt: 'Projektdaten',
  abgeleitet: 'aus dem LV',
  eigen: 'eigene Angabe',
  liste: 'aus Liste',
};

/**
 * The Datenliste as a list of its own — the Projektdatenblatt: group, field, value, the
 * placeholder to use in a formula, and where the value comes from. „fehlt" stays visible.
 * `gruppen` limits it (e.g. only „Vergabe" and „Termine").
 */
export function datasheetTable(
  list: readonly DataField[],
  values: ReadonlyMap<string, DataValue>,
  header: readonly string[] = [],
  groups?: readonly string[],
): ConvertedTable {
  const fields = groups ? list.filter((f) => groups.includes(f.gruppe)) : list;
  return {
    name: 'Projektdatenblatt',
    spalten: [
      { key: 'gruppe', label: 'Gruppe' },
      { key: 'angabe', label: 'Angabe' },
      { key: 'wert', label: 'Wert' },
      { key: 'platzhalter', label: 'Platzhalter' },
      { key: 'herkunft', label: 'Herkunft' },
    ],
    zeilen: fields.map((f) => {
      const w = values.get(f.key);
      return {
        gruppe: f.gruppe,
        angabe: f.label,
        wert: w?.wert == null ? null : formatted(w.wert, f.art),
        platzhalter: `{${f.label}}`,
        herkunft: w ? `${PROVENANCES[w.herkunft]}${w.wie ? ` · ${w.wie}` : ''}` : '',
      };
    }),
    hinweise: [...header, 'Leere Werte sind nicht erfasst.'],
  };
}
