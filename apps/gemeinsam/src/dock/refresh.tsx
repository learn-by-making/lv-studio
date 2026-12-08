/**
 * Refresh by hand at the node and in the toolbar,
 * in every layout:
 *
 * - `NodeRefresh`: ↻ on a node („erzeugen“ before its first run) — it and what is stale before it
 *   on every level; ❄ instead when it is frozen; ◆ for its Prüfpunkt; „ungeprüft“ behind an open
 *   one; a progress bar while a run reaches it.
 * - `RefreshAllButton` and `RunProgressBar`: „alle aktualisieren“ with the bar beside it.
 * - `NodeRefreshSettings`: in the node's window and in „Eigenschaften“, „einfrieren“, the Prüfpunkt
 *   on/off (in „Eigenschaften“ read only) and „bestätigen“ with who and when; in „Eigenschaften“ ↻.
 *
 * What is stale, unchecked or confirmed comes from `@lv-studio/app-state` (`runMarksOf`,
 * `refreshNode`, `setBlockFrozen` …) — never derived here. No class, no colour: the layout's CSS
 * reads the `data-node-*` and `data-run-progress` attributes.
 */
import {
  confirmBlockCheckpoint,
  type RunMarks,
  refreshAll,
  refreshNode,
  runMarksOf,
  setBlockCheckpoint,
  setBlockFrozen,
  useRunProgress,
  useStore,
  fingerprintFilesNow,
} from '@lv-studio/app-state';
import { definitionOf, INPUT_NODE_ID, innerWorkflow, instanceLabel, isBuilt, OUTPUT_NODE_ID, reportId, workflowAtPath } from '@lv-studio/workflow';
import { type SyntheticEvent, useMemo } from 'react';
import { useDesign } from '../controls/design.js';
import { SettingGroup, type SettingsView } from './setting-lock.js';

/** Changed, unchecked and Prüfpunkte over every level, for the open track. */
export function useRunMarks(): RunMarks {
  const workflow = useStore((s) => s.workflow);
  const run = useStore((s) => s.runFingerprints);
  const files = useStore(fingerprintFilesNow);
  return useMemo(() => runMarksOf(workflow, run, files), [workflow, run, files]);
}

const when = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
};

const stop = (e: SyntheticEvent) => e.stopPropagation();

/** Did the node at `id` (on the Baukasten's level) give anything in the last run? */
function useHasRun(id: string): boolean {
  return useStore((s) => {
    const rid = reportId(s.kitPath, id);
    return !!s.runReport && (s.runReport.outputs.has(rid) || s.runReport.ran.some((x) => x.startsWith(`${rid}/`)));
  });
}

/** The bar of a run: done of total and the block just done. Nothing when no run is going. */
export function RunProgressBar({ rid }: { rid?: string }) {
  const { texts } = useDesign();
  const t = texts.refresh;
  const progress = useRunProgress((s) => s.progress);
  const target = useRunProgress((s) => s.target);
  if (!progress) return null;
  // On a node: only while the run reaches it (everything, or a refresh up to it or inside it).
  if (rid !== undefined && target !== null && target !== rid && !target.startsWith(`${rid}/`)) return null;
  const words = t.progress(progress.done, progress.total);
  return (
    <span data-run-progress={rid ?? ''} title={`${t.progressTitle}: ${words}${progress.label ? ` · ${progress.label}` : ''}`}>
      <progress max={Math.max(progress.total, 1)} value={progress.done} aria-label={`${t.progressTitle}: ${words}`} />
      {rid === undefined ? <span data-run-progress-words="">{words}</span> : null}
    </span>
  );
}

/** ↻ (or ❄), ◆ and „ungeprüft“ on a node of the Baukasten's level. */
export function NodeRefresh({ id }: { id: string }) {
  const { texts, services } = useDesign();
  const t = texts.refresh;
  const path = useStore((s) => s.kitPath);
  const block = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id));
  const has = useHasRun(id);
  const marks = useRunMarks();
  const running = useRunProgress((s) => s.progress !== null);
  if (!block || block.definition === INPUT_NODE_ID || block.definition === OUTPUT_NODE_ID) return null;
  const rid = reportId(path, id);
  const name = instanceLabel(block);
  const cp = marks.checkpoints.get(rid);
  const label = has ? t.refreshNode(name) : t.createNode(name);
  // A planned block never runs: ↻ would be a button that can never act, so it has none (its state says „geplant“).
  const def = definitionOf(block);
  const planned = def !== undefined && !isBuilt(def);
  return (
    <span data-node-marks="" onPointerDown={stop} onDoubleClick={stop}>
      {planned ? null : block.frozen ? (
        <span data-node-frozen="" role="img" title={t.frozen} aria-label={t.frozen}>
          {t.frozenSign}
        </span>
      ) : (
        <button
          type="button"
          data-node-refresh={id}
          data-first={has ? undefined : ''}
          aria-label={label}
          title={label}
          disabled={running}
          onClick={(e) => {
            e.stopPropagation();
            if (useRunProgress.getState().progress) return;
            void refreshNode(rid).catch((error: unknown) => services.reportMessage(error instanceof Error ? error.message : String(error)));
          }}
        >
          {t.refreshSign}
        </button>
      )}
      {cp ? (
        <span data-node-checkpoint={cp} role="img" title={cp === 'open' ? t.checkpointOpen : t.checkpointConfirmed} aria-label={cp === 'open' ? t.checkpointOpen : t.checkpointConfirmed}>
          {cp === 'open' ? t.checkpointSign : t.checkpointConfirmedSign}
        </span>
      ) : null}
      {marks.unchecked.has(rid) ? (
        <span data-node-unchecked="" title={t.uncheckedTitle}>
          {t.unchecked}
        </span>
      ) : null}
      <RunProgressBar rid={rid} />
    </span>
  );
}

