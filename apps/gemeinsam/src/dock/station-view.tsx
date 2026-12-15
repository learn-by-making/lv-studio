/**
 * The general station view: a station whose block has no page of its own shows
 * what the block gave in the last run — its name, its Art (`roleOf`, the word of `ROLE_NAME`),
 * its state as a word, and per output its table or tables. Without a table it says why in one
 * sentence. Read only: nothing is edited here.
 *
 * Nothing is derived here. The station comes from `stationModel` (app-state), the tables from
 * `blockTablesOf` — the same tables the result files write, so screen and file have the same columns.
 * A cell without a value is shown as missing (a dash with its word), never as 0.
 *
 * The station's result files stand under their output (or under „Dateien“ when no output
 * of the tables names them), table first, files below, each with „Vorschau“ and „Herunterladen“.
 * Only this station's files are made, once per run.
 *
 * Like every shared part it writes no class and no colour: the page is `data-station-view`, its
 * head `data-station-head` with `data-state` and `data-group`, a port `data-station-port` with
 * `data-station-port-content` (table, file or none: what the output holds, for a later sign per
 * kind), the file list `data-station-files` and a file `data-station-file`.
 */
import {
  blockTablesOf,
  type NavStation,
  type NavWorkflow,
  type ResultFile,
  type StationEntry,
  type StationModel,
  stationModel,
  useStack,
  useStore,
  fingerprintFilesNow,
  withLiveGraph,
} from '@lv-studio/app-state';
import { workflowNodesOf } from '@lv-studio/stapel';
import { ROLE_NAME } from '@lv-studio/workflow';
import { type ReactNode, useMemo, useState } from 'react';
import { type Design, useDesign } from '../controls/design.js';
import { openFilePreview } from './file-preview.js';
import { RetiredNote } from './node.js';
import { useRunMarks } from './refresh.js';
import { BlockHead } from './block-head.js';
import { useResultFilesOf } from './result-tile.js';
import { BlockRulePage } from './block-flow.js';
import { handOut, MissingQuantityWarning } from './results.js';

/**
 * The station model of an open LV workflow (`NavWorkflow` with a node), from the live graph and the
 * run data the store holds. Null when the workflow is not a node of the open track: the store keeps
 * run data for the open track only, and another track's stations must not be shown with it.
 *
 * The result-file context is left out on purpose: with it the model writes every result file of the
 * run to count them (`StationSigns.files` stays null here).
 */
export function useStationModelOf(w: Pick<NavWorkflow, 'track' | 'node'> | null): StationModel | null {
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const live = useStore((s) => s.workflow);
  const report = useStore((s) => s.runReport);
  const fingerprints = useStore((s) => s.runFingerprints);
  const blockFiles = useStore(fingerprintFilesNow);
  const textMoved = useRunMarks().textMoved;
  const nodeId = w?.node ?? null;
  const trackId = w?.track ?? null;
  return useMemo(() => {
    if (!stack || !nodeId || !trackId || trackId !== active) return null;
    const track = withLiveGraph(stack, active, live).tracks.find((t) => t.id === trackId);
    const node = track ? workflowNodesOf(track).find((n) => n.id === nodeId) : undefined;
    if (!track || !node) return null;
    return stationModel(track, node, track.trade ?? null, { report, fingerprints, blockFiles, ...(textMoved ? { textMoved } : {}) });
  }, [stack, active, live, report, fingerprints, blockFiles, nodeId, trackId, textMoved]);
}

/** One station of the model, by its id inside the node. */
export function stationEntryOf(model: StationModel | null, id: string | null | undefined): StationEntry | null {
  return (id ? model?.stations.find((s) => s.id === id) : null) ?? null;
}

const FIGURE = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });

/**
 * One cell as the view shows it. A number in de-DE with at most three decimals and none forced (a
 * count stays „3“, not „3,00“); a boolean as ja / nein; **null or undefined as missing** — the dash
 * with the quiet class and its word as the title — never 0 and never as if the cell were filled.
 */
export function stationCell(value: unknown, t: Design['texts']['workflowTabs'], quiet: string): ReactNode {
  if (value === null || value === undefined) {
    return (
      <span className={quiet} data-station-missing="" role="img" title={t.stationNoValue} aria-label={t.stationNoValue}>
        {t.stationNoValueSign}
      </span>
    );
  }
  if (typeof value === 'number') return Number.isFinite(value) ? FIGURE.format(value) : String(value);
  if (typeof value === 'boolean') return value ? t.stationYes : t.stationNo;
  return String(value);
}

/**
 * The result files of a station: per file its name and kind, „Vorschau“ (the file preview) and
 * „Herunterladen“. A GAEB file with positions without quantity asks first, as the preview does.
 * The list is `data-station-files`, a row `data-station-file="<name>"`.
 */
