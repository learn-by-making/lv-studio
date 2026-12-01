import {
  type ElementRead,
  GLOBAL_ID,
  judge,
  labelOfField,
  readFootprints,
  selectElements,
  str,
  typeLabel,
} from '@lv-studio/bim';
import { fmt, provenanceLabel, parseDe } from '@lv-studio/lv-model';
import type { ConfirmableValue } from '@lv-studio/module-api';
import { fieldValue, type MeasureType, type CheckElement, type CheckModel } from './model.js';
import type {
  Applicability,
  Application,
  BimFinding,
  BimEvidence,
  PropertyParameter,
  ElementReference,
  ClassificationParameter,
  ConsistencyParameter,
  ClearanceParameter,
  CheckResult,
  RoomParameter,
  RuleInstance,
  ComparisonParameter,
  RuleTemplateId,
  ValuesParameter,
} from './types.js';

/**
 * The rule templates. Each one reads, judges and reports; none of them writes
 * anything — not into the model, not into a list, not into the LV.
 *
 * Every template answers in one of two ways: it **ran** (with how many
 * elements it applied to and what it found — possibly nothing), or it **did
 * not run**, with the reason. „Nichts gefunden" and „nicht geprüft" stay two
 * different answers.
 */

export interface RuleTemplateContext {
  modell: CheckModel;
  /** The earlier version, for the model comparison. */
  vorher?: CheckModel;
}

export type RuleTemplateAnswer =
  | { lief: true; ergebnisse: CheckResult[]; anwendung: Application; hinweise: string[] }
  | { lief: false; grund: string };

export interface RuleTemplate {
  id: RuleTemplateId;
  titel: string;
  /** One sentence on what it checks, for the rule picker. */
  beschreibung: string;
  pruefe(rule: RuleInstance, context: RuleTemplateContext): RuleTemplateAnswer;
}

/* ---------------------------------------------------------------- helpers */

export function reference(element: CheckElement): ElementReference {
  return {
    globalId: element.globalId,
    klasse: typeLabel(element.klasse),
    name: element.name,
    geschoss: element.geschoss,
  };
}

export function keyText(ruleId: string, globalId: string, field: string): string {
  return `${ruleId}|${globalId}|${field}`;
}

function elementEvidence(element: ElementReference): BimEvidence[] {
  return [
    { label: 'GlobalId', value: element.globalId || '—' },
    { label: 'Klasse', value: element.klasse },
    { label: 'Name', value: element.name || '—' },
    { label: 'Geschoss', value: element.geschoss || '—' },
  ];
}

function result(
  rule: RuleInstance,
  element: ElementReference,
  finding: BimFinding,
  fields: {
    feld: string;
    wert: string | null;
    erwartet: string;
    text: string;
    belege?: BimEvidence[];
    weitere?: ElementReference[];
    schluesselZusatz?: string;
  },
): CheckResult {
  const id = element.globalId || '—';
  const fieldLabel = fields.feld === '' ? '' : labelOfField(fields.feld);
  return {
    schluessel: keyText(rule.id, id, fields.schluesselZusatz ?? fields.feld),
    regelId: rule.id,
    regelTitel: rule.titel,
    vorlage: rule.parameter.vorlage,
    schwere: rule.schwere,
    befund: finding,
    text: fields.text,
    element,
    feld: fields.feld,
    wert: fields.wert,
    erwartet: fields.erwartet,
    belege: [
      ...elementEvidence(element),
      ...(fieldLabel === '' ? [] : [{ label: 'Feld', value: fieldLabel }]),
      { label: 'Gefunden', value: fields.wert ?? 'kein Wert' },
      { label: 'Erwartet', value: fields.erwartet },
      ...(fields.belege ?? []),
    ],
    ...(fields.weitere ? { weitere: fields.weitere } : {}),
  };
}

/**
 * Which elements a rule applies to.
 *
 * The classes pick the reads; the criteria go through `selectElements()` and
 * nowhere else, so the count of excluded and „unklar" elements is the same
 * one the takeoff would show for the same criteria.
 */
function apply(
  model: CheckModel,
  applicabilityValue: Applicability,
): { elemente: CheckElement[]; anwendung: Application } {
  const everything = applicabilityValue.klassen.flatMap((ifcClass) => model.elemente(ifcClass));
  const byRead = new Map<ElementRead, CheckElement>(everything.map((element) => [element.read, element]));
  const selection = selectElements(
    everything.map((element) => element.read),
    applicabilityValue.auswahl ?? [],
    { includeUnclear: applicabilityValue.mitUnklaren },
  );
  return {
    elemente: selection.kept
      .map((read) => byRead.get(read))
      .filter((element): element is CheckElement => element !== undefined),
    anwendung: {
      gesamt: selection.total,
      geprueft: selection.kept.length,
      ausgeschlossen: selection.excluded,
      unklar: selection.unclear,
      auswahl: selection.sentence,
    },
  };
}

function noClasses(applicabilityValue: Applicability): string | null {
  if (applicabilityValue.klassen.length === 0) return 'Keine IFC-Klasse angegeben.';
  return null;
}

