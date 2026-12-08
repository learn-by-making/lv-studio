/**
 * The file preview: a click on a result file opens it in a window of its own, read only, in the
 * look of its format — a table as a spreadsheet (column letters, row numbers; 500 rows and „… weitere
 * N“), text as an editor (line numbers, monospace), a PDF page by page through pdf.js, an LV as the
 * app's table of titles and positions, anything else as the file's facts; a line at the foot says
 * how much it holds. The layout keeps a document light in the evening. Several previews can be open; each is
 * a `WindowFrame` (id `preview:<name>`) and can go into a browser window of its own (⧉).
 *
 * pdf.js is loaded only when a PDF is shown (`pdf-display.ts`), and draws into the canvas's own
 * document (`ownerDocument`), so a page drawn in the ⧉ window loads its fonts there.
 *
 * A table and a text have the kit's search: it keeps the rows or lines that hold what is typed, with
 * their number (`searchPreview`); a PDF and an LV have none yet.
 *
 * What it shows comes from `previewOf` in `@lv-studio/app-state`; like every shared part it draws
 * no class and no colour: the layout's CSS reads `data-preview-*`.
 */
import { type EstimateMark, type Preview, previewOf, type ResultFile, searchPreview } from '@lv-studio/app-state';
import { fmt } from '@lv-studio/lv-model';
import { type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useDesign } from '../controls/design.js';
import { Field, Fields, SearchField } from '../controls/kit.js';
import { EstimatePrice } from './estimates.js';
import { handOut, MissingQuantityWarning } from './results.js';
import { WindowFrame } from './window-frame.js';

/* ---------- which previews are open ---------- */

let open: ResultFile[] = [];
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const tell = () => {
  for (const l of listeners) l();
};

/** Open a file's preview (again: it comes to the front with the new content). */
export function openFilePreview(file: ResultFile): void {
  open = [...open.filter((f) => f.name !== file.name), file];
  tell();
}

/** Close the preview of a file name. */
export function closeFilePreview(name: string): void {
  open = open.filter((f) => f.name !== name);
  tell();
}

/** The open previews, in the order they were opened. */
export function useOpenPreviews(): readonly ResultFile[] {
  return useSyncExternalStore(subscribe, () => open, () => open);
}

/* ---------- the parts ---------- */

// Quantities and prices as the LV grid writes them (`fmt`: two decimals, 1.125,50).
const figure = (n: number | null) => (n === null ? '' : fmt(n));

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
 * file's first row (its heads) as row 1 in bold, numbers at the right. `at`: where each row stood in
 * the file when a search kept only some (its number stays).
 */
export function TablePreview({ preview, at }: { preview: Extract<Preview, { kind: 'table' }>; at?: readonly number[] }) {
  const { texts, classes } = useDesign();
  const t = texts.results;
  const width = Math.max(preview.header.length, ...preview.rows.map((r) => r.length));
  const columns = Array.from({ length: width }, (_, i) => i);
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
          <tr data-preview-sheet-head="">
            <th data-preview-row="" scope="row">
              1
            </th>
            {columns.map((c) => (
              <td key={c}>{preview.header[c] ?? ''}</td>
            ))}
          </tr>
          {preview.rows.map((r, i) => (
            <tr key={at?.[i] ?? i}>
              <th data-preview-row="" scope="row">
                {(at?.[i] ?? i) + 2}
              </th>
              {columns.map((c) => {
                const v = r[c] ?? '';
                return (
                  <td key={c} data-preview-number={NUMBER.test(v.trim()) ? '' : undefined}>
                    {v}
                  </td>
                );
              })}
            </tr>
          ))}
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
export function TextPreview({ preview, at }: { preview: Extract<Preview, { kind: 'text' }>; at?: readonly number[] }) {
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
      {preview.more > 0 ? <p className={classes.quiet}>{texts.results.moreText(preview.more)}</p> : null}
    </div>
  );
}

