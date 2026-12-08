/**
 * The result tiles under a node, in every layout that draws nodes:
 *
 * - a block shows a tile per result file — a miniature (a few rows, lines or positions; a PDF's
 *   first page, drawn lazily through pdf.js once the tile is in view) and the file name under it;
 * - a Workflow node lists what goes in and what comes out: before the first run as words (the
 *   kinds of its ports), after it the file names.
 *
 * A click on a tile or a name opens the file preview (`openFilePreview`). The switch
 * „Dateien am Knoten“ shows or hides every tile at once; it is remembered in this browser only.
 * Files come from `@lv-studio/app-state` and are made once per run.
 */
import {
  blockAtReportId,
  nodeOutputFiles,
  RESULT_FORMAT_LABEL,
  RESULT_FORMATS,
  type ResultFile,
  type ResultFormat,
  resultFormatFor,
  resultContextNow,
  resultFilesOf,
  setResultFormat,
  shortResultName,
  type Thumbnail,
  thumbnailOfFile,
  useFileNamePattern,
  useStore,
} from '@lv-studio/app-state';
import { definitionOf, innerWorkflow, inputKinds, outputKinds, PORT_NAME, reportId, workflowAtPath } from '@lv-studio/workflow';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useDesign } from '../controls/design.js';
import { openFilePreview } from './file-preview.js';
import { useRunMarks } from './refresh.js';
import { SettingGroup, type SettingsView } from './setting-lock.js';

/* ---------- the switch (per viewer, best effort) ---------- */

const KEY = 'lvs.result-tiles';
function recall(): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}
let shown = recall();
const listeners = new Set<() => void>();

/** Show or hide the tiles under every node. */
export function showResultTiles(on: boolean): void {
  shown = on;
  try {
    globalThis.localStorage?.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* storage blocked: the switch holds for this session */
  }
  for (const l of listeners) l();
}

export function useResultTilesShown(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => shown,
    () => shown,
  );
}

/** The switch „Dateien am Knoten“, for the layout to place beside the run button. */
export function ResultTilesSwitch() {
  const { ui, texts } = useDesign();
  const on = useResultTilesShown();
  return <ui.Tick label={texts.results.tilesSwitch} on={on} onSwitch={() => showResultTiles(!on)} />;
}

/* ---------- what a node shows ---------- */

interface Item {
  /** The kind in words, before a run or when nothing came. */
  word: string;
  file?: ResultFile;
}

type NodeFiles = { kind: 'block'; files: ResultFile[] } | { kind: 'node'; ins: Item[]; outs: Item[] };

/** The files at node `id` on the Baukasten's level, made once per run. */
export function useNodeFiles(id: string): NodeFiles {
  const report = useStore((s) => s.runReport);
  const workflow = useStore((s) => s.workflow);
  const path = useStore((s) => s.kitPath);
  const pattern = useFileNamePattern().pattern;
  return useMemo(() => {
    const ctx = { ...resultContextNow(), pattern };
    const rid = reportId(path, id);
    const level = workflowAtPath(workflow, path);
    const block = level.blocks.find((b) => b.id === id);
    if (!block || !innerWorkflow(block)) return { kind: 'block', files: resultFilesOf(report, rid, ctx, block) };
    const def = definitionOf(block);
    const filesOf = (from: string): ResultFile[] => {
      const frid = reportId(path, from);
      const feeder = blockAtReportId(workflow, frid);
      return feeder && innerWorkflow(feeder) ? nodeOutputFiles(report, workflow, frid, ctx) : resultFilesOf(report, frid, ctx, feeder);
    };
    const ins: Item[] = [];
    for (const c of level.connections.filter((x) => x.to === id)) {
      const files = filesOf(c.from).filter((f) => f.port === c.fromPort);
      if (files.length === 0) ins.push({ word: PORT_NAME[c.toPort] ?? c.toPort });
      for (const f of files) ins.push({ word: PORT_NAME[c.toPort] ?? c.toPort, file: f });
    }
    if (ins.length === 0 && def) for (const k of inputKinds(def)) ins.push({ word: PORT_NAME[k] ?? k });
    const outFiles = nodeOutputFiles(report, workflow, rid, ctx);
    const outs: Item[] = outFiles.length > 0 ? outFiles.map((f) => ({ word: PORT_NAME[f.port] ?? f.port, file: f })) : def ? outputKinds(def).map((k) => ({ word: PORT_NAME[k] ?? k })) : [];
    return { kind: 'node', ins, outs };
  }, [report, workflow, path, id, pattern]);
}

