/**
 * Schätzpreise bestätigen as shared parts: the list on the Schätzpreise page
 * with a box per row (Umschalt-Klick for a range, „alle auswählen“), „Auswahl bestätigen“, „alle n
 * bestätigen“ and „Bestätigung zurücknehmen“, then „Schätzpreise übernehmen“ (the confirmed ones into
 * the LV as EPs by hand, NB4.5); the mark beside a Schätzpreis in an LV; the count for a foot or a
 * summary.
 *
 * The parts only read and call: which price is a Schätzpreis and whether its confirmation holds are
 * `@lv-studio/app-state`'s answers (`estimate-marks.ts`). Like every shared part they write no class
 * and no colour; an unconfirmed Schätzpreis is italic (`<i>`) with the words „geschätzt, unbestätigt“,
 * a confirmed one quiet with „geschätzt ✓“ — never colour alone. The tick ☐/☑ stands for the word
 * „bestätigen“ here already (Haken statt Wort).
 */
import {
  adoptEstimatedPrices,
  confirmEstimatedPrices,
  type EstimateMark,
  type EstimateRow,
  estimateAdoption,
  estimatedPricesOf,
  estimateRows,
  lvEstimates,
  mainLvEstimates,
  openEstimateCount,
  revokeEstimatedPrices,
  useStore,
} from '@lv-studio/app-state';
import { fmt } from '@lv-studio/lv-model';
import { type MouseEvent as ReactMouseEvent, type ReactNode, type SyntheticEvent, useMemo, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';

const when = (iso: string): string => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' });
};

/** The Schätzpreis of a position in the main LV (the project's LV), if it is one. */
export function useMainEstimate(positionKey: string): EstimateMark | undefined {
  return useStore((s) => mainLvEstimates(s).get(positionKey));
}

/** The Schätzpreise of an LV: the LV an LVZ gave (report id `block`), else the main LV. */
export function useEstimates(block?: string): Map<string, EstimateMark> {
  return useStore((s) => (block ? lvEstimates(s, block) : mainLvEstimates(s)));
}

/**
 * The words beside a Schätzpreis in an LV: „geschätzt, unbestätigt“ or „geschätzt ✓“; `short` (an LV
 * grid's narrow EP column) „geschätzt ☐“, the full words in the tooltip. Nothing for another price.
 */
export function EstimateNote({ mark, short }: { mark: EstimateMark | undefined; short?: boolean }) {
  const { texts, classes } = useDesign();
  const t = texts.estimates;
  if (!mark) return null;
  if (mark.state === 'open') {
    return (
      <span className={classes.small} data-estimate="open" title={t.openTitle(mark.blockName)}>
        {' '}
        <i>{short ? t.openShort : t.open}</i>
      </span>
    );
  }
  const c = mark.confirmed;
  return (
    <span
      className={`${classes.small} ${classes.quiet}`}
      data-estimate="confirmed"
      title={c ? t.confirmedTitle(mark.blockName, c.by, when(c.at)) : undefined}
    >
      {' '}
      {t.confirmed}
    </span>
  );
}

/**
 * A price as an LV cell shows it: italic while it is an unconfirmed Schätzpreis, with its words.
 * `note={false}`: the words stand elsewhere in the row (Reiter's status column), the price keeps a tooltip.
 */
export function EstimatePrice({
  value,
  mark,
  short,
  note = true,
}: {
  value: ReactNode;
  mark: EstimateMark | undefined;
  short?: boolean;
  note?: boolean;
}) {
  const { texts } = useDesign();
  return (
    <>
      {mark?.state === 'open' ? (
        <i
          data-estimate-price="open"
          title={note ? undefined : texts.estimates.openTitle(mark.blockName)}
        >
          {value}
        </i>
      ) : (
        value
      )}
      {note ? <EstimateNote mark={mark} {...(short ? { short } : {})} /> : null}
    </>
  );
}

/** „n Schätzpreise unbestätigt“ for a foot or a summary; nothing when none is open. */
export function EstimateCount({ block }: { block?: string }) {
  const { texts, classes } = useDesign();
  const n = useStore((s) => openEstimateCount(block ? lvEstimates(s, block) : mainLvEstimates(s)));
  if (n === 0) return null;
  return (
    <span className={classes.strong} data-estimates-open={n}>
      {texts.estimates.openCount(n)}
    </span>
  );
}

/** The export's Hinweis: unconfirmed Schätzpreise in the LV; it stops nothing. */
export function EstimateExportHint() {
  const { texts, classes } = useDesign();
  const n = useStore((s) => openEstimateCount(mainLvEstimates(s)));
  if (n === 0) return null;
  return (
    <p className={classes.strong} data-export-estimates={n} title={texts.estimates.exportTip}>
      {texts.estimates.openCount(n)}
    </p>
  );
}

