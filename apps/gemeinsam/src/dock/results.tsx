/**
 * Result files at the node and for the whole run, in every layout:
 *
 * - `NodeDownload`: ⤓ on a node. A block with one file downloads it; several files, and a Workflow
 *   node (everything inside, a folder per inner node), come as one ZIP. Where an LV is among them,
 *   ⤓ first asks for its format (X81, X82, X83, PDF, xlsx), the block's own preselected.
 * - `DownloadAllButton`: „alles herunterladen“ beside the run button — every file of the last run
 *   as a ZIP, one folder per Workflow node.
 * - `MissingQuantityWarning`: before a GAEB file with positions without quantity goes out — at ⤓,
 *   once before the ZIP and in the preview — it names them; „Trotzdem herunterladen“ or „Abbrechen“.
 *   The ZIP then holds a `…_Hinweis.txt` beside each such file (`resultZip`).
 * - `FileNameSetting`: the pattern of the names on its three levels (default · eigene · projekt).
 *
 * The files come from `@lv-studio/app-state` (`downloadFilesNow`, `resultZip`), made from the run
 * data and kept with the run; nothing here writes a file of its own. Like every shared part it
 * draws no class and no colour: the layout's CSS reads the `data-result-*` attributes.
 */
import {
  allDownloadFilesNow,
  downloadFilesNow,
  filesMissingQuantity,
  idsInside,
  lvDownloadChoice,
  missingQuantityList,
  RESULT_FORMAT_LABEL,
  type ResultFormat,
  resultContextNow,
  resultZip,
  shortResultName,
  useFileNamePattern,
  useFileNames,
  useInputNamePattern,
  useInputNames,
  useStore,
  type ZipFile,
  zipName,
} from '@lv-studio/app-state';
import { inputFileName, resultFileName } from '@lv-studio/ablage';
import { instanceLabel, reportId, workflowAtPath } from '@lv-studio/workflow';
import { type MouseEvent, type ReactNode, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useDesign } from '../controls/design.js';
import { download } from '../controls/download.js';
import { showHint } from '../controls/hint.js';
import { GraphLockSwitch } from './graph-lock.js';
import { RefreshAllButton } from './refresh.js';
import { ResultTilesSwitch } from './result-tile.js';

/**
 * Hand files to the person: one file as it is, several as a ZIP named after `what`. The LV of an
 * „LV ausgeben“ among them has left the house: it becomes a Stand of its LV (decision 0071).
 */
export function handOut(files: readonly ZipFile[], what: string, doc: Document = document): string | null {
  if (files.length === 0) return null;
  const only = files.length === 1 ? files[0] : undefined;
  if (only) {
    download(only.file.name, only.file.bytes, only.file.mime, doc);
    useStore.getState().lvStandsAtHandOut(files);
    return only.file.name;
  }
  const name = zipName(what, resultContextNow());
  download(name, resultZip(files), 'application/zip', doc);
  useStore.getState().lvStandsAtHandOut(files);
  return name;
}

/** Did the node at `id` (on the Baukasten's level) give anything in the last run? */
export function useHasResults(id: string): boolean {
  return useStore((s) => {
    const rid = reportId(s.kitPath, id);
    return !!s.runReport && (s.runReport.outputs.has(rid) || idsInside(s.runReport, rid).length > 0);
  });
}

/** Events inside a pop-up stay there: the node under it neither drags, selects nor opens. */
const keepInside = {
  onPointerDown: (e: React.SyntheticEvent) => e.stopPropagation(),
  onClick: (e: React.SyntheticEvent) => e.stopPropagation(),
  onDoubleClick: (e: React.SyntheticEvent) => e.stopPropagation(),
};

/**
 * A small pop-up under `anchor`, fixed to the viewport and outside the graph (so no node paints over
 * it and a pale frozen node does not pale it): in the window the anchor sits in (`[data-window]`,
 * where the layout's colours and font apply), else in the document's body. Escape and a click
 * outside close it. No class, no colour: the layout draws `[data-result-pop]`.
 */
