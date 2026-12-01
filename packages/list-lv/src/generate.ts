import {
  type ColumnMapping,
  defaultProductPolicy,
  fieldFor,
  looksLikeProduct,
  type ProductField,
  type ProductPolicy,
  type ProductReport,
  parseDe,
  productField,
  productText,
  type SourceTable,
} from '@lv-studio/lv-model';
import type { PositionProposal, Warning } from '@lv-studio/module-api';
import { fieldOf, identityFields, type ListKind } from './kinds.js';

/**
 * Any list becomes a bill of quantities.
 *
 * **Rows that are the same become one position.** Twelve windows that differ
 * only in their number are one position with quantity 12 — writing them out
 * twelve times is what makes a generated LV useless.
 *
 * What „the same" means is the planner's choice: `groupBy` names the columns
 * that have to match. The default is every property and dimension of the kind
 * plus every free column, so nothing that differs is merged unless somebody
 * decided it does not matter.
 *
 * **The quantity** is the number of rows (times the list's count column), or
 * the sum of one numeric column the planner picks (`quantityBy`). A row whose
 * value is missing is left out and named, never counted as zero.
 *
 * Every column a kind has no field for is a **free column**: usable for
 * grouping and in the texts under the file's own heading. Only product
 * columns stay out (see `readRows`).
 */

export interface ListSettings {
  /**
   * Fields and free columns that make two rows the same position. Not set:
   * the default above. Empty: all rows are one position.
   */
  groupBy?: string[];
  /** Field or free column whose numbers are summed. Not set: rows are counted. */
  quantityBy?: string;
  /** Overrides for the templates. */
  shortText?: string;
  longText?: string;
  /** Unit of the positions. Not set: „St" when counting, else from the heading. */
  unit?: string;
  /** Which field the LV is divided by, or none for one flat title. */
  titleBy?: string;
  /** Name of the one flat title (no `titleBy`). Not set: the subject of the kind. */
  titleName?: string;
}

export const DEFAULT_SETTINGS: ListSettings = {};

/* ---------- free columns ---------- */

/** A column of the file that no field of the kind claimed. */
export interface FreeColumn {
  /** Placeholder name, e.g. `feuerschutz` for „Feuerschutz". */
  key: string;
  /** The heading as the file writes it. */
  column: string;
}

/** A placeholder name from a heading: „Rw [dB]" → `rw`, „Öffnungsart" → `öffnungsart`. */
export function columnKey(heading: string): string {
  const key = String(heading)
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '');
  return key === '' ? 'spalte' : key;
}

function isProductColumn(column: string, options?: ProductOptions): boolean {
  return fieldFor(options?.productFields ?? [], column) !== undefined || looksLikeProduct(column);
}

/**
 * The free columns of a list, in file order.
 *
 * A product column is not one of them: a manufacturer name must not reach a
 * position text or decide what is one position unless somebody ticked it, and
 * that path lives in `readRows`.
 */
export function listColumns(
  header: readonly string[],
  mapping: readonly ColumnMapping[],
  kind: ListKind,
  options?: ProductOptions,
): FreeColumn[] {
  const taken = new Set(kind.fields.map((field) => field.key));
  const result: FreeColumn[] = [];
  for (const entry of mapping) {
    if (entry.field !== '' || entry.column.trim() === '') continue;
    if (!header.includes(entry.column) || isProductColumn(entry.column, options)) continue;
    const base = columnKey(entry.column);
    let key = base;
    for (let n = 2; taken.has(key); n += 1) key = `${base}_${n}`;
    taken.add(key);
    result.push({ key, column: entry.column });
  }
  return result;
}

/* ---------- templates ---------- */

/**
 * Fill one line of a template.
 *
 * `{feld}` is the value. `{feld? Text}` is text that appears only when the
 * field has one. A line with an empty plain placeholder is **dropped
 * entirely** — „Brandschutz: ." in a tender document is worse than silence.
 *
 * Comma-separated parts work the same way within a line, so a short text does
 * not end in a dangling comma.
 *
 * A field name is any run of letters, digits and `_` in any script: `\w`
 * stops at „ü", and `{drücker}` then reached the tender unfilled.
 */
export function renderLine(template: string, values: Record<string, string>): string {
  const conditional = String(template).replace(
    /\{([\p{L}\p{N}_]+)\?([^}]*)\}/gu,
    (_, key: string, text: string) => ((values[key] ?? '') === '' ? '' : text),
  );

  const parts = conditional.split(',').map((part) => {
    const keys = [...part.matchAll(/\{([\p{L}\p{N}_]+)\}/gu)].map((match) => match[1] as string);
    if (keys.length > 0 && keys.every((key) => (values[key] ?? '') === '')) return '';
    return part
      .replace(/\{([\p{L}\p{N}_]+)\}/gu, (_, key: string) => values[key] ?? '')
      .replace(/[ \t]+/g, ' ')
      .trim();
  });

  const joined = parts.filter((part) => part !== '').join(', ');
  // A line that still has an empty placeholder has nothing to say.
  return /\{[\p{L}\p{N}_]+\}/u.test(joined) ? '' : joined;
}

