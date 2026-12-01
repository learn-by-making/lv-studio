import type { ElementFilter } from '@lv-studio/bim';
import { RULE_SET_FORMAT, type RuleSet } from './rule-set.js';
import type { RuleInstance, RuleParameter, BimSeverity, ValuesCondition } from './types.js';
import { kind, children, parseXml, type XmlElement } from './xml.js';

/**
 * buildingSMART IDS 1.0, a subset, read into a rule set.
 *
 * IDS says *what* a model must contain — specifications with an applicability
 * and requirements, built from six facets. That maps onto the rule templates
 * almost one to one: applicability is a class plus criteria (which then go
 * through `selectElements()`), a property or attribute requirement is
 * „Eigenschaft vorhanden" or „Werte", a classification requirement is
 * „Klassifikation vorhanden".
 *
 * What does not map is **reported, facet by facet**, never ignored: a
 * specification whose applicability cannot be read exactly is not converted
 * at all — a wider applicability would produce findings on elements the IDS
 * never asked about — and a requirement that cannot be read is listed while
 * the rest of the specification still runs.
 *
 * Supported: entity (name as value or enumeration), property and attribute
 * (value as simpleValue, xs:enumeration, a single xs:pattern, or bounds),
 * classification (system as value; value as simpleValue or pattern) and
 * material presence. Cardinality required / optional / prohibited.
 * Not supported: partOf, predefinedType, material values, patterns on names
 * (propertySet, baseName), restrictions mixing kinds, the number of
 * applicable elements (`minOccurs`/`maxOccurs`). `dataType` is read for
 * booleans and otherwise not checked.
 */

export interface IdsNotSupported {
  spezifikation: string;
  facette: string;
  grund: string;
  /** `spezifikation`: the whole specification was not converted. */
  folge: 'spezifikation' | 'anforderung' | 'hinweis';
}

export interface IdsImport {
  regelsatz: RuleSet;
  nichtUnterstuetzt: IdsNotSupported[];
  /** IFC version(s) the file names. */
  ifcVersionen: string[];
}

type IdsValue =
  | { art: 'einfach'; wert: string }
  | { art: 'liste'; werte: string[] }
  | { art: 'muster'; muster: string }
  | {
      art: 'bereich';
      min: number | null;
      max: number | null;
      minInklusiv: boolean;
      maxInklusiv: boolean;
    }
  | { art: 'nicht'; grund: string };

function idsValue(element: XmlElement | undefined): IdsValue | null {
  if (!element) return null;
  const simple = kind(element, 'simpleValue');
  if (simple) return { art: 'einfach', wert: simple.text.trim() };
  const restriction = kind(element, 'restriction');
  if (!restriction) {
    const text = element.text.trim();
    return text === ''
      ? null
      : { art: 'nicht', grund: 'Wert ohne simpleValue oder xs:restriction' };
  }
  const enumerations = children(restriction, 'enumeration').map((e) => e.attrs.value ?? '');
  const patterns = children(restriction, 'pattern').map((e) => e.attrs.value ?? '');
  const bound = (local: string) => {
    const raw = kind(restriction, local)?.attrs.value;
    if (raw === undefined) return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : Number.NaN;
  };
  const minI = bound('minInclusive');
  const minE = bound('minExclusive');
  const maxI = bound('maxInclusive');
  const maxE = bound('maxExclusive');
  const others = restriction.children
    .map((child) => child.local)
    .filter(
      (local) =>
        ![
          'enumeration',
          'pattern',
          'minInclusive',
          'minExclusive',
          'maxInclusive',
          'maxExclusive',
        ].includes(local),
    );
  const kinds = [
    enumerations.length > 0,
    patterns.length > 0,
    [minI, minE, maxI, maxE].some((b) => b !== undefined),
  ].filter(Boolean).length;

  if (others.length > 0)
    return {
      art: 'nicht',
      grund: `Einschränkung ${others.map((o) => `xs:${o}`).join(', ')} nicht unterstützt`,
    };
  if (kinds > 1)
    return { art: 'nicht', grund: 'Einschränkung mischt Werteliste, Muster und Grenzen' };
  if (enumerations.length > 0) return { art: 'liste', werte: enumerations };
  if (patterns.length > 1) return { art: 'nicht', grund: 'mehrere xs:pattern nicht unterstützt' };
  if (patterns.length === 1) return { art: 'muster', muster: patterns[0] as string };
  if ([minI, minE, maxI, maxE].some((b) => b !== undefined && Number.isNaN(b))) {
    return { art: 'nicht', grund: 'Grenze ist keine Zahl' };
  }
  if (kinds === 0) return { art: 'nicht', grund: 'leere xs:restriction' };
  return {
    art: 'bereich',
    min: minI ?? minE ?? null,
    max: maxI ?? maxE ?? null,
    minInklusiv: minE === undefined,
    maxInklusiv: maxE === undefined,
  };
}

