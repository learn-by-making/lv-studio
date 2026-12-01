/**
 * Formblätter (decision 0053): the store side of `packages/formblaetter`.
 *
 * Two places, as with the Preisdatenbank: the own **collection** (own settings: its
 * forms, its own Datenliste fields, the fillable PDFs they came from) lives in
 * this browser (`localStorage`, keys `lv-studio:formblaetter` and
 * `lv-studio:formblaetter-pdf`, a memory fallback) and travels as a
 * `lvstudio-formblaetter/1` file. The **values** belong to the project: the
 * master data already is per Gewerk (`project.info`), the own fields' values
 * and the award's check list (`Vergabemappe`) are kept in the Spur's
 * Arbeitsstand. „Beispiel ansehen" shows two fictional forms and is never saved.
 */
import { sha256 } from '@lv-studio/archive';
import { appendLog } from '@lv-studio/core';
import {
  type Filling,
  analyseList,
  fill,
  fillAidTable,
  exampleFormPdf,
  exampleCollection,
  type DataField,
  type DataSource,
  type DataValue,
  datasheetTable,
  dataList,
  dataValues,
  ownField,
  type FieldKind,
  type FormSheet,
  type FormSheetCollectionData,
  type FormFieldEntry,
  formSheetFromPdf,
  readFormFields,
  fillForm,
  emptyCollection,
  type CheckRow,
  checklist,
  checklistTable,
  sourceFields,
  sourceValues,
  COLLECTION_EXTENSION,
  readCollection,
  collectionText,
  mergeCollection,
  type AwardFolder,
} from '@lv-studio/formblaetter';
import { readTables } from '@lv-studio/kosten';
import { hasQuantityAndPrice, netTotalOrMissing, sumRuleFrom } from '@lv-studio/lv-model';
import { tableToCsv, tableToPdf, tableToXlsx } from '@lv-studio/wandler';
import { base64ToBytes, bytesToBase64 } from '../kette.js';
import type { Read, SetState } from '../m3/typen.js';

export const FORM_SHEETS_KEY = 'lv-studio:formblaetter';
export const FORM_SHEETS_PDF_KEY = 'lv-studio:formblaetter-pdf';

/** The example collection's PDF, keyed like a stored one. */
const EXAMPLE_PDF = 'beispiel-vergabevermerk-pdf';

const inTheStorage = new Map<string, string>();

function storage(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null;
  }
}

function read(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? inTheStorage.get(key) ?? null;
  } catch {
    return inTheStorage.get(key) ?? null;
  }
}

/** `null` when saved; else why not. */
function write(key: string, text: string): string | null {
  inTheStorage.set(key, text);
  try {
    storage()?.setItem(key, text);
    return null;
  } catch {
    return 'Der Browserspeicher ist voll: die Formblätter gelten nur bis zum Schließen. Bitte als Datei sichern.';
  }
}

export function formSheetsFromStorage(): {
  sammlung: FormSheetCollectionData;
  pdfs: Record<string, string>;
  meldung: string | null;
} {
  const text = read(FORM_SHEETS_KEY);
  let pdfs: Record<string, string> = {};
  try {
    pdfs = JSON.parse(read(FORM_SHEETS_PDF_KEY) ?? '{}') as Record<string, string>;
  } catch {
    pdfs = {};
  }
  if (!text) return { sammlung: emptyCollection(), pdfs, meldung: null };
  const r = readCollection(text);
  if (!r.ok)
    return {
      sammlung: emptyCollection(),
      pdfs,
      meldung: `Gespeicherte Formblätter nicht lesbar: ${r.fehler}`,
    };
  return {
    sammlung: r.sammlung,
    pdfs,
    meldung: r.hinweise.length > 0 ? r.hinweise.join(' ') : null,
  };
}

