/**
 * Mengen zuordnen (MZU) as a shared page: which calculated quantity each position of
 * the Positionsliste takes. The block's runner (`assign-quantities` in packages/app-state/src/runners.ts,
 * `assignQuantities` in packages/core) decides everything; this part only shows what arrived and what
 * the last run made of it, and writes the planner's choice into the block config — `assignments`
 * (list key → one or several calculated keys, a sum) and `open` (list key → why no quantity) — through
 * `setBlockConfig`, then recalculates as every setting does.
 *
 * Never guessed: a calculated position with the same key is the block's own default and is marked
 * „gleicher Schlüssel“; one in another unit is shown and not offered (14,50 m² are not 14,50 m).
 */
import { arrivedAt, type AssignedQuantitiesFindings, useStore } from '@lv-studio/app-state';
import type { GenerationResult } from '@lv-studio/core';
import { hasQuantityAndPrice, type Position } from '@lv-studio/lv-model';
import type { PositionProposal, ProposalResult } from '@lv-studio/module-api';
import { blockAt } from '@lv-studio/workflow';
import { useMemo, useState } from 'react';
import { useDesign } from '../controls/design.js';

const st = () => useStore.getState();
const sameUnit = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const number = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 3 });

/** The planner's assignment of one list key, as the runner reads it: one key, several, or none. */
function keysOf(v: unknown): string[] | null {
  if (typeof v === 'string') return [v];
  if (Array.isArray(v) && v.length > 0 && v.every((x) => typeof x === 'string'))
    return v as string[];
  return null;
}