export function StationFiles({ files, label, stale = false }: { files: readonly ResultFile[]; label: string; stale?: boolean }) {
  const { texts } = useDesign();
  const t = texts.workflowTabs;
  const r = texts.refresh;
  return (
    <ul data-station-files="" aria-label={label} data-stale={stale ? '' : undefined}>
      {/* Its Baustein is not current: the files are those of the last run. */}
      {stale ? <li data-result-stale="" title={r.staleTitle}>{`${r.refreshSign} ${r.stale}`}</li> : null}
      {files.map((f) => (
        <StationFileRow key={f.name} file={f} t={t} />
      ))}
    </ul>
  );
}

function StationFileRow({ file, t }: { file: ResultFile; t: Design['texts']['workflowTabs'] }) {
  const { ui, texts, services, classes } = useDesign();
  const [asking, setAsking] = useState(false);
  const give = () => {
    setAsking(false);
    const done = handOut([{ folder: '', file }], file.name);
    if (done) services.reportMessage(texts.results.downloaded(done));
  };
  return (
    <li data-station-file={file.name}>
      <ui.Row kind="aktionen">
        <span data-station-file-name="">{file.name}</span>
        <span className={classes.quiet} data-station-file-kind="">
          {t.stationFileKind(file.kind)}
        </span>
        <ui.Button kind="link" label={t.stationPreviewOf(file.name)} onClick={() => openFilePreview(file)} data={{ 'data-station-file-preview': '' }}>
          {t.stationPreview}
        </ui.Button>
        <ui.Button
          kind="link"
          label={t.stationDownloadOf(file.name)}
          pressed={asking}
          onClick={() => ((file.missingQuantity?.length ?? 0) > 0 ? setAsking(true) : give())}
          data={{ 'data-station-file-download': '' }}
        >
          {t.stationDownload}
        </ui.Button>
      </ui.Row>
      {file.note ? <p className={classes.quiet}>{file.note}</p> : null}
      {asking ? <MissingQuantityWarning files={[{ folder: '', file }]} zip={false} onYes={give} onNo={() => setAsking(false)} /> : null}
    </li>
  );
}

/**
 * The page of a block without a page of its own, by the one rule (NE7): its head (`BlockHead`, NF5a: name,
 * Art, the state in a word, ↻ and the Prüfpunkt's „bestätigen“), then its steps (`BlockRulePage`): left what arrived at each input and that
 * nothing is decided here, right what goes out in the form the next block gets it, and the result files
 * below. `station` is the navigation's station (label and target); its facts come from the station model.
 */
export function StationView({ workflow, station }: { workflow: NavWorkflow; station: NavStation }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.workflowTabs;
  const report = useStore((s) => s.runReport);
  const entry = stationEntryOf(useStationModelOf(workflow), station.id);
  const rid = entry?.reportId ?? `${workflow.node}/${station.id}`;
  const tables = blockTablesOf(report?.outputs, rid);
  // The files of this one station, made once per run (`resultFilesOf` keeps them with the run).
  const files = useResultFilesOf(rid);
  // The state is the block's live state (from `nodeState`: what the Baukasten shows on the node), not the
  // navigation's step state (`entry.nav.state`), which the row of stations draws.
  const stage = entry?.state.stage ?? null;
  return (
    <div data-station-view={rid}>
      {/* The head line every block's page has (NF5a): here first the block's name and Art. */}
      <BlockHead rid={rid}>
        <span data-station-head="" data-state={stage ?? undefined} data-art={entry?.role ?? undefined}>
          <span className={classes.strong} data-station-name="">
            {station.label}
          </span>
          {entry ? <span data-station-art="">{` · ${ROLE_NAME[entry.role]}`}</span> : null}
        </span>
      </BlockHead>
      <RetiredNote definition={station.definition} />
      {entry?.state.error ? <p className={classes.warning}>{entry.state.error.text}</p> : null}
      <BlockRulePage
        block={rid}
        definition={station.definition ?? entry?.type ?? ''}
        after={
          <>
            {files.length > 0 ? (
              <div data-station-files-loose="">
                <ui.Subheading>{t.stationFiles}</ui.Subheading>
                <StationFiles files={files} label={t.stationFiles} stale={stage === 'veraltet'} />
              </div>
            ) : null}
            {/* No way into the Baukasten from here: it opens from the layout's own button only. */}
            {!tables.hasTable && tables.cause === 'not-run' ? (
              <ui.Row kind="aktionen">
                <ui.Button onClick={() => void services.recalculate()} data={{ 'data-station-refresh': '' }}>
                  {t.partLvRefresh}
                </ui.Button>
              </ui.Row>
            ) : null}
          </>
        }
      />
    </div>
  );
}
