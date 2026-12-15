/**
 * The Stände of an LV on screen (NE9, decision 0071), for the LV block at report id `block`:
 *
 * - `LvStandsArea`: in the bar of the LV grid (NF5f) what is new, changed, gone since the last Stand (in
 *   words), „Stand sichern“ and „Stände (n)“; above the table, only while opened, the name of a new Stand
 *   or the list of Stände (name, moment, how it arose, „ansehen“, two ticked to compare; no title and no lead,
 *   NF8b: the pressed „Stände (n)“ names it); in place of the LV a Stand looked at (read only, said in the
 *   word „nur ansehen“, what a Stand is in its tooltip) or two Stände compared.
 *
 * Every answer comes from the engine (`standsOfBlock`, `lvChangesNow`, `compareStands`); nothing is
 * compared here. Like every shared part it writes no class and no colour: the layout draws
 * `data-lv-stands-bar` (with `data-lv-stands-against`, `data-lv-stands-counts`, `data-lv-stands-save-open`,
 * `data-lv-stands-open`), `data-lv-stands`, `data-lv-stands-save`, `data-lv-stands-list`,
 * `data-lv-stand` (with `data-lv-stand-origin`), `data-lv-stand-view`, `data-lv-stand-compare` and
 * `data-lv-stand-diff` (the pair's status).
 */
import { lvChangesNow, lvPreview, type Preview, useStore } from '@lv-studio/app-state';
import type { LvStand } from '@lv-studio/lv-model';
import {
  compareStands,
  differenceWords,
  type PositionBrief,
  positionOfStand,
  standMoment,
  standsOfBlock,
} from '@lv-studio/lv-vergleich';
import { type ReactNode, useMemo, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { GridBarItems } from '../controls/grid-bar.js';
import { LvPreview } from './file-preview.js';

type Shown =
  | { kind: 'lv' }
  | { kind: 'stand'; id: string }
  | { kind: 'compare'; a: string; b: string };

const number = (n: number) => n.toLocaleString('de-DE', { maximumFractionDigits: 3 });
const money = (n: number) =>
  n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The Stände of the LV block `block`, oldest first, read from the open project. */
function useStands(block: string): LvStand[] {
  const stands = useStore((s) => s.project?.lvStands);
  return useMemo(() => standsOfBlock(stands, block), [stands, block]);
}

/**
 * In the bar, against the last Stand: what is new, changed, gone, in words („seit Stand: 1 geändert“); the
 * Stand's name, moment and origin in the tooltip. Nothing while the LV has no Stand (NF5f: no sentence).
 */
function AgainstLine({ block }: { block: string }) {
  const { texts, classes } = useDesign();
  const t = texts.lvStands;
  const project = useStore((s) => s.project);
  const workflow = useStore((s) => s.workflow);
  const runReport = useStore((s) => s.runReport);
  const c = useMemo(
    () => lvChangesNow({ project, workflow, runReport }, block),
    [project, workflow, runReport, block],
  );
  if (!c) return null;
  const counts = t.counts(c.counts.neu, c.counts.geaendert, c.counts.weg);
  const gone = c.gone.map((p) => `${p.oz} ${p.shortText}`).join('; ');
  const against = t.against(c.stand.name, standMoment(c.stand.at), t.origin[c.stand.origin] ?? c.stand.origin);
  return (
    <span data-lv-stands-against={c.stand.id} role="status" title={against}>
      {`${t.since} `}
      {counts ? (
        <span
          className={classes.strong}
          data-lv-stands-counts=""
          title={gone ? `${against} ${t.goneTitle(gone)}` : undefined}
        >
          {counts}
        </span>
      ) : (
        <span data-lv-stands-counts="">{t.unchanged}</span>
      )}
    </span>
  );
}

/** „Stand sichern“: a name, then „Sichern“; the answer goes to the status line. */
function SaveStand({ block, onDone }: { block: string; onDone: () => void }) {
  const { ui, texts, services } = useDesign();
  const t = texts.lvStands;
  const [name, setName] = useState('');
  const save = () => {
    const r = useStore.getState().lvStandSave(name, block);
    services.reportMessage(r.ok ? r.text : r.reason);
    if (r.ok) onDone();
  };
  return (
    <ui.Row kind="aktionen" data={{ 'data-lv-stands-save': '' }}>
      <ui.Input
        label={t.nameLabel}
        value={name}
        placeholder={t.namePlaceholder}
        onChange={setName}
        onEnter={save}
        fokus
      />
      <ui.Button
        kind="haupt"
        disabled={name.trim() === ''}
        onClick={save}
        data={{ 'data-lv-stands-save-now': '' }}
      >
        {t.saveNow}
      </ui.Button>
      <ui.Button kind="link" onClick={onDone}>
        {t.cancel}
      </ui.Button>
    </ui.Row>
  );
}

/** The list of Stände: name, moment, how it arose, „ansehen“, a tick to compare; no heading (the pressed button names it). */
function StandList({ stands, show }: { stands: readonly LvStand[]; show: (s: Shown) => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.lvStands;
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id].slice(-2)));
  const two = picked.length === 2;
  const ordered = [...picked].sort(
    (x, y) => stands.findIndex((s) => s.id === x) - stands.findIndex((s) => s.id === y),
  );
  return (
    <section data-lv-stands-list={String(stands.length)} aria-label={t.listHead}>
      <ui.Table
        columns={[
          { key: 'name', label: t.columns.name },
          { key: 'when', label: t.columns.when },
          { key: 'origin', label: t.columns.origin },
          { key: 'file', label: t.columns.file },
          { key: 'look', label: t.columns.look },
          { key: 'pick', label: t.columns.pick },
        ]}
        rows={[...stands].reverse().map((s) => ({
          key: s.id,
          cells: {
            name: (
              <span data-lv-stand={s.id} data-lv-stand-origin={s.origin}>
                {s.name}
              </span>
            ),
            when: standMoment(s.at),
            origin: t.origin[s.origin] ?? s.origin,
            file: s.file ? <span className={classes.small}>{s.file}</span> : '',
            look: (
              <ui.Button
                kind="link"
                label={t.lookLabel(s.name)}
                onClick={() => show({ kind: 'stand', id: s.id })}
                data={{ 'data-lv-stand-look': s.id }}
              >
                {t.look}
              </ui.Button>
            ),
            pick: (
              <ui.Tick
                label={t.pick(s.name)}
                on={picked.includes(s.id)}
                onSwitch={() => toggle(s.id)}
                onlyBox
              />
            ),
          },
        }))}
      />
      <ui.Row kind="aktionen">
        <ui.Button
          kind="haupt"
          disabled={!two}
          onClick={() =>
            show({ kind: 'compare', a: ordered[0] as string, b: ordered[1] as string })
          }
          data={{ 'data-lv-stands-compare': '' }}
        >
          {t.compare}
        </ui.Button>
      </ui.Row>
    </section>
  );
}