/** The per-project part, kept in the Spur's Arbeitsstand. */
export interface FormSheetsWorkState {
  werte: Record<string, string>;
  mappe: AwardFolder;
  /** Lists read in as sources of the Datenliste (Spaltenanalyse), with their values. */
  listen?: DataSource[];
}

export const EMPTY_FOLDER: AwardFolder = { formblaetter: [], abgehakt: {} };

export interface FormSheetResult {
  ok: boolean;
  text: string;
}

export type FormSheetFile =
  | { ok: true; name: string; inhalt: Uint8Array | string }
  | { ok: false; grund: string };

export type FormSheetFormat = 'pdf' | 'xlsx' | 'csv';

export interface FormSheetsState {
  /** The own collection (or the example one while `formblattBeispiel`). */
  formSheetCollection: FormSheetCollectionData;
  /** Stored fillable PDFs, checksum → base64. */
  formSheetPdfs: Record<string, string>;
  formSheetMessage: string | null;
  formSheetExample: boolean;
  /** Per project: values of the office's own fields. */
  formSheetValues: Record<string, string>;
  /** Per project: the forms this award needs and what was ticked. */
  awardFolder: AwardFolder;
  /** The award's own check list while the example is shown (the example works on a copy). */
  formSheetFolderOwn: AwardFolder | null;

  /** The Datenliste with this Vergabe's values. */
  formSheetData: () => { list: DataField[]; values: Map<string, DataValue> };
  formSheetFilling: (id: string) => Filling | null;
  formSheetChecklist: () => CheckRow[];

  /** A fillable PDF → a new Formblatt with proposed assignments; the PDF is stored. */
  formSheetFromPdfRead: (file: { name: string; content: Uint8Array }) => Promise<FormSheetResult>;
  /** A new empty form (fields typed by hand, for a paper form). */
  formSheetNew: (name: string) => string;
  formSheetChange: (
    id: string,
    patch: Partial<Pick<FormSheet, 'name' | 'kennung' | 'beschreibung'>>,
  ) => void;
  /** Change one field; a changed source counts as confirmed. */
  formSheetFieldSet: (id: string, index: number, patch: Partial<FormFieldEntry>) => void;
  formSheetFieldNew: (id: string, name: string) => void;
  formSheetFieldRemove: (id: string, index: number) => void;
  /** Confirm every proposed assignment of a form at once (after reading them). */
  formSheetAssignmentsConfirm: (id: string) => void;
  formSheetRemove: (id: string) => void;

  ownFieldCreate: (label: string, kind: FieldKind) => string;
  ownFieldRemove: (key: string) => void;
  /** Set a Datenliste value: a master-data field goes to `project.info`, an own one to the project's values. */
  formSheetValueSet: (key: string, value: string) => void;

  /** Which forms this award needs (order kept). */
  awardFolderSet: (ids: string[]) => void;
  /** Tick a form; stores the values it was ticked with. Logged. */
  formSheetTick: (id: string) => FormSheetResult;
  formSheetTickRemove: (id: string) => void;

  /** The Ausfüllhilfe of a form as PDF/XLSX/CSV. */
  fillingAidFile: (id: string, format: FormSheetFormat) => FormSheetFile;
  /** The form's own PDF, filled. Only for a form read from a fillable PDF. */
  formularPdfAusfuellen: (id: string) => Promise<FormSheetFile & { report?: string[] }>;
  checklistFile: (format: FormSheetFormat) => FormSheetFile;

