import { OWN_PREFIX } from './data-list.js';
import {
  type DataField,
  type FieldKind,
  FORM_SHEET_FORMAT,
  type FormSheet,
  type FormSheetCollectionData,
  type FormFieldEntry,
} from './types.js';

/**
 * The office's collection as a file (`*.lvformblaetter.json`, format
 * `lvstudio-formblaetter/1`): its forms and its own Datenliste fields, so a
 * team shares one set. Values are **not** in it — they belong to the project.
 * A stored PDF is not in it either; it travels as its own file and is matched
 * by checksum.
 */

export const COLLECTION_EXTENSION = '.lvformblaetter.json';

export function emptyCollection(): FormSheetCollectionData {
  return { format: FORM_SHEET_FORMAT, formblaetter: [], eigeneFelder: [] };
}

export function collectionText(s: FormSheetCollectionData): string {
  return `${JSON.stringify(s, null, 2)}\n`;
}

const FIELD_KINDS: readonly FieldKind[] = ['text', 'mehrzeilig', 'datum', 'betrag', 'zahl', 'ja-nein'];

function isText(v: unknown): v is string {
  return typeof v === 'string';
}

function fieldOk(f: unknown): f is FormFieldEntry {
  if (typeof f !== 'object' || f === null) return false;
  const x = f as Record<string, unknown>;
  const q = x.quelle as Record<string, unknown> | undefined;
  if (!isText(x.name) || typeof x.pflicht !== 'boolean' || !q || !isText(q.art)) return false;
  if (x.zuordnung !== 'vorgeschlagen' && x.zuordnung !== 'bestaetigt') return false;
  if (q.art === 'daten' || q.art === 'ankreuzen') return isText(q.key);
  if (q.art === 'fest') return isText(q.text);
  if (q.art === 'formel')
    return isText(q.formel) && (q.format === undefined || FIELD_KINDS.includes(q.format as FieldKind));
  return q.art === 'hand' || q.art === 'offen';
}

export type CollectionRead =
  | { ok: true; sammlung: FormSheetCollectionData; hinweise: string[] }
  | { ok: false; fehler: string };

/** Read a collection file. Broken entries are left out and named, the rest is kept. */
export function readCollection(text: string): CollectionRead {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, fehler: 'Keine Formblatt-Datei: kein gültiges JSON.' };
  }
  const r = raw as Record<string, unknown>;
  if (r?.format !== FORM_SHEET_FORMAT) {
    return { ok: false, fehler: `Keine Formblatt-Datei (erwartet: Format ${FORM_SHEET_FORMAT}).` };
  }
  const hints: string[] = [];
  const formSheets: FormSheet[] = [];
  for (const fb of Array.isArray(r.formblaetter) ? r.formblaetter : []) {
    const f = fb as Record<string, unknown>;
    if (!isText(f.id) || !isText(f.name) || !Array.isArray(f.felder)) {
      hints.push('Ein Formblatt ohne Kennung, Namen oder Felder ausgelassen.');
      continue;
    }
    const fields = f.felder.filter(fieldOk);
    if (fields.length < f.felder.length) {
      hints.push(
        `„${f.name}“: ${f.felder.length - fields.length} unlesbare(s) Feld(er) ausgelassen.`,
      );
    }
    formSheets.push({
      id: f.id,
      name: f.name,
      kennung: isText(f.kennung) ? f.kennung : '',
      beschreibung: isText(f.beschreibung) ? f.beschreibung : '',
      felder: fields,
      ...(typeof f.pdf === 'object' && f.pdf !== null
        ? { pdf: f.pdf as FormSheet['pdf'] & object }
        : {}),
      herkunft: f.herkunft === 'beispiel' ? 'beispiel' : 'eigene',
    });
  }
  const ownFields: DataField[] = [];
  for (const e of Array.isArray(r.eigeneFelder) ? r.eigeneFelder : []) {
    const x = e as Record<string, unknown>;
    if (
      !isText(x.key) ||
      !x.key.startsWith(OWN_PREFIX) ||
      !isText(x.label) ||
      !FIELD_KINDS.includes(x.art as FieldKind)
    ) {
      hints.push('Ein eigenes Feld ohne gültige Kennung, Bezeichnung oder Art ausgelassen.');
      continue;
    }
    ownFields.push({
      key: x.key,
      label: x.label,
      gruppe: isText(x.gruppe) ? x.gruppe : 'Eigene Angaben',
      art: x.art as FieldKind,
      herkunft: 'eigen',
      ...(isText(x.hinweis) ? { hinweis: x.hinweis } : {}),
    });
  }
  return { ok: true, sammlung: { format: FORM_SHEET_FORMAT, formblaetter: formSheets, eigeneFelder: ownFields }, hinweise: hints };
}

/**
 * Merge a read collection into the own one. A form or field with the same id
 * is **not** overwritten — two offices' versions of „Angebotsschreiben" are
 * both kept, the incoming one under a new id and with „(übernommen)".
 */
export function mergeCollection(
  own: FormSheetCollectionData,
  fresh: FormSheetCollectionData,
): { sammlung: FormSheetCollectionData; text: string } {
  const ids = new Set(own.formblaetter.map((f) => f.id));
  const same = (a: FormSheet, b: FormSheet) => JSON.stringify(a) === JSON.stringify(b);
  const formSheets = [...own.formblaetter];
  let added = 0;
  let duplicate = 0;
  for (const f of fresh.formblaetter) {
    const existing = own.formblaetter.find((x) => x.id === f.id);
    if (existing && same(existing, f)) {
      duplicate += 1;
      continue;
    }
    let id = f.id;
    for (let i = 2; ids.has(id); i += 1) id = `${f.id}-${i}`;
    ids.add(id);
    formSheets.push(id === f.id ? f : { ...f, id, name: `${f.name} (übernommen)` });
    added += 1;
  }
  const keys = new Set(own.eigeneFelder.map((f) => f.key));
  const ownFields = [...own.eigeneFelder, ...fresh.eigeneFelder.filter((f) => !keys.has(f.key))];
  const addedFields = ownFields.length - own.eigeneFelder.length;
  return {
    sammlung: { format: FORM_SHEET_FORMAT, formblaetter: formSheets, eigeneFelder: ownFields },
    text: `${added} Formblatt/Formblätter übernommen${duplicate ? `, ${duplicate} schon vorhanden` : ''}; ${addedFields} eigene(s) Feld(er) dazu.`,
  };
}
