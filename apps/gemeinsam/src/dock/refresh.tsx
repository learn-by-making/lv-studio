/**
 * Refresh by hand at the node and in the toolbar,
 * in every layout:
 *
 * - `NodeRefresh`: ↻ on a node („erzeugen“ before its first run) — it and what is stale before it
 *   on every level; the pin instead when its result is held („festgehalten“); ◆ for its Prüfpunkt;
 *   „ungeprüft“ behind an open one; a progress bar while a run reaches it.
 * - `RefreshAllButton` and `RunProgressBar`: „alle aktualisieren“ with the bar beside it.
 * - `NodeRefreshSettings`: in the node's window and in „Eigenschaften“, two areas: „Aktualisieren“ (↻ and
 *   beside it the pin toggle „Ergebnis festhalten“) and „Prüfpunkt“ (on/off, its state, „bestätigen“ with who
 *   and when). Both switches act in every view; only the graph's lock stops them.
 * - `switchCheckpoint`, `switchHeld`, `useSwitchProblem`, `ConfirmCheckpointButton`: the one way to set a
 *   Prüfpunkt, to hold a result and to confirm, for „Eigenschaften“, the Baukasten's menu and the block's head.
 *
 * What is stale, unchecked or confirmed comes from `@lv-studio/app-state` (`runMarksOf`,
 * `refreshNode`, `setBlockFrozen` …) — never derived here. No class, no colour: the layout's CSS
 * reads the `data-node-*` and `data-run-progress` attributes.
 */
import {
  blockTextsMoved,
  confirmBlockCheckpoint,
  graphLockProblem,
  type RunMarks,
  refreshAll,
  refreshNode,
  runMarksOf,
  setBlockCheckpoint,
  setBlockFrozen,
  useGraphLock,
  useRunProgress,
  useStore,
  fingerprintFilesNow,
} from '@lv-studio/app-state';
import { definitionOf, INPUT_NODE_ID, innerWorkflow, instanceLabel, isBuilt, OUTPUT_NODE_ID, reportId, workflowAtPath } from '@lv-studio/workflow';
import { type SyntheticEvent, useMemo } from 'react';
import { type Data, useDesign } from '../controls/design.js';
import { PinSign } from './pin-sign.js';

/** Changed, unchecked and Prüfpunkte over every level, for the open track; and the texts by hand whose source moved. */
export function useRunMarks(): RunMarks {
  const workflow = useStore((s) => s.workflow);
  const run = useStore((s) => s.runFingerprints);
  const files = useStore(fingerprintFilesNow);
  const project = useStore((s) => s.project);
  const notes = useStore((s) => s.notes);
  // A text by hand whose source moved (NE16.6): the store's answer, beside the run's marks.
  const moved = useMemo(() => blockTextsMoved({ project, workflow, notes }), [project, workflow, notes]);
  return useMemo(() => {
    const marks = runMarksOf(workflow, run, files);
    return moved.size > 0 ? { ...marks, textMoved: moved } : marks;
  }, [workflow, run, files, moved]);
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

/** ↻ (or the pin), ◆ and „ungeprüft“ on a node of the Baukasten's level. */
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
          <PinSign />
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
 * Why the Prüfpunkt or „Ergebnis festhalten“ of a Baustein cannot be switched now: the graph's lock (its own
 * reason), or null. One answer for „Eigenschaften“ and the Baukasten's menu.
 */
export function useSwitchProblem(): string | null {
  return useGraphLock((g) => g.locked) ? graphLockProblem() : null;
}

/**
 * The one way to set or remove the Prüfpunkt of the block at `rid`, for „Eigenschaften“ and the Baukasten's menu
 * (`setBlockCheckpoint`); nothing while the graph is locked.
 */
export function switchCheckpoint(rid: string, on: boolean): void {
  if (graphLockProblem()) return;
  setBlockCheckpoint(rid, on);
}

/**
 * The one way to hold or release the result of the block at `rid` („Ergebnis festhalten“ / „Festhalten lösen“),
 * for „Eigenschaften“ and the Baukasten's menu (`setBlockFrozen`): a refusal (no result to hold yet) or the
 * outputs that could not be held are said through `say`; nothing while the graph is locked.
 */
export function switchHeld(
  rid: string,
  on: boolean,
  words: { freezeRefused: string; freezeLost: (ports: string) => string },
  say: (text: string) => void,
): void {
  if (graphLockProblem()) return;
  const r = setBlockFrozen(rid, on);
  if (r.refused) say(words.freezeRefused);
  else if (r.lost) say(words.freezeLost(r.lost.join(', ')));
}

/**
 * „bestätigen“ of an open Prüfpunkt: the same button, words and action (`confirmBlockCheckpoint`) in „Eigenschaften“
 * and in the head of the block's page. Confirming is the review the Prüfpunkt was set for, not a change of the
 * graph: the graph's lock does not stop it.
 */
export function ConfirmCheckpointButton({ rid, data }: { rid: string; data: Data }) {
  const { ui, texts } = useDesign();
  const t = texts.refresh;
  return (
    <ui.Button kind="haupt" label={t.confirmCheckpoint} data={data} onClick={() => confirmBlockCheckpoint(rid)}>
      {t.confirm}
    </ui.Button>
  );
}

/**
 * The area „Aktualisieren“: one row of ↻ — this Baustein updated now, the same action as ↻ on the node
 * (`refreshNode`, with what is stale before it), not a second path; the sign alone, its word (`refreshNow`) as
 * accessible name and tooltip — and directly beside it the pin toggle „Ergebnis festhalten“ (pressed =
 * festgehalten, said by its word, not by its look alone; what it does in its tooltip). ↻ is disabled while a run
 * goes, while the result is held, or when the block cannot run (`cannotRun`, the node's own reason): the reason
 * then stands as words under the row. The toggle is disabled only by the graph's lock, with the lock's reason.
 */