function empty(applicabilityValue: Applicability, total: number): string | null {
  if (total > 0) return null;
  return `Das Modell enthält kein ${applicabilityValue.klassen.map(typeLabel).join(', ')} — nichts geprüft.`;
}

/** A threshold as a sentence part: „0,90 m (default, vom Planer zu bestätigen)". */
function thresholdText(value: ConfirmableValue): string {
  const provenance = value.confirmed
    ? `bestätigt, ${provenanceLabel(value.source)}`
    : `${provenanceLabel(value.source)}, vom Planer zu bestätigen`;
  return `${fmt(value.value)} ${value.unit} (${provenance})`;
}

/* ------------------------------------------------------- 1 Eigenschaft */

const property: RuleTemplate = {
  id: 'eigenschaft',
  titel: 'Eigenschaft vorhanden',
  beschreibung:
    'Prüft, ob die gewählten Elemente einen Wert in einem Feld tragen (oder ausdrücklich keinen).',
  pruefe(rule, { modell: model }) {
    const p = rule.parameter as PropertyParameter;
    const failure = noClasses(p) ?? (p.feld ? null : 'Kein Feld angegeben.');
    if (failure) return { lief: false, grund: failure };
    const { elemente: elements, anwendung: application } = apply(model, p);
    const without = empty(p, application.gesamt);
    if (without) return { lief: false, grund: without };

    const forbidden = p.erwartung === 'nichtVorhanden';
    const label = labelOfField(p.feld);
    const results: CheckResult[] = [];
    for (const element of elements) {
      const value = fieldValue(element.werte, p.feld);
      const present = judge({ field: p.feld, operator: 'gesetzt', values: [] }, value) === 'ja';
      if (!forbidden && !present) {
        results.push(
          result(rule, reference(element), 'fehlt', {
            feld: p.feld,
            wert: null,
            erwartet: `${label} vorhanden`,
            text: `${label} fehlt`,
          }),
        );
      } else if (forbidden && present) {
        results.push(
          result(rule, reference(element), 'vorhanden', {
            feld: p.feld,
            wert: value ?? null,
            erwartet: `${label} nicht vorhanden`,
            text: `${label} ist vorhanden, soll aber fehlen`,
          }),
        );
      }
    }
    return { lief: true, ergebnisse: results, anwendung: application, hinweise: [] };
  },
};

/* ------------------------------------------------------------ 2 Werte */

/** A rule unit → the measure it applies to and the factor into SI. */
const UNITS: Record<string, { art: MeasureType; faktor: number }> = {
  m: { art: 'laenge', faktor: 1 },
  cm: { art: 'laenge', faktor: 0.01 },
  mm: { art: 'laenge', faktor: 0.001 },
  'm²': { art: 'flaeche', faktor: 1 },
  'm³': { art: 'volumen', faktor: 1 },
  Stk: { art: 'anzahl', faktor: 1 },
};

const KIND_WORD: Record<MeasureType, string> = {
  laenge: 'Länge',
  flaeche: 'Fläche',
  volumen: 'Volumen',
  anzahl: 'Anzahl',
  zahl: 'Zahl',
};

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
}

function regionText(b: Extract<ValuesParameter['bedingung'], { art: 'bereich' }>): string {
  const unit = b.einheit === '' ? '' : ` ${b.einheit}`;
  const parts: string[] = [];
  if (b.min != null) parts.push(`${b.minInklusiv === false ? '>' : '≥'} ${fmt(b.min)}${unit}`);
  if (b.max != null) parts.push(`${b.maxInklusiv === false ? '<' : '≤'} ${fmt(b.max)}${unit}`);
  return parts.join(' und ');
}

/** Turn a pattern into an anchored RegExp, or say why not. */
export function patternRegExp(pattern: string): RegExp | string {
  try {
    return new RegExp(`^(?:${pattern})$`, 'u');
  } catch (error) {
    return `Muster „${pattern}“ ist nicht lesbar (${(error as Error).message}).`;
  }
}

