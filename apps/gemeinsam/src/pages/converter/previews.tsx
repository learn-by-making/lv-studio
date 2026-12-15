/**
 * The two previews of a conversion, in the look of their format (the design rule „Datei-Vorschau
 * im gewohnten Look des Formats“): an LV as a tree of titles and positions with the quantity at the right
 * („fehlt“ in words where it is missing, never 0), tables as sheets (column letters, row numbers, one sheet
 * at a time), a text with line numbers in monospace, a Word document as the reading of its paragraphs
 * and tables. A long preview is cut and says how much is not shown. The target's PDF is drawn by the
 * host's `pdfView` where it has one (LV-Studio's pdf.js display); without it the part says that the PDF
 * itself is not shown and shows what it carries. A shared part: no class, no colour, no word of its own.
 */
import {
  type ConversionTab,
  fileTag,
  type LvView,
  type SheetView,
  type SourceFile,
  type SourceView,
  type TargetView,
} from '@lv-studio/drehscheibe';
import { fmt } from '@lv-studio/lv-model';
import type { WordBlock } from '@lv-studio/wandler';
import { type ReactNode, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Note, Segments, Tree, TreeRow } from '../../controls/kit.js';
import { TablePreview, TextPreview } from '../../dock/sheet-preview.js';

/** How the host draws a PDF's pages (LV-Studio: its pdf.js display); absent where it has none. */
export type PdfView = (bytes: Uint8Array) => ReactNode;

/** An LV as a tree: its name, each title, its positions with OZ, Kurztext and quantity with unit at the right. */
export function LvTree({ lv }: { lv: LvView }) {
  const { texts } = useDesign();
  const t = texts.converter;
  return (
    <div data-converter-lv="">
      <Tree label={t.lvTree(lv.name)}>
        <TreeRow head data={{ 'data-converter-lv-name': '' }}>
          {lv.name}
        </TreeRow>
        {lv.rows.map((r, i) =>
          r.kind === 'titel' ? (
            <TreeRow key={`t${i}-${r.oz}`} depth={2} head data={{ 'data-converter-lv-title': '' }}>
              <span data-converter-oz="">{r.oz}</span>
              <span data-converter-text="">{r.name}</span>
            </TreeRow>
          ) : (
            <TreeRow
              key={`p${i}-${r.oz}`}
              depth={3}
              hint={`${r.oz} ${r.text}`}
              meta={
                r.quantity === null ? (
                  <span data-converter-missing="">{t.missing}</span>
                ) : (
                  `${fmt(r.quantity)} ${r.unit}`.trim()
                )
              }
              data={{ 'data-converter-lv-position': r.oz }}
            >
              <span data-converter-oz="">{r.oz}</span>
              <span data-converter-text="">{r.text}</span>
            </TreeRow>
          ),
        )}
      </Tree>
      {lv.more > 0 ? <Note data={{ 'data-converter-more': '' }}>{t.moreRows(lv.more)}</Note> : null}
    </div>
  );
}

/** Tables as sheets, one at a time; several have their names to switch under them, as a workbook does. */
export function SheetsPreview({ sheets }: { sheets: readonly SheetView[] }) {
  const { texts } = useDesign();
  const t = texts.converter;
  const [at, setAt] = useState(0);
  const sheet = sheets[Math.min(at, sheets.length - 1)];
  if (!sheet) return null;
  const [header = [], ...rows] = sheet.rows;
  return (
    <div data-converter-sheet={sheet.name}>
      <TablePreview preview={{ header, rows, more: 0 }} headRow={sheet.headRow} numbers={sheet.numbers.slice(1)} />
      {sheet.more > 0 ? (
        <Note data={{ 'data-converter-more': '' }}>{t.moreRows(sheet.more)}</Note>
      ) : null}
      {sheets.length > 1 ? (
        <Segments
          label={t.sheets}
          value={String(Math.min(at, sheets.length - 1))}
          options={sheets.map((s, i) => [String(i), s.name] as const)}
          onChoose={(v) => setAt(Number(v))}
          data={{ 'data-converter-sheets': '' }}
          each="data-converter-sheet-tab"
        />
      ) : null}
    </div>
  );
}

