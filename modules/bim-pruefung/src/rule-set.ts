import type { ConfirmableValue } from '@lv-studio/module-api';
import type { ItoDefinition } from './ito.js';
import {
  type RuleInstance,
  type RuleParameter,
  SEVERITIES,
  type BimSeverity,
  RULE_TEMPLATE_IDS,
  type RuleTemplateId,
} from './types.js';
import { COMPONENT_CLASSES, emptyClearanceThresholds, presetAreasTolerance } from './templates.js';

/**
 * A rule set: a named list of rule instances for one Spur, as JSON.
 *
 * This is the counterpart of a Solibri ruleset plus the role around it: the
 * Spur names who it is for („Übergabe an LV", „Mengenermittlung Bodenbelag"),
 * each rule has its own switch, and the takeoff definitions that belong to
 * the same job travel with it.
 *
 * It carries numbers, never a standard's wording — there is no field for it.
 * And **confirmation does not travel**: a set read from a file comes in with
 * every threshold unconfirmed, because the office that sent it stood behind
 * the numbers for their projects, not for this one.
 */

export const RULE_SET_FORMAT = 'lvstudio-regelsatz/1' as const;

export type RuleSetProvenance = 'vorbelegt' | 'eigene' | 'planer' | 'ids';

export interface RuleSet {
  format: typeof RULE_SET_FORMAT;
  name: string;
  /** The Spur / role this set is for. */
  spur: string;
  beschreibung: string;
  herkunft: RuleSetProvenance;
  regeln: RuleInstance[];
  /** Information takeoff definitions that belong to the same job. */
  auswertungen?: ItoDefinition[];
}

export interface RuleSetImport {
  regelsatz: RuleSet | null;
  /** Everything that was not taken over, in words. Never silently dropped. */
  probleme: string[];
}

const THRESHOLD_KEYS = ['flaechenToleranz', 'minBreite', 'minHoehe'] as const;

function isConfirmable(value: unknown): value is ConfirmableValue {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.label === 'string' &&
    (v.value === null || typeof v.value === 'number') &&
    typeof v.unit === 'string' &&
    typeof v.source === 'string'
  );
}

/** Switch every threshold to unconfirmed. Confirmation does not travel. */
function unconfirmed(parameter: RuleParameter): RuleParameter {
  const copy = { ...parameter } as Record<string, unknown>;
  for (const key of THRESHOLD_KEYS) {
    const value = copy[key];
    if (isConfirmable(value)) copy[key] = { ...value, confirmed: false };
  }
  return copy as unknown as RuleParameter;
}

function checkRule(raw: unknown, index: number, problems: string[]): RuleInstance | null {
  const where = `Regel ${index + 1}`;
  if (typeof raw !== 'object' || raw === null) {
    problems.push(`${where}: kein Objekt — nicht übernommen.`);
    return null;
  }
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' && r.id.trim() !== '' ? r.id.trim() : null;
  if (!id) {
    problems.push(`${where}: ohne id — nicht übernommen.`);
    return null;
  }
  const parameter = r.parameter as Record<string, unknown> | undefined;
  const template = parameter?.vorlage;
  if (typeof template !== 'string' || !(RULE_TEMPLATE_IDS as readonly string[]).includes(template)) {
    problems.push(
      `${where} („${id}“): unbekannte Vorlage „${String(template)}“ — nicht übernommen.`,
    );
    return null;
  }
  const severity = (SEVERITIES as readonly string[]).includes(String(r.schwere))
    ? (r.schwere as BimSeverity)
    : null;
  if (!severity) {
    problems.push(
      `${where} („${id}“): Schwere „${String(r.schwere)}“ unbekannt — als „mittel“ übernommen.`,
    );
  }
  const needsClasses: RuleTemplateId[] = ['eigenschaft', 'werte', 'klassifikation', 'lichte'];
  if (needsClasses.includes(template as RuleTemplateId) && !Array.isArray(parameter?.klassen)) {
    problems.push(`${where} („${id}“): ohne Klassen — nicht übernommen.`);
    return null;
  }
  for (const key of THRESHOLD_KEYS) {
    const value = parameter?.[key];
    if (value !== undefined && !isConfirmable(value)) {
      problems.push(`${where} („${id}“): Schwellenwert „${key}“ unlesbar — nicht übernommen.`);
      return null;
    }
  }
  return {
    id,
    titel: typeof r.titel === 'string' ? r.titel : id,
    schwere: severity ?? 'mittel',
    // A missing switch is on: a rule in a set is there to be run. An explicit
    // `false` stays off and is reported as „ausgeschaltet".
    aktiv: r.aktiv !== false,
    parameter: unconfirmed(parameter as unknown as RuleParameter),
  };
}