  formSheetsFile: () => { name: string; content: string };
  formSheetsRead: (text: string) => FormSheetResult;
  /** Per project: lists read in as sources of the Datenliste. */
  formSheetLists: DataSource[];
  /** Read a list (xlsx: every sheet, csv): its columns are analysed and become placeholders. */
  formSheetListRead: (file: {
    name: string;
    content: Uint8Array;
  }) => Promise<FormSheetResult>;
  formSheetListRemove: (id: string) => void;
  /** Fix the row of a table for this Vergabe (`null`: find it by the key column). */
  formSheetListRow: (id: string, row: number | null) => void;
  /** Which column names the Vergabe a row belongs to (`null`: none). */
  formSheetListKey: (id: string, column: string | null) => void;
  /** The Projektdatenblatt (the Datenliste as a list), optionally only some groups. */
  datasheetFile: (format: FormSheetFormat, groups?: string[]) => FormSheetFile;
  /** Show (or leave) the fictional example collection; resolves once its PDF form is read. */
  formSheetExampleShow: (on: boolean) => Promise<void>;
}

/** Store fields a project's Arbeitsstand sets (empty when it carries none). */
export function formSheetsLoad(
  a: FormSheetsWorkState | undefined,
): Pick<FormSheetsState, 'formSheetValues' | 'awardFolder' | 'formSheetLists'> {
  return {
    formSheetValues: a?.werte ?? {},
    awardFolder: a?.mappe ?? { formblaetter: [], abgehakt: {} },
    formSheetLists: a?.listen ?? [],
  };
}

/** The per-project part for the Arbeitsstand, or `undefined` when there is nothing. */
export function formSheetsSave(
  s: Pick<FormSheetsState, 'formSheetValues' | 'awardFolder'> &
    Partial<Pick<FormSheetsState, 'formSheetFolderOwn' | 'formSheetLists'>>,
): FormSheetsWorkState | undefined {
  // While the example is shown, the project keeps its own check list, not the example's.
  const folder = s.formSheetFolderOwn ?? s.awardFolder;
  const lists = s.formSheetLists ?? [];
  const empty =
    Object.keys(s.formSheetValues).length === 0 &&
    folder.formblaetter.length === 0 &&
    Object.keys(folder.abgehakt).length === 0 &&
    lists.length === 0;
  return empty
    ? undefined
    : { werte: s.formSheetValues, mappe: folder, ...(lists.length > 0 ? { listen: lists } : {}) };
}

function dateToday(): string {
  return new Date().toISOString();
}

function fileName(text: string): string {
  return (
    text
      .trim()
      .replace(/[^\wäöüÄÖÜß-]+/g, '_')
      .replace(/^_|_$/g, '') || 'Formblatt'
  );
}

/** Store dependencies the slice reads; kept narrow so the slice stays testable. */
interface Dependent {
  project: {
    name: string;
    info: Record<string, string>;
    positions: import('@lv-studio/lv-model').Position[];
    titles: import('@lv-studio/lv-model').Title[];
    log: import('@lv-studio/lv-model').LogEntry[];
  } | null;
  lvOptions: { sumRule?: Partial<import('@lv-studio/lv-model').SumRule> };
  setProjectField: (key: string, value: string) => void;
}