function ResultPop({ anchor, label, kind, onClose, children }: { anchor: HTMLElement; label: string; kind: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const doc = anchor.ownerDocument;
  const view = doc.defaultView;
  const at = anchor.getBoundingClientRect();
  const width = Math.min(380, (view?.innerWidth ?? 1024) - 16);
  const left = Math.max(8, Math.min(at.left, (view?.innerWidth ?? 1024) - width - 8));
  const top = at.bottom + 6;
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    box.current?.focus();
    const outside = (e: PointerEvent) => {
      if (box.current && !box.current.contains(e.target as Node) && !anchor.contains(e.target as Node)) close.current();
    };
    doc.addEventListener('pointerdown', outside);
    return () => doc.removeEventListener('pointerdown', outside);
  }, [doc, anchor]);
  return createPortal(
    <div
      ref={box}
      tabIndex={-1}
      role="dialog"
      aria-label={label}
      data-result-pop={kind}
      style={{ position: 'fixed', left, top, width, maxHeight: `calc(100vh - ${Math.round(top) + 8}px)` }}
      {...keepInside}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Escape') onClose();
      }}
    >
      {children}
    </div>,
    anchor.closest<HTMLElement>('[data-window]') ?? doc.body,
  );
}

/**
 * The warning before GAEB files with positions without quantity go out: which
 * file, how many and which positions; „Trotzdem herunterladen“ or „Abbrechen“. `zip`: the files go
 * into a ZIP, each with its `…_Hinweis.txt`.
 */