/** An LV as the app's own table shows it: OZ, Kurztext, Menge, Einheit, EP, GP, a title as a bold row across. */
export function LvPreview({ preview, estimates }: { preview: Extract<Preview, { kind: 'lv' }>; estimates?: ReadonlyMap<string, EstimateMark> }) {
  const { texts, classes } = useDesign();
  const t = texts.results;
  const rows: ReactNode[] = [];
  const seen = new Set<string>();
  const titleRow = (key: string) => {
    if (seen.has(key)) return;
    seen.add(key);
    const title = preview.titles.find((x) => x.key === key);
    rows.push(
      <tr key={`t-${key}`} data-preview-lv-title="">
        <td>{title?.oz ?? key}</td>
        <td colSpan={5}>{title?.name ?? ''}</td>
      </tr>,
    );
  };
  preview.positions.forEach((p, i) => {
    if (p.title) titleRow(p.title);
    rows.push(
      <tr key={`p-${i}`}>
        <td>{p.oz}</td>
        <td>{p.shortText}</td>
        <td data-preview-number="">{p.quantity === null ? <span className={classes.warning}>{t.noQuantity}</span> : figure(p.quantity)}</td>
        <td>{p.unit}</td>
        <td data-preview-number="">
          {p.unitPrice === null ? <span className={classes.quiet}>{t.noPrice}</span> : <EstimatePrice value={figure(p.unitPrice)} mark={p.key ? estimates?.get(p.key) : undefined} />}
        </td>
        <td data-preview-number="">{figure(p.total)}</td>
      </tr>,
    );
  });
  return (
    <div data-preview-lv="">
      <p className={classes.quiet}>{t.lvHead(preview.name, preview.positions.length + preview.more)}</p>
      <table data-preview-lv-table="">
        <thead>
          <tr>
            <th scope="col">{t.oz}</th>
            <th scope="col">{t.shortText}</th>
            <th scope="col" data-preview-number="">
              {t.quantity}
            </th>
            <th scope="col">{t.unit}</th>
            <th scope="col" data-preview-number="">
              {t.unitPrice}
            </th>
            <th scope="col" data-preview-number="">
              {t.total}
            </th>
          </tr>
        </thead>
        <tbody>{rows}</tbody>
      </table>
      {preview.more > 0 ? <p className={classes.quiet}>{t.moreRows(preview.more)}</p> : null}
    </div>
  );
}

/** A PDF page by page; pdf.js is loaded here, on first use, and draws into the canvas's own document. */
export function PdfPreview({ bytes }: { bytes: Uint8Array }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.results;
  const canvas = useRef<HTMLCanvasElement>(null);
  const [doc, setDoc] = useState<{ numPages: number; getPage: (n: number) => Promise<unknown> } | null>(null);
  const [page, setPage] = useState(1);
  const [problem, setProblem] = useState<string | null>(null);
  /** Counts „Erneut versuchen“: a new attempt opens the PDF (and pdf.js, if it failed) anew. */
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is „Erneut versuchen“: opened anew when it counts up
  useEffect(() => {
    let gone = false;
    const owner = canvas.current?.ownerDocument;
    setDoc(null);
    setProblem(null);
    void import('../pdf-display.js')
      .then(({ openPdf }) => openPdf(bytes, owner))
      .then((d) => {
        if (!gone) setDoc(d);
      })
      .catch((e: unknown) => {
        if (gone) return;
        if (e instanceof Error && e.name === 'PdfTimeout') setProblem(t.pdfTimeout((e as Error & { seconds: number }).seconds));
        else setProblem(e instanceof Error ? e.message : String(e));
      });
    return () => {
      gone = true;
    };
  }, [bytes, attempt, t]);
  useEffect(() => {
    const c = canvas.current;
    if (!doc || !c) return;
    void (async () => {
      const { drawPage } = await import('../pdf-display.js');
      const p = (await doc.getPage(page)) as Parameters<typeof drawPage>[0];
      await drawPage(p, c, 1.2);
    })().catch((e: unknown) => setProblem(e instanceof Error ? e.message : String(e)));
  }, [doc, page]);
  return (
    <div data-preview-pdf="">
      {problem ? <p className={classes.warning}>{t.pdfProblem(problem)}</p> : null}
      {problem && !doc ? (
        <ui.Button onClick={() => setAttempt((a) => a + 1)} data={{ 'data-pdf-retry': '' }}>
          {t.pdfRetry}
        </ui.Button>
      ) : null}
      {doc ? (
        <ui.Row kind="aktionen">
          <ui.Button kind="link" disabled={page <= 1} onClick={() => setPage(page - 1)} data={{ 'data-preview-page-back': '' }}>
            {t.pageBack}
          </ui.Button>
          <span data-preview-page="">{t.pageOf(page, doc.numPages)}</span>
          <ui.Button kind="link" disabled={page >= doc.numPages} onClick={() => setPage(page + 1)} data={{ 'data-preview-page-next': '' }}>
            {t.pageNext}
          </ui.Button>
        </ui.Row>
      ) : problem ? null : (
        <p className={classes.quiet}>{t.loading}</p>
      )}
      <canvas ref={canvas} data-preview-canvas="" />
    </div>
  );
}

