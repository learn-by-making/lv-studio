import {
  type ElementFilter,
  type ElementTable,
  elementFields,
  elementTable,
  headingsFor,
  labelOfField,
  typeLabel,
} from '@lv-studio/bim';
import { fmt } from '@lv-studio/lv-model';
import type { CheckModel } from './model.js';

/**
 * Information takeoff, light: a saved definition that produces the element
 * list „Listen → LV" already reads.
 *
 * The list is built by `elementTable()` from `modules/bim` — the very function
 * `adoptElementList` in app-state calls — so selection still happens in
 * `selectElements()` and nowhere else, and the list arrives in the one shape
 * the single path from list to LV knows. This module does not write the LV
 * and does not decide the positions: the grouping here is a **proposal** for
 * `ListSettings.groupBy`, shown with its counts so the planner can see what
 * it would merge before anything is merged.
 */

export interface ItoDefinition {
  id: string;
  name: string;
  /** Upper case IFC class, `IFCSPACE`. */
  klasse: string;
  auswahl?: ElementFilter[];
  mitUnklaren?: boolean;
  /** Field keys, in column order. */
  spalten: string[];
  /** Field keys proposed for grouping; added to the columns if missing. */
  gruppierung?: string[];
  /** A quantity field to sum per group for the preview. */
  summe?: string;
}

export interface ItoGroup {
  /** Heading → value. An absent value is `''`, shown as „ohne Angabe". */
  werte: Record<string, string>;
  anzahl: number;
  /** Exact sum of `summe` over the group, `null` when no element had a value. */
  summe: number | null;
  /** Elements without a value for `summe`: named, never counted as zero. */
  ohneWert: string[];
}

export interface ItoResult {
  /** Exactly what `elementTable()` returns — hand it to `adoptList` like any list. */
  liste: ElementTable;
  /** The name `adoptElementList` would give it: file · class · selection. */
  listenName: string;
  /** Headings to prefill `ListSettings.groupBy` with, if the planner agrees. */
  groupBy: string[];
  gruppen: ItoGroup[];
  summeEinheit: string;
  probleme: string[];
}

export function evaluation(definition: ItoDefinition, model: CheckModel): ItoResult {
  const problems: string[] = [];
  const ifcClass = definition.klasse.toUpperCase();
  const available = new Map(
    elementFields(model.spf, ifcClass, model.massstab).map((f) => [f.key, f]),
  );

  const columns = [...definition.spalten];
  for (const key of definition.gruppierung ?? []) {
    if (!columns.includes(key)) {
      columns.push(key);
      problems.push(`Gruppierungsfeld ${labelOfField(key)} war keine Spalte — als Spalte ergänzt.`);
    }
  }
  for (const key of columns) {
    const field = available.get(key);
    if (!field) {
      problems.push(
        `${labelOfField(key)}: in keinem ${typeLabel(ifcClass)} vorhanden — Spalte bleibt leer.`,
      );
    } else if (field.present < field.total) {
      problems.push(
        `${labelOfField(key)}: nur in ${field.present} von ${field.total} Elementen vorhanden.`,
      );
    }
  }

  const list = elementTable(model.spf, ifcClass, columns, {
    fileName: model.datei,
    scale: model.massstab,
    filters: definition.auswahl ?? [],
    includeUnclear: definition.mitUnklaren,
  });

  const headings = headingsFor(columns);
  const groupKeys = definition.gruppierung ?? [];
  const groupBy = groupKeys.map((key) => headings[columns.indexOf(key)] as string);

  // The preview groups by the same values the table shows.
  const elements = new Map(model.elemente(ifcClass).map((e) => [e.id, e]));
  const byKey = new Map<string, ItoGroup>();
  let unitText = '';
  for (const read of list.selection.kept) {
    const values: Record<string, string> = {};
    groupKeys.forEach((key, i) => {
      values[groupBy[i] as string] = read.values.get(key) ?? '';
    });
    const id = JSON.stringify(groupKeys.map((key) => read.values.get(key) ?? ''));
    const group = byKey.get(id) ?? { werte: values, anzahl: 0, summe: null, ohneWert: [] };
    group.anzahl += 1;
    if (definition.summe) {
      const element = elements.get(read.id);
      const numberValue = element ? model.zahl(element.id, definition.summe) : null;
      if (numberValue) {
        group.summe = (group.summe ?? 0) + numberValue.wert;
        unitText =
          numberValue.art === 'flaeche'
            ? 'm²'
            : numberValue.art === 'laenge'
              ? 'm'
              : numberValue.art === 'volumen'
                ? 'm³'
                : '';
      } else {
        group.ohneWert.push(element?.name || element?.globalId || `#${read.id}`);
      }
    }
    byKey.set(id, group);
  }
  const groups = [...byKey.values()];
  for (const group of groups) {
    if (group.ohneWert.length > 0 && definition.summe) {
      problems.push(
        `${group.ohneWert.length} Element(e) ohne ${labelOfField(definition.summe)} in Gruppe ${
          Object.values(group.werte)
            .map((v) => v || 'ohne Angabe')
            .join(' / ') || 'gesamt'
        }: ${group.ohneWert.join(', ')} — nicht mitgezählt.`,
      );
    }
  }

  const selected =
    list.selection.sentence === 'ohne Auswahl' ? '' : ` · ${list.selection.sentence}`;
  return {
    liste: list,
    listenName: `${model.datei} · ${typeLabel(ifcClass)}${selected}`,
    groupBy,
    gruppen: groups,
    summeEinheit: unitText,
    probleme: problems,
  };
}

/** A group's sum for the screen: „46,80 m²" or „ohne Wert". */
export function sumText(groupEntry: ItoGroup, unitText: string): string {
  return groupEntry.summe == null ? 'ohne Wert' : `${fmt(groupEntry.summe)}${unitText ? ` ${unitText}` : ''}`;
}
