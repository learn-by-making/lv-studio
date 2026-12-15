/**
 * A document in the look of its format, read only, without the engine: a table as a spreadsheet
 * (column letters over it, row numbers before it, the heading row bold, numbers at the right) and a
 * text as an editor (each line with its number, monospace). The file preview (`file-preview.tsx`)
 * shows a result file with them; the Wandler (`pages/converter/`) its source and its target, in
 * LV-Studio and in the standalone tool. Like every shared part they write no class and no colour: the
 * layout's CSS reads `data-preview-*` and keeps a document light in the evening.
 */
import { useDesign } from '../controls/design-core.js';

/** A table as the preview has it: the file's first row, the rows after it (at most so many), the rest counted. */
export interface SheetContent {
  header: string[];
  rows: string[][];
  more: number;
}

/** A text as the preview has it, and how much of the file is left out. */
export interface TextContent {
  text: string;
  more: number;
}

/** The letters of a sheet's column, as a spreadsheet names them: A … Z, AA, AB … */
export function columnLetters(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    out = String.fromCharCode(65 + r) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

/** A cell that holds a number as a spreadsheet shows it („42,60“, „-3“, „1.125,50“): drawn at the right. */
const NUMBER = /^-?[\d.]+(,\d+)?$|^-?\d+(\.\d+)?$/;

/**
 * A table as a spreadsheet shows it: the column letters over it, the row numbers before it, the
 * heading row in bold (`headRow`, counted from 1: the file's first row unless notes stand above the
 * heading), numbers at the right — by their look, or as `numbers` says where the caller knows which
 * cells hold a number (an OZ „1.01.0010“ looks like one and is text). A long cell carries its whole text
 * as a tooltip. `at`: where each row stood in the file when a search kept only some (its number stays).
 */
export function TablePreview({
  preview,
  at,
  headRow = 1,
  numbers,
}: {
  preview: SheetContent;
  at?: readonly number[];
  headRow?: number;
  /** Per row of `preview.rows`, per column: whether the cell holds a number. */
  numbers?: readonly (readonly boolean[])[];
}) {
  const { texts, classes } = useDesign();
  const t = texts.results;
  const width = Math.max(preview.header.length, ...preview.rows.map((r) => r.length));
  const columns = Array.from({ length: width }, (_, i) => i);
  const cells = (r: readonly string[], head: boolean, row?: number) =>
    columns.map((c) => {
      const v = r[c] ?? '';
      const number = !head && (numbers && row !== undefined ? numbers[row]?.[c] === true : NUMBER.test(v.trim()));
      return (
        <td key={c} data-preview-number={number ? '' : undefined} title={v.length > 24 ? v : undefined}>
          {v}
        </td>
      );
    });
  return (
    <div data-preview-table="">
      <table data-preview-sheet="">
        <thead>
          <tr>
            <th data-preview-corner="" />
            {columns.map((c) => (
              <th key={c} data-preview-column="" scope="col">
                {columnLetters(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr data-preview-sheet-head={headRow === 1 ? '' : undefined}>
            <th data-preview-row="" scope="row">
              1
            </th>
            {cells(preview.header, headRow === 1)}
          </tr>
          {preview.rows.map((r, i) => {
            const number = (at?.[i] ?? i) + 2;
            return (
              <tr key={number} data-preview-sheet-head={number === headRow ? '' : undefined}>
                <th data-preview-row="" scope="row">
                  {number}
                </th>
                {cells(r, number === headRow, i)}
              </tr>
            );
          })}
        </tbody>
      </table>
      {preview.more > 0 ? <p className={classes.quiet}>{t.moreRows(preview.more)}</p> : null}
    </div>
  );
}

/**
 * A text as an editor shows it: each line with its number before it, in the monospace of a text
 * preview. `at`: where each line stood when a search kept only some (its number stays).
 */
export function TextPreview({ preview, at }: { preview: TextContent; at?: readonly number[] }) {
  const { texts, classes } = useDesign();
  const lines = preview.text.split('\n');
  return (
    <div data-preview-text="">
      <ol data-preview-lines="">
        {lines.map((l, i) => (
          <li key={at?.[i] ?? i} data-preview-line="">
            <span data-preview-line-number="" aria-hidden="true">
              {(at?.[i] ?? i) + 1}
            </span>
            <span data-preview-line-text="">{l}</span>
          </li>
        ))}
      </ol>
      {preview.more > 0 ? (
        <p className={classes.quiet}>{texts.results.moreText(preview.more)}</p>
      ) : null}
    </div>
  );
}