const values: RuleTemplate = {
  id: 'werte',
  titel: 'Wertebereich, Werteliste, Muster',
  beschreibung:
    'Prüft den Wert eines Felds gegen Grenzen mit Einheit, eine Liste erlaubter Werte oder ein Muster. Ein fehlender Wert ist „unklar", keine Abweichung.',
  pruefe(rule, { modell: model }) {
    const p = rule.parameter as ValuesParameter;
    const failure = noClasses(p) ?? (p.feld ? null : 'Kein Feld angegeben.');
    if (failure) return { lief: false, grund: failure };
    const b = p.bedingung;
    let regex: RegExp | null = null;
    if (b.art === 'muster') {
      const compiled = patternRegExp(b.muster);
      if (typeof compiled === 'string') return { lief: false, grund: compiled };
      regex = compiled;
    }
    if (b.art === 'liste' && b.werte.filter((w) => w.trim() !== '').length === 0) {
      return { lief: false, grund: 'Die Werteliste ist leer — nicht angewendet.' };
    }
    if (b.art === 'bereich') {
      if (b.min == null && b.max == null) {
        return { lief: false, grund: 'Weder Mindest- noch Höchstwert gesetzt — nicht angewendet.' };
      }
      if (b.einheit !== '' && !UNITS[b.einheit]) {
        return { lief: false, grund: `Einheit „${b.einheit}“ ist nicht bekannt.` };
      }
    }

    const { elemente: elements, anwendung: application } = apply(model, p);
    const without = empty(p, application.gesamt);
    if (without) return { lief: false, grund: without };

    const label = labelOfField(p.feld);
    const expected =
      b.art === 'bereich'
        ? regionText(b)
        : b.art === 'liste'
          ? `einer von: ${b.werte.join(', ')}`
          : `passt zu Muster ${b.muster}`;
    const missing = p.fehlend ?? 'unklar';
    const results: CheckResult[] = [];
    let allowedMissing = 0;
    let wrongUnit = 0;
    let withoutUnit = 0;

    for (const element of elements) {
      const text = fieldValue(element.werte, p.feld);
      if (text === undefined || text.trim() === '') {
        if (missing === 'erlaubt') {
          allowedMissing += 1;
          continue;
        }
        results.push(
          result(rule, reference(element), missing === 'fehlt' ? 'fehlt' : 'unklar', {
            feld: p.feld,
            wert: null,
            erwartet: expected,
            text:
              missing === 'fehlt'
                ? `${label} fehlt`
                : `${label} ohne Wert — nicht beurteilbar, nicht als Abweichung gezählt`,
          }),
        );
        continue;
      }

      if (b.art === 'liste') {
        const verdict = judge({ field: p.feld, operator: 'ist', values: b.werte }, text);
        if (verdict === 'nein') {
          results.push(
            result(rule, reference(element), 'abweichend', {
              feld: p.feld,
              wert: text,
              erwartet: expected,
              text: `${label} „${text}“ steht nicht in der Werteliste`,
            }),
          );
        }
        continue;
      }

      if (b.art === 'muster') {
        if (!regex?.test(text)) {
          results.push(
            result(rule, reference(element), 'abweichend', {
              feld: p.feld,
              wert: text,
              erwartet: expected,
              text: `${label} „${text}“ passt nicht zum Muster`,
            }),
          );
        }
        continue;
      }

      // Bounds: an exact number with its declared kind, never the rounded text.
      const exact = model.zahl(element.id, p.feld);
      const unitText = b.einheit === '' ? null : (UNITS[b.einheit] ?? null);
      let valueText: number | null = null;
      if (exact) {
        if (unitText && exact.art !== unitText.art && exact.art !== 'zahl') {
          wrongUnit += 1;
          continue;
        }
        if (unitText && exact.art === 'zahl') {
          // A plain number carries no unit: comparing it against metres
          // would be a guess about what the author meant.
          withoutUnit += 1;
          continue;
        }
        valueText = unitText ? exact.wert / unitText.faktor : exact.wert;
      } else if (!unitText) {
        valueText = parseDe(text);
      } else {
        withoutUnit += 1;
        continue;
      }
      if (valueText == null) {
        results.push(
          result(rule, reference(element), 'unklar', {
            feld: p.feld,
            wert: text,
            erwartet: expected,
            text: `${label} „${text}“ ist keine Zahl — nicht beurteilbar`,
          }),
        );
        continue;
      }
      const below =
        b.min != null &&
        (b.minInklusiv === false
          ? valueText <= b.min || nearlyEqual(valueText, b.min)
          : valueText < b.min && !nearlyEqual(valueText, b.min));
      const about =
        b.max != null &&
        (b.maxInklusiv === false
          ? valueText >= b.max || nearlyEqual(valueText, b.max)
          : valueText > b.max && !nearlyEqual(valueText, b.max));
      if (below || about) {
        const shown = `${fmtExact(valueText)}${b.einheit === '' ? '' : ` ${b.einheit}`}`;
        results.push(
          result(rule, reference(element), 'abweichend', {
            feld: p.feld,
            wert: shown,
            erwartet: expected,
            text: `${label} ${shown} liegt ${below ? 'unter' : 'über'} dem Bereich`,
          }),
        );
      }
    }

    const hints: string[] = [];
    if (allowedMissing > 0) {
      hints.push(`${allowedMissing} Element(e) ohne ${label} — laut Regel erlaubt.`);
    }
    if (wrongUnit > 0) {
      hints.push(
        `${wrongUnit} Element(e): ${label} ist keine ${KIND_WORD[UNITS[(b as { einheit: string }).einheit]?.art ?? 'zahl']} — Regel mit anderer Einheit, nicht angewendet.`,
      );
    }
    if (withoutUnit > 0) {
      hints.push(
        `${withoutUnit} Element(e): ${label} trägt keine Einheit im Modell — gegen eine Grenze in ${(b as { einheit: string }).einheit} nicht angewendet.`,
      );
    }
    return { lief: true, ergebnisse: results, anwendung: application, hinweise: hints };
  },
};