/** A text with line numbers. */
function LinesPreview({ lines, more }: { lines: readonly string[]; more: number }) {
  const { texts } = useDesign();
  return (
    <>
      <TextPreview preview={{ text: lines.join('\n'), more: 0 }} />
      {more > 0 ? (
        <Note data={{ 'data-converter-more': '' }}>{texts.converter.moreLines(more)}</Note>
      ) : null}
    </>
  );
}

/** A Word document read as its paragraphs and tables, in their order. */
export function WordPreview({ blocks, more }: { blocks: readonly WordBlock[]; more: number }) {
  const { texts } = useDesign();
  const t = texts.converter;
  return (
    <div data-converter-word="">
      {blocks.map((b, i) =>
        b.art === 'absatz' ? (
          <p key={i} data-converter-word-paragraph="">
            {b.text}
          </p>
        ) : (
          <table key={i} data-converter-word-table="" aria-label={t.wordTable}>
            <tbody>
              {b.zeilen.map((row, r) => (
                <tr key={r}>
                  {row.map((cell, c) => (
                    <td key={c}>{cell}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ),
      )}
      {more > 0 ? <Note data={{ 'data-converter-more': '' }}>{t.moreBlocks(more)}</Note> : null}
    </div>
  );
}

function ViewOf({ view }: { view: SourceView }) {
  const { texts } = useDesign();
  switch (view.kind) {
    case 'lv':
      return <LvTree lv={view.lv} />;
    case 'sheets':
      return <SheetsPreview key={view.sheets.map((s) => s.name).join('|')} sheets={view.sheets} />;
    case 'text':
      return <LinesPreview lines={view.lines} more={view.more} />;
    case 'word':
      return <WordPreview blocks={view.blocks} more={view.more} />;
    case 'none':
      return <Note>{texts.converter.noPreview}</Note>;
  }
}

/** The format a column's head names for a file („GAEB X83“, „Excel“). */
export function formatWord(
  t: ReturnType<typeof useDesign>['texts']['converter'],
  source: SourceFile,
): string {
  return t.formatOf(source.format, fileTag(source.name, source.format));
}

/** What the source holds, as read (or, not read, what can still be shown of it). */
export function SourcePreview({ source }: { source: SourceFile | null }) {
  const { texts } = useDesign();
  const t = texts.converter;
  if (!source)
    return (
      <Note data={{ 'data-converter-empty': 'quelle' }} hint={t.noSourceTip}>
        {t.noSource}
      </Note>
    );
  if (source.reading.state === 'reading')
    return <Note data={{ 'data-converter-busy': '' }}>{t.reading}</Note>;
  return (
    <div data-converter-preview="quelle" data-converter-preview-kind={source.reading.view.kind}>
      <ViewOf view={source.reading.view} />
    </div>
  );
}

/** The written target, as its format shows it. */
export function TargetPreview({
  conversion,
  pdfView,
}: {
  conversion: ConversionTab;
  pdfView?: PdfView | undefined;
}) {
  const { texts } = useDesign();
  const t = texts.converter;
  const w = conversion.written;
  if (!conversion.source)
    return (
      <Note data={{ 'data-converter-empty': 'ziel' }} hint={t.noSourceTip}>
        {t.noSource}
      </Note>
    );
  if (!conversion.target)
    return (
      <Note data={{ 'data-converter-empty': 'ziel' }} hint={t.noTargetTip}>
        {t.noTarget}
      </Note>
    );
  if (w.state === 'none' || w.state === 'writing')
    return <Note data={{ 'data-converter-busy': '' }}>{t.writing}</Note>;
  if (w.state === 'failed')
    return <Note data={{ 'data-converter-failed': '' }}>{t.notWritten}</Note>;
  const view: TargetView | null = w.view;
  if (!view) return <Note>{t.noPreview}</Note>;
  return (
    <div data-converter-preview="ziel" data-converter-preview-kind={view.kind}>
      {view.kind === 'pdf' ? (
        pdfView ? (
          pdfView(view.bytes)
        ) : (
          <>
            <Note data={{ 'data-converter-pdf-note': '' }} hint={t.pdfNotShownTip}>
              {t.pdfNotShown}
            </Note>
            <ViewOf view={view.inside} />
          </>
        )
      ) : (
        <ViewOf view={view} />
      )}
    </div>
  );
}
