import {
  type FullObject,
  type FullReadout,
  type FullValue,
  isTypeObjectClass,
  labelOfField,
  lengthScale,
  readModelComplete,
  type SpfModel,
  typeLabel,
} from '@lv-studio/bim';
import type { IfcOptions, IfcTables } from './ifc.js';
import type { CellValue, Column, ConvertedTable, Message } from './types.js';

/**
 * IFC → tables, complete (`ifcToTable(…, { umfang: 'vollstaendig' })`).
 *
 * Everything the model holds as a value arrives in a table, or is named in the report with a count:
 * the rooms with every property and quantity, one table per element class with every field any
 * element carries, the spatial structure, the type objects, and „Alle Werte" — one row per value,
 * the lossless dump. Reading is `readModelComplete()` (modules/bim); this file only shapes tables
 * and words the report.
 */

/** Excel's rows per sheet. */
const EXCEL_ROWS = 1048576;

const STRUCTURE = ['IFCPROJECT', 'IFCSITE', 'IFCBUILDING', 'IFCBUILDINGSTOREY'];

const ORIGIN_WORD: Record<FullValue['origin'], string> = {
  attribut: 'Attribut',
  eigenschaft: 'Eigenschaft',
  menge: 'Menge',
  beziehung: 'Beziehung',
  typ: 'Typ',
};

/** Property and quantity entities in the specification's spelling, for the report. */
const ENTITY_LABEL: Record<string, string> = {
  IFCPROPERTYSINGLEVALUE: 'IfcPropertySingleValue',
  IFCPROPERTYENUMERATEDVALUE: 'IfcPropertyEnumeratedValue',
  IFCPROPERTYLISTVALUE: 'IfcPropertyListValue',
  IFCPROPERTYBOUNDEDVALUE: 'IfcPropertyBoundedValue',
  IFCPROPERTYTABLEVALUE: 'IfcPropertyTableValue',
  IFCPROPERTYREFERENCEVALUE: 'IfcPropertyReferenceValue',
  IFCCOMPLEXPROPERTY: 'IfcComplexProperty',
  IFCQUANTITYLENGTH: 'IfcQuantityLength',
  IFCQUANTITYAREA: 'IfcQuantityArea',
  IFCQUANTITYVOLUME: 'IfcQuantityVolume',
  IFCQUANTITYCOUNT: 'IfcQuantityCount',
  IFCQUANTITYWEIGHT: 'IfcQuantityWeight',
  IFCQUANTITYTIME: 'IfcQuantityTime',
  IFCPHYSICALCOMPLEXQUANTITY: 'IfcPhysicalComplexQuantity',
  IFCPROPERTYSET: 'IfcPropertySet',
  IFCELEMENTQUANTITY: 'IfcElementQuantity',
};

function entityLabel(type: string): string {
  return ENTITY_LABEL[type] ?? type;
}

const ORDER: Record<string, number> = { attr: 0, ctx: 1, pset: 2, qto: 3 };

/**
 * Column keys of a set of objects: attributes in the order the file has them, then relations,
 * properties and quantities, each by how many objects carry them, then by name.
 */
function keysOf(objects: readonly FullObject[]): string[] {
  const count = new Map<string, number>();
  const first = new Map<string, number>();
  for (const object of objects) {
    object.values.forEach((value, index) => {
      count.set(value.key, (count.get(value.key) ?? 0) + 1);
      if (!first.has(value.key)) first.set(value.key, index);
    });
  }
  const group = (key: string) => ORDER[key.slice(0, key.indexOf(':'))] ?? 4;
  return [...count.keys()].sort(
    (a, b) =>
      group(a) - group(b) ||
      (group(a) === 0
        ? (first.get(a) ?? 0) - (first.get(b) ?? 0)
        : (count.get(b) ?? 0) - (count.get(a) ?? 0) || a.localeCompare(b, 'de')),
  );
}

/**
 * Headings: the short name (`FireRating`) where it is unique among all headings of the table,
 * including the fixed ones, the full one (`Pset_DoorCommon.FireRating`) where it is not.
 */