/**
 * Is the block at report id `rid` „nicht aktuell“ in `marks`; with `inside` (a tab: a Workflow node),
 * is a block inside it. The one reading for every mark of the shared parts — never derived elsewhere.
 */
export function staleIn(marks: RunMarks, rid: string, inside = false): boolean {
  if (!rid) return false;
  return marks.changed.has(rid) || (inside && [...marks.changed].some((k) => k.startsWith(`${rid}/`)));
}

/**
 * ↻ right at a mark „nicht aktuell“: updates that station or node and what it
 * needs before it (`refreshNode`, the one path). The sign alone on the button; „aktualisieren“ is its
 * tooltip and accessible name (`refreshNow`, one key). Disabled while a run goes. A sibling of the
 * station or tab, never inside its button.
 */
export function StaleRefresh({ rid }: { rid: string }) {
  const { texts, services } = useDesign();
  const t = texts.refresh;
  const running = useRunProgress((s) => s.progress !== null);
  return (
    <button
      type="button"
      data-stale-refresh={rid}
      aria-label={t.refreshNow}
      title={t.refreshNow}
      disabled={running}
      onPointerDown={stop}
      onClick={(e) => {
        e.stopPropagation();
        if (useRunProgress.getState().progress) return;
        void refreshNode(rid).catch((error: unknown) => services.reportMessage(error instanceof Error ? error.message : String(error)));
      }}
    >
      {t.refreshSign}
    </button>
  );
}

/**
 * At the head of a page that shows one block (a module page, a part LV, the station view): while the
 * block is not current, the sign with „nicht aktuell“ and ↻ beside it. Nothing
 * while it is current. `data-block-stale` for the layout.
 */
export function StaleLine({ rid }: { rid: string }) {
  const { texts, classes } = useDesign();
  const t = texts.refresh;
  const marks = useRunMarks();
  if (!staleIn(marks, rid)) return null;
  return (
    <p data-block-stale={rid} role="status">
      <span className={classes.strong} data-block-stale-mark="" title={t.staleTitle}>
        {`${t.refreshSign} ${t.stale}`}
      </span>{' '}
      <StaleRefresh rid={rid} />
      <RunProgressBar rid={rid} />
    </p>
  );
}

/** Is anything in the open track (the Gewerk's graph) „nicht aktuell“ now. */
export function useAnyStale(): boolean {
  return useRunMarks().changed.size > 0;
}

/** „alle aktualisieren“ only while anything in the Gewerk is not current. */
export function RefreshAllWhileStale() {
  return useAnyStale() ? <RefreshAllButton /> : null;
}

/** „alle aktualisieren“ with the progress bar beside it: what a layout puts in its Baukasten head. */
export function RefreshAllButton() {
  const { ui, texts, services } = useDesign();
  const t = texts.refresh;
  const running = useRunProgress((s) => s.progress !== null);
  return (
    <span data-refresh-all="">
      <ui.Button
        kind="link"
        disabled={running}
        label={t.refreshAllTitle}
        data={{ 'data-refresh-all-button': '' }}
        onClick={() => {
          if (useRunProgress.getState().progress) return;
          void refreshAll().catch((error: unknown) => services.reportMessage(error instanceof Error ? error.message : String(error)));
        }}
      >
        {`${t.refreshSign} ${t.refreshAll}`}
      </ui.Button>
      <RunProgressBar />
    </span>
  );
}

/**
 * In the window „Eigenschaften“: ↻ updates this Baustein now — the same action as ↻ on the node
 * (`refreshNode`, with what is stale before it), not a second path. The sign alone on the button, its
 * word (`refreshNow`, one key) as accessible name and tooltip. An action, not a setting: no lock hides
 * it. Disabled while a run goes, when the Baustein is frozen, or when it cannot run (`cannotRun`, the
 * node's own reason) — the reason then stands as words under it.
 */