/** Attributes `modules/bim` reads, per class — the same table, never a guess. */
function knownAttributes(ifcClass: string): string[] {
  const common = ['GlobalId', 'Name', 'Description', 'ObjectType'];
  if (ifcClass === 'IFCDOOR' || ifcClass === 'IFCWINDOW')
    return [...common, 'Tag', 'OverallHeight', 'OverallWidth'];
  if (['IFCSPACE', 'IFCBUILDINGSTOREY', 'IFCBUILDING', 'IFCSITE'].includes(ifcClass))
    return [...common, 'LongName'];
  return [...common, 'Tag'];
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** IDS booleans are XSD booleans; `modules/bim` writes them „ja"/„nein". */
function boolValue(value: string, dataType: string | undefined): string {
  if (dataType?.toUpperCase() !== 'IFCBOOLEAN' && dataType?.toUpperCase() !== 'IFCLOGICAL')
    return value;
  const v = value.trim().toLowerCase();
  if (v === 'true' || v === '1') return 'ja';
  if (v === 'false' || v === '0') return 'nein';
  return value;
}

function conditionFrom(valueText: IdsValue, dataType: string | undefined): ValuesCondition | string {
  if (valueText.art === 'einfach') return { art: 'liste', werte: [boolValue(valueText.wert, dataType)] };
  if (valueText.art === 'liste')
    return { art: 'liste', werte: valueText.werte.map((w) => boolValue(w, dataType)) };
  if (valueText.art === 'muster') return { art: 'muster', muster: valueText.muster };
  if (valueText.art === 'bereich') {
    return {
      art: 'bereich',
      min: valueText.min,
      max: valueText.max,
      minInklusiv: valueText.minInklusiv,
      maxInklusiv: valueText.maxInklusiv,
      einheit: '',
    };
  }
  return valueText.grund;
}

/** One applicability criterion as an `ElementFilter`, or why not. */
function filterFrom(field: string, valueText: IdsValue | null, dataType?: string): ElementFilter | string {
  if (!valueText) return { field: field, operator: 'gesetzt', values: [] };
  if (valueText.art === 'einfach')
    return { field: field, operator: 'ist', values: [boolValue(valueText.wert, dataType)] };
  if (valueText.art === 'liste')
    return { field: field, operator: 'ist', values: valueText.werte.map((w) => boolValue(w, dataType)) };
  if (valueText.art === 'nicht') return valueText.grund;
  return `Anwendbarkeit mit ${valueText.art === 'muster' ? 'Muster' : 'Grenzen'} nicht unterstützt`;
}

function simpleName(element: XmlElement | undefined): string | null {
  const valueText = idsValue(element);
  return valueText?.art === 'einfach' && valueText.wert !== '' ? valueText.wert : null;
}

export function readIds(text: string, options: { schwere?: BimSeverity } = {}): IdsImport {
  const root = parseXml(text);
  if (root.local !== 'ids') throw new Error(`Keine IDS-Datei: Wurzelelement ist <${root.name}>.`);
  const title = kind(kind(root, 'info'), 'title')?.text.trim() || 'IDS';
  const severity = options.schwere ?? 'mittel';
  const notMatching: IdsNotSupported[] = [];
  const rules: RuleInstance[] = [];
  const versions = new Set<string>();

  children(kind(root, 'specifications'), 'specification').forEach((spec, index) => {
    const name = spec.attrs.name ?? `Spezifikation ${index + 1}`;
    const specId = (spec.attrs.identifier || `ids-${index + 1}`).replace(/\|/g, '-');
    for (const v of (spec.attrs.ifcVersion ?? '').split(/\s+/).filter(Boolean)) versions.add(v);
    const report = (facetValue: string, reason: string, sequence: IdsNotSupported['folge']) =>
      notMatching.push({ spezifikation: name, facette: facetValue, grund: reason, folge: sequence });

    const applicability = kind(spec, 'applicability');
    if (!applicability) {
      report('applicability', 'fehlt', 'spezifikation');
      return;
    }
    const maxOccurs = applicability.attrs.maxOccurs;
    const minOccurs = applicability.attrs.minOccurs;
    if (maxOccurs === '0') {
      report(
        'applicability',
        'Spezifikation verbietet anwendbare Elemente (maxOccurs="0") — nicht unterstützt',
        'spezifikation',
      );
      return;
    }
    if (minOccurs !== undefined && Number(minOccurs) >= 1) {
      report(
        'applicability',
        `Mindestanzahl anwendbarer Elemente (minOccurs="${minOccurs}") wird nicht geprüft`,
        'hinweis',
      );
    }

    // Applicability: exactly what can be selected, or nothing at all.
    let classes: string[] = [];
    const selection: ElementFilter[] = [];
    let unusable = false;
    for (const facet of applicability.children) {
      if (facet.local === 'entity') {
        const valueText = idsValue(kind(facet, 'name'));
        if (valueText?.art === 'einfach') classes = [valueText.wert.toUpperCase()];
        else if (valueText?.art === 'liste') classes = valueText.werte.map((w) => w.toUpperCase());
        else {
          report('entity', 'Klassenname nur als Wert oder Werteliste unterstützt', 'spezifikation');
          unusable = true;
        }
        if (kind(facet, 'predefinedType')) {
          report(
            'entity',
            'predefinedType nicht unterstützt — Anwendbarkeit wäre zu weit',
            'spezifikation',
          );
          unusable = true;
        }
      } else if (facet.local === 'property') {
        const set = simpleName(kind(facet, 'propertySet'));
        const base = simpleName(kind(facet, 'baseName'));
        if (!set || !base) {
          report(
            'property',
            'propertySet/baseName nur als einfacher Wert unterstützt',
            'spezifikation',
          );
          unusable = true;
          continue;
        }
        const filter = filterFrom(
          `pset:${set}.${base}`,
          idsValue(kind(facet, 'value')),
          facet.attrs.dataType,
        );
        if (typeof filter === 'string') {
          report('property', filter, 'spezifikation');
          unusable = true;
        } else selection.push(filter);
      } else if (facet.local === 'attribute') {
        const attr = simpleName(kind(facet, 'name'));
        const filter = attr
          ? filterFrom(`attr:${attr}`, idsValue(kind(facet, 'value')))
          : 'Attributname nur als einfacher Wert';
        if (typeof filter === 'string') {
          report('attribute', filter, 'spezifikation');
          unusable = true;
        } else selection.push(filter);
      } else {
        report(
          facet.local,
          `Facette ${facet.local} in der Anwendbarkeit nicht unterstützt`,
          'spezifikation',
        );
        unusable = true;
      }
    }
    if (!unusable && classes.length === 0) {
      report(
        'applicability',
        'ohne entity-Facette — Klasse unbekannt, nicht unterstützt',
        'spezifikation',
      );
      unusable = true;
    }
    for (const filter of selection) {
      if (filter.field.startsWith('attr:')) {
        const attr = filter.field.slice(5);
        const unknown = classes.filter((k) => !knownAttributes(k).includes(attr));
        if (unknown.length > 0) {
          report(
            'attribute',
            `Attribut ${attr} wird für ${unknown.join(', ')} nicht gelesen`,
            'spezifikation',
          );
          unusable = true;
        }
      }
    }
    if (unusable) return;

    const baseValue = { klassen: classes, ...(selection.length > 0 ? { auswahl: selection } : {}) };
    let n = 0;
    const add = (titleText: string, parameter: RuleParameter) => {
      n += 1;
      rules.push({
        id: `${specId}-${n}`,
        titel: `${name}: ${titleText}`,
        schwere: severity,
        aktiv: true,
        parameter,
      });
    };

    for (const facet of kind(spec, 'requirements')?.children ?? []) {
      const cardinality = facet.attrs.cardinality ?? 'required';
      let field: string | null = null;
      let label = '';
      if (facet.local === 'property') {
        const set = simpleName(kind(facet, 'propertySet'));
        const base = simpleName(kind(facet, 'baseName'));
        if (!set || !base) {
          report(
            'property',
            'propertySet/baseName nur als einfacher Wert unterstützt',
            'anforderung',
          );
          continue;
        }
        // IDS reads quantity sets through the property facet as well.
        field = `eig:${set}.${base}`;
        label = `${set}.${base}`;
        const dataType = facet.attrs.dataType;
        if (dataType && !['IFCBOOLEAN', 'IFCLOGICAL'].includes(dataType.toUpperCase())) {
          report('property', `dataType ${dataType} für ${label} wird nicht geprüft`, 'hinweis');
        }
      } else if (facet.local === 'attribute') {
        const attr = simpleName(kind(facet, 'name'));
        const unknown = attr
          ? classes.filter((k) => !knownAttributes(k).includes(attr))
          : classes;
        if (!attr || unknown.length > 0) {
          report(
            'attribute',
            `Attribut ${attr ?? '(Muster)'} wird für ${unknown.join(', ')} nicht gelesen`,
            'anforderung',
          );
          continue;
        }
        field = `attr:${attr}`;
        label = attr;
      } else if (facet.local === 'classification') {
        const system = simpleName(kind(facet, 'system'));
        const valueText = idsValue(kind(facet, 'value'));
        if (!system) {
          report('classification', 'System nur als einfacher Wert unterstützt', 'anforderung');
          continue;
        }
        if (cardinality !== 'required') {
          report('classification', `Kardinalität ${cardinality} nicht unterstützt`, 'anforderung');
          continue;
        }
        let pattern: string | undefined;
        if (valueText?.art === 'einfach') pattern = escapeRegex(valueText.wert);
        else if (valueText?.art === 'muster') pattern = valueText.muster;
        else if (valueText) {
          report(
            'classification',
            'Klassifikationswert nur als Wert oder Muster unterstützt',
            'anforderung',
          );
          continue;
        }
        add(`Klassifikation ${system}`, {
          vorlage: 'klassifikation',
          ...baseValue,
          system,
          ...(pattern ? { muster: pattern } : {}),
        });
        continue;
      } else if (facet.local === 'material') {
        if (kind(facet, 'value')) {
          report(
            'material',
            'Materialwert nicht unterstützt (nur „Material vorhanden")',
            'anforderung',
          );
          continue;
        }
        field = 'ctx:material';
        label = 'Material';
      } else {
        report(
          facet.local,
          `Facette ${facet.local} als Anforderung nicht unterstützt`,
          'anforderung',
        );
        continue;
      }

      const valueText = idsValue(kind(facet, 'value'));
      if (!valueText) {
        if (cardinality === 'optional') {
          report(facet.local, `${label}: optional ohne Wert prüft nichts`, 'hinweis');
          continue;
        }
        add(cardinality === 'prohibited' ? `${label} nicht vorhanden` : `${label} vorhanden`, {
          vorlage: 'eigenschaft',
          ...baseValue,
          feld: field,
          erwartung: cardinality === 'prohibited' ? 'nichtVorhanden' : 'vorhanden',
        });
        continue;
      }
      if (cardinality === 'prohibited') {
        report(facet.local, `${label}: verbotener Wert nicht unterstützt`, 'anforderung');
        continue;
      }
      const condition = conditionFrom(valueText, facet.attrs.dataType);
      if (typeof condition === 'string') {
        report(facet.local, `${label}: ${condition}`, 'anforderung');
        continue;
      }
      add(`${label} Wert`, {
        vorlage: 'werte',
        ...baseValue,
        feld: field,
        bedingung: condition,
        fehlend: cardinality === 'optional' ? 'erlaubt' : 'fehlt',
      });
    }
  });

  return {
    regelsatz: {
      format: RULE_SET_FORMAT,
      name: title,
      spur: '',
      beschreibung: `Aus IDS gelesen: ${title}`,
      herkunft: 'ids',
      regeln: rules,
    },
    nichtUnterstuetzt: notMatching,
    ifcVersionen: [...versions],
  };
}