function recordOf(v: unknown): Record<string, unknown> {
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** The page; `block` is the report id of the „Mengen zuordnen“ block it was opened for. */
export function AssignQuantitiesPage({ block }: { block?: string }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.trackPages.assign;
  const root = useStore((s) => s.workflow);
  const outputs = useStore((s) => s.runReport?.outputs);
  const config = useStore((s) => (block ? blockAt(s.workflow, block)?.config : undefined));
  const [chosen, setChosen] = useState<string | null>(null);
  const [reason, setReason] = useState('');

  const arrived = useMemo(
    () => (block ? arrivedAt(root, outputs, block) : {}),
    [root, outputs, block],
  );
  const own = block ? outputs?.get(block) : undefined;
  const list = useMemo(() => {
    const seen = new Set<string>();
    const rows: Position[] = [];
    for (const l of (arrived.lv ?? []) as GenerationResult[]) {
      for (const p of l.positions ?? []) {
        if (seen.has(p.key) || p.flags.isRemoved || !hasQuantityAndPrice(p)) continue;
        seen.add(p.key);
        rows.push(p);
      }
    }
    return rows;
  }, [arrived]);
  const calculated = useMemo(() => {
    const byKey = new Map<string, PositionProposal>();
    for (const r of (arrived.positions ?? []) as ProposalResult[])
      for (const p of r.proposals ?? []) if (!byKey.has(p.key)) byKey.set(p.key, p);
    return [...byKey.values()];
  }, [arrived]);

  if (!block) return <p className={classes.quiet}>{t.noBlock}</p>;
  const plainId = block.split('/').at(-1) as string;
  const assignments = recordOf(config?.assignments);
  const open = recordOf(config?.open);
  const payload = ((own?.findings ?? []) as AssignedQuantitiesFindings[]).find(
    (f) => f?.kind === 'mengen-zuordnen',
  );
  const result = new Map(
    ((own?.lv ?? []) as GenerationResult[])
      .flatMap((l) => l.positions ?? [])
      .map((p) => [p.key, p]),
  );
  const byKey = new Map(calculated.map((p) => [p.key, p]));

  /** What a list position takes: the planner's keys, else the same key (the block's default). */
  const takes = (p: Position): { keys: string[]; preset: boolean } => {
    const planned = keysOf(assignments[p.key]);
    if (planned) return { keys: planned, preset: false };
    return byKey.has(p.key) ? { keys: [p.key], preset: true } : { keys: [], preset: false };
  };
  const write = (key: string, next: { keys?: string[] | null; reason?: string | null }) => {
    const a = { ...assignments };
    const o = { ...open };
    if (next.keys !== undefined) {
      if (next.keys === null || next.keys.length === 0) delete a[key];
      else a[key] = next.keys.length === 1 ? next.keys[0] : next.keys;
      // An assignment wins over an open reason in the runner; keep the config saying one thing.
      if (next.keys && next.keys.length > 0) delete o[key];
    }
    if (next.reason !== undefined) {
      if (next.reason === null || next.reason.trim() === '') delete o[key];
      else {
        o[key] = next.reason.trim();
        delete a[key];
      }
    }
    st().setBlockConfig(plainId, { assignments: a, open: o });
    void services.recalculate();
  };

  const findings = payload?.findings ?? [];
  const without = findings.filter((f) => f.kind === 'menge-ohne-position');
  const rowNotes = (key: string) =>
    findings.filter(
      (f) => f.at.positionKey === key && f.kind !== 'menge-ohne-position' && f.role !== 'fehlt',
    );
  const editing = chosen ? list.find((p) => p.key === chosen) : undefined;

  const stateOf = (p: Position) => {
    const reasonText = typeof open[p.key] === 'string' ? (open[p.key] as string) : null;
    const { keys, preset } = takes(p);
    if (reasonText !== null && !keysOf(assignments[p.key]))
      return <span data-mzu-zustand="offen">{t.openWith(reasonText)}</span>;
    if (keys.length === 0)
      return (
        <span data-mzu-zustand="keine" className={classes.strong}>
          {t.none}
        </span>
      );
    const names = keys.map((k) => byKey.get(k)?.shortText || k).join(' + ');
    return (
      <span data-mzu-zustand={preset ? 'gleich' : 'zugeordnet'}>
        {names}
        {preset ? (
          <span className={`${classes.quiet} ${classes.small}`}>{` · ${t.sameKey}`}</span>
        ) : null}
      </span>
    );
  };
  const quantityOf = (p: Position) => {
    const r = result.get(p.key);
    if (!r || r.quantityMissing === true) return <span className={classes.quiet}>{t.missing}</span>;
    return number(r.source.quantity);
  };

  return (
    <ui.Section title={t.title} lead={t.lead} data={{ 'data-mzu': String(list.length) }}>
      {payload ? (
        <p className={classes.strong} data-mzu-zahl={`${payload.assigned}/${payload.total}`}>
          {t.count(payload.assigned, payload.total)}
        </p>
      ) : (
        <p className={classes.quiet}>{t.notRun}</p>
      )}
      {list.length === 0 ? (
        <p className={classes.quiet}>{t.noList}</p>
      ) : (
        <div data-mzu-liste="">
          <ui.Table
            columns={[
              { key: 'oz', label: t.columns.oz },
              { key: 'text', label: t.columns.text },
              { key: 'unit', label: t.columns.unit },
              { key: 'quantity', label: t.columns.quantity, count: true },
              { key: 'takes', label: t.columns.takes },
              { key: 'actions', label: t.columns.actions },
            ]}
            rows={list.map((p) => ({
              key: p.key,
              cells: {
                oz: p.oz,
                text: (
                  <>
                    {p.source.shortText}
                    {rowNotes(p.key).map((f) => (
                      <span
                        key={f.kind}
                        data-mzu-hinweis={f.kind}
                        className={`${classes.small} ${classes.warning}`}
                      >{` · ${f.text}`}</span>
                    ))}
                  </>
                ),
                unit: p.unit || <span className={classes.quiet}>{t.missing}</span>,
                quantity: quantityOf(p),
                takes: stateOf(p),
                actions: (
                  <ui.Button
                    label={t.editFor(p.oz)}
                    pressed={chosen === p.key}
                    data={{ 'data-mzu-bearbeiten': p.key }}
                    onClick={() => {
                      setChosen(chosen === p.key ? null : p.key);
                      setReason(typeof open[p.key] === 'string' ? (open[p.key] as string) : '');
                    }}
                  >
                    {t.edit}
                  </ui.Button>
                ),
              },
            }))}
          />
        </div>
      )}
      {editing ? (
        <div data-mzu-editor={editing.key}>
          <ui.Subheading>
            {t.editorTitle(editing.oz, editing.source.shortText, editing.unit)}
          </ui.Subheading>
          {(() => {
            const { keys, preset } = takes(editing);
            const fitting = calculated.filter((c) => sameUnit(c.unit, editing.unit));
            const other = calculated.filter((c) => !sameUnit(c.unit, editing.unit));
            const toggle = (k: string) =>
              write(editing.key, {
                keys: keys.includes(k) ? keys.filter((x) => x !== k) : [...keys, k],
              });
            return (
              <>
                {fitting.length === 0 ? (
                  <p className={classes.quiet}>{t.noFitting(editing.unit)}</p>
                ) : (
                  <>
                    <p className={`${classes.quiet} ${classes.small}`}>{t.tickLead}</p>
                    <div data-mzu-wahl="">
                      <ui.Row kind="auswahl">
                        {fitting.map((c) => (
                          <ui.Tick
                            key={c.key}
                            label={`${c.shortText || c.key} · ${c.mengeFehlt ? t.missing : `${number(c.quantity)} ${c.unit}`}${preset && c.key === editing.key ? ` · ${t.sameKey}` : ''}`}
                            on={keys.includes(c.key)}
                            onSwitch={() => toggle(c.key)}
                          />
                        ))}
                      </ui.Row>
                    </div>
                  </>
                )}
                {other.length > 0 ? (
                  <p
                    className={`${classes.quiet} ${classes.small}`}
                    data-mzu-andere-einheit={other.length}
                  >
                    {t.otherUnit(
                      other.map((c) => `${c.shortText || c.key} (${c.unit || '–'})`).join(', '),
                    )}
                  </p>
                ) : null}
                <ui.Input
                  label={t.reason}
                  placeholder={t.reasonPlaceholder}
                  value={reason}
                  onChange={setReason}
                  wide
                  onDone={() => write(editing.key, { reason })}
                />
                <ui.Row kind="aktionen">
                  <ui.Button
                    data={{ 'data-mzu-offen': editing.key }}
                    disabled={reason.trim() === ''}
                    onClick={() => write(editing.key, { reason })}
                  >
                    {t.setOpen}
                  </ui.Button>
                  <ui.Button
                    data={{ 'data-mzu-loesen': editing.key }}
                    onClick={() => {
                      setReason('');
                      write(editing.key, { keys: null, reason: null });
                    }}
                  >
                    {t.release}
                  </ui.Button>
                </ui.Row>
              </>
            );
          })()}
        </div>
      ) : null}
      {without.length > 0 ? (
        <div data-mzu-ohne-position={without.length}>
          <ui.Subheading>{t.withoutPosition(without.length)}</ui.Subheading>
          <ul>
            {without.map((f) => (
              <li key={f.at.positionKey}>
                {f.text}{' '}
                <span className={`${classes.quiet} ${classes.small}`}>
                  {f.evidence.map((e) => `${e.label}: ${e.value}`).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </ui.Section>
  );
}