/** Read a rule set file. Problems are listed; what is readable is kept. */
export function readRuleSet(text: string): RuleSetImport {
  const problems: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { regelsatz: null, probleme: ['Die Datei ist kein gültiges JSON.'] };
  }
  if (typeof raw !== 'object' || raw === null) {
    return { regelsatz: null, probleme: ['Die Datei enthält keinen Regelsatz.'] };
  }
  const r = raw as Record<string, unknown>;
  if (r.format !== RULE_SET_FORMAT) {
    return {
      regelsatz: null,
      probleme: [`Unbekanntes Format „${String(r.format)}“, erwartet ${RULE_SET_FORMAT}.`],
    };
  }
  const rules = (Array.isArray(r.regeln) ? r.regeln : [])
    .map((rule, index) => checkRule(rule, index, problems))
    .filter((rule): rule is RuleInstance => rule !== null);
  const ids = new Set<string>();
  const unique = rules.filter((rule) => {
    if (ids.has(rule.id)) {
      problems.push(`Regel-id „${rule.id}“ doppelt — die zweite wird nicht übernommen.`);
      return false;
    }
    ids.add(rule.id);
    return true;
  });
  const provenance: RuleSetProvenance = ['vorbelegt', 'eigene', 'planer', 'ids'].includes(
    String(r.herkunft),
  )
    ? (r.herkunft as RuleSetProvenance)
    : 'eigene';
  return {
    regelsatz: {
      format: RULE_SET_FORMAT,
      name: typeof r.name === 'string' ? r.name : 'Regelsatz',
      spur: typeof r.spur === 'string' ? r.spur : '',
      beschreibung: typeof r.beschreibung === 'string' ? r.beschreibung : '',
      herkunft: provenance,
      regeln: unique,
      ...(Array.isArray(r.auswertungen) ? { auswertungen: r.auswertungen as ItoDefinition[] } : {}),
    },
    probleme: problems,
  };
}

export function writeRuleSet(ruleSet: RuleSet): string {
  return `${JSON.stringify(ruleSet, null, 2)}\n`;
}

/** Switch one rule on or off. A new set; the old one is untouched. */
export function ruleSwitch(ruleSet: RuleSet, ruleId: string, active: boolean): RuleSet {
  return {
    ...ruleSet,
    regeln: ruleSet.regeln.map((rule) => (rule.id === ruleId ? { ...rule, aktiv: active } : rule)),
  };
}

/* ------------------------------------------------- shipped examples */

/**
 * Three example sets. All `vorbelegt`: our suggestion of what such a check
 * could hold, not an office standard and not a norm. The door threshold
 * ships empty; the area tolerance ships as a plausibility band, unconfirmed.
 */
