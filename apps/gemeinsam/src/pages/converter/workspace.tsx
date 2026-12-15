/**
 * The Wandler's middle, the same in `wandler.html` (`EigenstaendigWandler`) and on LV-Studio's
 * page `wandler` (`AnsichtWandler`): the bar under the head with the three views — „Quelle → Ziel“,
 * „Übersicht“ (every pair of formats) and „Einzelne Wandler“ (the catalogue) — and in „Quelle → Ziel“
 * three columns (the files added, the source's preview, the target's preview) over the full-width foot:
 * „Zielformat“, „Bericht“, „Vorschau öffnen“ and „Umwandeln“. Files come by „Datei wählen …“ or a drop
 * anywhere on it, several at once; a drop here is the Wandler's, never LV-Studio's import.
 *
 * Everything it shows and does is the desk's (`ConverterDesk`): which targets a source has
 * (`targetsFor`, from `CONVERSIONS`), the report (`reportOf`), the files written. What only a host has
 * comes in as props: LV-Studio's files of the project (`projectFiles`) and its PDF display (`pdfView`).
 * A shared part: no class, no colour, no word of its own.
 */
import {
  type ConversionTab,
  type ConverterDesk,
  canGo,
  type LinkedFolder,
  FORMAT_TAG,
  fileSize,
  formatFromFileName,
  GAEB_PHASES,
  type ReportLine,
  reportOf,
  targetsFor,
} from '@lv-studio/drehscheibe';
import { type DragEvent, type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { download } from '../../controls/download.js';
import {
  Bar,
  Button,
  Field,
  FieldChoice,
  Fields,
  Note,
  Segments,
  WindowHead,
} from '../../controls/kit.js';
import { WindowFrame } from '../../dock/window-frame.js';
import { addFilesFrom, folderReport, SaveToFolder } from './folder.js';
import { ConverterCatalogue, ConverterGrid } from './overview.js';
import { formatWord, type PdfView, SourcePreview, TargetPreview } from './previews.js';
import {
  chooseFiles,
  type FileBytes,
  useConverter,
  useConverterSay,
  useCurrent,
  useWithdrawOnSwitch,
} from './session.js';

/** The three views of the middle. */
export type ConverterView = 'umwandeln' | 'uebersicht' | 'einzeln';

/** The view each desk showed last, kept while LV-Studio's page is left and opened again. */
const viewNow = new WeakMap<ConverterDesk, ConverterView>();

/** A column's head: its name, what it shows now (quiet), and its tools at the right. */
function ColumnHead({
  name,
  subject,
  children,
}: {
  name: string;
  subject?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div data-converter-head="">
      <WindowHead name={name} subject={subject} />
      {children ? <span data-converter-head-tools="">{children}</span> : null}
    </div>
  );
}

/** The files added: tag, name, size; a click makes one the source; × takes it off the list. LV-Studio's project files under them. */
export function ConverterSources({
  desk,
  projectFiles = [],
  start,
}: {
  desk: ConverterDesk;
  projectFiles?: readonly FileBytes[];
  /** What the host offers under the empty list (the standalone tool's „Beispiel öffnen“). */
  start?: ReactNode;
}) {
  const { texts } = useDesign();
  const t = texts.converter;
  const sources = useConverter(desk, (s) => s.sources);
  const { conversion } = useCurrent(desk);
  const tell = useConverterSay(desk);
  // A tab that waits for its source (opened from a conversion file) takes another file too, and says so.
  const pick = (id: string, name: string) => {
    const awaited = conversion.expected;
    desk.pick(id);
    if (awaited && awaited !== name) tell(t.awaited.other(awaited, name));
  };
  const offered = projectFiles.filter(
    (f) => !sources.some((s) => s.name === f.name && s.bytes.length === f.bytes.length),
  );
  return (
    <div data-converter-sources="">
      {sources.length === 0 ? (
        <Note data={{ 'data-converter-drop': '' }} hint={t.drop}>
          {t.noFiles}
        </Note>
      ) : null}
      {sources.length === 0 && start ? <div data-converter-start="">{start}</div> : null}
      {sources.length > 0 ? (
        <ul aria-label={t.sources} data-converter-list="">
          {sources.map((s) => {
            const chosen = conversion.source === s.id;
            const state =
              s.reading.state === 'reading'
                ? t.reading
                : s.reading.state === 'failed'
                  ? t.notRead
                  : fileSize(s.bytes.length);
            return (
              <li
                key={s.id}
                data-converter-source={s.id}
                data-converter-chosen={chosen ? '' : undefined}
                data-converter-state={s.reading.state}
              >
                <button
                  type="button"
                  data-converter-pick=""
                  aria-pressed={chosen}
                  title={t.pickTip(s.name)}
                  onClick={() => pick(s.id, s.name)}
                >
                  <span data-converter-tag="">{s.format ? FORMAT_TAG[s.format] : '?'}</span>
                  <span data-converter-name="">{s.name}</span>
                  <span data-converter-size="">{state}</span>
                </button>
                <button
                  type="button"
                  data-converter-remove=""
                  aria-label={t.remove(s.name)}
                  title={t.remove(s.name)}
                  onClick={() => desk.remove(s.id)}
                >
                  <span aria-hidden="true">×</span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      {projectFiles.length > 0 ? (
        <div data-converter-project="">
          <div data-converter-group="" role="heading" aria-level={3}>
            {t.fromProject}
          </div>
          {offered.length === 0 ? <Note>{t.fromProjectNone}</Note> : null}
          <ul aria-label={t.fromProject} data-converter-list="">
            {offered.map((f) => (
              <li
                key={`${f.origin ?? ''}|${f.name}`}
                data-converter-source=""
                data-converter-offered=""
              >
                <button
                  type="button"
                  data-converter-pick=""
                  title={t.pickTip(f.name)}
                  onClick={() => void desk.add([f], { choose: true })}
                >
                  <span data-converter-tag="">{tagOf(f.name)}</span>
                  <span data-converter-name="">{f.name}</span>
                  <span data-converter-size="">{f.origin ?? fileSize(f.bytes.length)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/**
 * In place of the source's preview, while the shown conversion waits for its source (opened from a conversion file
 * without its files): the state in words, the file it waits for, and „Quelldatei wählen …“. The file of that name is
 * offered; another file is taken too, and the message says so. Never a preview or a target of a file that is not there.
 */
export function AwaitedSource({ desk, folder }: { desk: ConverterDesk; folder?: LinkedFolder | undefined }) {
  const { texts, services } = useDesign();
  const t = texts.converter;
  const tell = useConverterSay(desk);
  const { conversion } = useCurrent(desk);
  const awaited = conversion.expected;
  if (!awaited) return null;
  const choose = () =>
    chooseFiles((files) => {
      const taken = files[0]?.name;
      if (!taken) return;
      void addFilesFrom(desk, files.slice(0, 1), folder, t.folder, folderReport(services), { into: conversion.id }).then(() =>
        tell(taken === awaited ? t.awaited.loaded(taken) : t.awaited.other(awaited, taken)),
      );
    });
  return (
    <div data-converter-awaited="">
      <Note data={{ 'data-converter-awaited-state': '' }} hint={t.awaited.stateTip(awaited)}>
        {t.awaited.state}
      </Note>
      <Fields>
        <Field name={t.awaited.expected} set data={{ 'data-converter-awaited-name': '' }}>
          {awaited}
        </Field>
      </Fields>
      <Button kind="primary" onClick={choose} tip={t.awaited.chooseTip(awaited)} data={{ 'data-converter-awaited-choose': '' }}>
        {t.awaited.choose}
      </Button>
    </div>
  );
}

/** The tag of a file not yet added, by its name (`formatFromFileName`, the one authority). */
function tagOf(name: string): string {
  const format = formatFromFileName(name);
  return format ? FORMAT_TAG[format] : '?';
}

/** „Zielformat“: one button per format; the chosen one pressed, one the source cannot go to disabled with its reason. */
export function TargetFormats({ desk }: { desk: ConverterDesk }) {
  const { texts } = useDesign();
  const t = texts.converter;
  const { conversion, source } = useCurrent(desk);
  const targets = useMemo(() => targetsFor(source), [source]);
  const why = (format: (typeof targets)[number]) =>
    t.whyNot(
      t.format[format.format],
      format.blocked ? t.blocked[format.blocked] : '',
      format.reason,
    );
  const chosen = targets.find((x) => x.format === conversion.target);
  // A target that cannot be chosen is grey and says why only in its tooltip (NF12, B8): no sentence
  // under the buttons. The condition of the chosen target is a state of this conversion and stays.
  return (
    <div data-converter-targets="">
      <ColumnHead name={t.targets} />
      <div role="group" aria-label={t.targets} data-converter-formats="">
        {targets.map((x) => (
          <Button
            key={x.format}
            onClick={() => void desk.target(x.format)}
            disabled={x.blocked !== null}
            pressed={conversion.target === x.format}
            {...(x.blocked ? { label: why(x) } : {})}
            data={{ 'data-converter-format': x.format }}
          >
            {t.format[x.format]}
            {x.blocked === 'in-vorbereitung' ? (
              <span data-converter-planned="">{t.planned}</span>
            ) : null}
          </Button>
        ))}
      </div>
      {conversion.target === 'gaeb' && chosen?.blocked === null ? (
        <Fields>
          <FieldChoice<NonNullable<ConversionTab['phase']> | ''>
            name={t.gaebPhase}
            value={conversion.phase ?? ''}
            options={[
              ['', t.gaebPhaseAuto],
              ...GAEB_PHASES.map((p) => [p, t.gaebPhases[p] ?? `X${p}`] as const),
            ]}
            onChoose={(p) => void desk.phase(p === '' ? null : p)}
            data={{ 'data-converter-phase': '' }}
          />
        </Fields>
      ) : null}
      <ul data-converter-why="">
        {chosen?.condition ? (
          <li data-converter-condition="" title={t.condition(t.format[chosen.format], chosen.condition)}>
            {t.condition(t.format[chosen.format], t.conditionWord)}
          </li>
        ) : null}
      </ul>
    </div>
  );
}

/** One line of the report: its sign and its kind in words, the row it is about, the text. */
function ReportItem({ line }: { line: ReportLine }) {
  const { texts } = useDesign();
  const t = texts.converter;
  const text =
    line.kind === 'gelesen'
      ? line.counts.kind === 'lv'
        ? t.readLv(line.counts.titles, line.counts.positions)
        : t.readTables(line.counts.tables, line.counts.rows, line.counts.columns)
      : line.kind !== 'fehler' && line.row
        ? `${t.row(line.row)} · ${line.text}`
        : line.text;
  return (
    <li data-converter-line={line.kind}>
      <span data-converter-sign="" aria-hidden="true">
        {t.reportSign[line.kind]}
      </span>
      <span data-converter-kind="">{t.reportKind[line.kind]}</span>
      <span data-converter-line-text="">{text}</span>
    </li>
  );
}

/** „Bericht“: what was read, what each step dropped or found unclear, the hints, an error — grouped by step. */
export function ConverterReport({ desk }: { desk: ConverterDesk }) {
  const { texts } = useDesign();
  const t = texts.converter;
  const { conversion, source } = useCurrent(desk);
  const lines = useMemo(() => reportOf(source, conversion), [source, conversion]);
  const items: ReactNode[] = [];
  let step: string | undefined;
  lines.forEach((l, i) => {
    const s = 'step' in l ? l.step : undefined;
    if (s && s !== step) {
      items.push(
        <li key={`s${i}`} data-converter-step="">
          {s}
        </li>,
      );
    }
    if (s) step = s;
    items.push(<ReportItem key={`l${i}`} line={l} />);
  });
  return (
    <div data-converter-report="">
      <ColumnHead name={t.report} />
      {lines.length === 0 ? (
        <Note>{source?.reading.state === 'reading' ? t.reading : t.reportEmpty}</Note>
      ) : (
        <ol data-converter-report-lines="">{items}</ol>
      )}
    </div>
  );
}

/**
 * „Vorschau öffnen“, the check list of a GAEB file, with a linked Ablage „In „Umgewandelt“ speichern“, and
 * „Umwandeln“ (the one primary button: write and hand out).
 */
export function ConverterActions({
  desk,
  onPreview,
  folder,
}: {
  desk: ConverterDesk;
  onPreview: () => void;
  /** The standalone tool's Ablage: while a folder is linked, a conversion can be saved into „Umgewandelt“. */
  folder?: LinkedFolder | undefined;
}) {
  const { texts } = useDesign();
  const t = texts.converter;
  const tell = useConverterSay(desk);
  const { conversion, source } = useCurrent(desk);
  const [busy, setBusy] = useState(false);
  const written = conversion.written.state === 'written' ? conversion.written.result : null;
  const go = canGo(source, conversion.target);
  const convert = async () => {
    setBusy(true);
    const done = await desk.convert();
    setBusy(false);
    if (!done) return;
    download(done.file.name, done.file.inhalt, done.file.mime);
    tell(t.downloaded(done.file.name));
  };
  return (
    <div data-converter-actions="">
      <Button
        onClick={onPreview}
        disabled={!written}
        label={t.openPreviewTip}
        data={{ 'data-converter-open-preview': '' }}
      >
        {t.openPreview}
      </Button>
      {written?.pruefbericht ? (
        <Button
          onClick={() =>
            written.pruefbericht &&
            download(
              written.pruefbericht.name,
              written.pruefbericht.inhalt,
              written.pruefbericht.mime,
            )
          }
          label={t.checkReportTip}
          data={{ 'data-converter-check': '' }}
        >
          {t.checkReport}
        </Button>
      ) : null}
      {folder ? <SaveToFolder desk={desk} folder={folder} disabled={!go || busy || conversion.written.state === 'failed'} /> : null}
      <Button
        kind="primary"
        onClick={() => void convert()}
        disabled={!go || busy || conversion.written.state === 'failed'}
        {...(written?.datei ? { label: t.convertTip(written.datei.name) } : {})}
        data={{ 'data-converter-convert': '' }}
      >
        {busy ? t.converting : t.convert}
      </Button>
    </div>
  );
}

/** The target's preview, large, in a floating window of its own. */
export function ConverterPreviewWindow({
  desk,
  pdfView,
  onClose,
}: {
  desk: ConverterDesk;
  pdfView?: PdfView | undefined;
  onClose: () => void;
}) {
  const { texts } = useDesign();
  const { conversion } = useCurrent(desk);
  const name =
    conversion.written.state === 'written' ? conversion.written.result.datei?.name : undefined;
  return (
    <WindowFrame
      id="wandler-vorschau"
      title={texts.converter.previewWindow}
      subject={name}
      onClose={onClose}
      initial={{ x: 140, y: 70, w: 960, h: 640 }}
    >
      <div data-converter-window="">
        <TargetPreview conversion={conversion} pdfView={pdfView} />
      </div>
    </WindowFrame>
  );
}

/** A preview's zoom: 1 is the size it is drawn in, the steps the buttons take, the ends it stops at. */
export const PREVIEW_ZOOMS: readonly number[] = [0.5, 0.67, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
const ZOOM_LOW = PREVIEW_ZOOMS[0] as number;
const ZOOM_HIGH = PREVIEW_ZOOMS[PREVIEW_ZOOMS.length - 1] as number;

/** The next step of the zoom up (`+1`) or down (`-1`) from any value, also one between two steps. */
export function zoomStep(zoom: number, direction: 1 | -1): number {
  if (direction > 0) return PREVIEW_ZOOMS.find((z) => z > zoom + 1e-6) ?? ZOOM_HIGH;
  return [...PREVIEW_ZOOMS].reverse().find((z) => z < zoom - 1e-6) ?? ZOOM_LOW;
}

/** The zoom after the wheel turned by `deltaY` (up enlarges), a tenth a notch, kept between the ends. */
export function zoomWheel(zoom: number, deltaY: number): number {
  if (deltaY === 0) return zoom;
  const next = deltaY < 0 ? zoom * 1.1 : zoom / 1.1;
  return Math.round(Math.min(ZOOM_HIGH, Math.max(ZOOM_LOW, next)) * 100) / 100;
}

/** „− 100 % +“ in a preview column's head; the value in the middle resets. */
function ZoomTools({ name, zoom, onZoom }: { name: string; zoom: number; onZoom: (zoom: number) => void }) {
  const { texts } = useDesign();
  const t = texts.converter;
  return (
    <span role="group" aria-label={t.zoomOf(name)} data-converter-zoom-tools="">
      <Button small label={t.zoomOut} disabled={zoom <= ZOOM_LOW} onClick={() => onZoom(zoomStep(zoom, -1))} data={{ 'data-converter-zoom-out': '' }}>
        −
      </Button>
      <Button small kind="link" label={t.zoomReset} onClick={() => onZoom(1)} data={{ 'data-converter-zoom-value': '' }}>
        {t.zoomValue(Math.round(zoom * 100))}
      </Button>
      <Button small label={t.zoomIn} disabled={zoom >= ZOOM_HIGH} onClick={() => onZoom(zoomStep(zoom, 1))} data={{ 'data-converter-zoom-in': '' }}>
        +
      </Button>
    </span>
  );
}

/**
 * A preview's body: it scrolls both ways when the content does not fit, and draws the content at the
 * zoom. Ctrl or Alt with the wheel zooms (the browser's own zoom of the page is held back here).
 */
function PreviewBody({ zoom, onZoom, children }: { zoom: number; onZoom: (zoom: number) => void; children: ReactNode }) {
  const body = useRef<HTMLDivElement>(null);
  const now = useRef(zoom);
  now.current = zoom;
  useEffect(() => {
    const el = body.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.altKey) return;
      e.preventDefault();
      const next = zoomWheel(now.current, e.deltaY);
      if (next !== now.current) onZoom(next);
    };
    // not passive: the wheel with Ctrl must not zoom the whole page
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [onZoom]);
  return (
    <div data-converter-body="vorschau" ref={body}>
      <div data-converter-zoom={Math.round(zoom * 100)} style={{ zoom, ['--converter-zoom' as string]: zoom }}>
        {children}
      </div>
    </div>
  );
}

/** The three columns' shares of the width as they start: the list narrow, both previews equal. */
export const COLUMN_SHARES: readonly [number, number, number] = [0.9, 1.4, 1.4];
/** The narrowest a column gets by dragging, in pixels. */
export const COLUMN_MIN = 140;

/**
 * The columns' widths after the line right of column `index` moved by `dx` pixels: only its two
 * neighbours change, their sum stays, and neither gets narrower than `min` (a pair too narrow for
 * that stays as it is).
 */
export function moveDivider(widths: readonly number[], index: number, dx: number, min: number = COLUMN_MIN): number[] {
  const left = widths[index];
  const right = widths[index + 1];
  if (left === undefined || right === undefined) return [...widths];
  const sum = left + right;
  if (sum < 2 * min) return [...widths];
  const moved = Math.min(sum - min, Math.max(min, left + dx));
  const out = [...widths];
  out[index] = moved;
  out[index + 1] = sum - moved;
  return out;
}

/** The line between two columns: dragged, stepped with the arrow keys, reset by a double click or „Pos1“. */
function ColumnDivider({
  index,
  label,
  share,
  widths,
  onMove,
  onReset,
}: {
  index: number;
  label: string;
  /** The left column's part of the whole, 0–100, for `aria-valuenow`. */
  share: number;
  /** The columns' widths in pixels as they are drawn now. */
  widths: () => number[];
  onMove: (widths: number[]) => void;
  onReset: () => void;
}) {
  const drag = useRef<{ x: number; widths: number[] } | null>(null);
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    drag.current = { x: e.clientX, widths: widths() };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (d) onMove(moveDivider(d.widths, index, e.clientX - d.x));
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    drag.current = null;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') onMove(moveDivider(widths(), index, -16));
    else if (e.key === 'ArrowRight') onMove(moveDivider(widths(), index, 16));
    else if (e.key === 'Home' || e.key === 'Enter') onReset();
    else return;
    e.preventDefault();
  };
  return (
    <div
      data-converter-divider={index}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={Math.round(share)}
      aria-valuemin={0}
      aria-valuemax={100}
      tabIndex={0}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onDoubleClick={onReset}
      onKeyDown={key}
    />
  );
}

/** „Quelle → Ziel“: the three columns and the foot. */
function ConvertView({
  desk,
  projectFiles,
  pdfView,
  folder,
  start,
  onPreview,
}: {
  desk: ConverterDesk;
  projectFiles?: readonly FileBytes[] | undefined;
  pdfView?: PdfView | undefined;
  folder?: LinkedFolder | undefined;
  start?: ReactNode;
  onPreview: () => void;
}) {
  const { texts, services } = useDesign();
  const t = texts.converter;
  const { conversion, source } = useCurrent(desk);
  const count = useConverter(desk, (s) => s.sources.length);
  // The columns' shares of the width: the planner's, once a line was moved (kept while this view is open).
  const [shares, setShares] = useState<readonly number[]>(COLUMN_SHARES);
  const columns = useRef<HTMLDivElement>(null);
  const [sourceZoom, setSourceZoom] = useState(1);
  const [targetZoom, setTargetZoom] = useState(1);
  const widths = () =>
    Array.from(columns.current?.querySelectorAll<HTMLElement>(':scope > [data-converter-column]') ?? [], (c) => c.getBoundingClientRect().width);
  const total = shares.reduce((a, b) => a + b, 0) || 1;
  const reset = () => setShares(COLUMN_SHARES);
  const template = shares.map((f, i) => `minmax(${i === 0 ? COLUMN_MIN : 0}px, ${f}fr)`).join(' var(--converter-divider, 7px) ');
  return (
    <>
      <div data-converter-columns="" ref={columns} style={{ gridTemplateColumns: template }}>
        <section data-converter-column="quelle" aria-label={t.source}>
          <ColumnHead name={t.source} subject={count > 0 ? t.files(count) : undefined}>
            <Button
              small
              kind="link"
              onClick={() =>
                chooseFiles((f) => void addFilesFrom(desk, f, folder, t.folder, folderReport(services)))
              }
              data={{ 'data-converter-choose': '' }}
            >
              {t.choose}
            </Button>
          </ColumnHead>
          <div data-converter-body="">
            <ConverterSources desk={desk} {...(projectFiles ? { projectFiles } : {})} start={start} />
          </div>
        </section>
        <ColumnDivider index={0} label={t.divider(t.source, t.sourcePreview)} share={((shares[0] ?? 0) / total) * 100} widths={widths} onMove={setShares} onReset={reset} />
        <section data-converter-column="vorschau-quelle" aria-label={t.sourcePreview}>
          <ColumnHead name={t.sourcePreview} subject={source ? formatWord(t, source) : undefined}>
            <ZoomTools name={t.sourcePreview} zoom={sourceZoom} onZoom={setSourceZoom} />
          </ColumnHead>
          <PreviewBody zoom={sourceZoom} onZoom={setSourceZoom}>
            {!source && conversion.expected ? <AwaitedSource desk={desk} folder={folder} /> : <SourcePreview source={source} />}
          </PreviewBody>
        </section>
        <ColumnDivider index={1} label={t.divider(t.sourcePreview, t.targetPreview)} share={(((shares[0] ?? 0) + (shares[1] ?? 0)) / total) * 100} widths={widths} onMove={setShares} onReset={reset} />
        <section data-converter-column="vorschau-ziel" aria-label={t.targetPreview}>
          <ColumnHead
            name={t.targetPreview}
            subject={conversion.target ? t.format[conversion.target] : undefined}
          >
            <ZoomTools name={t.targetPreview} zoom={targetZoom} onZoom={setTargetZoom} />
          </ColumnHead>
          <PreviewBody zoom={targetZoom} onZoom={setTargetZoom}>
            <TargetPreview conversion={conversion} pdfView={pdfView} />
          </PreviewBody>
        </section>
      </div>
      <div data-converter-foot="">
        <TargetFormats desk={desk} />
        <ConverterReport desk={desk} />
        <ConverterActions desk={desk} onPreview={onPreview} folder={folder} />
      </div>
    </>
  );
}

export interface ConverterWorkspaceProps {
  desk: ConverterDesk;
  /** LV-Studio: the files of the project the Wandler may take as a source (they are only read). */
  projectFiles?: readonly FileBytes[];
  /** LV-Studio: its PDF display for a PDF target; without it the PDF is described, not drawn. */
  pdfView?: PdfView;
  /** The standalone tool: its Ablage (a linked folder), where a conversion can be saved into „Umgewandelt“. */
  folder?: LinkedFolder;
  /** The standalone tool: what it offers under the empty list of files („Beispiel öffnen“). */
  start?: ReactNode;
  /**
   * The standalone tool: it takes the dropped files it handles itself (a conversion file) and gives back the rest,
   * which the Wandler adds as sources.
   */
  claim?: (files: File[]) => File[] | Promise<File[]>;
}

/** The Wandler's middle. */
export function ConverterWorkspace({ desk, projectFiles, pdfView, folder, start, claim }: ConverterWorkspaceProps) {
  const { texts, services } = useDesign();
  const t = texts.converter;
  const [view, setViewState] = useState<ConverterView>(viewNow.get(desk) ?? 'umwandeln');
  const setView = (v: ConverterView) => {
    viewNow.set(desk, v);
    setViewState(v);
  };
  const [preview, setPreview] = useState(false);
  // A message of the Wandler (a file handed out, a writer that could not write) belongs to one conversion.
  useWithdrawOnSwitch(desk);
  const over = (e: DragEvent<HTMLElement>) => {
    if (![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
  };
  const drop = (e: DragEvent<HTMLElement>) => {
    const files = [...(e.dataTransfer?.files ?? [])];
    if (files.length === 0) return;
    // The Wandler's drop: LV-Studio's own drop (a file loaded into the project) must not see it.
    e.preventDefault();
    e.stopPropagation();
    setView('umwandeln');
    // With a linked Ablage a dropped file is copied into „Quelldateien“ (a browser cannot move it).
    const add = (rest: File[]) => {
      if (rest.length > 0) void addFilesFrom(desk, rest, folder, t.folder, folderReport(services));
    };
    if (claim) void Promise.resolve(claim(files)).then(add);
    else add(files);
  };
  return (
    <section data-converter="" aria-label={t.title} onDragOver={over} onDrop={drop}>
      <Bar data={{ 'data-converter-bar': '' }}>
        <Segments<ConverterView>
          label={t.views}
          value={view}
          options={[
            ['umwandeln', t.view.umwandeln],
            ['uebersicht', t.view.uebersicht],
            ['einzeln', t.view.einzeln],
          ]}
          onChoose={setView}
          each="data-converter-view"
        />
      </Bar>
      {view === 'umwandeln' ? (
        <ConvertView
          desk={desk}
          projectFiles={projectFiles}
          pdfView={pdfView}
          folder={folder}
          start={start}
          onPreview={() => setPreview(true)}
        />
      ) : null}
      {view === 'uebersicht' ? (
        <ConverterGrid desk={desk} onTaken={() => setView('umwandeln')} />
      ) : null}
      {view === 'einzeln' ? (
        <ConverterCatalogue desk={desk} onShow={() => setView('umwandeln')} />
      ) : null}
      {preview ? (
        <ConverterPreviewWindow desk={desk} pdfView={pdfView} onClose={() => setPreview(false)} />
      ) : null}
    </section>
  );
}