/** One Stand, read only, with the words that say it is one. */
function StandView({ stand, back }: { stand: LvStand; back: () => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.lvStands;
  const preview = useMemo(
    () =>
      lvPreview(stand.name, stand.titles, stand.positions.map(positionOfStand)) as Extract<
        Preview,
        { kind: 'lv' }
      >,
    [stand],
  );
  return (
    <div
      data-lv-stand-view={stand.id}
      role="region"
      aria-label={t.viewHead(
        stand.name,
        standMoment(stand.at),
        t.origin[stand.origin] ?? stand.origin,
      )}
    >
      <p className={classes.strong}>
        {t.viewHead(stand.name, standMoment(stand.at), t.origin[stand.origin] ?? stand.origin)}
      </p>
      <p data-lv-stand-readonly="" role="note" className={classes.quiet} title={t.viewNoteTip}>
        {t.viewNote}
      </p>
      <ui.Row kind="aktionen">
        <ui.Button kind="link" onClick={back} data={{ 'data-lv-stand-back': '' }}>
          {t.back}
        </ui.Button>
      </ui.Row>
      <LvPreview preview={preview} />
    </div>
  );
}

/** A position's values in a Stand: quantity with unit and EP; missing is said, never 0. */
function standValue(
  t: ReturnType<typeof useDesign>['texts']['lvStands'],
  p: PositionBrief | null,
): ReactNode {
  if (!p) return t.notInStand;
  const q = p.quantity === null ? t.noQuantity : number(p.quantity);
  const price = p.unitPrice === null || p.unitPrice === undefined ? t.noPrice : money(p.unitPrice);
  return t.value(q, p.unit, price);
}

/** Two Stände compared, by the position's key: what is only in one, what changed with which values. */
function StandCompare({ a, b, back }: { a: LvStand; b: LvStand; back: () => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.lvStands;
  const c = useMemo(() => compareStands(a, b), [a, b]);
  const rows = c.pairs.filter((p) => p.status !== 'gleich');
  return (
    <div data-lv-stand-compare={`${a.id}:${b.id}`}>
      <p className={classes.strong}>
        {t.compareHead(a.name, standMoment(a.at), b.name, standMoment(b.at))}
      </p>
      <p data-lv-stand-readonly="" role="note" className={classes.quiet} title={t.viewNoteTip}>
        {t.viewNote}
      </p>
      <ui.Row kind="aktionen">
        <ui.Button kind="link" onClick={back} data={{ 'data-lv-stand-back': '' }}>
          {t.back}
        </ui.Button>
      </ui.Row>
      <p data-lv-stand-compare-counts="">
        {t.compareCounts(
          c.counts.geaendert,
          c.counts.nurRechts,
          c.counts.nurLinks,
          c.counts.gleich,
          a.name,
          b.name,
        )}
      </p>
      {rows.length === 0 ? (
        <p className={classes.quiet}>{t.compareNone}</p>
      ) : (
        <ui.Table
          columns={[
            { key: 'oz', label: t.compareColumns.oz },
            { key: 'short', label: t.compareColumns.short },
            { key: 'a', label: `„${a.name}“` },
            { key: 'b', label: `„${b.name}“` },
            { key: 'difference', label: t.compareColumns.difference },
          ]}
          rows={rows.map((p, i) => {
            const side = p.right ?? p.left;
            const what =
              p.status === 'nurRechts'
                ? `${t.notInStand} „${a.name}“`
                : p.status === 'nurLinks'
                  ? `${t.notInStand} „${b.name}“`
                  : differenceWords(p.differences);
            return {
              key: `${side?.key ?? i}`,
              cells: {
                oz: <span data-lv-stand-diff={p.status}>{p.right?.oz ?? p.left?.oz ?? ''}</span>,
                short: side?.shortText ?? '',
                a: standValue(t, p.left),
                b: standValue(t, p.right),
                difference: <span className={classes.strong}>{what}</span>,
              },
            };
          })}
        />
      )}
    </div>
  );
}

/**
 * The Stände of the LV of `block` (NF5f: the LV begins with its table). In the bar of the grid `lv`, on one
 * line with its own buttons (`GridBarItems`): what changed since the last Stand, „Stand sichern“ and, once
 * there is a Stand, „Stände (n)“. Above the table only while asked for: the field for the name of a new Stand
 * or the list of Stände. In place of `lv` a Stand looked at or two compared.
 */
export function LvStandsArea({ block, lv }: { block: string; lv: ReactNode }) {
  const { texts } = useDesign();
  const t = texts.lvStands;
  const stands = useStands(block);
  const [saving, setSaving] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [shown, setShown] = useState<Shown>({ kind: 'lv' });
  const byId = (id: string) => stands.find((s) => s.id === id);
  const back = () => setShown({ kind: 'lv' });
  let main: ReactNode = lv;
  if (shown.kind === 'stand') {
    const s = byId(shown.id);
    if (s) main = <StandView stand={s} back={back} />;
  } else if (shown.kind === 'compare') {
    const a = byId(shown.a);
    const b = byId(shown.b);
    if (a && b) main = <StandCompare a={a} b={b} back={back} />;
  }
  // The bar's buttons are the grid bar's own kind (a plain button with its attribute, drawn by the layout).
  const items = (
    <span data-lv-stands-bar={block} role="group" aria-label={t.listHead}>
      {stands.length > 0 ? <AgainstLine block={block} /> : null}
      <button
        type="button"
        aria-label={t.saveTitle}
        title={t.saveTitle}
        aria-pressed={saving}
        aria-expanded={saving}
        onClick={() => setSaving(!saving)}
        data-lv-stands-save-open=""
      >
        {t.save}
      </button>
      {stands.length > 0 ? (
        <button
          type="button"
          aria-label={t.listTitle}
          title={t.listTitle}
          aria-pressed={listOpen}
          aria-expanded={listOpen}
          onClick={() => setListOpen(!listOpen)}
          data-lv-stands-open=""
        >
          {t.list(stands.length)}
        </button>
      ) : null}
    </span>
  );
  const open = saving || (listOpen && stands.length > 0);
  return (
    <>
      {open ? (
        <div data-lv-stands={block}>
          {saving ? <SaveStand block={block} onDone={() => setSaving(false)} /> : null}
          {listOpen && stands.length > 0 ? (
            <StandList
              stands={stands}
              show={(next) => {
                // Looking at a Stand or comparing two takes the middle; the list folds away.
                setListOpen(false);
                setShown(next);
              }}
            />
          ) : null}
        </div>
      ) : null}
      <GridBarItems items={items}>{main}</GridBarItems>
    </>
  );
}
