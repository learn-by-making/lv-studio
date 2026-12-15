import {
  defaultFields,
  defaultMapping,
  extractRoomData,
  fieldsOf,
  headingsFor,
  type IfcSpaceData,
  lengthScale,
  parseSpf,
  readElements,
  type SpfModel,
  typeLabel,
  elementTypes as typesOf,
} from '@lv-studio/bim';
import { parseDe } from '@lv-studio/lv-model';
import { completeTables } from './ifc-complete.js';
import {
  errorText,
  type Message,
  type Column,
  type ConvertedTable,
  type ConverterResult,
  type CellValue,
} from './types.js';

/**
 * IFC → tables, the light version of the BIM module.
 *
 * Everything is read through `modules/bim`: `extractRoomData` for the spaces,
 * `readElements` / `fieldsOf` / `defaultFields` / `headingsFor` for the
 * elements. No STEP parsing here, and no column the module could not name:
 * an attribute is offered only from `TYPE_ATTRIBUTES` and the common
 * `IfcObject` attributes, everything else comes from property and quantity
 * sets. A value the model does not have stays an empty cell.
 */

/** The space columns. Each value column has a „… Herkunft" column next to it. */
export const ROOM_COLUMNS: readonly Column[] = [
  { key: 'nummer', label: 'Nummer' },
  { key: 'name', label: 'Name' },
  { key: 'geschoss', label: 'Geschoss' },
  { key: 'flaeche', label: 'Fläche', einheit: 'm²' },
  { key: 'flaeche_herkunft', label: 'Fläche Herkunft' },
  { key: 'hoehe', label: 'Höhe', einheit: 'm' },
  { key: 'hoehe_herkunft', label: 'Höhe Herkunft' },
  { key: 'umfang', label: 'Umfang', einheit: 'm' },
  { key: 'umfang_herkunft', label: 'Umfang Herkunft' },
  { key: 'globalid', label: 'GlobalId' },
];

/** Types that are the building's structure or definitions, not elements. */
const NO_ELEMENTS = new Set([
  'IFCPROJECT',
  'IFCSITE',
  'IFCBUILDING',
  'IFCBUILDINGSTOREY',
  'IFCSPACE',
]);

function isTypeObject(type: string): boolean {
  return /(TYPE|STYLE)$/.test(type);
}

function pick(
  space: IfcSpaceData,
  names: readonly string[],
): { value: number; set: string; name: string; kind: string } | null {
  for (const name of names) {
    const found = space.quantities.find((q) => q.name.toLowerCase() === name.toLowerCase());
    if (found) return { value: found.value, set: found.set, name: found.name, kind: found.kind };
  }
  return null;
}

export interface IfcOptions {
  /** IFC classes to list (`IFCDOOR`, `IfcWall` …). Default: every element class in the model. */
  klassen?: readonly string[];
  /**
   * Field keys per class (as `elementFields` names them, e.g.
   * `pset:Pset_DoorCommon.FireRating`). Default: `defaultFields()` — the
   * fields every element of the class carries.
   */
  felder?: Readonly<Record<string, readonly string[]>>;
  /** Extra space property keys (`Pset.Name`) as columns. */
  raumFelder?: readonly string[];
  /**
   * `standard` (default): the rooms' fixed columns and, per element class, the fields every element
   * carries, numbers on two decimals — what LV-Studio's workflow („Modell → Liste") reads.
   * `vollstaendig`: the whole model (ifc-complete.ts) — every field, structure and type tables, the
   * long table „Alle Werte" and exact numbers. `klassen`, `felder` and `raumFelder` do not apply there:
   * nothing is left to choose.
   */
  umfang?: 'standard' | 'vollstaendig';
  /**
   * Complete mode: rows of „Alle Werte" per table before it continues in „Alle Werte 2" …
   * Default: what fits on one Excel sheet.
   */
  zeilenJeBlatt?: number;
}

export interface IfcTables {
  raeume: ConvertedTable;
  elemente: ConvertedTable[];
  schema: string;
  /** Complete mode: IfcProject, IfcSite, IfcBuilding, IfcBuildingStorey, as far as present. */
  struktur?: ConvertedTable[];
  /** Complete mode: one table per type-object class (IfcDoorType, IfcWindowStyle …). */
  typen?: ConvertedTable[];
  /** Complete mode: „Alle Werte", one row per value, continued in „Alle Werte 2" … when too long. */
  alleWerte?: ConvertedTable[];
}

/** Every table of a result in the order a workbook takes them: rooms first. */
export function ifcTablesInOrder(tables: IfcTables): ConvertedTable[] {
  return [
    tables.raeume,
    ...tables.elemente,
    ...(tables.struktur ?? []),
    ...(tables.typen ?? []),
    ...(tables.alleWerte ?? []),
  ];
}

/**
 * The spaces with their fixed columns. `exact` (the complete mode) keeps the numbers unrounded and
 * leaves out the line about properties not taken: the complete mode takes them all.
 */
