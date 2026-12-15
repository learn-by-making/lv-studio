/**
 * What a writer says about the texts it writes (NE12.4): fields are resolved to the project's values at the
 * time of writing (a missing one is written as „[… fehlt]“ and said), and what a format does not carry of the
 * formatting is written as plain words and said in one sentence. One place for those sentences, read by the
 * Export-Station, „LV ausgeben“ and its result files.
 */
import {
  type OutlineText,
  type Position,
  positionsWithFields,
  positionTextsNow,
  type TextFields,
  textsReport,
  withResolvedFields,
} from '@lv-studio/lv-model';
import { textFieldsOf } from '@lv-studio/projekt';

/** How much of the formatting a format carries: all (PDF), all but a list in a Kurztext (GAEB), none (tables, Word). */
export type FormattingCarried = 'all' | 'gaeb' | 'none';

/** The project's fields now, as a writer resolves them. */
export function fieldsOfProject(project: { info: Record<string, string>; name: string }): TextFields {
  return textFieldsOf(project.info, project.name);
}

/** An LV with every field in its texts replaced by the project's value now, for a writer. */
export function lvWithFields<T extends { positions: readonly Position[]; outlineTexts?: readonly OutlineText[] }>(lv: T, fields: TextFields): T {
  return {
    ...lv,
    positions: positionsWithFields(lv.positions, fields),
    ...(lv.outlineTexts ? { outlineTexts: lv.outlineTexts.map((t) => ({ ...t, text: withResolvedFields(t.text, fields) })) } : {}),
  };
}

/** The first line of a text, as GAEB's Kurztext of a `Remark` gets it. */
const firstLineOf = (text: string) => text.replace(/\r\n?/g, '\n').split('\n')[0] ?? '';

/** The sentences a writer adds to its report about the texts it wrote; none when nothing is to say. */
export function textNotes(
  lv: { positions: readonly Position[]; outlineTexts?: readonly OutlineText[] },
  fields: TextFields,
  carried: FormattingCarried,
): string[] {
  const live = lv.positions.filter((p) => !p.flags.isRemoved);
  const outline = (lv.outlineTexts ?? []).map((t) => t.text);
  const report = textsReport([...live.flatMap(positionTextsNow), ...outline], fields);
  const out: string[] = [];
  if (report.missing.length > 0)
    out.push(
      `${report.missing.length === 1 ? 'Ein Feld hat' : `${report.missing.length} Felder haben`} im Projekt keinen Wert und ${report.missing.length === 1 ? 'steht' : 'stehen'} als „[… fehlt]“ im Text: ${report.missing.join(', ')}.`,
    );
  if (carried === 'none' && report.formatted)
    out.push('Fett und Listen der Texte stehen in dieser Datei als einfacher Text (Listen mit „•“ oder ihrer Nummer).');
  if (carried === 'gaeb' && outline.some((t) => /^\{\{(ul|ol)/.test(firstLineOf(t))))
    out.push('Eine Liste in der ersten Zeile eines Texts steht im Kurztext der GAEB-Datei als Absatz mit „•“ oder ihrer Nummer.');
  return out;
}