/** A number to three decimals in de-DE, so 0,885 is not shown as 0,89. */
export function fmtExact(value: number): string {
  return new Intl.NumberFormat('de-DE', {
    maximumFractionDigits: 3,
    minimumFractionDigits: 2,
  }).format(value);
}

/* ------------------------------------------------------------- 3 Raum */

export const ROOM_AREA_FIELDS = [
  'qto:Qto_SpaceBaseQuantities.NetFloorArea',
  'qto:BaseQuantities.NetFloorArea',
];
export const ROOM_HEIGHT_FIELDS = [
  'qto:Qto_SpaceBaseQuantities.FinishCeilingHeight',
  'qto:Qto_SpaceBaseQuantities.Height',
  'qto:BaseQuantities.FinishCeilingHeight',
  'qto:BaseQuantities.Height',
];

/** The tolerance the area comparison ships with: a plausibility band, unconfirmed. */
export function presetAreasTolerance(): ConfirmableValue {
  return {
    label: 'Abweichung deklarierte Fläche zu Umrissfläche höchstens',
    value: 2,
    unit: '%',
    source: 'vorbelegt',
    confirmed: false,
  };
}

const roomEntry: RuleTemplate = {
  id: 'raum',
  titel: 'Raumprüfung',
  beschreibung:
    'Räume mit Nummer, Name, Fläche und Höhe; doppelte Raumnummern; Räume ohne Geschoss; deklarierte Fläche gegen die exakt gelesene Umrissfläche.',
  pruefe(rule, { modell: model }) {
    const p = rule.parameter as RoomParameter;
    const rooms = model.elemente('IFCSPACE');
    if (rooms.length === 0) {
      return { lief: false, grund: 'Das Modell enthält keine Räume (IfcSpace) — nichts geprüft.' };
    }
    const numberField = p.nummerFeld ?? 'attr:Name';
    const nameField = p.nameFeld ?? 'attr:LongName';
    const areaFields = p.flaecheFelder ?? ROOM_AREA_FIELDS;
    const heightFields = p.hoeheFelder ?? ROOM_HEIGHT_FIELDS;
    const results: CheckResult[] = [];
    const hints: string[] = [];

    const required: { feld: string[]; wort: string }[] = [
      { feld: [numberField], wort: 'Raumnummer' },
      { feld: [nameField], wort: 'Raumname' },
      { feld: areaFields, wort: 'Fläche' },
      { feld: heightFields, wort: 'Höhe' },
    ];
    for (const room of rooms) {
      for (const entry of required) {
        if (entry.feld.some((field) => (room.werte.get(field) ?? '').trim() !== '')) continue;
        results.push(
          result(rule, reference(room), 'fehlt', {
            feld: entry.feld[0] as string,
            wert: null,
            erwartet: `${entry.wort} vorhanden (${entry.feld.map(labelOfField).join(' oder ')})`,
            text: `${entry.wort} fehlt`,
          }),
        );
      }
      if (room.geschoss === '') {
        results.push(
          result(rule, reference(room), 'fehlt', {
            feld: 'ctx:geschoss',
            wert: null,
            erwartet: 'Raum ist einem Geschoss zugeordnet (IfcRelAggregates)',
            text: 'Raum ohne Geschoss',
          }),
        );
      }
    }

    // Duplicate numbers: every room of the group gets its own finding and
    // names the others, so the planner sees the pair wherever they look.
    const byNumber = new Map<string, CheckElement[]>();
    for (const room of rooms) {
      const number = (room.werte.get(numberField) ?? '').trim();
      if (number === '') continue;
      byNumber.set(number, [...(byNumber.get(number) ?? []), room]);
    }
    for (const [number, group] of byNumber) {
      if (group.length < 2) continue;
      for (const room of group) {
        results.push(
          result(rule, reference(room), 'doppelt', {
            feld: numberField,
            wert: number,
            erwartet: 'Raumnummer kommt einmal vor',
            text: `Raumnummer ${number} kommt ${group.length}-mal vor`,
            weitere: group.filter((other) => other !== room).map(reference),
            belege: [
              {
                label: 'Ebenfalls mit dieser Nummer',
                value: group
                  .filter((other) => other !== room)
                  .map((other) => `${other.globalId} (${other.werte.get(nameField) ?? '—'})`)
                  .join(', '),
              },
            ],
          }),
        );
      }
    }

    // Declared area against outline area: two claims, reported side by side.
    const tolerance = p.flaechenToleranz ?? presetAreasTolerance();
    if (tolerance.value == null) {
      hints.push('Flächenabgleich mit dem Umriss: Toleranz leer — nicht angewendet.');
    } else if (tolerance.unit !== '%') {
      hints.push(
        `Flächenabgleich: Toleranz in „${tolerance.unit}“ statt % — andere Einheit, nicht angewendet.`,
      );
    } else {
      const footprints = new Map(
        readFootprints(model.spf, model.massstab).rooms.map((entry) => [entry.spaceId, entry]),
      );
      let compared = 0;
      for (const room of rooms) {
        const outline = footprints.get(room.id);
        if (!outline) continue;
        const field = areaFields.find((key) => model.zahl(room.id, key) !== null);
        const declared = field ? model.zahl(room.id, field) : null;
        if (!field || !declared || declared.wert <= 0) continue;
        compared += 1;
        const deviation = (Math.abs(declared.wert - outline.area) / declared.wert) * 100;
        if (deviation <= tolerance.value) continue;
        results.push(
          result(rule, reference(room), 'auffaellig', {
            feld: field,
            wert: `${fmtExact(declared.wert)} m²`,
            erwartet: `Umrissfläche ${fmt(outline.area)} m² ± ${thresholdText(tolerance)}`,
            text: `Deklarierte Fläche ${fmtExact(declared.wert)} m² weicht ${fmt(deviation)} % von der Umrissfläche ${fmt(outline.area)} m² ab`,
            schluesselZusatz: `${field}~Geometrie.Fläche`,
            belege: [
              {
                label: 'Deklariert',
                value: `${fmtExact(declared.wert)} m² (${labelOfField(field)})`,
              },
              { label: 'Aus Umriss', value: `${fmt(outline.area)} m² (Geometrie.Fläche)` },
              { label: 'Abweichung', value: `${fmt(deviation)} %` },
              { label: 'Toleranz', value: thresholdText(tolerance) },
              { label: 'Hinweis', value: 'Zwei Angaben, keine wird übernommen' },
            ],
          }),
        );
      }
      if (compared === 0) {
        hints.push(
          'Flächenabgleich: kein Raum hat zugleich eine deklarierte Fläche und einen exakt lesbaren Umriss.',
        );
      }
    }

    return {
      lief: true,
      ergebnisse: results,
      anwendung: {
        gesamt: rooms.length,
        geprueft: rooms.length,
        ausgeschlossen: 0,
        unklar: 0,
        auswahl: 'ohne Auswahl',
      },
      hinweise: hints,
    };
  },
};

