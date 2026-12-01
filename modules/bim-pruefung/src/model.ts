import {
  type ClassificationReference,
  type Containment,
  classificationIndex,
  containmentByObject,
  type ElementRead,
  type ExactIndex,
  type ExactValue,
  elementTypes,
  exactIndex,
  type GlobalIdIssue,
  globalIdIssues,
  lengthScale,
  type MeasureKind,
  parseSpf,
  readElements,
  type SpfModel,
  typeLabel,
  typesByObject,
} from '@lv-studio/bim';

/**
 * The model as the checks see it: parsed once, every question answered from
 * the same reads `modules/bim` produces for the takeoff.
 *
 * Exact numbers, classifications, containment and the GlobalId check all come
 * from `modules/bim` (decision 0024) — this file only maps them onto the
 * names the rule templates use. `readElements()` formats a value for a table
 * (0,885 → „0,89"), so every comparison asks `zahl()`, which answers from
 * `exactIndex()`: the number the file wrote, scaled into metres where the
 * declared measure type is a length, area or volume.
 */

export type MeasureType = 'laenge' | 'flaeche' | 'volumen' | 'anzahl' | 'zahl';

export interface NumberValue {
  wert: number;
  art: MeasureType;
}

export interface Classification {
  /** Name of the `IfcClassification` the reference belongs to, `''` when unknown. */
  system: string;
  /** `Identification` (IFC4) / `ItemReference` (IFC2x3): attribute 1 in both. */
  kennung: string;
  name: string;
  /** Whether it sits on the element or came from its type object. */
  von: 'element' | 'typ';
}

export interface CheckElement {
  id: number;
  /** Upper case as written, `IFCDOOR`. */
  klasse: string;
  globalId: string;
  name: string;
  geschoss: string;
  /** Text values keyed like `ElementField.key`, straight from `modules/bim`. */
  werte: Map<string, string>;
  /** The `ElementRead` itself, so selection runs through `selectElements()`. */
  read: ElementRead;
}

export interface CheckModel {
  datei: string;
  schema: string;
  spf: SpfModel;
  /** Factor from the file's length unit to metres. */
  massstab: number;
  /** Elements of one class, read once and cached. */
  elemente(ifcClass: string): CheckElement[];
  /** Every class the model has objects of (as `elementTypes()` lists them). */
  klassen(): string[];
  /** The exact number behind a field, where the file has one. */
  zahl(id: number, field: string): NumberValue | null;
  klassifikationen(id: number): Classification[];
  /** The exact value with its declared measure type, as `modules/bim` reads it. */
  exakt(id: number, field: string): ExactValue | null;
  /** Where an object sits in the spatial structure; `null` for nowhere. */
  lage(id: number): Containment | null;
  /** Objects whose GlobalId is not 22 characters long. Read anyway, and reported. */
  globalIdHinweise(): GlobalIdIssue[];
}

/** The module's measure kinds onto the five a check compares. */
const FINDING_KIND: Partial<Record<MeasureKind, MeasureType>> = {
  length: 'laenge',
  area: 'flaeche',
  volume: 'volumen',
  count: 'anzahl',
  number: 'zahl',
};

/** Read a model for checking. Accepts the file text or an already parsed model. */
export function checkModelOf(source: string | SpfModel, file = 'Modell'): CheckModel {
  const spf = typeof source === 'string' ? parseSpf(source) : source;
  const scale = lengthScale(spf).scale;
  const cache = new Map<string, CheckElement[]>();
  let exact: ExactIndex | null = null;
  let types: Map<number, number> | null = null;
  let classification: ((id: number) => ClassificationReference[]) | null = null;
  let layers: Map<number, Containment> | null = null;
  let hints: GlobalIdIssue[] | null = null;

  const self: CheckModel = {
    datei: file,
    schema: spf.schema,
    spf,
    massstab: scale,
    elemente(ifcClass) {
      const key = ifcClass.toUpperCase();
      const hit = cache.get(key);
      if (hit) return hit;
      const list = readElements(spf, key, scale).map((read) => ({
        id: read.id,
        klasse: key,
        globalId: read.values.get('attr:GlobalId') ?? '',
        name: read.values.get('attr:Name') ?? '',
        geschoss: read.values.get('ctx:geschoss') ?? '',
        werte: read.values,
        read,
      }));
      cache.set(key, list);
      return list;
    },
    klassen() {
      // Objects with a malformed GlobalId are checked too — and reported by
      // `globalIdHinweise()` — rather than silently missing from the check.
      return elementTypes(spf, { acceptInvalidGlobalId: true }).map((entry) => entry.type);
    },
    exakt(id, field) {
      exact ??= exactIndex(spf, scale);
      return exact.value(id, field);
    },
    zahl(id, field) {
      const value = self.exakt(id, field);
      const kindValue = value ? FINDING_KIND[value.kind] : undefined;
      // A measure type outside the five kinds (a U-value, an angle) is not
      // compared against a bound: its unit is not one a rule here states.
      return value && kindValue ? { wert: value.value, art: kindValue } : null;
    },
    klassifikationen(id) {
      types ??= typesByObject(spf);
      classification ??= classificationIndex(spf, types);
      return classification(id).map((entry) => ({
        system: entry.system,
        kennung: entry.identification,
        name: entry.name,
        von: entry.from === 'element' ? 'element' : 'typ',
      }));
    },
    lage(id) {
      layers ??= containmentByObject(spf);
      return layers.get(id) ?? null;
    },
    globalIdHinweise() {
      hints ??= globalIdIssues(spf);
      return hints;
    },
  };
  return self;
}

/**
 * A field's text value. `eig:Set.Name` is IDS's property facet, which covers
 * property sets and quantity sets alike: the property set wins, then the
 * quantity set of the same name.
 */
export function fieldValue(values: ReadonlyMap<string, string>, field: string): string | undefined {
  if (!field.startsWith('eig:')) return values.get(field);
  const rest = field.slice(4);
  return values.get(`pset:${rest}`) ?? values.get(`qto:${rest}`);
}

/** `IFCDOOR` → `IfcDoor`, re-exported so callers need one import. */
export function className(ifcClass: string): string {
  return typeLabel(ifcClass);
}
