import {
  displayValue,
  type FieldGroup,
  GROUP_LABEL,
  PROJECT_FIELDS,
  type ProjectField,
  type ProjectInfo,
  fieldValue,
} from './fields.js';

/**
 * The master data as text, for the head of the LV and for the cover sheet.
 *
 * What travels on the `text` port. A block, not a sentence: the LV head is a
 * list of what-is-what, and prose would only make it harder to find the award
 * number in.
 *
 * **Empty fields are omitted, not printed empty.** „Angebotsfrist:" with
 * nothing after it looks like an oversight on a document that goes out, and on
 * a tender an oversight is read as an answer.
 */

export interface TextBlock {
  /** Stable id, so the LV can address the block it is showing. */
  id: string;
  title: string;
  /** Lines of `Label: Wert`, already formatted. */
  lines: { label: string; value: string }[];
  /** Free text that stands on its own, e.g. the short description. */
  body: string;
}

function linesOf(info: ProjectInfo, fields: readonly ProjectField[]): TextBlock['lines'] {
  return fields
    .filter((field) => field.kind !== 'mehrzeilig' && fieldValue(info, field.key) !== '')
    .map((field) => ({ label: field.label, value: displayValue(info, field.key) }));
}

function bodyOf(info: ProjectInfo, fields: readonly ProjectField[]): string {
  return fields
    .filter((field) => field.kind === 'mehrzeilig' && fieldValue(info, field.key) !== '')
    .map((field) => fieldValue(info, field.key))
    .join('\n\n');
}

/** One block per group that has anything to say. */
export function projectBlocks(info: ProjectInfo): TextBlock[] {
  const groups = [...new Set(PROJECT_FIELDS.map((field) => field.group))] as FieldGroup[];
  return groups
    .map((group) => {
      const fields = PROJECT_FIELDS.filter((field) => field.group === group);
      return {
        id: `projekt:${group}`,
        title: GROUP_LABEL[group],
        lines: linesOf(info, fields),
        body: bodyOf(info, fields),
      };
    })
    .filter((block) => block.lines.length > 0 || block.body !== '');
}

/** The whole thing as plain text, for the LV head and for an export. */
export function projectText(info: ProjectInfo): string {
  return projectBlocks(info)
    .map((block) => {
      const lines = block.lines.map((line) => `${line.label}: ${line.value}`);
      return [block.title, ...lines, block.body].filter((part) => part !== '').join('\n');
    })
    .join('\n\n');
}

/**
 * What the PDF cover sheet needs, in the order it prints.
 *
 * A separate shape from the blocks on purpose: a cover sheet is not the LV head
 * with different margins. It leads with the project and the trade and ends with
 * the deadline, because that is the order somebody picking the document up
 * reads it in.
 */
export interface CoverSheet {
  bauvorhaben: string;
  bauort: string;
  gewerk: string;
  los: string;
  auftraggeber: string[];
  planer: string[];
  vergabenummer: string;
  vergabeart: string;
  angebotsfrist: string;
  ausfuehrung: string;
}

function address(info: ProjectInfo, nameKey: string, addressKey: string): string[] {
  const name = fieldValue(info, nameKey);
  const lines = fieldValue(info, addressKey)
    .split('\n')
    .map((line) => line.trim());
  return [name, ...lines].filter((line) => line !== '');
}

export function coverSheet(info: ProjectInfo): CoverSheet {
  const from = displayValue(info, 'ausfuehrungBeginn');
  const to = displayValue(info, 'ausfuehrungEnde');
  return {
    bauvorhaben: fieldValue(info, 'bauvorhaben'),
    bauort: fieldValue(info, 'bauort'),
    gewerk: fieldValue(info, 'gewerk'),
    los: fieldValue(info, 'bauabschnitt'),
    auftraggeber: address(info, 'auftraggeber', 'auftraggeberAnschrift'),
    planer: address(info, 'planer', 'planerAnschrift'),
    vergabenummer: fieldValue(info, 'vergabenummer'),
    vergabeart: fieldValue(info, 'vergabeart'),
    angebotsfrist: displayValue(info, 'angebotsfrist'),
    // One date alone is still worth printing — „ab 12.01.2027" says something.
    ausfuehrung:
      from !== '' && to !== ''
        ? `${from} bis ${to}`
        : from !== ''
          ? `ab ${from}`
          : to !== ''
            ? `bis ${to}`
            : '',
  };
}

/**
 * The name the rest of the app uses for this project.
 *
 * The master data wins over the file name once it is filled in: a project
 * called „Raumliste_final_v3.xlsx" on a cover sheet is what happens when
 * nobody has anywhere better to put the real name.
 */
export function projectTitle(info: ProjectInfo, fallback: string): string {
  const name = fieldValue(info, 'bauvorhaben');
  return name === '' ? fallback : name;
}