function headings(keys: readonly string[], fixed: readonly string[]): string[] {
  const full = keys.map((key) => labelOfField(key));
  const short = full.map((label) => label.slice(label.lastIndexOf('.') + 1));
  const seen = new Map<string, number>();
  for (const label of [...fixed, ...short]) seen.set(label, (seen.get(label) ?? 0) + 1);
  return short.map((label, index) => (seen.get(label) === 1 ? label : (full[index] as string)));
}

/** The unit of a column: set only when every value in it has the same one. */
function unitOf(values: readonly (FullValue | undefined)[]): string | undefined {
  let unit: string | null | undefined;
  for (const value of values) {
    if (!value || value.value === null) continue;
    if (unit === undefined) unit = value.unit;
    else if (unit !== value.unit) return undefined;
  }
  return unit ?? undefined;
}

function valueMap(object: FullObject): Map<string, FullValue> {
  const out = new Map<string, FullValue>();
  for (const value of object.values) out.set(value.key, value);
  return out;
}

/** The columns for `keys` over `objects`, with headings and shared units. */
function columnsFor(
  keys: readonly string[],
  maps: readonly Map<string, FullValue>[],
  fixedLabels: readonly string[],
): Column[] {
  const labels = headings(keys, fixedLabels);
  return keys.map((key, index) => {
    const column: Column = { key, label: labels[index] as string };
    const unit = unitOf(maps.map((map) => map.get(key)));
    if (unit) column.einheit = unit;
    return column;
  });
}

const NOTE =
  'Spaltenschlüssel nennen die Herkunft (attr: Attribut, pset: Eigenschaftssatz, qto: Mengensatz, ctx: Beziehung). Zahlen ungerundet; Längen, Flächen und Volumen in m, m², m³, andere Zahlen wie in der Datei.';

function classTable(type: string, objects: readonly FullObject[], fileName: string, withStorey: boolean): ConvertedTable {
  const label = typeLabel(type);
  const fixedKeys = ['attr:GlobalId', 'attr:Name', ...(withStorey ? ['ctx:geschoss'] : [])];
  const fixed: Column[] = [
    { key: 'attr:GlobalId', label: 'GlobalId' },
    { key: 'klasse', label: 'Klasse' },
    { key: 'attr:Name', label: 'Name' },
    ...(withStorey ? [{ key: 'ctx:geschoss', label: 'Geschoss' }] : []),
  ];
  const maps = objects.map(valueMap);
  const keys = keysOf(objects).filter((key) => !fixedKeys.includes(key));
  const columns = [...fixed, ...columnsFor(keys, maps, fixed.map((c) => c.label))];
  const rows = objects.map((object, index) => {
    const map = maps[index] as Map<string, FullValue>;
    const row: Record<string, CellValue> = { klasse: label };
    for (const column of columns) {
      if (column.key === 'klasse') continue;
      row[column.key] = map.get(column.key)?.value ?? null;
    }
    // The GlobalId as the file writes it, also when it is not a valid one.
    row['attr:GlobalId'] = object.globalId === '' ? null : object.globalId;
    return row;
  });
  return {
    name: label,
    spalten: columns,
    zeilen: rows,
    hinweise: [`${objects.length} × ${label} aus ${fileName}. ${NOTE}`],
  };
}

/** The rooms table of the standard reader, with every further value of the spaces as columns. */
function completeRooms(rooms: ConvertedTable, spaces: readonly FullObject[]): ConvertedTable {
  const maps = spaces.map(valueMap);
  // What the fixed columns already say: number (Name), name (LongName), storey, GlobalId.
  const covered = new Set(['attr:GlobalId', 'attr:Name', 'attr:LongName', 'ctx:geschoss']);
  const keys = keysOf(spaces).filter((key) => !covered.has(key));
  const columns = columnsFor(keys, maps, rooms.spalten.map((c) => c.label));
  const zeilen = rooms.zeilen.map((row, index) => {
    const map = maps[index];
    const out: Record<string, CellValue> = { ...row };
    // A fixed value from a declared quantity: the readout's exact number for that quantity.
    for (const key of ['flaeche', 'hoehe', 'umfang']) {
      const source = row[`${key}_herkunft`];
      const exact = typeof source === 'string' ? map?.get(`qto:${source}`) : undefined;
      if (exact && typeof exact.value === 'number' && exact.unit !== null) out[key] = exact.value;
    }
    for (const column of columns) out[column.key] = map?.get(column.key)?.value ?? null;
    return out;
  });
  return {
    ...rooms,
    spalten: [...rooms.spalten, ...columns],
    zeilen,
    hinweise: [...rooms.hinweise, NOTE],
  };
}