export function exampleRuleSets(): RuleSet[] {
  const clearance = emptyClearanceThresholds();
  return [
    {
      format: RULE_SET_FORMAT,
      name: 'Modellqualität Grundprüfung',
      spur: 'Grundlagen',
      beschreibung:
        'Ob das Modell überhaupt auswertbar ist: eindeutige GlobalIds, Bauteile im Geschoss, Namen, Proxies, Räume.',
      herkunft: 'vorbelegt',
      regeln: [
        {
          id: 'konsistenz',
          titel: 'Modellkonsistenz',
          schwere: 'kritisch',
          aktiv: true,
          parameter: { vorlage: 'konsistenz', klassen: COMPONENT_CLASSES },
        },
        {
          id: 'raeume',
          titel: 'Räume vollständig',
          schwere: 'mittel',
          aktiv: true,
          parameter: { vorlage: 'raum', flaechenToleranz: presetAreasTolerance() },
        },
        {
          id: 'klassifikation-bauteile',
          titel: 'Wände und Decken klassifiziert',
          schwere: 'gering',
          aktiv: false,
          parameter: {
            vorlage: 'klassifikation',
            klassen: ['IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCSLAB'],
          },
        },
      ],
    },
    {
      format: RULE_SET_FORMAT,
      name: 'Mengenermittlung Bodenbelag',
      spur: 'Mengenermittlung Bodenbelag',
      beschreibung:
        'Was die Bodenbelagsmengen brauchen: Fläche und Bodenbelag je Raum, eindeutige Raumnummern.',
      herkunft: 'vorbelegt',
      regeln: [
        {
          id: 'raeume',
          titel: 'Räume mit Fläche und Höhe',
          schwere: 'kritisch',
          aktiv: true,
          parameter: { vorlage: 'raum', flaechenToleranz: presetAreasTolerance() },
        },
        {
          id: 'bodenbelag',
          titel: 'Bodenbelag je Raum angegeben',
          schwere: 'kritisch',
          aktiv: true,
          parameter: {
            vorlage: 'eigenschaft',
            klassen: ['IFCSPACE'],
            feld: 'pset:Pset_SpaceCoveringRequirements.FloorCovering',
          },
        },
        {
          id: 'flaeche-plausibel',
          titel: 'Raumfläche plausibel',
          schwere: 'gering',
          aktiv: true,
          parameter: {
            vorlage: 'werte',
            klassen: ['IFCSPACE'],
            feld: 'qto:Qto_SpaceBaseQuantities.NetFloorArea',
            bedingung: { art: 'bereich', min: 1, max: 2000, einheit: 'm²' },
          },
        },
      ],
      auswertungen: [
        {
          id: 'bodenbelag-liste',
          name: 'Bodenbelag je Raum',
          klasse: 'IFCSPACE',
          spalten: [
            'attr:Name',
            'attr:LongName',
            'ctx:geschoss',
            'pset:Pset_SpaceCoveringRequirements.FloorCovering',
            'qto:Qto_SpaceBaseQuantities.NetFloorArea',
          ],
          gruppierung: ['pset:Pset_SpaceCoveringRequirements.FloorCovering'],
          summe: 'qto:Qto_SpaceBaseQuantities.NetFloorArea',
        },
      ],
    },
    {
      format: RULE_SET_FORMAT,
      name: 'Übergabe an LV Türen',
      spur: 'Übergabe an LV',
      beschreibung:
        'Was eine Türliste fürs LV braucht: Kennzeichen, Maße, Brandschutz. Mindestmaße leer — vom Planer zu setzen.',
      herkunft: 'vorbelegt',
      regeln: [
        {
          id: 'tuer-brandschutz',
          titel: 'Feuerwiderstand angegeben',
          schwere: 'kritisch',
          aktiv: true,
          parameter: {
            vorlage: 'eigenschaft',
            klassen: ['IFCDOOR'],
            feld: 'pset:Pset_DoorCommon.FireRating',
          },
        },
        {
          id: 'tuer-kennzeichen',
          titel: 'Türkennzeichen (Tag) vorhanden',
          schwere: 'mittel',
          aktiv: true,
          parameter: { vorlage: 'eigenschaft', klassen: ['IFCDOOR'], feld: 'attr:Tag' },
        },
        {
          id: 'tuer-masse',
          titel: 'Türmaße gegen Mindestmaß',
          schwere: 'mittel',
          aktiv: true,
          parameter: { vorlage: 'lichte', klassen: ['IFCDOOR'], ...clearance },
        },
        {
          id: 'tuer-geschoss',
          titel: 'Türen im Geschoss',
          schwere: 'gering',
          aktiv: true,
          parameter: {
            vorlage: 'konsistenz',
            klassen: ['IFCDOOR'],
            doppelteGlobalId: false,
            proxies: false,
          },
        },
      ],
      auswertungen: [
        {
          id: 'tuerliste',
          name: 'Türliste',
          klasse: 'IFCDOOR',
          spalten: [
            'attr:Tag',
            'attr:Name',
            'ctx:geschoss',
            'attr:OverallWidth',
            'attr:OverallHeight',
            'pset:Pset_DoorCommon.FireRating',
          ],
          gruppierung: ['pset:Pset_DoorCommon.FireRating'],
        },
      ],
    },
    {
      format: RULE_SET_FORMAT,
      name: 'Mengenermittlung TGA-Längen',
      spur: 'Mengenermittlung TGA',
      beschreibung:
        'Kanäle, Rohre und Kabelrinnen mit ihrer Länge aus den IFC4-Mengensätzen (Qto_…SegmentBaseQuantities.Length). Eine senkrechte Steigleitung zählt mit ihrer Länge. IFC2x3 kennt diese Mengensätze nicht.',
      herkunft: 'vorbelegt',
      regeln: TGA_LENGTHS.map((t) => ({
        id: `${t.id}-laenge`,
        titel: `${t.titel}: Länge angegeben`,
        schwere: 'kritisch' as const,
        aktiv: true,
        parameter: { vorlage: 'eigenschaft', klassen: [t.klasse], feld: t.laenge },
      })),
      auswertungen: TGA_LENGTHS.map((t) => ({
        id: `${t.id}-liste`,
        name: `${t.titel} je Bezeichnung`,
        klasse: t.klasse,
        spalten: ['attr:Name', 'attr:PredefinedType', 'ctx:geschoss', t.laenge],
        // A proposal for `ListSettings.groupBy`, shown with its counts — not a decision.
        gruppierung: ['attr:Name'],
        summe: t.laenge,
      })),
    },
  ];
}

/** The IFC4 segment classes whose length a TGA LV bills (`Qto_*SegmentBaseQuantities`). */
const TGA_LENGTHS = [
  {
    id: 'kanal',
    titel: 'Luftkanäle',
    klasse: 'IFCDUCTSEGMENT',
    laenge: 'qto:Qto_DuctSegmentBaseQuantities.Length',
  },
  {
    id: 'rohr',
    titel: 'Rohrleitungen',
    klasse: 'IFCPIPESEGMENT',
    laenge: 'qto:Qto_PipeSegmentBaseQuantities.Length',
  },
  {
    id: 'kabelrinne',
    titel: 'Kabelrinnen',
    klasse: 'IFCCABLECARRIERSEGMENT',
    laenge: 'qto:Qto_CableCarrierSegmentBaseQuantities.Length',
  },
] as const;
