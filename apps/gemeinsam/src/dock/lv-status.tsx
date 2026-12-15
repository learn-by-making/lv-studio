/**
 * „Nicht aktuell“ and „LV erzeugen“ on the LV page and on „Quellen“.
 *
 * - `LvStatusLine`: above the main LV. Not current: the sign, „nicht aktuell“, what was loaded since
 *   the last update (by label and file name, `lvStale().pending`) and ↻, which runs the one path for
 *   the main LV and what is not current before it (`refreshMainLv`), nothing beside it, then
 *   „alle aktualisieren“. The LV current while Bausteine behind it are not: one sentence and
 *   „alle aktualisieren“. No LV yet: „LV erzeugen“.
 * - `LvCreateButton`: „LV erzeugen“ where no LV exists — a full run (`refreshAll`, the same path as
 *   „alle aktualisieren“). Without anything loaded it is disabled and says why in one sentence. A
 *   partial run is a result: the message above the chain stays the place that says what did not run.
 * - `StaleExportQuestion`: the question before an export of an LV that is not current, with
 *   „ausgeben“ and „abbrechen“; the question itself comes from app-state (`staleExportQuestion`).
 *
 * Like every shared part it writes no class name and no colour: the layout draws `data-lv-status`,
 * `data-lv-create` and `data-stale-export`.
 */
import {
  fingerprintFilesNow,
  type LvCreation,
  lvCreationOf,
  type LvStaleness,
  lvStaleOf,
  pendingWords,
  refreshAll,
  refreshMainLv,
  useRunProgress,
  useStore,
} from '@lv-studio/app-state';
import { fmt } from '@lv-studio/lv-model';
import { useMemo } from 'react';
import { useDesign } from '../controls/design.js';
import { RefreshAllButton, RunProgressBar, useAnyStale } from './refresh.js';

/** `lvStale()` for a part: read again when the run, the marks, the files or the pending list change. */
export function useLvStale(): LvStaleness {
  const workflow = useStore((s) => s.workflow);
  const run = useStore((s) => s.runFingerprints);
  const files = useStore(fingerprintFilesNow);
  const pending = useStore((s) => s.pendingSources);
  const project = useStore((s) => s.project);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the inputs of `lvStaleOf`, read from the store
  return useMemo(() => lvStaleOf(useStore.getState()), [workflow, run, files, pending, project]);
}

/** `lvCreation()` for a part. */
export function useLvCreation(): LvCreation {
  const exists = useStore((s) => (s.project?.positions.length ?? 0) > 0);
  const hasInput = useStore((s) => lvCreationOf(s).hasInput);
  return { exists, hasInput };
}

const failed = (report: (text: string) => void) => (error: unknown) => report(error instanceof Error ? error.message : String(error));

/** „LV erzeugen“ where no LV exists yet; nothing once there is one. */
export function LvCreateButton() {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.refresh;
  const { exists, hasInput } = useLvCreation();
  const running = useRunProgress((s) => s.progress !== null);
  const project = useStore((s) => s.project);
  if (!project || exists) return null;
  return (
    <div data-lv-create={hasInput ? '' : 'no-input'}>
      <ui.Button
        kind="haupt"
        label={t.createLvTitle}
        disabled={running || !hasInput}
        data={{ 'data-lv-create-button': '' }}
        onClick={() => {
          if (useRunProgress.getState().progress) return;
          void refreshAll().catch(failed(services.reportMessage));
        }}
      >
        {t.createLv}
      </ui.Button>
      {hasInput ? null : (
        <p className={classes.quiet} data-lv-create-reason="" title={t.createLvNoInputTip}>
          {t.createLvNoInput}
        </p>
      )}
      <RunProgressBar />
    </div>
  );
}

/** Above the main LV: „nicht aktuell“ with what changed and ↻, or „LV erzeugen“ when there is no LV. */
export function LvStatusLine() {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.refresh;
  const { exists } = useLvCreation();
  const stale = useLvStale();
  const running = useRunProgress((s) => s.progress !== null);
  const anyStale = useAnyStale();
  if (!exists) return <LvCreateButton />;
  // The LV is current, Bausteine behind it are not: one sentence and „alle aktualisieren“.
  if (!stale.stale)
    return anyStale ? (
      <div data-lv-status="behind" role="status">
        <span data-lv-status-text="" title={t.behindLvStaleTip}>{`${t.refreshSign} ${t.behindLvStale} `}</span>
        <RefreshAllButton />
      </div>
    ) : null;
  const changed = pendingWords(stale.pending);
  return (
    <div data-lv-status="stale" role="status">
      <span className={classes.strong} data-lv-status-mark="">
        {`${t.refreshSign} ${t.stale}`}
      </span>
      {/* „↻ nicht aktuell“ says the state; beside it only what changed (NF8b: no sentence repeating it). */}
      <span data-lv-status-text="" title={changed ? t.lvChangedTip : undefined}>{changed ? ` · ${t.lvChanged(changed)} ` : ' '}</span>
      <ui.Button
        tip={t.lvRefreshTitle}
        label={t.refreshNow}
        disabled={running}
        data={{ 'data-lv-status-refresh': '' }}
        onClick={() => {
          if (useRunProgress.getState().progress) return;
          void refreshMainLv().catch(failed(services.reportMessage));
        }}
      >
        {t.refreshSign}
      </ui.Button>
      {/* „alle aktualisieren“ where she stands, with the progress bar of every run. */}
      <RefreshAllButton />
    </div>
  );
}

/** The question before an export of an LV that is not current: „ausgeben“ or „abbrechen“. */
export function StaleExportQuestion({ question, onYes, onNo }: { question: string; onYes: () => void; onNo: () => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.refresh;
  return (
    <div data-stale-export="" role="alertdialog" aria-label={t.lvStale}>
      <p className={classes.warning}>{`${t.refreshSign} ${question}`}</p>
      <ui.Row kind="aktionen">
        <ui.Button kind="haupt" data={{ 'data-stale-export-yes': '' }} onClick={onYes}>
          {t.exportAnyway}
        </ui.Button>
        <ui.Button kind="link" data={{ 'data-stale-export-no': '' }} onClick={onNo}>
          {t.exportCancel}
        </ui.Button>
      </ui.Row>
    </div>
  );
}

/**
 * The positions of the LV whose source row is gone (`flags.isRemoved` without a deletion by the
 * planner): the grid leaves them out like every removed position, so they are listed
 * here under the main LV with sign and word, the manual quantity and its reason. Nothing to do here:
 * they come back by themselves when the row comes back.
 */
export function GonePositions() {
  const { ui, texts, classes } = useDesign();
  const t = texts.lvTable.gone;
  const project = useStore((s) => s.project);
  const gone = (project?.positions ?? []).filter((p) => p.flags.isRemoved === true && p.deleted === undefined && p.manual !== true);
  if (gone.length === 0) return null;
  return (
    <div data-gone-positions={gone.length}>
      <ui.Expand title={`${t.sign} ${t.count(gone.length)}`}>
      <ul data-gone-list="">
        {gone.map((p) => {
          const q = p.overrides.quantity;
          return (
            <li key={p.key} data-gone-position={p.key}>
              <span data-gone-mark="" title={t.wordTip}>{`${t.sign} ${t.word}`}</span>
              {` ${p.oz} ${p.overrides.shortText?.value ?? p.source.shortText} · `}
              <span className={classes.quiet}>{q ? t.quantity(`${fmt(Number(q.value))} ${p.unit}`, q.reason) : t.noQuantity}</span>
            </li>
          );
        })}
      </ul>
      </ui.Expand>
    </div>
  );
}
