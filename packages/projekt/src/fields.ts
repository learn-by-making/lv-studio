/**
 * The master data of a building project.
 *
 * What a tender needs on its cover sheet and in its head: what is being built,
 * who is having it built, who wrote the document, under which award number, by
 * when. growbyneed has produced positions for a while and none of this, which
 * means nothing it produced could actually be sent out — a bill of quantities
 * without a client and a deadline is a list, not a document.
 *
 * Two things this file is careful about.
 *
 * **It does not claim what the law requires.** Which fields a public award must
 * carry is a question about VOB/A and the procurement rules, and this file has
 * no business answering it. `usedIn` therefore says where a field turns up in
 * **what this app produces** — the cover sheet, the GAEB file, the head of the
 * LV — which is a fact about the code and checkable. „Fehlt auf dem Deckblatt"
 * is honest; „gesetzlich vorgeschrieben" would not be.
 *
 * **An empty field stays empty.** No date defaults to today, no award number is
 * generated, no client is inferred from the file name. A cover sheet with a
 * plausible wrong date is worse than one with a gap, because the gap gets
 * filled and the plausible value gets sent.
 */

export const fieldGroups = [
  'bauvorhaben',
  'auftraggeber',
  'planung',
  'vergabe',
  'termine',
] as const;
export type FieldGroup = (typeof fieldGroups)[number];

export const GROUP_LABEL: Record<FieldGroup, string> = {
  bauvorhaben: 'Bauvorhaben',
  auftraggeber: 'Auftraggeber',
  planung: 'Planung',
  vergabe: 'Vergabe',
  termine: 'Termine',
};

/** Where a value actually appears in what growbyneed writes. */
export const outputs = ['deckblatt', 'kopf', 'gaeb'] as const;
export type OutputUse = (typeof outputs)[number];

export const USE_LABEL: Record<OutputUse, string> = {
  deckblatt: 'Deckblatt (PDF)',
  kopf: 'LV-Kopf',
  gaeb: 'GAEB-Datei',
};

/**
 * Only `bauvorhaben` claims `gaeb`, and that is not an oversight.
 *
 * `<BoQInfo><Name>` is the one element the exporter writes today and the one
 * covered by a golden test. GAEB has room for the rest — award number, client,
 * deadline — but its element names and their order are not something to add
 * from memory into an exporter nobody has validated. The question is written
 * down in `docs/open-questions-gaeb.md`; until it is answered, claiming a field
 * reaches the GAEB file would be claiming something untrue.
 */

export type FieldKind = 'text' | 'mehrzeilig' | 'datum';

export interface ProjectField {
  /** Stable key, also the storage key. */
  key: string;
  label: string;
  group: FieldGroup;
  kind: FieldKind;
  /**
   * The name this field has in a text block: `{Bauvorhaben}`.
   *
   * Empty for fields that have no business inside a sentence. The preliminary
   * notes will read these, which is why they are part of the contract here and
   * not invented twice.
   */
  placeholder: string;
  /** Where the value turns up. Empty means: recorded, not printed anywhere. */
  usedIn: OutputUse[];
  hint?: string;
}

/**
 * The fields, in the order a cover sheet reads them.
 *
 * Deliberately short. Every field here is one somebody has to type, and a form
 * nobody finishes is worse than a short one that gets filled in.
 */