/**
 * The result files of the block at report id `rid` in the open track's last run (one station,
 * one Baustein), made once per run and file name pattern. Empty without an id or a run. Only this
 * block's files are written, never the whole run's.
 */
export function useResultFilesOf(rid: string | null): ResultFile[] {
  const report = useStore((s) => s.runReport);
  const workflow = useStore((s) => s.workflow);
  const pattern = useFileNamePattern().pattern;
  return useMemo(() => (rid ? resultFilesOf(report, rid, { ...resultContextNow(), pattern }, blockAtReportId(workflow, rid)) : []), [report, workflow, pattern, rid]);
}

/* ---------- the parts ---------- */

/** Clicks on a tile are not node clicks (no drag, no selection, no „hinein“). */
const keep = {
  onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  onClick: (e: React.MouseEvent) => e.stopPropagation(),
};

/** A PDF's first page as a miniature, drawn once the tile is in view (pdf.js only then). */
function PdfThumbnail({ file }: { file: ResultFile }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  // a PDF that does not open (or not within the time limit) shows its kind, like a file without
  // a miniature; the preview behind the click says why and offers „Erneut versuchen“
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const c = canvas.current;
    const view = c?.ownerDocument.defaultView;
    if (!c || !view || typeof view.IntersectionObserver === 'undefined') return;
    let gone = false;
    const io = new view.IntersectionObserver((seen) => {
      if (!seen.some((x) => x.isIntersecting)) return;
      io.disconnect();
      void import('../pdf-display.js').then(async ({ openPdf, drawPage }) => {
        const doc = await openPdf(file.bytes, c.ownerDocument);
        const page = await doc.getPage(1);
        if (!gone) await drawPage(page, c, 0.12);
      }).catch(() => {
        if (!gone) setFailed(true);
      });
    });
    io.observe(c);
    return () => {
      gone = true;
      io.disconnect();
    };
  }, [file]);
  if (failed) return <span data-result-thumb="none" data-result-thumb-failed="" aria-hidden="true">{file.kind.toUpperCase()}</span>;
  return (
    <span aria-hidden="true">
      <canvas ref={canvas} data-result-thumb-pdf="" />
    </span>
  );
}

function Miniature({ thumb, file }: { thumb: Thumbnail; file: ResultFile }) {
  if (thumb.kind === 'pdf') return <PdfThumbnail file={file} />;
  if (thumb.kind === 'table') {
    return (
      <span data-result-thumb="table" aria-hidden="true">
        {thumb.rows.map((r, i) => (
          <span key={i} data-result-thumb-row="">
            {r.map((c, k) => (
              <span key={k}>{c}</span>
            ))}
          </span>
        ))}
      </span>
    );
  }
  if (thumb.kind === 'text' || thumb.kind === 'lv') {
    return (
      <span data-result-thumb={thumb.kind} aria-hidden="true">
        {thumb.lines.map((l, i) => (
          <span key={i}>{l}</span>
        ))}
      </span>
    );
  }
  return <span data-result-thumb="none" aria-hidden="true">{file.kind.toUpperCase()}</span>;
}

/**
 * One file as a tile: miniature, name under it; a click opens the preview. `stale`: its Baustein
 * is not current — `data-stale` for the layout, and the sign with the word on the tile.
 */
