/**
 * „LV aus PDF lesen“ as a shared page: the LV as the block read it from the PDF, and the reader's
 * report as the check view — what became nothing (with the line number of the PDF), what is to be
 * checked (a GP that is not Menge × EP, a number read without label), and how it was read (page
 * heads and feet removed, Kurztext from bold type or from the first line). Read only: the block's
 * runner (`lv-aus-pdf` in packages/app-state, `pdfToLv` in packages/drehscheibe) decides
 * everything; this part shows what the last run gave and fixes nothing.
 *
 * A position without quantity has an empty cell, its word only as the cell's title, never 0. The
 * values come through `lvPreview` (app-state), as in the file preview.
 */
import { lvPreview, type ReadLv, useStore } from '@lv-studio/app-state';
import { fmt } from '@lv-studio/lv-model';
import type { Message } from '@lv-studio/wandler';
import { type ReactNode, useMemo } from 'react';
import { useDesign } from '../controls/design.js';

const ARTS = ['verworfen', 'unklar', 'info'] as const;

const figure = (n: number | null): string => (n === null ? '' : fmt(n));

/**
 * The page; `block` is the report id of the „LV aus PDF lesen“ block it was opened for. `table: false`
 * leaves the LV out (NE7: on the block's page by the rule the LV stands right, as what goes out).
 */
export function PdfLvPage({ block, table = true }: { block?: string; table?: boolean }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.trackPages.pdfLv;
  const report = useStore((s) => s.runReport);
  const read = useMemo(
    () =>
      ((block ? report?.outputs.get(block)?.lv : undefined) ?? []).find(
        (v): v is ReadLv => (v as ReadLv | undefined)?.kind === 'gaeb-lv',
      ),
    [report, block],
  );
  const preview = useMemo(
    () => (read ? lvPreview(read.datei, read.titles, read.positions) : null),
    [read],
  );
  if (!block)
    return (
      <p className={classes.quiet} title={t.noBlockTip}>
        {t.noBlock}
      </p>
    );
  const skipped = report?.skipped.find((s) => s.id === block);

  const rows: { key: string; cells: Record<string, ReactNode> }[] = [];
  if (preview && preview.kind === 'lv') {
    const seen = new Set<string>();
    for (const [i, p] of preview.positions.entries()) {
      if (p.title && !seen.has(p.title)) {
        seen.add(p.title);
        const title = preview.titles.find((x) => x.key === p.title);
        rows.push({
          key: `t-${p.title}`,
          cells: {
            oz: <span className={classes.strong}>{title?.oz ?? p.title}</span>,
            text: <span className={classes.strong}>{title?.name ?? ''}</span>,
          },
        });
      }
      rows.push({
        key: `p-${i}`,
        cells: {
          oz: p.oz,
          text: p.shortText,
          quantity:
            p.quantity === null ? (
              <span
                data-pdf-lv-missing=""
                role="img"
                aria-label={t.missingQuantity}
                title={t.missingQuantity}
              />
            ) : (
              figure(p.quantity)
            ),
          unit: p.unit,
          ep: figure(p.unitPrice),
          gp: figure(p.total),
        },
      });
    }
  }
  const c = t.columns;
  const messages: readonly Message[] = read?.meldungen ?? [];

  return (
    // No title of its own (NF8b): „LV aus PDF lesen“ stands in the window's head already.
    <div data-pdf-lv={block}>
      {skipped ? (
        <p data-pdf-lv-refused="">
          <span className={classes.strong}>{t.noLv}</span> {skipped.reason}
        </p>
      ) : null}
      {!skipped && !read ? (
        <p className={classes.quiet} title={t.notRunTip}>
          {t.notRun}
        </p>
      ) : null}
      {read ? (
        <>
          <p data-pdf-lv-count="">
            {t.count(read.positions.length, read.titles.length, read.datei)}
          </p>
          {table ? <ui.Subheading>{t.lvHeading}</ui.Subheading> : null}
          {table ? (
            <div data-pdf-lv-table="">
              <ui.Table
                columns={[
                  { key: 'oz', label: c.oz },
                  { key: 'text', label: c.text },
                  { key: 'quantity', label: c.quantity, count: true },
                  { key: 'unit', label: c.unit },
                  { key: 'ep', label: c.ep, count: true },
                  { key: 'gp', label: c.gp, count: true },
                ]}
                rows={rows}
              />
            </div>
          ) : null}
          <ui.Subheading>{t.reportHeading(messages.length)}</ui.Subheading>
          {messages.length === 0 ? <p className={classes.quiet}>{t.noMessages}</p> : null}
          {ARTS.map((art) => {
            const list = messages.filter((m) => m.art === art);
            if (list.length === 0) return null;
            return (
              <div key={art} data-pdf-lv-report={art}>
                <p className={classes.strong}>{t.groups[art](list.length)}</p>
                <ul>
                  {list.map((m, i) => (
                    <li
                      key={`${i}:${m.text}`}
                      className={art === 'info' ? classes.quiet : undefined}
                    >
                      {/* The reader's text names the line of the PDF itself („Zeile 4 (Seite 1): …“). */}
                      {m.text}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </>
      ) : null}
    </div>
  );
}
