/**
 * The head line of every block's page (NF5a, Befund 19), right under the page's heading: the
 * block's state as a word (with its sign), ↻ that updates it now, and — while its Prüfpunkt is open —
 * ◆ with „bestätigen“, the visible way to the review (Bauauftrag NF, section E: „ein sichtbarer Weg zur
 * Prüfung, der nicht tief in den Eigenschaften liegt“). No sentence: a reason stands in the tooltip.
 * „Eigenschaften“ keeps its own areas „Aktualisieren“ and „Prüfpunkt“ (`NodeRefreshSettings`); „bestätigen“ is
 * the same button there and here (`ConfirmCheckpointButton`). A held result („Ergebnis festhalten“) shows the
 * pin with „festgehalten“.
 *
 * Every answer is an authority's: the state is `nodeState()` of the block's level (as on the node in the
 * Baukasten), the Prüfpunkt and „ungeprüft“ come from `useRunMarks()`, ↻ is `refreshNode` (the one path,
 * with what is stale before it), „bestätigen“ is `confirmBlockCheckpoint` (`ConfirmCheckpointButton`). Nothing is derived here.
 *
 * Like every shared part it writes no class of its own, no colour and no word: the words are the Design's
 * (`texts.refresh`, `texts.node`), the look the layout's, by attribute: `data-block-head` (the block's
 * report id) with `data-state` (its stage), `data-block-head-name` (the slot for a page that names the
 * block itself), `data-block-head-state`, `data-block-head-stale` (beside another state), `data-block-head-frozen`, `data-block-head-refresh`,
 * `data-block-head-checkpoint` (`open`/`confirmed`), `data-block-head-confirm`, `data-block-head-unchecked`.
 */
import {
  type NodeState,
  nodeState,
  refreshNode,
  useRunProgress,
  useStore,
} from '@lv-studio/app-state';
import {
  blockAt,
  INPUT_NODE_ID,
  innerWorkflow,
  OUTPUT_NODE_ID,
  workflowAtPath,
} from '@lv-studio/workflow';
import { type ReactNode, useMemo } from 'react';
import { useDesign } from '../controls/design.js';
import { reasonOf, useRunBase } from './node.js';
import { PinSign } from './pin-sign.js';
import { ConfirmCheckpointButton, RunProgressBar, staleIn, useRunMarks } from './refresh.js';

const when = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
};

/** The state of the block at report id `rid`, on its own level: what its node in the Baukasten shows. */
export function useBlockState(rid: string): NodeState | null {
  const root = useStore((s) => s.workflow);
  const report = useStore((s) => s.runReport);
  const base = useRunBase();
  const marks = useRunMarks();
  return useMemo(() => {
    const parts = rid.split('/');
    const id = parts.at(-1);
    if (!id) return null;
    const path = parts.slice(0, -1);
    const level = workflowAtPath(root, path);
    if (!level.blocks.some((b) => b.id === id)) return null;
    return nodeState({ workflow: level, report, path, state: base, marks }, id);
  }, [root, report, base, marks, rid]);
}

/**
 * The head line of the page of the block at report id `rid`. `children` stand first (a page that names the
 * block itself: the general page's name and Art). `refresh={false}` leaves ↻ to a line of the page's own
 * (the main LV's „nicht aktuell“ with its ↻ and „LV erzeugen“): then the head shows only while a Prüfpunkt
 * asks for its review. Nothing for IN, OUT, a Workflow node or a block that is not in the graph.
 */
export function BlockHead({
  rid,
  children,
  refresh = true,
}: {
  rid: string;
  children?: ReactNode;
  refresh?: boolean;
}) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.refresh;
  const n = texts.node;
  const block = useStore((s) => blockAt(s.workflow, rid));
  const z = useBlockState(rid);
  const running = useRunProgress((s) => s.progress !== null);
  const marks = useRunMarks();
  if (
    !block ||
    !z ||
    block.definition === INPUT_NODE_ID ||
    block.definition === OUTPUT_NODE_ID ||
    innerWorkflow(block)
  )
    return null;
  const cp = z.checkpoint;
  if (!refresh && cp !== 'open') return null;
  const planned = z.stage === 'geplant';
  const frozen = !!block.frozen;
  // ↻ cannot help a block whose result is held or one whose input is not wired; another error may go with a new run.
  const reason = frozen ? t.frozen : z.error?.kind === 'eingangFehlt' ? reasonOf(z, n) : null;
  // „nicht aktuell“ said beside another state that wins on the node (an error of the last run).
  const staleToo = z.stage !== 'veraltet' && staleIn(marks, rid);
  const sign = n.sign[z.stage];
  const confirmed = block.checkpoint?.confirmed;
  return (
    <div data-block-head={rid} data-state={z.stage} role="group" aria-label={t.headLabel}>
      {children ? <span data-block-head-name="">{children}</span> : null}
      <span
        className={z.stage === 'fehler' || z.stage === 'veraltet' ? classes.strong : undefined}
        data-block-head-state={z.stage}
        title={reasonOf(z, n) || undefined}
      >
        {`${sign ? `${sign} ` : ''}${n.tier[z.stage] ?? z.stage}`}
      </span>
      {staleToo ? (
        <span className={classes.strong} data-block-head-stale="" title={t.staleTitle}>
          {`${t.refreshSign} ${t.stale}`}
        </span>
      ) : null}
      {frozen ? (
        <span data-block-head-frozen="" title={t.frozen}>
          <PinSign /> {t.frozenWord}
        </span>
      ) : null}
      {/* A planned block never runs: no ↻ that could never act (its state says „geplant“). */}
      {refresh && !planned ? (
        <ui.Button
          tip={reason ?? undefined}
          label={t.refreshNow}
          disabled={running || reason !== null}
          data={{ 'data-block-head-refresh': rid }}
          onClick={() => {
            if (useRunProgress.getState().progress) return;
            void refreshNode(rid).catch((error: unknown) =>
              services.reportMessage(error instanceof Error ? error.message : String(error)),
            );
          }}
        >
          {t.refreshSign}
        </ui.Button>
      ) : null}
      {cp ? (
        <span
          data-block-head-checkpoint={cp}
          className={cp === 'open' ? classes.strong : classes.quiet}
          title={
            cp === 'confirmed' && confirmed
              ? t.confirmedBy(confirmed.by, when(confirmed.at))
              : cp === 'open'
                ? t.checkpointOpen
                : t.checkpointConfirmed
          }
        >
          {cp === 'open'
            ? `${t.checkpointSign} ${t.checkpointOpenWord}`
            : `${t.checkpointConfirmedSign} ${t.checkpointConfirmedWord}`}
        </span>
      ) : null}
      {cp === 'open' ? <ConfirmCheckpointButton rid={rid} data={{ 'data-block-head-confirm': rid }} /> : null}
      {z.unchecked ? (
        <span data-block-head-unchecked="" title={t.uncheckedTitle}>
          {t.unchecked}
        </span>
      ) : null}
      <RunProgressBar rid={rid} />
    </div>
  );
}