const ALL_COLUMNS: Column[] = [
  { key: 'globalid', label: 'GlobalId' },
  { key: 'klasse', label: 'Klasse' },
  { key: 'name', label: 'Name' },
  { key: 'herkunft', label: 'Herkunft' },
  { key: 'satz', label: 'Satz' },
  { key: 'bezeichnung', label: 'Bezeichnung' },
  { key: 'wert', label: 'Wert' },
  { key: 'einheit', label: 'Einheit' },
  { key: 'messart', label: 'Messart' },
  { key: 'wert_datei', label: 'Wert laut Datei' },
];

function allValues(objects: readonly FullObject[]): Record<string, CellValue>[] {
  const rows: Record<string, CellValue>[] = [];
  for (const object of objects) {
    for (const value of object.values) {
      // GlobalId and Name are the row's own columns.
      if (value.key === 'attr:GlobalId' || value.key === 'attr:Name') continue;
      rows.push({
        globalid: object.globalId || null,
        klasse: typeLabel(object.type),
        name: object.name || null,
        herkunft: ORIGIN_WORD[value.origin],
        satz: value.set || null,
        bezeichnung: value.name,
        wert: value.value,
        einheit: value.unit,
        messart: value.measure || null,
        wert_datei: value.raw,
      });
    }
  }
  return rows;
}

function allValueTables(rows: Record<string, CellValue>[], fileName: string, perSheet: number | undefined): ConvertedTable[] {
  const hint = `Ein Wert je Zeile aus ${fileName}: Attribute, Eigenschaften, Mengen, Beziehungen und vom Typobjekt geerbte Werte (Herkunft „Typ“). „Wert laut Datei“ steht da, wo die Zahl umgerechnet ist (Länge in m).`;
  // One note row and the heading row stand above the values on each sheet.
  const limit = Math.max(1, perSheet ?? EXCEL_ROWS - 2);
  const chunks: Record<string, CellValue>[][] = [];
  for (let start = 0; start < rows.length; start += limit) chunks.push(rows.slice(start, start + limit));
  if (chunks.length === 0) chunks.push([]);
  return chunks.map((zeilen, index) => ({
    name: index === 0 ? 'Alle Werte' : `Alle Werte ${index + 1}`,
    spalten: ALL_COLUMNS.map((column) => ({ ...column })),
    zeilen,
    hinweise: [hint],
  }));
}

function listed(map: ReadonlyMap<string, number>, label: (type: string) => string = (t) => t, max = 8): string {
  const entries = [...map.entries()].sort((a, b) => b[1] - a[1]);
  const shown = entries.slice(0, max).map(([type, count]) => `${label(type)} (${count})`);
  return `${shown.join(', ')}${entries.length > max ? ` und ${entries.length - max} weitere` : ''}`;
}

function sum(map: ReadonlyMap<string, number>): number {
  let total = 0;
  for (const count of map.values()) total += count;
  return total;
}