export function roomTable(
  ifcText: string,
  fileName: string,
  roomFields: readonly string[],
  report: Message[],
  exact = false,
): { tabelle: ConvertedTable; schema: string } {
  const data = extractRoomData(ifcText, fileName);
  const mapping = defaultMapping();
  for (const warning of data.warnings) {
    report.push({ art: 'unklar', text: `${warning.text}. ${warning.hint}` });
  }

  const columns: Column[] = ROOM_COLUMNS.map((s) => ({ ...s }));
  for (const key of roomFields) columns.push({ key: `pset:${key}`, label: key });

  const lines = data.spaces.map((space) => {
    const row: Record<string, CellValue> = {
      nummer: space.number || null,
      name: space.name || null,
      geschoss: space.storey || null,
      globalid: space.globalId || null,
    };
    const fields = [
      ['flaeche', mapping.floorArea, 'area'],
      ['hoehe', mapping.height, 'length'],
      ['umfang', mapping.perimeter, 'length'],
    ] as const;
    for (const [key, names, kind] of fields) {
      const found = pick(space, names);
      // A quantity of the wrong kind (a „Height" given as an area) is not
      // taken: the heading promises the unit.
      if (found && found.kind === kind) {
        row[key] = exact ? found.value : Math.round(found.value * 1000) / 1000;
        row[`${key}_herkunft`] = `${found.set}.${found.name}`;
      } else {
        row[key] = null;
        row[`${key}_herkunft`] = null;
      }
    }
    for (const key of roomFields) {
      const value = space.properties[key];
      row[`pset:${key}`] = value === undefined || value === '' ? null : value;
    }
    return row;
  });

  const missing = (key: string) => lines.filter((row) => row[key] === null).length;
  for (const [key, label] of [
    ['flaeche', 'Fläche'],
    ['hoehe', 'Höhe'],
    ['umfang', 'Umfang'],
  ] as const) {
    const n = missing(key);
    if (n > 0) {
      report.push({
        art: 'unklar',
        text: `${n} von ${lines.length} Räumen ohne ${label}; die Zellen bleiben leer.`,
        spalte: label,
      });
    }
  }

  const geometry = lines.filter((row) =>
    ['flaeche_herkunft', 'hoehe_herkunft', 'umfang_herkunft'].some((k) =>
      String(row[k] ?? '').startsWith('Geometrie.'),
    ),
  ).length;
  if (geometry > 0) {
    report.push({
      art: 'info',
      text: `${geometry} Räume mit Werten aus dem Raumumriss (Herkunft „Geometrie.…“), nicht aus deklarierten Basismengen.`,
    });
  }

  const offered = new Set(roomFields);
  const otherProps = new Set<string>();
  for (const space of data.spaces) {
    for (const key of Object.keys(space.properties)) if (!offered.has(key)) otherProps.add(key);
  }
  if (otherProps.size > 0 && !exact) {
    report.push({
      art: 'verworfen',
      text: `Raumeigenschaften nicht als Spalte übernommen (über „raumFelder“ wählbar): ${[...otherProps].sort().join(', ')}.`,
    });
  }

  return {
    tabelle: {
      name: 'Räume',
      spalten: columns,
      zeilen: lines,
      hinweise: [`Aus ${fileName} (${data.source.schema}); Längen in m, Flächen in m².`],
    },
    schema: data.source.schema,
  };
}

/** Quantities and scaled lengths come back formatted (`12,50`); they are numbers. */
function elementValue(key: string, value: string | undefined): CellValue {
  if (value === undefined || value.trim() === '') return null;
  if (key.startsWith('qto:') || key === 'attr:OverallHeight' || key === 'attr:OverallWidth') {
    const n = parseDe(value);
    return n === null ? value : n;
  }
  return value;
}