/* ------------------------------------------------------- 4 Konsistenz */

/**
 * Element classes checked for containment and name by default.
 *
 * All are subtypes of `IfcElement` in IFC2x3 and IFC4, which is a fact about
 * the schema; the list is not complete and does not pretend to be. Opening
 * elements are left out on purpose — they void a wall and are not contained.
 */
export const COMPONENT_CLASSES = [
  'IFCWALL',
  'IFCWALLSTANDARDCASE',
  'IFCSLAB',
  'IFCROOF',
  'IFCDOOR',
  'IFCWINDOW',
  'IFCCOLUMN',
  'IFCBEAM',
  'IFCMEMBER',
  'IFCPLATE',
  'IFCSTAIR',
  'IFCSTAIRFLIGHT',
  'IFCRAMP',
  'IFCRAILING',
  'IFCCOVERING',
  'IFCCURTAINWALL',
  'IFCFOOTING',
  'IFCFURNISHINGELEMENT',
  'IFCBUILDINGELEMENTPROXY',
];

/**
 * Where an element sits, read from the relations — not from a name.
 * `modules/bim`'s `containmentByObject()` answers; this turns it into the
 * finding's words: `'geschoss'`, `''` for nowhere, or where else it is.
 */
function layerText(model: CheckModel, id: number): string {
  const layer = model.lage(id);
  if (!layer) return '';
  if (layer.kind === 'storey' || layer.storeyId !== null) return 'geschoss';
  return `in ${typeLabel(layer.structureType)} „${layer.structureName}“, nicht in einem Geschoss`;
}