function completenessReport(
  readout: FullReadout,
  objects: number,
  tables: number,
  values: number,
  allTables: number,
  inherited: number,
  report: Message[],
): void {
  const { stats } = readout;
  report.push({
    art: 'info',
    text: `Vollständig ausgelesen: ${objects} Objekte in ${tables} Tabellen, ${values} Werte im Blatt „Alle Werte“${allTables > 1 ? ` (auf ${allTables} Blätter verteilt: Excel fasst ${EXCEL_ROWS} Zeilen je Blatt)` : ''}.`,
  });

  const unreadCount = (types: (type: string) => boolean) =>
    [...stats.unreadKinds.entries()].filter(([type]) => types(type)).reduce((n, [, ids]) => n + ids.size, 0);
  const isQuantity = (type: string) => type.startsWith('IFCQUANTITY') || type === 'IFCPHYSICALCOMPLEXQUANTITY';

  const pIn = sum(stats.propertiesInFile);
  const pOut = stats.propertiesWritten.size;
  if (pIn > 0 || pOut > 0) {
    const missing = pIn - pOut;
    report.push({
      art: missing > 0 ? 'verworfen' : 'info',
      text: `Eigenschaften in der Datei: ${pIn} (${listed(stats.propertiesInFile, entityLabel)}); übertragen: ${pOut}${missing > 0 ? `; nicht übertragen: ${missing}, Gründe in den folgenden Zeilen` : ''}.`,
    });
    const unread = unreadCount((type) => !isQuantity(type));
    const orphan = missing - unread;
    if (orphan > 0) {
      report.push({
        art: 'verworfen',
        text: `${orphan} Eigenschaften stehen in keinem Satz an einem Objekt (Satz ohne Objekt, an einem Material oder Profil, ohne Namen) und sind nicht übertragen.`,
      });
    }
  }
  const qIn = sum(stats.quantitiesInFile);
  const qOut = stats.quantitiesWritten.size;
  if (qIn > 0 || qOut > 0) {
    const missing = qIn - qOut;
    report.push({
      art: missing > 0 ? 'verworfen' : 'info',
      text: `Mengen in der Datei: ${qIn} (${listed(stats.quantitiesInFile, entityLabel)}); übertragen: ${qOut}${missing > 0 ? `; nicht übertragen: ${missing}` : ''}.`,
    });
    const orphan = missing - unreadCount(isQuantity);
    if (orphan > 0) {
      report.push({
        art: 'verworfen',
        text: `${orphan} Mengen stehen in keinem Mengensatz an einem Objekt und sind nicht übertragen.`,
      });
    }
  }
  if (stats.unreadKinds.size > 0) {
    const counts = new Map([...stats.unreadKinds.entries()].map(([type, ids]) => [type, ids.size] as const));
    report.push({
      art: 'verworfen',
      text: `Eigenschafts- und Mengenarten nicht gelesen, ihre Werte fehlen: ${listed(counts, entityLabel, 20)}.`,
    });
  }
  if (stats.orphanSets.length > 0) {
    const names = [...new Set(stats.orphanSets.map((set) => set.name || '(ohne Namen)'))];
    report.push({
      art: 'verworfen',
      text: `${stats.orphanSets.length} Eigenschafts- oder Mengensätze an keinem Objekt, nicht übertragen: ${names.slice(0, 8).join(', ')}${names.length > 8 ? ' …' : ''}.`,
    });
  }
  if (stats.unreadDefinitions.size > 0) {
    const counts = new Map([...stats.unreadDefinitions.entries()].map(([type, ids]) => [type, ids.size] as const));
    report.push({
      art: 'verworfen',
      text: `Eigenschaftsdefinitionen mit festen Attributen nicht gelesen: ${listed(counts)}.`,
    });
  }
  if (inherited > 0) {
    report.push({
      art: 'info',
      text: `${inherited} Werte vom Typobjekt geerbt (Herkunft „Typ“): sie stehen beim Typ und bei jedem Element dieses Typs; hat das Element denselben Wert selbst, gilt seiner.`,
    });
  }
  if (stats.emptyProperties > 0) {
    report.push({
      art: 'info',
      text: `${stats.emptyProperties} Eigenschaften ohne Wert: als leere Zelle übertragen, nicht als 0.`,
    });
  }
  if (stats.ownUnit > 0) {
    report.push({
      art: 'unklar',
      text: `${stats.ownUnit} Werte nennen ihre eigene Einheit: die Zahl steht wie in der Datei, ohne Umrechnung und ohne Einheit.`,
    });
  }
  if (stats.descriptions > 0) {
    report.push({
      art: 'verworfen',
      text: `Beschreibungen (Description) von ${stats.descriptions} Eigenschaften und Mengen nicht übertragen.`,
    });
  }
  const unreadRelations = new Map(
    [...stats.relations.entries()].filter(([, entry]) => !entry.read).map(([type, entry]) => [type, entry.count] as const),
  );
  if (unreadRelations.size > 0) {
    report.push({ art: 'verworfen', text: `Beziehungen nicht übertragen: ${listed(unreadRelations, (t) => t, 20)}.` });
  }
  if (stats.otherBoundaries > 0) {
    report.push({
      art: 'verworfen',
      text: `${stats.otherBoundaries} Raumbegrenzungen zu anderen Bauteilen als Türen und Fenstern nicht übertragen.`,
    });
  }
  if (stats.geometry.size > 0) {
    report.push({
      art: 'info',
      text: `Geometrie, Platzierungen und Darstellungen sind keine Werte und werden nicht übertragen: ${sum(stats.geometry)} Einträge (${listed(stats.geometry, (t) => t, 6)}).`,
    });
  }
  if (stats.other.size > 0) {
    report.push({
      art: 'verworfen',
      text: `Weitere Einträge ohne eigene Zeile (Einheiten, Materialien, Klassifikationen, Personen …), nur über eine Beziehung übertragen (Material- und Klassifikationsnamen) oder gar nicht: ${listed(stats.other, (t) => t, 12)}.`,
    });
  }
}