function RefreshRow({ id, rid, frozen, since, cannotRun }: { id: string; rid: string; frozen: boolean; since: string | null; cannotRun: string | null }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.refresh;
  const running = useRunProgress((s) => s.progress !== null);
  const locked = useSwitchProblem();
  const reason = frozen ? t.frozen : cannotRun;
  return (
    <div data-node-refresh-now={id}>
      <ui.Row kind="aktionen" data={{ 'data-node-refresh-row': id }}>
        <ui.Button
          tip={reason ?? undefined}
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
        <ui.Button
          label={t.freeze}
          pressed={frozen}
          tip={locked ?? (frozen ? t.freezeHintOn : t.freezeHint)}
          disabled={locked !== null}
          data={{ 'data-node-hold': frozen ? 'on' : 'off' }}
          onClick={() => switchHeld(rid, !frozen, t, services.reportMessage)}
        >
          <PinSign /> {frozen ? t.frozenWord : t.freeze}
        </ui.Button>
      </ui.Row>
      {reason ? (
        <p className={classes.quiet} data-node-refresh-now-reason="">
          {reason}
        </p>
      ) : null}
      {frozen && since ? (
        <p className={classes.quiet} data-node-frozen-since="" title={t.frozenSinceTip}>
          {t.frozenSince(when(since))}
        </p>
      ) : null}
      <RunProgressBar rid={rid} />
    </div>
  );
}

/**
 * In the node's window and in „Eigenschaften“ (in every view the same, 14 Dec 2026): two areas. „Aktualisieren“
 * — ↻ and beside it „Ergebnis festhalten“ (`RefreshRow`), since when it is held. „Prüfpunkt“ — the switch, its
 * state in words as the head of the block's page says it (from `useRunMarks()`), „ungeprüft“ when this block ran
 * behind an open one, and „bestätigen“. Both switches act wherever the block is chosen; only the graph's lock
 * stops them (`useSwitchProblem`). Not for Workflow nodes, IN or OUT. `cannotRun` is the node's reason it cannot
 * run, or null; `never`: a planned block, which never runs — no ↻ and nothing to hold, only `cannotRun` in words.
 *
 * Until 14 Dec 2026 „einfrieren“ was a lockable setting group (`refresh`) and the Prüfpunkt was set in the
 * Baukasten alone. A lock of that group kept in a file stays in `lockedSettings` as it came; nothing reads it.
 */
export function NodeRefreshSettings({
  id,
  cannotRun = null,
  never = false,
}: {
  id: string;
  cannotRun?: string | null;
  /** The block can never run (a planned one): no ↻, only `cannotRun` in words. */
  never?: boolean;
}) {
  const { ui, texts, classes } = useDesign();
  const t = texts.refresh;
  const path = useStore((s) => s.kitPath);
  const block = useStore((s) => workflowAtPath(s.workflow, s.kitPath).blocks.find((b) => b.id === id));
  const marks = useRunMarks();
  const locked = useSwitchProblem();
  if (!block || innerWorkflow(block) || block.definition === INPUT_NODE_ID || block.definition === OUTPUT_NODE_ID) return null;
  const rid = reportId(path, id);
  const cp = marks.checkpoints.get(rid);
  const confirmed = block.checkpoint?.confirmed;
  return (
    <>
      <section data-node-refresh-settings="" aria-label={t.settingsTitle}>
        <ui.Subheading>{t.settingsTitle}</ui.Subheading>
        {never && cannotRun ? (
          <p className={classes.quiet} data-node-refresh-now-reason="">
            {cannotRun}
          </p>
        ) : (
          <RefreshRow id={id} rid={rid} frozen={!!block.frozen} since={block.frozenOutput?.at ?? null} cannotRun={cannotRun} />
        )}
      </section>
      <section data-node-checkpoint-settings="" aria-label={t.checkpointTitle}>
        <ui.Subheading>{t.checkpointTitle}</ui.Subheading>
        <ui.Switch
          on={!!block.checkpoint}
          label={t.checkpoint}
          field="checkpoint"
          tip={locked ?? t.checkpointHint}
          disabled={locked !== null}
          onSwitch={() => switchCheckpoint(rid, !block.checkpoint)}
        />
        {cp ? (
          <p
            className={cp === 'open' ? classes.strong : classes.quiet}
            data-node-checkpoint-state={cp}
            title={cp === 'confirmed' && confirmed ? t.confirmedBy(confirmed.by, when(confirmed.at)) : cp === 'open' ? t.checkpointOpen : t.checkpointConfirmed}
          >
            {cp === 'open' ? `${t.checkpointSign} ${t.checkpointOpenWord}` : `${t.checkpointConfirmedSign} ${t.checkpointConfirmedWord}`}
          </p>
        ) : null}
        {cp === 'confirmed' && confirmed ? (
          <p className={classes.quiet} data-node-checkpoint-by="">
            {t.confirmedBy(confirmed.by, when(confirmed.at))}
          </p>
        ) : null}
        {marks.unchecked.has(rid) ? (
          <p data-node-checkpoint-unchecked="" title={t.uncheckedTitle}>
            {t.unchecked}
          </p>
        ) : null}
        {cp === 'open' ? <ConfirmCheckpointButton rid={rid} data={{ 'data-node-confirm': id }} /> : null}
      </section>
    </>
  );
}