const consistency: RuleTemplate = {
  id: 'konsistenz',
  titel: 'Modellkonsistenz',
  beschreibung:
    'Doppelte und ungültige GlobalIds, Bauteile ohne Geschoss, Bauteile ohne Namen, Platzhalter-Elemente (IfcBuildingElementProxy).',
  pruefe(rule, { modell: model }) {
    const p = rule.parameter as ConsistencyParameter;
    const classes = p.klassen ?? COMPONENT_CLASSES;
    const results: CheckResult[] = [];
    const hints: string[] = [];

    if (p.doppelteGlobalId !== false) {
      const byGuid = new Map<string, number[]>();
      for (const entity of model.spf.entities.values()) {
        const guid = str(entity.attributes[0]);
        if (entity.attributes[0]?.kind !== 'string' || !GLOBAL_ID.test(guid)) continue;
        byGuid.set(guid, [...(byGuid.get(guid) ?? []), entity.id]);
      }
      for (const [guid, ids] of byGuid) {
        if (ids.length < 2) continue;
        ids.forEach((id, index) => {
          const entity = model.spf.entities.get(id);
          if (!entity) return;
          const element: ElementReference = {
            globalId: guid,
            klasse: typeLabel(entity.type),
            name: str(entity.attributes[2]),
            geschoss: '',
          };
          results.push(
            result(rule, element, 'doppelt', {
              feld: 'attr:GlobalId',
              wert: guid,
              erwartet: 'GlobalId ist im Modell eindeutig',
              text: `GlobalId ${guid} kommt ${ids.length}-mal vor`,
              schluesselZusatz: `attr:GlobalId#${index + 1}`,
              belege: [
                { label: 'STEP-Nummern', value: ids.map((other) => `#${other}`).join(', ') },
                { label: 'Dieses Objekt', value: `#${id}` },
              ],
            }),
          );
        });
      }
    }

    if (p.ungueltigeGlobalId !== false) {
      // Read anyway (decision 0024) — and said, because BCF, the model
      // comparison and the status book all hold on to the GlobalId.
      for (const issue of model.globalIdHinweise()) {
        const entity = model.spf.entities.get(issue.id);
        const element: ElementReference = {
          globalId: issue.globalId,
          klasse: typeLabel(issue.type),
          name: entity ? str(entity.attributes[2]) : '',
          geschoss: model.lage(issue.id)?.storey ?? '',
        };
        results.push(
          result(rule, element, 'abweichend', {
            feld: 'attr:GlobalId',
            wert: issue.globalId,
            erwartet: 'GlobalId mit 22 Zeichen (IFC-GUID)',
            text: issue.text,
            schluesselZusatz: 'attr:GlobalId#ungueltig',
            belege: [
              { label: 'Länge', value: String(issue.globalId.length) },
              { label: 'STEP-Nummer', value: `#${issue.id}` },
            ],
          }),
        );
      }
    }

    const elements = classes.flatMap((ifcClass) => model.elemente(ifcClass));
    if (p.ohneGeschoss !== false) {
      for (const element of elements) {
        const answer = layerText(model, element.id);
        if (answer === 'geschoss') continue;
        results.push(
          result(rule, reference(element), 'fehlt', {
            feld: 'ctx:geschoss',
            wert: answer === '' ? null : answer,
            erwartet: 'Bauteil ist einem Geschoss zugeordnet (IfcRelContainedInSpatialStructure)',
            text:
              answer === ''
                ? 'Bauteil ohne räumliche Zuordnung'
                : `Bauteil ohne Geschoss: ${answer}`,
          }),
        );
      }
    }

    if (p.ohneName !== false) {
      for (const element of elements) {
        if (element.name.trim() !== '') continue;
        results.push(
          result(rule, reference(element), 'fehlt', {
            feld: 'attr:Name',
            wert: null,
            erwartet: 'Name vorhanden',
            text: 'Bauteil ohne Namen',
          }),
        );
      }
    }

    if (p.proxies !== false) {
      const proxies = model.elemente('IFCBUILDINGELEMENTPROXY');
      for (const proxy of proxies) {
        results.push(
          result(rule, reference(proxy), 'auffaellig', {
            feld: '',
            wert: typeLabel(proxy.klasse),
            erwartet: 'Bauteil in einer fachlichen IFC-Klasse (Wand, Decke, Tür …)',
            text: 'Platzhalter-Element (IfcBuildingElementProxy) — Klasse nicht festgelegt',
            belege: [
              { label: 'Proxy-Elemente im Modell', value: String(proxies.length) },
              { label: 'ObjectType', value: proxy.werte.get('attr:ObjectType') ?? '—' },
            ],
          }),
        );
      }
      if (proxies.length === 0) hints.push('Keine Proxy-Elemente im Modell.');
    }

    return {
      lief: true,
      ergebnisse: results,
      anwendung: {
        gesamt: elements.length,
        geprueft: elements.length,
        ausgeschlossen: 0,
        unklar: 0,
        auswahl: 'ohne Auswahl',
      },
      hinweise: hints,
    };
  },
};

/* --------------------------------------------------- 5 Klassifikation */

const classification: RuleTemplate = {
  id: 'klassifikation',
  titel: 'Klassifikation vorhanden',
  beschreibung:
    'Prüft, ob Elemente eine Klassifikationsreferenz tragen (am Element oder an seinem Typ), optional aus einem bestimmten System und nach einem Muster.',
  pruefe(rule, { modell: model }) {
    const p = rule.parameter as ClassificationParameter;
    const failure = noClasses(p);
    if (failure) return { lief: false, grund: failure };
    let regex: RegExp | null = null;
    if (p.muster) {
      const compiled = patternRegExp(p.muster);
      if (typeof compiled === 'string') return { lief: false, grund: compiled };
      regex = compiled;
    }
    const { elemente: elements, anwendung: application } = apply(model, p);
    const without = empty(p, application.gesamt);
    if (without) return { lief: false, grund: without };

    const system = (p.system ?? '').trim();
    const field = system === '' ? 'klassifikation' : `klassifikation:${system}`;
    const results: CheckResult[] = [];
    for (const element of elements) {
      const all = model.klassifikationen(element.id);
      const fitting =
        system === '' ? all : all.filter((k) => k.system.toLowerCase() === system.toLowerCase());
      const found = all
        .map(
          (k) =>
            `${k.system || 'System unbekannt'}: ${k.kennung || '—'}${k.von === 'typ' ? ' (vom Typ)' : ''}`,
        )
        .join('; ');
      if (fitting.length === 0) {
        results.push(
          result(rule, reference(element), 'fehlt', {
            feld: field,
            wert: all.length === 0 ? null : found,
            erwartet: system === '' ? 'eine Klassifikationsreferenz' : `Referenz aus „${system}“`,
            text:
              all.length === 0
                ? 'Keine Klassifikation'
                : `Keine Klassifikation aus „${system}“ (andere vorhanden)`,
          }),
        );
        continue;
      }
      if (regex && !fitting.some((k) => regex.test(k.kennung))) {
        results.push(
          result(rule, reference(element), 'abweichend', {
            feld: field,
            wert: found,
            erwartet: `Kennung passt zu Muster ${p.muster}`,
            text: 'Klassifikationskennung passt nicht zum Muster',
          }),
        );
      }
    }
    return { lief: true, ergebnisse: results, anwendung: application, hinweise: [] };
  },
};