/** The complete readout as tables, in workbook order; the report gets the completeness lines. */
export function completeTables(
  model: SpfModel,
  rooms: { tabelle: ConvertedTable; schema: string },
  fileName: string,
  options: IfcOptions,
  report: Message[],
): IfcTables {
  const readout = readModelComplete(model, { scale: lengthScale(model).scale });
  const spaces = readout.byType.get('IFCSPACE') ?? [];
  const raeume = completeRooms(rooms.tabelle, spaces);

  const elementTypes: string[] = [];
  const typeTypes: string[] = [];
  for (const type of readout.byType.keys()) {
    if (type === 'IFCSPACE' || STRUCTURE.includes(type)) continue;
    (isTypeObjectClass(type) ? typeTypes : elementTypes).push(type);
  }
  const table = (type: string, withStorey: boolean) =>
    classTable(type, readout.byType.get(type) ?? [], fileName, withStorey);
  const elemente = elementTypes.map((type) => table(type, true));
  const struktur = STRUCTURE.filter((type) => readout.byType.has(type)).map((type) => table(type, false));
  const typen = typeTypes.map((type) => table(type, false));

  const ordered = [
    ...spaces,
    ...elementTypes.flatMap((type) => readout.byType.get(type) ?? []),
    ...STRUCTURE.flatMap((type) => readout.byType.get(type) ?? []),
    ...typeTypes.flatMap((type) => readout.byType.get(type) ?? []),
  ];
  const rows = allValues(ordered);
  const alleWerte = allValueTables(rows, fileName, options.zeilenJeBlatt);

  const invalid = new Map<string, number>();
  for (const object of ordered) {
    if (object.globalIdIssue) invalid.set(typeLabel(object.type), (invalid.get(typeLabel(object.type)) ?? 0) + 1);
  }
  if (invalid.size > 0) {
    report.push({
      art: 'unklar',
      text: `Objekte mit ungültiger GlobalId (nicht 22 Zeichen) trotzdem ausgegeben, die GlobalId wie in der Datei: ${listed(invalid, (t) => t, 20)}.`,
    });
  }
  const inherited = ordered.reduce((n, object) => n + object.values.filter((v) => v.origin === 'typ').length, 0);
  completenessReport(
    readout,
    raeume.zeilen.length + ordered.length - spaces.length,
    1 + elemente.length + struktur.length + typen.length + alleWerte.length,
    rows.length,
    alleWerte.length,
    inherited,
    report,
  );
  return { raeume, elemente, struktur, typen, alleWerte, schema: rooms.schema };
}