export const PROJECT_FIELDS: ProjectField[] = [
  {
    key: 'bauvorhaben',
    label: 'Bauvorhaben',
    group: 'bauvorhaben',
    kind: 'text',
    placeholder: 'Bauvorhaben',
    usedIn: ['deckblatt', 'kopf', 'gaeb'],
    hint: 'Die Bezeichnung, unter der das Vorhaben überall auftaucht.',
  },
  {
    key: 'bauort',
    label: 'Bauort',
    group: 'bauvorhaben',
    kind: 'text',
    placeholder: 'Bauort',
    usedIn: ['deckblatt', 'kopf'],
    hint: 'Straße, Hausnummer, PLZ und Ort der Baustelle.',
  },
  {
    key: 'bauabschnitt',
    label: 'Bauabschnitt / Los',
    group: 'bauvorhaben',
    kind: 'text',
    placeholder: 'Los',
    usedIn: ['deckblatt'],
  },
  {
    key: 'gewerk',
    label: 'Leistungsbereich',
    group: 'bauvorhaben',
    kind: 'text',
    placeholder: 'Gewerk',
    usedIn: ['deckblatt', 'kopf'],
    hint: 'Das ausgeschriebene Gewerk, z. B. „Maler- und Lackiererarbeiten“.',
  },
  {
    key: 'auftraggeber',
    label: 'Auftraggeber',
    group: 'auftraggeber',
    kind: 'text',
    placeholder: 'Auftraggeber',
    usedIn: ['deckblatt', 'kopf'],
  },
  {
    key: 'auftraggeberAnschrift',
    label: 'Anschrift des Auftraggebers',
    group: 'auftraggeber',
    kind: 'mehrzeilig',
    placeholder: 'AuftraggeberAnschrift',
    usedIn: ['deckblatt'],
  },
  {
    key: 'vergabestelle',
    label: 'Vergabestelle',
    group: 'auftraggeber',
    kind: 'text',
    placeholder: 'Vergabestelle',
    usedIn: ['deckblatt'],
    hint: 'Wenn eine andere Stelle als der Auftraggeber die Vergabe führt.',
  },
  {
    key: 'planer',
    label: 'Ersteller',
    group: 'planung',
    kind: 'text',
    placeholder: 'Planer',
    usedIn: ['deckblatt', 'kopf'],
  },
  {
    key: 'planerAnschrift',
    label: 'Anschrift des Erstellers',
    group: 'planung',
    kind: 'mehrzeilig',
    placeholder: 'PlanerAnschrift',
    usedIn: ['deckblatt'],
  },
  {
    key: 'bearbeiter',
    label: 'Bearbeitung',
    group: 'planung',
    kind: 'text',
    placeholder: 'Bearbeiter',
    usedIn: ['deckblatt'],
  },
  {
    key: 'vergabenummer',
    label: 'Vergabe-/Maßnahmennummer',
    group: 'vergabe',
    kind: 'text',
    placeholder: 'Vergabenummer',
    usedIn: ['deckblatt', 'kopf'],
  },
  {
    key: 'vergabeart',
    label: 'Art der Vergabe',
    group: 'vergabe',
    kind: 'text',
    placeholder: 'Vergabeart',
    usedIn: ['deckblatt'],
    hint: 'Wie das Verfahren heißt — LV-Studio schlägt hier nichts vor, weil das eine Frage des Vergaberechts ist.',
  },
  {
    key: 'angebotsfrist',
    label: 'Angebotsfrist',
    group: 'termine',
    kind: 'datum',
    placeholder: 'Angebotsfrist',
    usedIn: ['deckblatt'],
  },
  {
    key: 'ausfuehrungBeginn',
    label: 'Ausführung Beginn',
    group: 'termine',
    kind: 'datum',
    placeholder: 'AusfuehrungBeginn',
    usedIn: ['deckblatt'],
  },
  {
    key: 'ausfuehrungEnde',
    label: 'Ausführung Ende',
    group: 'termine',
    kind: 'datum',
    placeholder: 'AusfuehrungEnde',
    usedIn: ['deckblatt'],
  },
  {
    key: 'beschreibung',
    label: 'Kurzbeschreibung',
    group: 'bauvorhaben',
    kind: 'mehrzeilig',
    placeholder: 'Beschreibung',
    usedIn: ['kopf'],
    hint: 'Was gebaut wird, in ein paar Sätzen. Steht im Kopf des LV.',
  },
];

/** The project's master data: field key to value. Missing means missing. */
export type ProjectInfo = Record<string, string>;

export function emptyProjectInfo(): ProjectInfo {
  return {};
}