const range = (r: EstimateRow, missing: string) =>
  r.min === null || r.max === null
    ? missing
    : r.min === r.max
      ? fmt(r.min)
      : `${fmt(r.min)} – ${fmt(r.max)}`;

/**
 * The proposals of a Schätzpreise block (report id `block`, else the last one that ran) to confirm:
 * a box per row to select, Umschalt-Klick for a range, and a tick ☐/☑ per row that confirms or takes
 * back that one row.
 */
export function EstimateConfirm({ block }: { block?: string }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.estimates;
  const payload = useStore((s) => estimatedPricesOf(s, block));
  const workflow = useStore((s) => s.workflow);
  const positions = useStore((s) => s.project?.positions);
  const rows = useMemo(() => estimateRows(workflow, payload), [workflow, payload]);
  // What „Schätzpreise übernehmen“ would take now: the confirmed ones, never over an EP by hand; and
  // which rows are in the LV already as their EP by hand (the engine's `done`, by OZ): they say „übernommen“.
  const adoption = useMemo(() => estimateAdoption(workflow, payload, positions ?? []), [workflow, payload, positions]);
  const adoptable = adoption.take.length;
  const adopted = new Set(adoption.done);
  const [said, setSaid] = useState<{ block: string | undefined; text: string } | null>(null);
  const [picked, setPicked] = useState<{ block: string | undefined; keys: ReadonlySet<string> }>({
    block,
    keys: new Set(),
  });
  const anchor = useRef<number | null>(null);
  const shift = useRef(false);
  // A selection belongs to its block: another block's page starts empty.
  const selected = picked.block === block ? picked.keys : new Set<string>();
  const choosable = rows.filter((r) => r.state !== null);
  if (!payload) {
    return (
      <ui.Section title={t.title} data={{ 'data-estimate-confirm': '' }}>
        <p className={classes.quiet} title={t.notRunTip}>
          {t.notRun}
        </p>
      </ui.Section>
    );
  }
  const keep = (keys: ReadonlySet<string>) => setPicked({ block, keys });
  const toggle = (i: number) => {
    const row = rows[i];
    if (!row || row.state === null) return;
    const on = !selected.has(row.positionKey);
    const next = new Set(selected);
    if (shift.current && anchor.current !== null) {
      const [from, to] = anchor.current < i ? [anchor.current, i] : [i, anchor.current];
      for (const r of rows.slice(from, to + 1))
        if (r.state !== null) on ? next.add(r.positionKey) : next.delete(r.positionKey);
    } else if (on) next.add(row.positionKey);
    else next.delete(row.positionKey);
    anchor.current = i;
    keep(next);
  };
  const allPicked = choosable.length > 0 && choosable.every((r) => selected.has(r.positionKey));
  const pickedRows = choosable.filter((r) => selected.has(r.positionKey));
  const toConfirm = pickedRows.filter((r) => r.state === 'open');
  const toRevoke = pickedRows.filter((r) => r.state === 'confirmed');
  const open = choosable.filter((r) => r.state === 'open');
  const confirm = (keys: readonly string[]) => {
    const n = confirmEstimatedPrices(block, keys);
    if (n > 0) services.reportMessage(t.confirmedCount(n));
    keep(new Set());
  };
  // The confirmed prices into the LV as EPs by hand; an edit of the LV recalculates at once.
  const adopt = () => {
    const r = adoptEstimatedPrices(block);
    const text = r.ok ? r.text : r.grund;
    services.reportMessage(text);
    setSaid({ block, text });
    if (r.ok) void services.recalculate();
  };
  const revoke = (keys: readonly string[]) => {
    const n = revokeEstimatedPrices(block, keys);
    if (n > 0) services.reportMessage(t.revokedCount(n));
    keep(new Set());
  };
  const noteShift = (e: SyntheticEvent) => {
    shift.current = (e.nativeEvent as MouseEvent).shiftKey === true;
  };
  // A click anywhere in a row (not on its box, tick or link) selects it like its box, Umschalt too.
  const rowClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const at = e.target as HTMLElement;
    if (at.closest('button, input, a, label, select')) return;
    const key = at.closest('tr')?.querySelector('[data-estimate-pick]')?.getAttribute('data-estimate-pick');
    const i = rows.findIndex((r) => r.positionKey === key);
    if (i < 0) return;
    shift.current = e.shiftKey;
    toggle(i);
  };
  return (
    <ui.Section
      title={t.title}
      data={{ 'data-estimate-confirm': payload.block ?? '' }}
    >
      <ui.Row kind="aktionen">
        <ui.Tick
          label={t.selectAll}
          on={allPicked}
          onSwitch={() =>
            keep(allPicked ? new Set() : new Set(choosable.map((r) => r.positionKey)))
          }
        />
        <ui.Button
          kind="haupt"
          disabled={toConfirm.length === 0}
          onClick={() => confirm(toConfirm.map((r) => r.positionKey))}
          data={{ 'data-estimate-confirm-selection': '' }}
        >
          {t.confirmSelection(toConfirm.length)}
        </ui.Button>
        <ui.Button
          disabled={open.length === 0}
          onClick={() => confirm(open.map((r) => r.positionKey))}
          data={{ 'data-estimate-confirm-all': '' }}
        >
          {t.confirmAll(open.length)}
        </ui.Button>
        <ui.Button
          kind="link"
          disabled={toRevoke.length === 0}
          onClick={() => revoke(toRevoke.map((r) => r.positionKey))}
          data={{ 'data-estimate-revoke': '' }}
        >
          {t.revokeSelection(toRevoke.length)}
        </ui.Button>
        <span className={`${classes.quiet} ${classes.small}`} title={t.shiftHint}>
          {t.selected(selected.size)}
        </span>
      </ui.Row>
      <ui.Row kind="aktionen">
        <ui.Button
          kind="haupt"
          disabled={adoptable === 0}
          onClick={adopt}
          data={{ 'data-estimate-adopt': String(adoptable) }}
        >
          {t.adopt(adoptable)}
        </ui.Button>
      </ui.Row>
      {said && said.block === block ? (
        <p className={classes.strong} data-estimate-adopted="">
          {said.text}
        </p>
      ) : null}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the box in each row is the way by keyboard; the row click is a shortcut */}
      <div data-estimate-row-click="" onClick={rowClick}>
        <ui.Table
          data={{ 'data-estimate-rows': '' }}
          columns={[
            { key: 'pick', label: t.columns.pick },
            { key: 'oz', label: t.columns.oz },
            { key: 'shortText', label: t.columns.shortText },
            { key: 'unit', label: t.columns.unit },
            { key: 'price', label: t.columns.price, count: true },
            { key: 'range', label: t.columns.range, count: true },
            { key: 'state', label: t.columns.state },
            { key: 'reason', label: t.columns.reason },
          ]}
          rows={rows.map((r, i) => ({
            key: r.positionKey,
            cells: {
              pick:
                r.state === null ? null : (
                  <span data-estimate-pick={r.positionKey} onClickCapture={noteShift}>
                    <ui.Tick
                      onlyBox
                      label={t.selectRow(r.oz)}
                      on={selected.has(r.positionKey)}
                      onSwitch={() => toggle(i)}
                    />
                  </span>
                ),
              oz: r.oz,
              shortText: r.shortText,
              unit: r.unit ?? '',
              price:
                r.unitPrice === null ? (
                  <span className={classes.quiet}>{t.noProposal}</span>
                ) : r.state === 'open' ? (
                  <i>{fmt(r.unitPrice)} €</i>
                ) : (
                  `${fmt(r.unitPrice)} €`
                ),
              range: <span className={classes.quiet}>{range(r, '—')}</span>,
              state:
                r.state === null ? null : (
                  <span data-estimate-state={r.state}>
                    <ui.Button
                      kind="link"
                      label={r.state === 'open' ? t.tickConfirm(r.oz) : t.tickRevoke(r.oz)}
                      onClick={() =>
                        r.state === 'open' ? confirm([r.positionKey]) : revoke([r.positionKey])
                      }
                      data={{ 'data-estimate-tick': r.positionKey }}
                    >
                      {r.state === 'open' ? t.tickOpen : t.tickConfirmed}
                    </ui.Button>{' '}
                    {r.state === 'open' ? (
                      <i>{t.open}</i>
                    ) : (
                      <span className={classes.quiet}>
                        {t.confirmed}
                        {adopted.has(r.oz) ? (
                          <>
                            {' · '}
                            <b data-estimate-taken={r.positionKey}>{t.taken}</b>
                          </>
                        ) : null}
                        {r.confirmed ? (
                          <span className={classes.small}>
                            {' '}
                            · {t.confirmedBy(r.confirmed.by, when(r.confirmed.at))}
                          </span>
                        ) : null}
                      </span>
                    )}
                  </span>
                ),
              reason: <span className={`${classes.quiet} ${classes.small}`}>{r.reason}</span>,
            },
          }))}
        />
      </div>
    </ui.Section>
  );
}