/* ------------------------------------------------------------ 6 Lichte */

/** The door/window thresholds as shipped: **empty**. There is no honest placeholder. */
export function emptyClearanceThresholds(): {
  minBreite: ConfirmableValue;
  minHoehe: ConfirmableValue;
} {
  return {
    minBreite: {
      label: 'Breite mindestens',
      value: null,
      unit: 'm',
      source: 'vorbelegt',
      confirmed: false,
    },
    minHoehe: {
      label: 'Höhe mindestens',
      value: null,
      unit: 'm',
      source: 'vorbelegt',
      confirmed: false,
    },
  };
}

const clearance: RuleTemplate = {
  id: 'lichte',
  titel: 'Tür- und Fenstermaße',
  beschreibung:
    'Prüft Breite und Höhe von Türen oder Fenstern gegen Mindestwerte. Die Mindestwerte sind in den Default-Einstellungen leer: ohne Wert wird nichts geprüft.',
  pruefe(rule, { modell: model }) {
    const p = rule.parameter as ClearanceParameter;
    const failure = noClasses(p);
    if (failure) return { lief: false, grund: failure };
    const thresholds = emptyClearanceThresholds();
    const dimensions = [
      {
        wort: 'Breite',
        feld: p.breiteFeld ?? 'attr:OverallWidth',
        schwelle: p.minBreite ?? thresholds.minBreite,
      },
      {
        wort: 'Höhe',
        feld: p.hoeheFeld ?? 'attr:OverallHeight',
        schwelle: p.minHoehe ?? thresholds.minHoehe,
      },
    ];
    const hints: string[] = [];
    const active = dimensions.filter((dimension) => {
      if (dimension.schwelle.value == null) {
        hints.push(`Mindest-${dimension.wort}: kein Wert gesetzt — nicht angewendet.`);
        return false;
      }
      if (dimension.schwelle.unit !== 'm') {
        hints.push(
          `Mindest-${dimension.wort} in „${dimension.schwelle.unit}“ statt m — andere Einheit, nicht angewendet.`,
        );
        return false;
      }
      return true;
    });
    if (active.length === 0) {
      return {
        lief: false,
        grund: `Keine Mindestmaße gesetzt — nicht angewendet. ${hints.join(' ')}`,
      };
    }
    if (
      dimensions.some((dimension) => dimension.feld === 'attr:OverallWidth' || dimension.feld === 'attr:OverallHeight')
    ) {
      hints.push(
        'OverallWidth/OverallHeight sind die Gesamtmaße laut IFC, nicht zwingend die lichte Durchgangsbreite oder -höhe.',
      );
    }

    const { elemente: elements, anwendung: application } = apply(model, p);
    const without = empty(p, application.gesamt);
    if (without) return { lief: false, grund: without };

    const results: CheckResult[] = [];
    for (const element of elements) {
      for (const dimension of active) {
        const min = dimension.schwelle.value as number;
        const numberValue = model.zahl(element.id, dimension.feld);
        const label = labelOfField(dimension.feld);
        const expected = `${dimension.wort} ≥ ${thresholdText(dimension.schwelle)}`;
        if (numberValue?.art !== 'laenge') {
          const text = fieldValue(element.werte, dimension.feld);
          results.push(
            result(rule, reference(element), 'unklar', {
              feld: dimension.feld,
              wert: text ?? null,
              erwartet: expected,
              text:
                text === undefined
                  ? `${label} fehlt — nicht beurteilbar`
                  : `${label} „${text}“ ist keine Länge im Modell — nicht beurteilbar`,
            }),
          );
          continue;
        }
        if (numberValue.wert < min && !nearlyEqual(numberValue.wert, min)) {
          results.push(
            result(rule, reference(element), 'abweichend', {
              feld: dimension.feld,
              wert: `${fmtExact(numberValue.wert)} m`,
              erwartet: expected,
              text: `${dimension.wort} ${fmtExact(numberValue.wert)} m unter dem Mindestwert ${fmt(min)} m`,
              belege: [{ label: 'Herkunft des Mindestwerts', value: dimension.schwelle.source }],
            }),
          );
        }
      }
    }
    return { lief: true, ergebnisse: results, anwendung: application, hinweise: hints };
  },
};