/** The line at a preview's foot, as its program shows it: how much it holds, and that it is only read. */
function footOf(preview: Preview, t: ReturnType<typeof useDesign>['texts']['results']): string {
  const parts: string[] = [];
  if (preview.kind === 'table') parts.push(t.rows(preview.rows.length + 1 + preview.more));
  if (preview.kind === 'text') parts.push(t.lines(preview.text.split('\n').length));
  if (preview.kind === 'lv') parts.push(t.positions(preview.positions.length + preview.more), t.titles(preview.titles.length));
  parts.push(t.readOnly);
  return parts.join(' · ');
}

/**
 * What is inside a preview window: the note, ⤓, then the content by kind. A GAEB file with
 * positions without quantity asks first.
 */
export function FilePreview({ file }: { file: ResultFile }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.results;
  const [preview, setPreview] = useState<Preview | null>(null);
  const [asking, setAsking] = useState(false);
  const [query, setQuery] = useState('');
  const found = preview ? searchPreview(preview, query) : null;
  const shown = found?.preview ?? preview;
  const searchable = preview?.kind === 'table' || preview?.kind === 'text';
  const give = () => {
    setAsking(false);
    const done = handOut([{ folder: '', file }], file.name);
    if (done) services.reportMessage(t.downloaded(done));
  };
  useEffect(() => {
    let gone = false;
    setPreview(null);
    void previewOf(file).then((p) => {
      if (!gone) setPreview(p);
    });
    return () => {
      gone = true;
    };
  }, [file]);
  return (
    <div data-preview={file.name} data-preview-kind={preview?.kind ?? 'loading'}>
      <ui.Row kind="aktionen">
        <ui.Button
          kind="link"
          data={{ 'data-preview-download': '' }}
          pressed={asking}
          onClick={() => ((file.missingQuantity?.length ?? 0) > 0 ? setAsking(true) : give())}
        >
          {`${t.downloadSign} ${t.download}`}
        </ui.Button>
        {searchable ? (
          <SearchField
            label={t.search}
            value={query}
            onChange={setQuery}
            onEscape={() => setQuery('')}
            {...(found ? { count: t.searchHits(found.hits) } : {})}
            data={{ 'data-preview-search': '' }}
          />
        ) : null}
      </ui.Row>
      {asking ? <MissingQuantityWarning files={[{ folder: '', file }]} zip={false} onYes={give} onNo={() => setAsking(false)} /> : null}
      {file.note && !asking ? <p className={classes.warning} data-preview-note="">{file.note}</p> : null}
      {!preview ? <p className={classes.quiet}>{t.loading}</p> : null}
      {shown?.kind === 'table' ? <TablePreview preview={shown} {...(found ? { at: found.at } : {})} /> : null}
      {shown?.kind === 'text' ? <TextPreview preview={shown} {...(found ? { at: found.at } : {})} /> : null}
      {preview?.kind === 'lv' ? <LvPreview preview={preview} /> : null}
      {preview?.kind === 'pdf' ? <PdfPreview bytes={preview.bytes} /> : null}
      {preview?.kind === 'none' ? (
        <div data-preview-info="">
          <p className={classes.quiet}>{preview.reason}</p>
          <Fields>
            <Field name={t.fileName} set>
              {file.name}
            </Field>
            <Field name={t.fileKind} set>
              {file.kind.toUpperCase()}
            </Field>
            <Field name={t.fileSize} set>
              {t.size(file.bytes.length)}
            </Field>
          </Fields>
        </div>
      ) : null}
      {preview ? <p data-preview-foot="">{footOf(preview, t)}</p> : null}
    </div>
  );
}

/** The open previews, each in its window. A layout mounts this once, next to its other windows. */
export function FilePreviewWindows() {
  const { texts } = useDesign();
  const files = useOpenPreviews();
  return (
    <>
      {files.map((f, i) => (
        <WindowFrame
          key={f.name}
          id={`preview:${f.name}`}
          title={texts.results.previewTitle(f.name)}
          onClose={() => closeFilePreview(f.name)}
          initial={{ x: 80 + i * 24, y: 90 + i * 24, w: 760, h: 520 }}
        >
          <FilePreview file={f} />
        </WindowFrame>
      ))}
    </>
  );
}