function elementTable(
  model: SpfModel,
  type: string,
  scale: number,
  fieldNames: readonly string[] | undefined,
  fileName: string,
  report: Message[],
): ConvertedTable {
  const reads = readElements(model, type, scale);
  const fields = fieldsOf(reads);
  const available = new Set(fields.map((f) => f.key));
  const fixed = ['attr:GlobalId', 'attr:Name', 'ctx:geschoss'];
  const chosen = (fieldNames ?? defaultFields(fields)).filter((key) => !fixed.includes(key));

  const unknown = chosen.filter((key) => !available.has(key));
  if (unknown.length > 0) {
    report.push({
      art: 'unklar',
      text: `${typeLabel(type)}: Felder im Modell nicht vorhanden, Spalten leer: ${unknown.join(', ')}.`,
    });
  }
  const notChosen = fields.filter((f) => !fixed.includes(f.key) && !chosen.includes(f.key));
  if (notChosen.length > 0) {
    report.push({
      art: 'verworfen',
      text: `${typeLabel(type)}: Felder nicht gewählt (nicht bei allen Elementen vorhanden oder abgewählt): ${notChosen
        .map((f) => `${f.label} (${f.present}/${f.total})`)
        .join(', ')}.`,
    });
  }

  if (chosen.some((key) => key.startsWith('qto:') || /^attr:Overall(Height|Width)$/.test(key))) {
    report.push({
      art: 'unklar',
      text: `${typeLabel(type)}: Maße und Mengen kommen aus dem BIM-Modul auf zwei Nachkommastellen gerundet (0,885 m wird 0,89 m).`,
    });
  }
  const headings = headingsFor(chosen);
  const columns: Column[] = [
    { key: 'attr:GlobalId', label: 'GlobalId' },
    { key: 'klasse', label: 'Klasse' },
    { key: 'attr:Name', label: 'Name' },
    { key: 'ctx:geschoss', label: 'Geschoss' },
    ...chosen.map((key, index) => ({ key, label: headings[index] as string })),
  ];
  const lines = reads.map((read) => {
    const row: Record<string, CellValue> = { klasse: typeLabel(type) };
    for (const column of columns) {
      if (column.key === 'klasse') continue;
      row[column.key] = elementValue(column.key, read.values.get(column.key));
    }
    return row;
  });

  return {
    name: typeLabel(type),
    spalten: columns,
    zeilen: lines,
    hinweise: [
      `${reads.length} × ${typeLabel(type)} aus ${fileName}. Spaltenschlüssel nennen die Herkunft (attr: Attribut, pset: Eigenschaftssatz, qto: Mengensatz, ctx: Beziehung). Längen und Mengen in m, m², m³, auf zwei Nachkommastellen.`,
    ],
  };
}

/** IFC text → a table of spaces and one table per element class. */
export function ifcToTable(
  ifcText: string,
  fileName: string,
  options: IfcOptions = {},
): ConverterResult<IfcTables> {
  const report: Message[] = [];
  let model: SpfModel;
  let rooms: { tabelle: ConvertedTable; schema: string };
  const complete = options.umfang === 'vollstaendig';
  try {
    model = parseSpf(ifcText);
    rooms = roomTable(ifcText, fileName, complete ? [] : (options.raumFelder ?? []), report, complete);
    if (complete) {
      return {
        ok: true,
        ergebnis: completeTables(model, rooms, fileName, options, report),
        bericht: report,
      };
    }
  } catch (error) {
    return { ok: false, fehler: errorText(error), bericht: report };
  }

  const scale = lengthScale(model).scale;
  const present = typesOf(model);
  const wanted =
    options.klassen?.map((k) => k.toUpperCase()) ??
    present.map((t) => t.type).filter((t) => !NO_ELEMENTS.has(t) && !isTypeObject(t));
  if (options.klassen === undefined) {
    const skipped = present.filter((t) => !wanted.includes(t.type) && t.type !== 'IFCSPACE');
    if (skipped.length > 0) {
      report.push({
        art: 'info',
        text: `Nicht als Liste ausgegeben (Struktur oder Typobjekte, über „klassen“ wählbar): ${skipped
          .map((t) => `${t.label} (${t.count})`)
          .join(', ')}.`,
      });
    }
    // A GlobalId that is not 22 characters long makes the module treat the
    // entity as a non-object. Say so instead of listing nothing silently.
    const listed = new Set(present.map((t) => t.type));
    const invalid = [...model.byType.entries()].filter(([type, ids]) => {
      if (listed.has(type) || NO_ELEMENTS.has(type) || isTypeObject(type)) return false;
      if (/^IFC(REL|PROPERTY|ELEMENTQUANTITY|QUANTITY)/.test(type)) return false;
      const first = ids[0] === undefined ? undefined : model.entities.get(ids[0]);
      const id = first?.attributes[0];
      return (
        id?.kind === 'string' && /^[0-9A-Za-z_$]{18,26}$/.test(id.value) && id.value.length !== 22
      );
    });
    if (invalid.length > 0) {
      report.push({
        art: 'unklar',
        text: `Objekte mit ungültiger GlobalId (nicht 22 Zeichen) nicht als Liste ausgegeben, über „klassen“ wählbar: ${invalid
          .map(([type, ids]) => `${typeLabel(type)} (${ids.length})`)
          .join(', ')}.`,
      });
    }
  }

  const elements: ConvertedTable[] = [];
  for (const type of wanted) {
    if (!model.byType.has(type)) {
      report.push({ art: 'unklar', text: `${typeLabel(type)} kommt im Modell nicht vor.` });
      continue;
    }
    elements.push(
      elementTable(
        model,
        type,
        scale,
        options.felder?.[type] ?? options.felder?.[typeLabel(type)],
        fileName,
        report,
      ),
    );
  }

  return {
    ok: true,
    ergebnis: { raeume: rooms.tabelle, elemente: elements, schema: rooms.schema },
    bericht: report,
  };
}