export function fieldOf(key: string): ProjectField | undefined {
  return PROJECT_FIELDS.find((field) => field.key === key);
}

export function fieldsOfGroup(group: FieldGroup): ProjectField[] {
  return PROJECT_FIELDS.filter((field) => field.group === group);
}

export function fieldValue(info: ProjectInfo, key: string): string {
  return (info[key] ?? '').trim();
}

/** `2026-10-06` → `06.10.2026`. Anything else is passed through unchanged. */
export function fmtDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return value.trim();
  return `${match[3]}.${match[2]}.${match[1]}`;
}

/** The value as it should be shown or printed. */
export function displayValue(info: ProjectInfo, key: string): string {
  const value = fieldValue(info, key);
  if (value === '') return '';
  return fieldOf(key)?.kind === 'datum' ? fmtDate(value) : value;
}

/**
 * The fields a given output wants and has not got.
 *
 * A statement about this app's own output, which is checkable — not about what
 * a procurement rule requires, which this code is in no position to say.
 */
export function missingFor(info: ProjectInfo, use: OutputUse): ProjectField[] {
  return PROJECT_FIELDS.filter(
    (field) => field.usedIn.includes(use) && fieldValue(info, field.key) === '',
  );
}

/** One sentence about how complete the master data is. */
export function projectSummary(info: ProjectInfo): string {
  const filled = PROJECT_FIELDS.filter((field) => fieldValue(info, field.key) !== '').length;
  const cover = missingFor(info, 'deckblatt').length;
  return [
    `${filled} von ${PROJECT_FIELDS.length} Angaben ausgefüllt`,
    cover === 0 ? 'Deckblatt vollständig' : `${cover} fehlen auf dem Deckblatt`,
  ].join(' · ');
}

/**
 * The values as named placeholders, for text blocks.
 *
 * Only what is actually filled in. A placeholder with no value is left to the
 * text block to handle — it knows whether a sentence survives without it, and
 * substituting an empty string would leave „Auftraggeber:  " on the page.
 */
export function placeholdersOf(info: ProjectInfo): Record<string, string> {
  const out: Record<string, string> = {};
  for (const field of PROJECT_FIELDS) {
    if (field.placeholder === '') continue;
    const value = displayValue(info, field.key);
    if (value !== '') out[field.placeholder] = value;
  }
  return out;
}

/** The key of the field „Projektname“ in a text: the project's title, which always has a value. */
export const PROJECT_NAME_FIELD = 'projektname';

/** A field a text can name (NE12): its key and label, in the order the menu „Feld einsetzen“ offers them. */
export interface TextFieldChoice {
  key: string;
  label: string;
  group: string;
}

/**
 * The fields a text can name: the project's name, then every one-line value of the master data (dates
 * included), in the order of the cover sheet. A multi-line value (an address, the short description) has no
 * place inside a sentence and is not offered.
 */
export function textFieldChoices(): TextFieldChoice[] {
  return [
    { key: PROJECT_NAME_FIELD, label: 'Projektname', group: GROUP_LABEL.bauvorhaben },
    ...PROJECT_FIELDS.filter((field) => field.kind !== 'mehrzeilig').map((field) => ({
      key: field.key,
      label: field.label,
      group: GROUP_LABEL[field.group],
    })),
  ];
}

/**
 * The value of every field a text can name, as the project has it now (a date as `06.10.2026`); an empty
 * value is a missing one, and the text says so (`fieldMissingWords` in `@lv-studio/lv-model`). The shape is
 * the model's `TextFields`.
 */
export function textFieldsOf(info: ProjectInfo, projectName: string): Record<string, { label: string; value: string }> {
  const out: Record<string, { label: string; value: string }> = {};
  for (const choice of textFieldChoices()) {
    out[choice.key] = {
      label: choice.label,
      value: choice.key === PROJECT_NAME_FIELD ? (fieldValue(info, 'bauvorhaben') || projectName.trim()) : displayValue(info, choice.key),
    };
  }
  return out;
}