/* --------------------------------------------------------- 7 Vergleich */

const comparison: RuleTemplate = {
  id: 'vergleich',
  titel: 'Modellvergleich',
  beschreibung:
    'Vergleicht zwei Modellstände über die GlobalId: neue, entfernte und je Feld geänderte Elemente.',
  pruefe(rule, { modell: model, vorher: previousValue }) {
    if (!previousValue)
      return { lief: false, grund: 'Kein früherer Modellstand geladen — nicht verglichen.' };
    const p = rule.parameter as ComparisonParameter;
    const classes =
      p.klassen && p.klassen.length > 0
        ? p.klassen.map((k) => k.toUpperCase())
        : [...new Set([...previousValue.klassen(), ...model.klassen()])];
    const fields = p.felder && p.felder.length > 0 ? new Set(p.felder) : null;
    const results: CheckResult[] = [];
    const hints: string[] = [];

    const index = (m: CheckModel) => {
      const byGuid = new Map<string, CheckElement>();
      const duplicate = new Set<string>();
      for (const ifcClass of classes) {
        for (const element of m.elemente(ifcClass)) {
          if (element.globalId === '') continue;
          if (byGuid.has(element.globalId)) duplicate.add(element.globalId);
          byGuid.set(element.globalId, element);
        }
      }
      return { byGuid, doppelt: duplicate };
    };
    const old = index(previousValue);
    const isNew = index(model);
    const uncertain = new Set([...old.doppelt, ...isNew.doppelt]);
    if (uncertain.size > 0) {
      hints.push(
        `${uncertain.size} GlobalId(s) mehrfach vergeben — für diese ist kein Vergleich möglich: ${[...uncertain].slice(0, 6).join(', ')}${uncertain.size > 6 ? ' …' : ''}.`,
      );
    }

    let total = 0;
    for (const [guid, element] of isNew.byGuid) {
      if (uncertain.has(guid)) continue;
      total += 1;
      const before = old.byGuid.get(guid);
      if (!before) {
        results.push(
          result(rule, reference(element), 'neu', {
            feld: '',
            wert: element.name || null,
            erwartet: `Element war in ${previousValue.datei}`,
            text: `Neu gegenüber ${previousValue.datei}`,
            belege: [{ label: 'Früherer Stand', value: previousValue.datei }],
          }),
        );
        continue;
      }
      if (before.klasse !== element.klasse) {
        results.push(
          result(rule, reference(element), 'geaendert', {
            feld: 'klasse',
            wert: typeLabel(element.klasse),
            erwartet: `wie vorher: ${typeLabel(before.klasse)}`,
            text: `Klasse geändert: ${typeLabel(before.klasse)} → ${typeLabel(element.klasse)}`,
            belege: [{ label: 'Vorher', value: typeLabel(before.klasse) }],
          }),
        );
      }
      const keys = new Set([...before.werte.keys(), ...element.werte.keys()]);
      for (const key of [...keys].sort()) {
        if (fields && !fields.has(key)) continue;
        const a = before.werte.get(key);
        const b = element.werte.get(key);
        const za = previousValue.zahl(before.id, key);
        const zb = model.zahl(element.id, key);
        const changed = a !== b || (za !== null && zb !== null && !nearlyEqual(za.wert, zb.wert));
        if (!changed) continue;
        const shownA = za ? fmtExact(za.wert) : (a ?? 'kein Wert');
        const shownB = zb ? fmtExact(zb.wert) : (b ?? 'kein Wert');
        results.push(
          result(rule, reference(element), 'geaendert', {
            feld: key,
            wert: b ?? null,
            erwartet: `wie vorher: ${shownA}`,
            text: `${labelOfField(key)} geändert: ${shownA} → ${shownB}`,
            belege: [
              { label: 'Vorher', value: shownA },
              { label: 'Nachher', value: shownB },
            ],
          }),
        );
      }
    }
    for (const [guid, before] of old.byGuid) {
      if (uncertain.has(guid) || isNew.byGuid.has(guid)) continue;
      results.push(
        result(rule, reference(before), 'entfernt', {
          feld: '',
          wert: null,
          erwartet: `Element ist in ${model.datei}`,
          text: `Entfernt gegenüber ${previousValue.datei}`,
          belege: [{ label: 'Früherer Stand', value: previousValue.datei }],
        }),
      );
    }

    return {
      lief: true,
      ergebnisse: results,
      anwendung: {
        gesamt: total,
        geprueft: total,
        ausgeschlossen: 0,
        unklar: 0,
        auswahl: 'ohne Auswahl',
      },
      hinweise: hints,
    };
  },
};

export const RULE_TEMPLATES: Record<RuleTemplateId, RuleTemplate> = {
  eigenschaft: property,
  werte: values,
  raum: roomEntry,
  konsistenz: consistency,
  klassifikation: classification,
  lichte: clearance,
  vergleich: comparison,
};