export function ResultTile({ file, stale = false }: { file: ResultFile; stale?: boolean }) {
  const { texts } = useDesign();
  const t = texts.results;
  const r = texts.refresh;
  const thumb = useMemo(() => thumbnailOfFile(file), [file]);
  const pattern = useFileNamePattern().pattern;
  return (
    <button
      type="button"
      data-result-tile={file.name}
      data-result-note={file.note ? '' : undefined}
      data-stale={stale ? '' : undefined}
      title={`${file.name}${file.note ? ` · ${file.note}` : ''}${stale ? ` · ${r.staleTitle}` : ''} · ${t.openPreview}`}
      aria-label={`${file.name}: ${t.openPreview}`}
      {...keep}
      // One click opens the preview; Enter and Space too, as on every button. A
      // double click stays here: it must not open the node's surface behind the tile.
      onClick={(e) => {
        e.stopPropagation();
        openFilePreview(file);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      <Miniature thumb={thumb} file={file} />
      <span data-result-name="">{shortResultName(file.name, { ...resultContextNow(), pattern })}</span>
      {stale ? <span data-result-stale="">{`${r.refreshSign} ${r.stale}`}</span> : null}
    </button>
  );
}

/** A name in the list of a Workflow node; a file opens on a click, a word is a placeholder. */
function ItemLine({ item }: { item: Item }) {
  const { texts } = useDesign();
  const pattern = useFileNamePattern().pattern;
  const f = item.file;
  if (!f) return <span data-result-placeholder="">{item.word}</span>;
  return (
    <button
      type="button"
      data-result-file={f.name}
      title={`${f.name} · ${texts.results.openPreview}`}
      {...keep}
      // One click opens the preview; Enter and Space too, as on every button. A
      // double click stays here: it must not open the node's surface behind the tile.
      onClick={(e) => {
        e.stopPropagation();
        openFilePreview(f);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {shortResultName(f.name, { ...resultContextNow(), pattern })}
    </button>
  );
}

/** At most this many tiles under a block; the rest is counted (all are in ⤓). */
const MAX_TILES = 3;

/** The tiles under a node, or the in/out list of a Workflow node. Nothing while the switch is off. */
export function NodeResults({ id }: { id: string }) {
  const { texts } = useDesign();
  const t = texts.results;
  const on = useResultTilesShown();
  const files = useNodeFiles(id);
  const changed = useRunMarks().changed;
  const rid = reportId(useStore((s) => s.kitPath), id);
  // A Workflow node is not current when a block inside it is not.
  const stale = changed.has(rid) || [...changed].some((x) => x.startsWith(`${rid}/`));
  if (!on) return null;
  if (files.kind === 'block') {
    if (files.files.length === 0) return null;
    return (
      <div data-result-tiles={id}>
        {files.files.slice(0, MAX_TILES).map((f) => (
          <ResultTile key={f.name} file={f} stale={stale} />
        ))}
        {files.files.length > MAX_TILES ? <span data-result-more="">{t.moreFiles(files.files.length - MAX_TILES)}</span> : null}
      </div>
    );
  }
  if (files.ins.length === 0 && files.outs.length === 0) return null;
  return (
    <dl data-result-node-files={id} data-stale={stale ? '' : undefined} title={stale ? texts.refresh.staleTitle : undefined}>
      {files.ins.length > 0 ? (
        <>
          <dt>{t.ins}</dt>
          <dd>
            {files.ins.map((x, i) => (
              <ItemLine key={`${x.file?.name ?? x.word}-${i}`} item={x} />
            ))}
          </dd>
        </>
      ) : null}
      {files.outs.length > 0 ? (
        <>
          <dt>{t.outs}</dt>
          <dd>
            {files.outs.map((x, i) => (
              <ItemLine key={`${x.file?.name ?? x.word}-${i}`} item={x} />
            ))}
          </dd>
        </>
      ) : null}
    </dl>
  );
}

/**
 * The files under a node as lines, as the design's Baustein shows them: a small file sign and the
 * file's name, each a button that opens its preview (`openFilePreview`); at most three, the rest
 * counted (all are in ⤓). A Workflow node keeps its list of what goes in and comes out
 * (`NodeResults`). Nothing while the switch „Dateien am Knoten“ is off. `data-kn-dateien` with
 * `data-kn-datei` per file (`data-stale` while its Baustein is not current, the sign and the word too).
 */
export function NodeFileLines({ id }: { id: string }) {
  const { texts } = useDesign();
  const t = texts.results;
  const r = texts.refresh;
  const on = useResultTilesShown();
  const files = useNodeFiles(id);
  const changed = useRunMarks().changed;
  const rid = reportId(useStore((s) => s.kitPath), id);
  const pattern = useFileNamePattern().pattern;
  const stale = changed.has(rid);
  if (!on) return null;
  if (files.kind === 'node') return <NodeResults id={id} />;
  if (files.files.length === 0) return null;
  return (
    <div data-kn-dateien={id}>
      {files.files.slice(0, MAX_TILES).map((f) => (
        <button
          key={f.name}
          type="button"
          data-kn-datei={f.name}
          data-result-note={f.note ? '' : undefined}
          data-stale={stale ? '' : undefined}
          title={`${f.name}${f.note ? ` · ${f.note}` : ''}${stale ? ` · ${r.staleTitle}` : ''} · ${t.openPreview}`}
          aria-label={`${f.name}: ${t.openPreview}`}
          {...keep}
          // One click opens the preview; a double click stays here, not the node's surface behind it.
          onClick={(e) => {
            e.stopPropagation();
            openFilePreview(f);
          }}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true" data-kn-datei-zeichen="" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round">
            <path d="M3.5 1.5h6l3 3v10h-9z" />
            <path d="M9.5 1.5v3h3" />
          </svg>
          <span data-kn-datei-name="">{shortResultName(f.name, { ...resultContextNow(), pattern })}</span>
          {stale ? <span data-result-stale="">{`${r.refreshSign} ${r.stale}`}</span> : null}
        </button>
      ))}
      {files.files.length > MAX_TILES ? <span data-result-more="">{t.moreFiles(files.files.length - MAX_TILES)}</span> : null}
    </div>
  );
}

/**
 * „Ergebnis als …“ per output of a block: the formats its kind offers. Changes
 * the download, not the run; it is what ⤓ preselects. Nothing for a kind with one format. An LV
 * without a choice shows its default from the last run: X82 with prices, else X81.
 */
export function ResultFormatChoice({ id, view = 'normal' }: { id: string; view?: SettingsView }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.results;
  const block = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id));
  const path = useStore((s) => s.kitPath);
  const lvs = useStore((s) => s.runReport?.outputs.get(reportId(s.kitPath, id))?.lv);
  const def = block ? definitionOf(block) : undefined;
  if (!block || !def || innerWorkflow(block)) return null;
  const ports = outputKinds(def).filter((k) => RESULT_FORMATS[k].length > 1);
  if (ports.length === 0) return null;
  // Locked in the normal view, each format is shown, not offered.
  return (
    <SettingGroup id={id} setting="resultFormats" view={view}>
      {(editable) => (
        <div data-result-formats={id}>
          {/* The label stands beside the list, not only for the screen reader. */}
          {ports.map((k) => {
            const value = resultFormatFor(block, k, k === 'lv' ? (lvs ?? []) : []);
            return (
              <div key={k} data-result-format={k}>
                <span className={classes.small}>{t.formatFor(PORT_NAME[k] ?? k)}</span>{' '}
                {editable ? (
                  <ui.Choice<ResultFormat>
                    label={t.formatFor(PORT_NAME[k] ?? k)}
                    name={`result-format-${id}-${k}`}
                    list
                    value={value}
                    options={RESULT_FORMATS[k].map((f) => ({ value: f, label: RESULT_FORMAT_LABEL[f] }))}
                    onChoice={(f) => setResultFormat(reportId(path, id), k, f)}
                  />
                ) : (
                  <span data-setting-value="resultFormats">{RESULT_FORMAT_LABEL[value]}</span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </SettingGroup>
  );
}