export function MissingQuantityWarning({ files, zip, onYes, onNo }: { files: readonly ZipFile[]; zip: boolean; onYes: () => void; onNo: () => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.results;
  const missing = filesMissingQuantity(files);
  const named = zip || missing.length > 1;
  return (
    <div data-result-warning={missing.length} role="alertdialog" aria-label={t.missingTitle}>
      {/* What happens to the file is the heading's tooltip, no sentence under the list (NF8b). */}
      <p className={classes.strong} data-result-warning-head="" title={zip ? `${t.missingLead} ${t.missingZip}` : t.missingLead}>
        ▲ {t.missingTitle}
      </p>
      {missing.map((z) => {
        const items = z.file.missingQuantity ?? [];
        // In a ZIP each file with its count; the positions are in its `…_Hinweis.txt`.
        const list = zip ? t.missingCount(items.length) : missingQuantityList(items);
        const where = z.folder ? `${z.folder}/${z.file.name}` : z.file.name;
        const short = shortResultName(z.file.name, resultContextNow());
        return (
          <p key={where} className={classes.warning} data-result-warning-file={z.file.name} title={where}>
            {named ? t.missingIn(short, list) : list}
          </p>
        );
      })}
      <ui.Row kind="aktionen">
        <ui.Button kind="haupt" data={{ 'data-result-warning-yes': '' }} onClick={onYes}>
          {t.downloadAnyway}
        </ui.Button>
        <ui.Button kind="link" data={{ 'data-result-warning-no': '' }} onClick={onNo}>
          {t.cancel}
        </ui.Button>
      </ui.Row>
    </div>
  );
}

/** What a ⤓ shows while open: the LV's format first (where an LV is in it), then the warning. */
type Asking =
  | { step: 'format'; anchor: HTMLElement; formats: readonly ResultFormat[]; preselected: ResultFormat | null }
  | { step: 'warning'; anchor: HTMLElement; files: ZipFile[] };

/**
 * ⤓ on a node of the Baukasten's level: its files, one directly, several as ZIP. Nothing before a run.
 * With an LV among them it asks for the format first, with GAEB files without quantities it
 * warns.
 */
export function NodeDownload({ id }: { id: string }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.results;
  const has = useHasResults(id);
  const [asking, setAsking] = useState<Asking | null>(null);
  const name = useStore((s) => {
    const b = workflowAtPath(s.workflow, s.kitPath).blocks.find((x) => x.id === id);
    return b ? instanceLabel(b) : id;
  });
  if (!has) return null;
  const label = t.downloadNode(name);
  const rid = () => reportId(useStore.getState().kitPath, id);
  const give = (files: readonly ZipFile[], anchor: HTMLElement) => {
    setAsking(null);
    const done = handOut(files, name, anchor.ownerDocument);
    services.reportMessage(done ? t.downloaded(done) : t.nothingYet);
  };
  /** The files in `format` (undefined: as each block has it), the warning first where it applies. */
  const take = (format: ResultFormat | undefined, anchor: HTMLElement) => {
    const files = downloadFilesNow(rid(), resultContextNow(), format);
    if (filesMissingQuantity(files).length > 0) setAsking({ step: 'warning', anchor, files });
    else give(files, anchor);
  };
  return (
    <>
      <button
        type="button"
        data-result-download={id}
        aria-label={label}
        aria-haspopup="dialog"
        aria-expanded={asking !== null}
        title={label}
        onPointerDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onClick={(e: MouseEvent<HTMLButtonElement>) => {
          e.stopPropagation();
          const anchor = e.currentTarget;
          if (asking) return setAsking(null);
          const choice = lvDownloadChoice(rid());
          if (choice.formats.length > 0) setAsking({ step: 'format', anchor, ...choice });
          else take(undefined, anchor);
        }}
      >
        {t.downloadSign}
      </button>
      {asking?.step === 'format' ? (
        <ResultPop anchor={asking.anchor} kind="format" label={t.chooseFormat(name)} onClose={() => setAsking(null)}>
          <p className={classes.strong}>{t.lvAs}</p>
          <ui.Row kind="aktionen" data={{ 'data-result-download-formats': '' }}>
            {asking.preselected === null ? (
              <ui.Button kind="haupt" data={{ 'data-result-download-format': 'preset' }} onClick={() => take(undefined, asking.anchor)}>
                {t.eachPreset}
              </ui.Button>
            ) : null}
            {asking.formats.map((f) => (
              <ui.Button
                key={f}
                kind={f === asking.preselected ? 'haupt' : 'link'}
                data={{ 'data-result-download-format': f }}
                onClick={() => take(f, asking.anchor)}
              >
                {f === asking.preselected ? t.preset(RESULT_FORMAT_LABEL[f]) : RESULT_FORMAT_LABEL[f]}
              </ui.Button>
            ))}
          </ui.Row>
        </ResultPop>
      ) : null}
      {asking?.step === 'warning' ? (
        <ResultPop anchor={asking.anchor} kind="warning" label={t.missingTitle} onClose={() => setAsking(null)}>
          <MissingQuantityWarning
            files={asking.files}
            zip={asking.files.length > 1}
            onYes={() => give(asking.files, asking.anchor)}
            onNo={() => setAsking(null)}
          />
        </ResultPop>
      ) : null}
    </>
  );
}

/**
 * „alles herunterladen“: every result file of the last run as a ZIP, a folder per Workflow node.
 * GAEB files without quantities are named once before; in the ZIP each has its `…_Hinweis.txt`.
 */
export function DownloadAllButton() {
  const { ui, texts, services } = useDesign();
  const t = texts.results;
  const ran = useStore((s) => s.runReport?.ran.length ?? 0);
  const anchor = useRef<HTMLSpanElement>(null);
  const [asking, setAsking] = useState<ZipFile[] | null>(null);
  const give = (files: readonly ZipFile[]) => {
    setAsking(null);
    const name = zipName('Ergebnisse', resultContextNow());
    download(name, resultZip(files), 'application/zip', anchor.current?.ownerDocument ?? document);
    useStore.getState().lvStandsAtHandOut(files);
    services.reportMessage(t.downloaded(name));
  };
  return (
    <span data-result-download-all-box="" ref={anchor}>
      <ui.Button
        kind="link"
        disabled={ran === 0}
        label={ran === 0 ? t.nothingYet : t.downloadAll}
        data={{ 'data-result-download-all': '' }}
        onClick={() => {
          const files = allDownloadFilesNow();
          if (files.length === 0) return services.reportMessage(t.nothingYet);
          if (filesMissingQuantity(files).length > 0) setAsking(files);
          else give(files);
        }}
      >
        {`${t.downloadSign} ${t.downloadAll}`}
      </ui.Button>
      {asking && anchor.current ? (
        <ResultPop anchor={anchor.current} kind="warning" label={t.missingTitle} onClose={() => setAsking(null)}>
          <MissingQuantityWarning files={asking} zip onYes={() => give(asking)} onNo={() => setAsking(null)} />
        </ResultPop>
      ) : null}
    </span>
  );
}

/** The pattern of the result file names, on its three levels. */
export function FileNameSetting() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.results;
  const now = useFileNamePattern();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? now.pattern;
  const sample = resultFileName(value, { date: new Date(), project: 'Lindenhof', track: 'Bodenbelag', block: 'LV zusammenstellen', kind: 'LV', ext: 'x83' });
  const save = (where: 'own' | 'project', pattern: string | null) => {
    const problem = where === 'own' ? useFileNames.getState().setOwn(pattern) : useFileNames.getState().setProject(pattern);
    services.reportMessage(problem ?? t.saved);
    if (!problem) setDraft(null);
  };
  return (
    <section data-result-file-names="" aria-label={t.fileNamesTitle}>
      {/* An input that needs a format: its placeholders in a hint while it has the focus, and in its tooltip (NF8b). */}
      <div data-result-pattern="" onFocus={(e) => showHint('dateinamen.platzhalter', e.currentTarget, t.placeholders)}>
        <ui.Input label={t.pattern} value={value} onChange={setDraft} wide tip={t.placeholders} />
      </div>
      <p className={classes.quiet} data-result-level={now.level}>
        {t.levelNow(t.level[now.level])} · {'name' in sample ? t.example(sample.name) : sample.reason}
      </p>
      {now.problem ? <p className={classes.warning}>{now.problem}</p> : null}
      <ui.Row kind="aktionen">
        <ui.Button onClick={() => save('own', value)}>{t.saveOwn}</ui.Button>
        <ui.Button onClick={() => save('project', value)}>{t.saveProject}</ui.Button>
        {now.level === 'projekt' ? <ui.Button kind="link" onClick={() => save('project', null)}>{t.resetProject}</ui.Button> : null}
        {useFileNames.getState().own ? <ui.Button kind="link" onClick={() => save('own', null)}>{t.resetOwn}</ui.Button> : null}
      </ui.Row>
    </section>
  );
}