export function formSheetsActions(set: SetState, get: Read): FormSheetsState {
  const start = formSheetsFromStorage();
  const g = () => get() as unknown as FormSheetsState & Dependent;
  /** The own collection while the example is shown — saving goes there, not into the example. */
  let own: { sammlung: FormSheetCollectionData; pdfs: Record<string, string> } | null = null;

  const save = (collection: FormSheetCollectionData, pdfs?: Record<string, string>) => {
    if (g().formSheetExample) {
      set({ formSheetCollection: collection, ...(pdfs ? { formSheetPdfs: pdfs } : {}) } as never);
      return;
    }
    const m1 = write(FORM_SHEETS_KEY, collectionText(collection));
    const m2 = pdfs ? write(FORM_SHEETS_PDF_KEY, JSON.stringify(pdfs)) : null;
    set({
      formSheetCollection: collection,
      ...(pdfs ? { formSheetPdfs: pdfs } : {}),
      formSheetMessage: m1 ?? m2,
    } as never);
  };
  const withFormSheet = (id: string, f: (fb: FormSheet) => FormSheet) => {
    const s = g().formSheetCollection;
    save({ ...s, formblaetter: s.formblaetter.map((fb) => (fb.id === id ? f(fb) : fb)) });
  };
  const projectChange = (patch: Partial<FormSheetsState>) =>
    set({ ...patch, dirty: true, saved: false } as never);
  const log = (text: string) => {
    const p = g().project;
    if (!p) return;
    set({ project: { ...p, log: appendLog(p.log, 'edit', text, dateToday()) } } as never);
  };
  const newId = (base: string) => {
    const ids = new Set(g().formSheetCollection.formblaetter.map((f) => f.id));
    let id = fileName(base).toLowerCase();
    for (let i = 2; ids.has(id); i += 1) id = `${fileName(base).toLowerCase()}-${i}`;
    return id;
  };
  const head = () => {
    const p = g().project;
    return [
      p ? `${p.info.bauvorhaben || p.name}${p.info.gewerk ? ` · ${p.info.gewerk}` : ''}` : '',
    ].filter(Boolean);
  };
  const tableFile = (
    t: ReturnType<typeof fillAidTable>,
    format: FormSheetFormat,
    title: string,
  ): FormSheetFile => {
    if (format === 'pdf') {
      const r = tableToPdf(t, { titel: title, quer: false, datum: new Date() });
      return r.ok
        ? { ok: true, name: r.ergebnis.dateiname, inhalt: r.ergebnis.bytes }
        : { ok: false, grund: r.fehler };
    }
    if (format === 'xlsx') {
      const r = tableToXlsx(t);
      return r.ok
        ? { ok: true, name: r.ergebnis.dateiname, inhalt: r.ergebnis.bytes }
        : { ok: false, grund: r.fehler };
    }
    const r = tableToCsv(t);
    return r.ok
      ? { ok: true, name: r.ergebnis.dateiname, inhalt: r.ergebnis.text }
      : { ok: false, grund: r.fehler };
  };

  return {
    formSheetCollection: start.sammlung,
    formSheetPdfs: start.pdfs,
    formSheetMessage: start.meldung,
    formSheetExample: false,
    formSheetValues: {},
    awardFolder: { formblaetter: [], abgehakt: {} },
    formSheetFolderOwn: null,
    formSheetLists: [],

    formSheetData: () => {
      const s = g();
      const list = dataList(s.formSheetCollection.eigeneFelder, sourceFields(s.formSheetLists));
      const p = s.project;
      const live = (p?.positions ?? []).filter((x) => !x.flags.isRemoved && hasQuantityAndPrice(x));
      const derived: Record<string, { wert: string | null; wie: string }> = {};
      if (p) {
        const net = netTotalOrMissing(p.positions, sumRuleFrom(s.lvOptions.sumRule));
        derived.lvNetto = {
          wert: net === null ? null : String(net),
          wie:
            net === null
              ? 'noch keine Preise im LV'
              : `Netto des LV nach der Summenregel, ${live.length} Positionen`,
        };
        derived.lvPositionen = {
          wert: live.length > 0 ? String(live.length) : null,
          wie: 'Positionen mit Menge und Preis',
        };
        const title = p.titles.filter((t) =>
          p.positions.some((x) => !x.flags.isRemoved && x.title === t.key),
        );
        derived.lvTitel = {
          wert: title.length > 0 ? title.map((t) => `${t.key} ${t.name}`).join('\n') : null,
          wie: `${title.length} Titel`,
        };
      }
      return {
        list,
        values: dataValues(list, {
          info: p?.info ?? {},
          abgeleitet: derived,
          eigene: s.formSheetValues,
          listen: sourceValues(s.formSheetLists, {
            gewerk: p?.info.gewerk ?? '',
            vergabenummer: p?.info.vergabenummer ?? '',
          }),
        }),
      };
    },

    formSheetFilling: (id) => {
      const fb = g().formSheetCollection.formblaetter.find((f) => f.id === id);
      if (!fb) return null;
      const { list, values } = g().formSheetData();
      return fill(fb, list, values);
    },

    formSheetChecklist: () => {
      const { list, values } = g().formSheetData();
      return checklist(g().awardFolder, g().formSheetCollection.formblaetter, list, values);
    },

    formSheetFromPdfRead: async ({ name, content }) => {
      const r = await readFormFields(content);
      if (!r.ok) return { ok: false, text: `${name}: ${r.fehler}` };
      const checksum = await sha256(content);
      const { list } = g().formSheetData();
      const title = name.replace(/\.pdf$/i, '');
      const fb = formSheetFromPdf(
        newId(title),
        title,
        { datei: name, pruefsumme: checksum, seiten: r.seiten, felder: r.felder },
        list,
      );
      const s = g().formSheetCollection;
      save(
        { ...s, formblaetter: [...s.formblaetter, fb] },
        { ...g().formSheetPdfs, [checksum]: bytesToBase64(content) },
      );
      const assigned = fb.felder.filter((f) => f.quelle.art === 'daten').length;
      return {
        ok: true,
        text: [
          `${name}: ${r.felder.length} Felder gelesen, ${assigned} nach dem Namen zugeordnet (Vorschläge, bitte prüfen).`,
          ...r.hinweise,
        ].join(' '),
      };
    },

    formSheetNew: (name) => {
      const id = newId(name || 'formblatt');
      const s = g().formSheetCollection;
      save({
        ...s,
        formblaetter: [
          ...s.formblaetter,
          {
            id,
            name: name.trim() || 'Neues Formblatt',
            kennung: '',
            beschreibung: '',
            felder: [],
            herkunft: 'eigene',
          },
        ],
      });
      return id;
    },

    formSheetChange: (id, patch) => withFormSheet(id, (fb) => ({ ...fb, ...patch })),

    formSheetFieldSet: (id, index, patch) =>
      withFormSheet(id, (fb) => ({
        ...fb,
        felder: fb.felder.map((f, i) =>
          i === index
            ? {
                ...f,
                ...patch,
                zuordnung:
                  patch.quelle || patch.zuordnung === 'bestaetigt' ? 'bestaetigt' : f.zuordnung,
              }
            : f,
        ),
      })),

    formSheetFieldNew: (id, name) =>
      withFormSheet(id, (fb) => ({
        ...fb,
        felder: [
          ...fb.felder,
          {
            name: name.trim() || `Feld ${fb.felder.length + 1}`,
            quelle: { art: 'offen' },
            pflicht: true,
            zuordnung: 'bestaetigt',
          },
        ],
      })),

    formSheetFieldRemove: (id, index) =>
      withFormSheet(id, (fb) => ({ ...fb, felder: fb.felder.filter((_, i) => i !== index) })),

    formSheetAssignmentsConfirm: (id) =>
      withFormSheet(id, (fb) => ({
        ...fb,
        felder: fb.felder.map((f) => ({ ...f, zuordnung: 'bestaetigt' as const })),
      })),

    formSheetRemove: (id) => {
      const s = g().formSheetCollection;
      save({ ...s, formblaetter: s.formblaetter.filter((f) => f.id !== id) });
    },

    ownFieldCreate: (label, kind) => {
      const s = g().formSheetCollection;
      const f = ownField(label, kind, dataList(s.eigeneFelder));
      save({ ...s, eigeneFelder: [...s.eigeneFelder, f] });
      return f.key;
    },

    ownFieldRemove: (key) => {
      const s = g().formSheetCollection;
      save({ ...s, eigeneFelder: s.eigeneFelder.filter((f) => f.key !== key) });
    },

    formSheetValueSet: (key, value) => {
      if (!key.startsWith('eigen:')) {
        g().setProjectField(key, value);
        return;
      }
      const values = { ...g().formSheetValues };
      if (value.trim() === '') delete values[key];
      else values[key] = value;
      projectChange({ formSheetValues: values });
    },

    awardFolderSet: (ids) => {
      const m = g().awardFolder;
      const ticked = Object.fromEntries(
        Object.entries(m.abgehakt).filter(([id]) => ids.includes(id)),
      );
      projectChange({ awardFolder: { formblaetter: ids, abgehakt: ticked } });
    },

    formSheetTick: (id) => {
      const a = g().formSheetFilling(id);
      if (!a) return { ok: false, text: 'Dieses Formblatt gibt es nicht.' };
      const m = g().awardFolder;
      projectChange({
        awardFolder: {
          formblaetter: m.formblaetter.includes(id) ? m.formblaetter : [...m.formblaetter, id],
          abgehakt: { ...m.abgehakt, [id]: { am: dateToday(), fingerabdruck: a.fingerabdruck } },
        },
      });
      const text = a.vollstaendig
        ? `Formblatt „${a.formblatt.name}“ abgehakt.`
        : `Formblatt „${a.formblatt.name}“ abgehakt, obwohl noch offen: ${a.grund}`;
      log(text);
      return { ok: true, text };
    },

    formSheetTickRemove: (id) => {
      const m = g().awardFolder;
      const ticked = { ...m.abgehakt };
      delete ticked[id];
      projectChange({ awardFolder: { ...m, abgehakt: ticked } });
      const name = g().formSheetCollection.formblaetter.find((f) => f.id === id)?.name ?? id;
      log(`Haken bei Formblatt „${name}“ entfernt.`);
    },

    fillingAidFile: (id, format) => {
      const a = g().formSheetFilling(id);
      if (!a) return { ok: false, grund: 'Dieses Formblatt gibt es nicht.' };
      const t = fillAidTable(a, head());
      return tableFile(t, format, t.name);
    },

    formularPdfAusfuellen: async (id) => {
      const a = g().formSheetFilling(id);
      if (!a) return { ok: false, grund: 'Dieses Formblatt gibt es nicht.' };
      const pdf = a.formblatt.pdf;
      if (!pdf)
        return {
          ok: false,
          grund:
            'Dieses Formblatt hat kein ausfüllbares PDF — die Ausfüllhilfe als PDF/XLSX nutzen.',
        };
      const b64 = g().formSheetPdfs[pdf.pruefsumme];
      if (!b64)
        return {
          ok: false,
          grund: `Das PDF „${pdf.datei}“ ist in diesem Browser nicht gespeichert — bitte erneut einlesen.`,
        };
      const values: Record<string, string | boolean | null> = {};
      for (const z of a.zeilen) {
        if (z.stand !== 'gefuellt' || z.feld.zuordnung === 'vorgeschlagen') continue;
        values[z.feld.name] = z.wert;
      }
      const r = await fillForm(base64ToBytes(b64), values);
      if (!r.ok) return { ok: false, grund: r.fehler };
      const open = a.zeilen.filter(
        (z) => z.feld.zuordnung === 'vorgeschlagen' && z.stand === 'gefuellt',
      ).length;
      return {
        ok: true,
        name: `${fileName(pdf.datei.replace(/\.pdf$/i, ''))}_ausgefuellt.pdf`,
        inhalt: r.bytes,
        report: [
          `${r.gefuellt.length} Felder ausgefüllt.`,
          ...(open > 0
            ? [`${open} nur vorgeschlagene Zuordnung(en) nicht geschrieben — erst bestätigen.`]
            : []),
          ...a.fehlend.map((f) => `„${f}“ fehlt — bleibt leer.`),
          ...r.bericht,
        ],
      };
    },

    formSheetListRead: async ({ name, content }) => {
      const r = await readTables(content, name, {}, []);
      if (!r.ok) return { ok: false, text: `${name}: ${r.fehler}` };
      const existing = new Set(g().formSheetLists.map((q) => q.id));
      const created: DataSource[] = [];
      const report: string[] = [];
      for (const t of r.ergebnis) {
        let id = fileName(t.name || name).toLowerCase();
        for (let i = 2; existing.has(id); i += 1)
          id = `${fileName(t.name || name).toLowerCase()}-${i}`;
        existing.add(id);
        const a = analyseList(id, t, name);
        created.push(a.quelle);
        report.push(`„${a.quelle.name}“: ${a.bericht.join(' ')}`);
      }
      if (created.length === 0)
        return { ok: false, text: `${name}: keine Tabelle mit Werten gefunden.` };
      projectChange({ formSheetLists: [...g().formSheetLists, ...created] });
      return { ok: true, text: report.join(' ') };
    },

    formSheetListRemove: (id) =>
      projectChange({ formSheetLists: g().formSheetLists.filter((q) => q.id !== id) }),

    formSheetListRow: (id, row) =>
      projectChange({
        formSheetLists: g().formSheetLists.map((q) => (q.id === id ? { ...q, zeile: row } : q)),
      }),

    formSheetListKey: (id, column) =>
      projectChange({
        formSheetLists: g().formSheetLists.map((q) =>
          q.id === id ? { ...q, schluessel: column, zeile: null } : q,
        ),
      }),

    datasheetFile: (format, groups) => {
      const { list, values } = g().formSheetData();
      return tableFile(
        datasheetTable(list, values, head(), groups),
        format,
        'Projektdatenblatt',
      );
    },

    checklistFile: (format) => {
      const t = checklistTable(g().formSheetChecklist(), head());
      return tableFile(t, format, 'Prüfliste Formblätter');
    },

    formSheetsFile: () => ({
      name: `Formblaetter${COLLECTION_EXTENSION}`,
      content: collectionText(g().formSheetCollection),
    }),

    formSheetsRead: (text) => {
      const r = readCollection(text);
      if (!r.ok) return { ok: false, text: r.fehler };
      const m = mergeCollection(g().formSheetCollection, r.sammlung);
      save(m.sammlung);
      return { ok: true, text: [m.text, ...r.hinweise].join(' ') };
    },

    formSheetExampleShow: async (on) => {
      if (on === g().formSheetExample) return;
      if (on) {
        own = { sammlung: g().formSheetCollection, pdfs: g().formSheetPdfs };
        const collection = exampleCollection();
        const pdf = exampleFormPdf();
        // The award's own check list is set aside: the example works on a copy of it, so
        // example forms never land in the project (and a save keeps the own one).
        set({
          formSheetExample: true,
          formSheetCollection: collection,
          formSheetPdfs: {},
          formSheetFolderOwn: g().awardFolder,
        } as never);
        // The example's fillable PDF, read like an office's own.
        await readFormFields(pdf).then((r) => {
          if (!r.ok || !g().formSheetExample) return;
          const { list } = g().formSheetData();
          const fb = formSheetFromPdf(
            'beispiel-pdf',
            'Vergabevermerk als PDF-Formular (Beispiel)',
            {
              datei: 'Vergabevermerk_Beispiel.pdf',
              pruefsumme: EXAMPLE_PDF,
              seiten: r.seiten,
              felder: r.felder,
            },
            list,
          );
          const s = g().formSheetCollection;
          set({
            formSheetCollection: {
              ...s,
              formblaetter: [...s.formblaetter, { ...fb, herkunft: 'beispiel' }],
            },
            formSheetPdfs: { ...g().formSheetPdfs, [EXAMPLE_PDF]: bytesToBase64(pdf) },
          } as never);
        });
        return;
      }
      const back = own ?? formSheetsFromStorage();
      own = null;
      set({
        formSheetExample: false,
        formSheetCollection: back.sammlung,
        formSheetPdfs: back.pdfs,
        awardFolder: g().formSheetFolderOwn ?? g().awardFolder,
        formSheetFolderOwn: null,
      } as never);
    },
  };
}
