import type { ConfirmableValue } from '@lv-studio/module-api';

/**
 * The thresholds the checks compare against.
 *
 * Read this before changing a number here. These are **plausibility bands, not
 * norms** — there is no standard that says a wall-to-floor ratio above 6 is
 * wrong, because it depends on the building: a stairwell is tall and narrow and
 * perfectly legitimate. So every value ships `source: 'vorbelegt'` and
 * `confirmed: false`, the UI marks it „vom Planer zu bestätigen", and the
 * findings it produces say „auffällig", never „falsch".
 *
 * `value: null` means the check is **not applied**, and the check list says so.
 * That is the point of the three states: a planner who does not want the
 * outlier check clears the factor rather than setting it to something huge, and
 * nobody later mistakes a disabled check for a passed one.
 */

export type CheckRuleKey =
  | 'wallToFloorMax'
  | 'wallToFloorMin'
  | 'deductionShareMax'
  | 'outlierFactor'
  | 'outlierMinRooms'
  | 'ozDuplicate'
  | 'ozStepMajority'
  | 'titleMinPositions'
  | 'shortTextMinLength'
  | 'unitRequired';

export type CheckRules = Record<CheckRuleKey, ConfirmableValue>;

/**
 * Why each threshold is there, for the screen.
 *
 * Kept here rather than on `ConfirmableValue`: that type travels between
 * offices as a rule set, and it carries numbers and citations. An explanation
 * I wrote belongs to this module, not to the exchange format.
 */
export const CHECK_RULE_NOTE: Record<CheckRuleKey, string> = {
  wallToFloorMax:
    'Darüber ist der Raum sehr hoch oder sehr schmal — bei Treppenhäusern und Schächten normal, sonst meist ein Datenfehler.',
  wallToFloorMin: 'Darunter fehlt meist die Höhe oder ein Teil des Umfangs.',
  deductionShareMax:
    'Ein Raum, dessen Menge überwiegend aus Abzügen besteht, hat meist eine Öffnungsfläche in der falschen Einheit.',
  outlierFactor: 'Verglichen wird die Menge je m² Bodenfläche innerhalb derselben Nutzungsart.',
  outlierMinRooms: 'Mit zwei Vergleichsräumen ist jeder von beiden der Ausreißer des anderen.',
  ozDuplicate:
    'Zwei Positionen mit derselben OZ kann keine AVA auseinanderhalten. Leer schaltet die Prüfung ab, jeder Wert schaltet sie ein.',
  ozStepMajority:
    'Die Schrittweite eines Titels wird aus seinen eigenen OZ abgelesen; als Lücke gilt nur, was gegen eine Schrittweite fehlt, die mindestens so viele der Schritte haben.',
  titleMinPositions: 'Ein Titel mit weniger Positionen ist meist ein Rest aus einer Vorlage.',
  shortTextMinLength:
    'Ein Kurztext unter dieser Länge sagt dem Bieter nicht, was er anbieten soll.',
  unitRequired:
    'Ohne Einheit lässt sich eine Position nicht bepreisen. Leer schaltet die Prüfung ab, jeder Wert schaltet sie ein.',
};

export function defaultCheckRules(): CheckRules {
  return {
    wallToFloorMax: {
      label: 'Wandfläche zu Bodenfläche höchstens',
      value: 6,
      unit: 'm²/m²',
      source: 'vorbelegt',
      confirmed: false,
    },
    wallToFloorMin: {
      label: 'Wandfläche zu Bodenfläche mindestens',
      value: 0.8,
      unit: 'm²/m²',
      source: 'vorbelegt',
      confirmed: false,
    },
    deductionShareMax: {
      label: 'Abzüge höchstens',
      value: 40,
      unit: '% der Bruttomenge',
      source: 'vorbelegt',
      confirmed: false,
    },
    outlierFactor: {
      label: 'Ausreißer ab Abweichung vom Median',
      value: 3,
      unit: '-fach',
      source: 'vorbelegt',
      confirmed: false,
    },
    outlierMinRooms: {
      label: 'Vergleich erst ab',
      value: 4,
      unit: 'Räume',
      source: 'vorbelegt',
      confirmed: false,
    },
    // The LV-structure checks. Two of them have no threshold to speak of, so
    // their value is only the switch: any number is „an", empty is „aus".
    ozDuplicate: {
      label: 'Doppelte OZ prüfen',
      value: 1,
      unit: 'an (leer = aus)',
      source: 'vorbelegt',
      confirmed: false,
    },
    ozStepMajority: {
      label: 'OZ-Lücke: Schrittweite gilt ab',
      value: 50,
      unit: '% der Schritte im Titel',
      source: 'vorbelegt',
      confirmed: false,
    },
    titleMinPositions: {
      label: 'Titel mit weniger Positionen melden als',
      value: 1,
      unit: 'Positionen',
      source: 'vorbelegt',
      confirmed: false,
    },
    shortTextMinLength: {
      label: 'Kurztext mindestens',
      value: 3,
      unit: 'Zeichen',
      source: 'vorbelegt',
      confirmed: false,
    },
    unitRequired: {
      label: 'Position ohne Einheit prüfen',
      value: 1,
      unit: 'an (leer = aus)',
      source: 'vorbelegt',
      confirmed: false,
    },
  };
}

/** The checks whose threshold is empty, so the list can say they are off. */
export function inactiveChecks(rules: CheckRules): CheckRuleKey[] {
  return (Object.keys(rules) as CheckRuleKey[]).filter((key) => rules[key].value == null);
}

/**
 * Confirm every threshold that has a value.
 *
 * Empty stays empty: a confirmed blank would claim a decision nobody made.
 * Same rule as the deduction rules, for the same reason.
 */
export function confirmCheckRules(rules: CheckRules): CheckRules {
  const out = { ...rules };
  for (const key of Object.keys(out) as CheckRuleKey[]) {
    const rule = out[key];
    if (rule.value != null) out[key] = { ...rule, confirmed: true };
  }
  return out;
}

/** Editing a threshold un-confirms it: the planner stands behind the new one. */
export function setCheckRule(
  rules: CheckRules,
  key: CheckRuleKey,
  value: number | null,
): CheckRules {
  return {
    ...rules,
    [key]: { ...rules[key], value, confirmed: false, source: 'planer' as const },
  };
}