/** A whole template: one line per statement, empty ones dropped. */
export function renderText(template: string, values: Record<string, string>): string {
  return String(template)
    .split(/\r?\n/)
    .map((line) => renderLine(line, values))
    .filter((line) => line !== '')
    .join('\n');
}

/** Which fields a template mentions — used to check it before it is saved. */
export function placeholdersOf(template: string): string[] {
  return [...String(template).matchAll(/\{([\p{L}\p{N}_]+)\??[^}]*\}/gu)].map(
    (match) => match[1] as string,
  );
}

/** Placeholders that name no field of this kind and no free column. A typo, caught before use. */
export function unknownPlaceholders(
  template: string,
  kind: ListKind,
  free: readonly FreeColumn[] = [],
): string[] {
  return [...new Set(placeholdersOf(template))].filter(
    (key) => fieldOf(kind, key) === undefined && !free.some((column) => column.key === key),
  );
}

/* ---------- rows ---------- */

export interface ListRow {
  /** The row's id, or its line number when the list has none. */
  id: string;
  values: Record<string, string>;
  /** How many items this row stands for. One unless the list counts. */
  count: number;
  /** Columns nothing claimed, kept so nothing is lost. */
  notes: Record<string, string>;
  line: number;
}

function parseCount(text: string): number {
  const value = Number(String(text).replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 1;
}

export interface ProductOptions {
  productFields?: readonly ProductField[];
  productPolicy?: ProductPolicy;
}

export function readRows(
  table: SourceTable,
  mapping: readonly ColumnMapping[],
  kind: ListKind,
  options?: ProductOptions,
): { rows: ListRow[]; warnings: Warning[]; products: ProductReport } {
  const index = new Map<string, number>();
  mapping.forEach((entry) => {
    if (entry.field === '') return;
    const at = table.header.indexOf(entry.column);
    if (at >= 0) index.set(entry.field, at);
  });

  // A column that names a product is not a note. „Fabrikat: Schüco" in the
  // long text specifies a manufacturer, and nobody decided that — the column
  // was simply there. Unless the planner ticked it, the name stays out and
  // what the field stood for goes in instead.
  const products = options?.productFields ?? [];
  const policy = options?.productPolicy ?? defaultProductPolicy();
  const noteColumns = mapping
    .filter((entry) => entry.field === '')
    .map((entry) => ({ column: entry.column, at: table.header.indexOf(entry.column) }))
    .filter((entry) => entry.at >= 0);

  const idField = kind.fields.find((field) => field.role === 'id');
  const countField = kind.fields.find((field) => field.role === 'count');
  const free = listColumns(table.header, mapping, kind, options).map((column) => ({
    key: column.key,
    at: table.header.indexOf(column.column),
  }));

  const rows: ListRow[] = [];
  const warnings: Warning[] = [];
  const seen = new Set<string>();
  const suppressed = new Map<string, number>();
  const silent = new Set<string>();
  const tendered = new Set<string>();

  table.rows.forEach((raw, position) => {
    if (raw.every((cell) => cell.trim() === '')) return;

    const values: Record<string, string> = {};
    for (const [field, at] of index) values[field] = (raw[at] ?? '').trim();
    // Free columns join the values under their own key, empty included: an
    // empty cell is a different answer from a filled one when grouping.
    for (const column of free) values[column.key] = (raw[column.at] ?? '').trim();

    const written = idField ? (values[idField.key] ?? '') : '';
    const id = written === '' ? `Zeile ${position + 1}` : written;
    if (written !== '' && seen.has(written)) {
      warnings.push({
        kind: 'duplicateId',
        text: `${kind.label}: Nummer ${written} kommt mehrfach vor`,
        hint: 'Beide Zeilen bleiben erhalten. Besser in der Quelle bereinigen.',
      });
    }
    seen.add(id);

    const notes: Record<string, string> = {};
    for (const note of noteColumns) {
      const value = (raw[note.at] ?? '').trim();
      if (value === '') continue;

      const product =
        fieldFor(products, note.column) ??
        (looksLikeProduct(note.column) ? productField(note.column) : undefined);
      if (!product) {
        notes[note.column] = value;
        continue;
      }

      const rendered = productText(product, value, policy);
      if (rendered === null) {
        // Suppressed with nothing to put in its place. Safe and incomplete at
        // the same time, which is exactly why it is counted and reported.
        silent.add(note.column);
        suppressed.set(note.column, (suppressed.get(note.column) ?? 0) + 1);
        continue;
      }
      notes[note.column] = rendered.text;
      if (rendered.suppressed) {
        suppressed.set(note.column, (suppressed.get(note.column) ?? 0) + 1);
      } else if (product.tender) {
        tendered.add(note.column);
      }
    }

    rows.push({
      id,
      values,
      count: countField ? parseCount(values[countField.key] ?? '') : 1,
      notes,
      line: position + 1,
    });
  });

  if (rows.length > 0 && !idField) {
    warnings.push({
      kind: 'noIdColumn',
      text: 'Keine Nummernspalte zugeordnet',
      hint: 'Die Zeilen werden über ihre Zeilennummer geführt. Für eine Aktualisierung ist eine Nummer besser.',
    });
  }

  if (silent.size > 0) {
    warnings.push({
      kind: 'produktOhneKriterien',
      text: `${silent.size} Produktspalte(n) ohne Beschreibung: ${[...silent].join(', ')}`,
      hint: 'Der Produktname wird nicht ausgeschrieben — das ist die Voreinstellung — und es stehen keine neutralen Kriterien an seiner Stelle. Die Position beschreibt diese Eigenschaft insoweit nicht. Kriterien eintragen, oder das Fabrikat bewusst mit ausschreiben.',
    });
  }
  if (tendered.size > 0 && !policy.addEquivalence) {
    warnings.push({
      kind: 'produktOhneZusatz',
      text: `Fabrikat ausgeschrieben ohne Zusatz: ${[...tendered].join(', ')}`,
      hint: `Der Produktname steht allein in der Position. Der Zusatz „${policy.equivalenceText}“ ist in den Einstellungen abgeschaltet.`,
    });
  }

  return {
    rows,
    warnings,
    products: {
      suppressed: [...suppressed.entries()].map(([key, rows_]) => ({ key, rows: rows_ })),
      silent: [...silent],
      tendered: [...tendered],
    },
  };
}

/* ---------- positions ---------- */

export interface GeneratedList {
  titles: { key: string; name: string }[];
  proposals: PositionProposal[];
  warnings: Warning[];
}

const pad = (value: number, length: number) => String(value).padStart(length, '0');

const norm = (value: string | undefined) => (value ?? '').trim().toLowerCase();

/** The default grouping: the kind's properties and dimensions, then every free column. */
export function defaultGroupBy(kind: ListKind, free: readonly FreeColumn[]): string[] {
  return [...identityFields(kind), ...free.map((column) => column.key)];
}

/** The default long text: the kind's lines, then one line per grouped free column. */
export function defaultLongText(
  kind: ListKind,
  free: readonly FreeColumn[],
  groupBy: readonly string[],
): string {
  const lines = free
    .filter((column) => groupBy.includes(column.key))
    .map((column) => `${column.column}: {${column.key}}.`);
  return [kind.longText, ...lines].filter((line) => line !== '').join('\n');
}

/** A unit written at the end of a heading: „Länge [m]" → `m`. Never read from the values. */
export function unitFromHeading(heading: string): string | null {
  const match = /[[(]\s*([^\])]+?)\s*[\])]\s*$/.exec(String(heading));
  return match ? (match[1] as string) : null;
}