/**
 * The pattern of the names loaded files get in the project folder, on the same three
 * levels and beside the result names: `{datum}_{name}` until the planner sets another.
 */
export function InputNameSetting() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.results;
  const now = useInputNamePattern();
  const [draft, setDraft] = useState<string | null>(null);
  const value = draft ?? now.pattern;
  const sample = inputFileName(value, { fileName: 'Raumliste EG.xlsx', loadedAt: new Date(), version: 2, kind: 'Raumliste', trade: 'Bodenbelag', project: 'Lindenhof' });
  const save = (where: 'own' | 'project', pattern: string | null) => {
    const problem = where === 'own' ? useInputNames.getState().setOwn(pattern) : useInputNames.getState().setProject(pattern);
    services.reportMessage(problem ?? t.saved);
    if (!problem) setDraft(null);
  };
  return (
    <section data-input-file-names="" aria-label={t.inputNamesTitle}>
      <ui.Subheading>{t.inputNames}</ui.Subheading>
      <div data-input-pattern="" onFocus={(e) => showHint('dateinamen.platzhalter-geladen', e.currentTarget, t.inputPlaceholders)}>
        <ui.Input label={t.inputNamesTitle} value={value} onChange={setDraft} wide tip={t.inputPlaceholders} />
      </div>
      <p className={classes.quiet} data-input-level={now.level}>
        {t.levelNow(t.level[now.level])} · {'name' in sample ? t.example(sample.name) : sample.reason}
      </p>
      {now.problem ? <p className={classes.warning}>{now.problem}</p> : null}
      <ui.Row kind="aktionen">
        <ui.Button onClick={() => save('own', value)}>{t.saveOwn}</ui.Button>
        <ui.Button onClick={() => save('project', value)}>{t.saveProject}</ui.Button>
        {now.level === 'projekt' ? <ui.Button kind="link" onClick={() => save('project', null)}>{t.resetProject}</ui.Button> : null}
        {useInputNames.getState().own ? <ui.Button kind="link" onClick={() => save('own', null)}>{t.resetOwn}</ui.Button> : null}
      </ui.Row>
    </section>
  );
}

/** „alles herunterladen“, „Dateien am Knoten“, „Graph gesperrt“ and the file names: what a layout puts beside its run button. */
export function ResultsBar() {
  const { ui, texts } = useDesign();
  const t = texts.results;
  const [open, setOpen] = useState(false);
  return (
    <span data-result-bar="">
      <RefreshAllButton />
      <DownloadAllButton />
      <ResultTilesSwitch />
      <GraphLockSwitch />
      <ui.Button kind="link" pressed={open} label={t.fileNamesTitle} data={{ 'data-result-file-names-open': '' }} onClick={() => setOpen(!open)}>
        {t.fileNames}
      </ui.Button>
      {open ? (
        <span data-result-file-names-pop="">
          <FileNameSetting />
          <InputNameSetting />
        </span>
      ) : null}
    </span>
  );
}