function RefreshNow({ id, rid, frozen, cannotRun }: { id: string; rid: string; frozen: boolean; cannotRun: string | null }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.refresh;
  const running = useRunProgress((s) => s.progress !== null);
  const reason = frozen ? t.frozen : cannotRun;
  return (
    <div data-node-refresh-now={id}>
      <span title={reason ?? t.refreshNow}>
        <ui.Button
          label={t.refreshNow}
          disabled={running || reason !== null}
          data={{ 'data-node-refresh-now-button': id }}
          onClick={() => {
            if (useRunProgress.getState().progress) return;
            void refreshNode(rid).catch((error: unknown) => services.reportMessage(error instanceof Error ? error.message : String(error)));
          }}
        >
          {t.refreshSign}
        </ui.Button>
      </span>
      {reason ? (
        <p className={classes.quiet} data-node-refresh-now-reason="">
          {reason}
        </p>
      ) : null}
      <RunProgressBar rid={rid} />
    </div>
  );
}

/**
 * In the node's window and in „Eigenschaften“: „einfrieren“, the Prüfpunkt and „bestätigen“. Not for
 * Workflow nodes. „einfrieren“ is a lockable group: locked in the normal view it is shown as
 * words. The Prüfpunkt is set in the Baukasten only: in the normal view it is
 * always read only, pale, with the sentence where it is set — lock or not. „bestätigen“ stays in both,
 * because confirming a Prüfpunkt is the review it was set for, not a change of the setting. The normal
 * view also has ↻ (`RefreshNow`); `cannotRun` is the node's reason it cannot run, or null.
 */
export function NodeRefreshSettings({
  id,
  view = 'normal',
  cannotRun = null,
  never = false,
}: {
  id: string;
  view?: SettingsView;
  cannotRun?: string | null;
  /** The block can never run (a planned one): no ↻, only `cannotRun` in words. */
  never?: boolean;
}) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.refresh;
  const yesNo = (on: boolean) => (on ? texts.properties.yes : texts.properties.no);
  const path = useStore((s) => s.kitPath);
  const block = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id));
  const marks = useRunMarks();
  if (!block || innerWorkflow(block) || block.definition === INPUT_NODE_ID || block.definition === OUTPUT_NODE_ID) return null;
  const rid = reportId(path, id);
  const cp = marks.checkpoints.get(rid);
  const confirmed = block.checkpoint?.confirmed;
  return (
    <section data-node-refresh-settings="" aria-label={t.settingsTitle}>
      <ui.Subheading>{t.settingsTitle}</ui.Subheading>
      {view === 'normal' && never && cannotRun ? (
        <p className={classes.quiet} data-node-refresh-now-reason="">
          {cannotRun}
        </p>
      ) : view === 'normal' ? (
        <RefreshNow id={id} rid={rid} frozen={!!block.frozen} cannotRun={cannotRun} />
      ) : null}
      <SettingGroup id={id} setting="refresh" view={view}>
        {(editable) => (
          <>
            {editable ? (
              <ui.Switch
                on={!!block.frozen}
                label={t.freeze}
                field="frozen"
                onSwitch={() => {
                  const r = setBlockFrozen(rid, !block.frozen);
                  if (r.refused) services.reportMessage(t.freezeRefused);
                  else if (r.lost) services.reportMessage(t.freezeLost(r.lost.join(', ')));
                }}
              />
            ) : (
              <p data-setting-value="frozen">{`${t.freeze}: ${yesNo(!!block.frozen)}`}</p>
            )}
            <p className={classes.quiet} data-node-freeze-hint="">
              {t.freezeHint}
            </p>
            {block.frozen && block.frozenOutput ? <p className={classes.quiet}>{t.frozenSince(when(block.frozenOutput.at))}</p> : null}
          </>
        )}
      </SettingGroup>
      {view === 'kit' ? (
        <ui.Switch on={!!block.checkpoint} label={t.checkpoint} field="checkpoint" onSwitch={() => setBlockCheckpoint(rid, !block.checkpoint)} />
      ) : (
        <p data-setting-value="checkpoint" data-setting-readonly="checkpoint">
          {`${t.checkpoint}: ${yesNo(!!block.checkpoint)}`} <span className={classes.quiet}>{t.checkpointInKit}</span>
        </p>
      )}
      {cp ? (
        <p className={cp === 'open' ? classes.warning : classes.quiet} data-node-checkpoint-state={cp}>
          {cp === 'confirmed' && confirmed ? t.confirmedBy(confirmed.by, when(confirmed.at)) : t.checkpointOpen}
        </p>
      ) : null}
      {cp === 'open' ? (
        <ui.Button kind="haupt" data={{ 'data-node-confirm': id }} onClick={() => confirmBlockCheckpoint(rid)}>
          {t.confirm}
        </ui.Button>
      ) : null}
      {block.checkpoint ? <p className={classes.quiet}>{t.checkpointHint}</p> : null}
    </section>
  );
}