/**
 * The LV.
 *
 * One title per value of `titleBy` (or one flat title), and inside it one
 * position per group of equal rows.
 */
export function generateFromList(
  table: SourceTable,
  mapping: readonly ColumnMapping[],
  kind: ListKind,
  settings: ListSettings = DEFAULT_SETTINGS,
  moduleKey = 'list2lv',
  options?: ProductOptions,
): GeneratedList {
  const { rows, warnings } = readRows(table, mapping, kind, options);
  const proposals: PositionProposal[] = [];
  const titles: { key: string; name: string }[] = [];
  if (rows.length === 0) return { titles, proposals, warnings };

  const free = listColumns(table.header, mapping, kind, options);
  const labelOf = (key: string) =>
    fieldOf(kind, key)?.label ?? free.find((column) => column.key === key)?.column ?? key;
  const columnOf = (key: string) =>
    mapping.find((entry) => entry.field === key)?.column ??
    free.find((column) => column.key === key)?.column ??
    key;

  const groupBy = settings.groupBy ?? defaultGroupBy(kind, free);
  const quantityKey = settings.quantityBy;
  const countField = kind.fields.find((field) => field.role === 'count');
  const counted =
    countField !== undefined && mapping.some((entry) => entry.field === countField.key);

  // The quantity of one row. A missing number leaves the row out — a
  // plausible zero would make the LV add up to something nobody measured.
  const missing: string[] = [];
  const amountOf = (row: ListRow): number | null => {
    if (quantityKey === undefined) return row.count;
    const value = parseDe(row.values[quantityKey] ?? '');
    if (value === null) {
      missing.push(row.id);
      return null;
    }
    return value * row.count;
  };

  const titleField = settings.titleBy ?? '';
  const groups = new Map<string, Map<string, { row: ListRow; amount: number }[]>>();

  for (const row of rows) {
    const amount = amountOf(row);
    if (amount === null) continue;

    const titleValue = titleField === '' ? '' : (row.values[titleField] ?? '');
    const titleName =
      titleField === ''
        ? (settings.titleName ?? kind.subject)
        : titleValue === ''
          ? `${kind.subject} ohne ${labelOf(titleField)}`
          : titleValue;
    if (!groups.has(titleName)) groups.set(titleName, new Map());
    const group = groups.get(titleName) as Map<string, { row: ListRow; amount: number }[]>;

    const key = groupBy.map((field) => `${field}=${norm(row.values[field])}`).join('|');
    if (!group.has(key)) group.set(key, []);
    (group.get(key) as { row: ListRow; amount: number }[]).push({ row, amount });
  }

  if (missing.length > 0) {
    warnings.push({
      kind: 'mengeFehlt',
      text: `${missing.length} Zeile(n) ohne Wert in „${columnOf(quantityKey as string)}": ${missing.join(', ')}`,
      hint: 'Diese Zeilen stehen in keiner Position. Wert in der Liste ergänzen oder eine andere Mengenspalte wählen.',
    });
  }

  const shortTemplate = settings.shortText ?? kind.shortText;
  const longTemplate = settings.longText ?? defaultLongText(kind, free, groupBy);
  const used = new Set([...placeholdersOf(shortTemplate), ...placeholdersOf(longTemplate)]);

  let unit =
    settings.unit ?? (quantityKey === undefined ? 'St' : unitFromHeading(columnOf(quantityKey)));
  if (unit === null) {
    unit = '';
    warnings.push({
      kind: 'einheitFehlt',
      text: `Keine Einheit für „${columnOf(quantityKey as string)}"`,
      hint: 'Die Überschrift nennt keine Einheit, zum Beispiel „Länge [m]". Einheit bitte selbst angeben.',
    });
  }

  const what =
    groupBy.length === 0 ? '' : ` mit gleichem ${groupBy.map((key) => labelOf(key)).join(', ')}`;
  const formula =
    quantityKey === undefined
      ? `Stückzahl = Anzahl der ${kind.subject}${counted ? ' (Spalte Anzahl)' : ''}${what}`
      : `Menge = Summe „${columnOf(quantityKey)}"${counted ? ' × Anzahl' : ''} der ${kind.subject}${what}`;

  // A placeholder whose value differs inside one position cannot be written
  // as that position's text: the first row's value would be stated for all.
  const differing = new Map<string, number>();

  [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true }))
    .forEach(([name, group], groupIndex) => {
      const titleKey = pad(groupIndex + 1, 2);
      titles.push({ key: titleKey, name });

      [...group.entries()]
        .sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true }))
        .forEach(([key, members], index) => {
          const first = (members[0] as { row: ListRow }).row;
          const values = { ...first.values };
          for (const field of used) {
            if (groupBy.includes(field)) continue;
            const seen = new Set(members.map((member) => norm(member.row.values[field])));
            if (seen.size > 1) {
              values[field] = '';
              differing.set(field, (differing.get(field) ?? 0) + 1);
            }
          }

          proposals.push({
            key: `${moduleKey}:${titleKey}:${key}`,
            titleKey,
            titleName: name,
            positionNumber: pad((index + 1) * 10, 4),
            unit,
            shortText: renderText(shortTemplate, values) || kind.subject,
            longText: renderText(longTemplate, values),
            quantity: members.reduce((sum, member) => sum + member.amount, 0),
            unitPrice: null,
            contributions: members.map(({ row, amount }) => ({
              subjectKind: 'einbau' as const,
              roomId: row.id,
              roomName: renderLine('{raum}', row.values) || kind.subject,
              storey: row.values.geschoss ?? '',
              floorArea: null,
              perimeter: null,
              height: null,
              effectiveHeight: null,
              base: amount,
              deduction: 0,
              quantity: amount,
            })),
            skipped: [],
            formula,
          });
        });
    });

  for (const [field, count] of differing) {
    warnings.push({
      kind: 'textUneinheitlich',
      text: `„${labelOf(field)}" ist in ${count} Position(en) nicht einheitlich und steht dort nicht im Text`,
      hint: `„${labelOf(field)}" zu den Spalten nehmen, die gleich sein müssen — dann bekommt jede Ausführung ihre eigene Position.`,
    });
  }

  return { titles, proposals, warnings };
}
