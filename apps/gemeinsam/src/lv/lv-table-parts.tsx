/**
 * Suche und Filter der LV-Tabelle als gemeinsame Teile. Sie gehen über die
 * Befehle einer `lvTabelle(...)`; gezeichnet wird mit den Bedienelementen des Layouts.
 */
import {
  cursorRows,
  type LvResult,
  type LvFilterKind,
  livePositions,
  openProposalsFor,
  type PartKind,
  teilLvForPosition,
  useStore,
  useProposals,
} from '@lv-studio/app-state';
import { conflictSource, eur, fmt, longTextOf, type OverridableField, type Position, POSITION_KIND_LABEL, plainText } from '@lv-studio/lv-model';
import { useSyncExternalStore } from 'react';
import { useDesign } from '../controls/design.js';
import { comparisonFor, type LvTable } from './lv-table.js';

const FILTER: readonly LvFilterKind[] = ['alle', 'manuell', 'aktualisiert', 'konflikt'];
const ALL = '__alle';

function useView(table: LvTable) {
  return useSyncExternalStore(table.binding.view.subscribe, table.binding.view.getState);
}

/** Strg+F: eine Zeile über der Tabelle; was nicht passt, ist verborgen, die Zahl wird gesagt. */
export function LvSearch({ table }: { table: LvTable }) {
  const { ui, texts, classes } = useDesign();
  const w = texts.lvTable;
  const a = useView(table);
  const s = useStore();
  if (a.search === null) return null;
  const n = cursorRows(s, {}, table.filter()).length;
  return (
    <ui.Row kind="auswahl" data={{ 'data-lv-suche': '' }}>
      <ui.Input
        label={w.search}
        value={a.search}
        placeholder={w.searchPlaceholder}
        wide
        fokus
        onChange={(v) => table.binding.set((x) => ({ search: v, cur: { r: 0, c: x.cur.c } }))}
      />
      <span className={classes.quiet}>{w.hit(n)}</span>
      <ui.Button kind="link" onClick={() => table.binding.set({ search: null })}>
        {w.searchTo}
      </ui.Button>
    </ui.Row>
  );
}

/** Ein Titel (Gewerk) oder alle, und welche Positionen: alle, von Hand, aktualisiert, Konflikte. */
export function LvFilter({ table }: { table: LvTable }) {
  const { ui, texts, classes } = useDesign();
  const w = texts.lvTable;
  const a = useView(table);
  const s = useStore();
  const title = s.project?.titles ?? [];
  if (!s.project) return null;
  const shown = cursorRows(s, {}, table.filter()).length;
  const all = livePositions(s).length;
  const filtered = (a.filter ?? 'alle') !== 'alle' || a.gewerk !== null;
  return (
    <ui.Row kind="auswahl" data={{ 'data-lv-filter': '' }}>
      {title.length > 1 ? (
        <ui.Choice
          label={w.trade}
          name="lv-gewerk"
          list
          value={a.gewerk ?? ALL}
          options={[{ value: ALL, label: w.allTrades }, ...title.map((t) => ({ value: t.key, label: `${t.key} ${t.name}` }))]}
          onChoice={(v) => table.binding.set({ gewerk: v === ALL ? null : v, cur: { r: 0, c: a.cur.c } })}
        />
      ) : null}
      <ui.Choice
        label={w.filter}
        name="lv-filter"
        list
        value={a.filter ?? 'alle'}
        options={FILTER.map((f) => ({ value: f, label: w.filterKind[f] ?? f }))}
        onChoice={(v) => table.binding.set({ filter: v, cur: { r: 0, c: a.cur.c } })}
      />
      {filtered ? (
        <>
          <span className={classes.quiet}>{w.filtered(shown, all)}</span>
          <ui.Button kind="link" onClick={() => table.binding.set({ filter: 'alle', gewerk: null })}>
            {w.filterFrom}
          </ui.Button>
        </>
      ) : null}
    </ui.Row>
  );
}

const value = (v: string | number | undefined | null) => (typeof v === 'number' ? fmt(v) : String(v ?? '—'));

/**
 * Die Teile unter einer Position, gezeichnet mit den Bedienelementen des Layouts:
 * was `tabelle.teile(p)` nennt — Langtext, Aufschlüsselung, Quelle, Werte von Hand, die Konflikte
 * (Feld, Preis, Positionsart) mit ihrer Entscheidung, Abgleich mit der AVA, KI-Vorschläge, Preis
 * von Hand. Für Layouts, die die Teile nicht selbst zeichnen; Stapel und Reiter tun es.
 * `ohne` lässt Teile weg, die das Layout an anderer Stelle zeigt (die Begründung im Editor, das
 * Positionsfenster); `nur` zeigt genau diese Teile, auch wenn die Zeile zu ist.
 */
export function PositionParts({
  table,
  p,
  without = ['begruendung', 'fokus'],
  only,
}: {
  table: LvTable;
  p: Position;
  without?: readonly PartKind[];
  only?: readonly PartKind[];
}) {
  const { ui, texts, classes, services } = useDesign();
  const w = texts.lvTable.parts;
  useView(table);
  useStore((s) => s.project);
  const list = useProposals((s) => s.list);
  // Where the position came from in a joined LV (NE10): the Teil-LV, read from the last run.
  const teil = useStore((s) => teilLvForPosition(s, p.key));
  const ai = openProposalsFor(p.oz, list).length;
  const parts = (only ?? table.parts(p, ai)).filter((x) => !without.includes(x));
  if (parts.length === 0) return null;
  const say = (r: LvResult) => {
    if (!r.ok) return services.reportMessage(r.grund);
    if (r.text) services.reportMessage(r.text);
  };
  const st = useStore.getState;
  const field = (f: string) => w.fields[f] ?? f;
  const show = (t: PartKind) => {
    switch (t) {
      case 'langtext':
        // No heading: the open long text reads as the continuation of the row.
        return (
          <p data-teil-langtext="">
            {plainText(longTextOf(p), { positions: st().project?.positions ?? [] }) || '—'}
          </p>
        );
      case 'aufschluesselung':
        return (
          <ui.Section title={w.breakdown} lead={p.formula ? `${w.calculationPath}: ${p.formula}` : undefined}>
            {p.contributions.length === 0 ? (
              <p className={classes.quiet}>{w.noRows}</p>
            ) : (
              <ui.Table
                columns={[
                  { key: 'subjekt', label: w.columns.subject },
                  { key: 'geschoss', label: w.columns.storey },
                  { key: 'basis', label: w.columns.base, count: true },
                  { key: 'abzug', label: w.columns.deduction, count: true },
                  { key: 'menge', label: `${w.columns.quantity} ${p.unit}`, count: true },
                ]}
                rows={p.contributions.map((c, i) => ({
                  key: `${c.roomId}-${i}`,
                  cells: {
                    subjekt: `${c.roomId} ${c.roomName}`.trim(),
                    geschoss: c.storey || '—',
                    basis: fmt(c.base),
                    abzug: c.deduction ? fmt(c.deduction) : '—',
                    menge: fmt(c.quantity),
                  },
                }))}
                max={60}
              />
            )}
            {p.skipped.length > 0 ? (
              <p className={classes.warning}>
                {w.skipped(p.skipped.length)}: {p.skipped.slice(0, 6).join(' · ')}
                {p.skipped.length > 6 ? ' …' : ''}
              </p>
            ) : null}
          </ui.Section>
        );
      case 'quelle':
        return (
          <p className={classes.quiet} data-teil-quelle="" title={teil ? w.fromTeilLvTip : undefined}>
            {w.source}: {teil ? w.fromTeilLv(teil.name, teil.key) : p.manual ? w.fromManualCreated : w.fromModule(p.module ?? '—')}
          </p>
        );
      case 'handwerte':
        return (
          <ui.Section title={w.manualValues}>
            {(Object.keys(p.overrides) as OverridableField[]).map((f) => {
              const o = p.overrides[f];
              if (!o) return null;
              return (
                <ui.Row key={f} kind="aktionen">
                  <span className={classes.strong}>{w.manualValue(field(f), value(o.original), value(o.value), o.reason)}</span>
                  <ui.Button label={`${field(f)} ${w.reset}`} onClick={() => st().resetValue(p.key, f)}>
                    {w.reset}
                  </ui.Button>
                </ui.Row>
              );
            })}
          </ui.Section>
        );
      case 'konflikte':
        return (
          <ui.Section title={w.conflict} data={{ 'data-teil-konflikt': '' }}>
            {(Object.keys(p.conflicts) as OverridableField[]).map((f) => {
              const k = p.conflicts[f];
              if (!k) return null;
              return (
                <ui.Row key={f} kind="aktionen">
                  <span className={classes.strong}>
                    {/* A source without a value reads „fehlt“, never 0. */}
                    {w.conflictText(field(f), conflictSource(p, f) === null ? w.sourceMissing : value(k.source), value(k.manual))}
                  </span>
                  <ui.Button onClick={() => say(st().resolveConflict(p.key, f, 'source'))}>{w.sourceTake}</ui.Button>
                  <ui.Button onClick={() => say(st().resolveConflict(p.key, f, 'manual'))}>{w.manualKeep}</ui.Button>
                </ui.Row>
              );
            })}
          </ui.Section>
        );
      case 'preiskonflikt': {
        const k = p.priceConflict;
        if (!k) return null;
        return (
          <ui.Section title={w.conflict} lead={k.reason}>
            <ui.Row kind="aktionen">
              <span className={classes.strong}>{w.priceConflict(k.source === null ? w.withoutPrice : eur(k.source), eur(k.manual))}</span>
              <ui.Button onClick={() => say(st().resolvePriceConflict(p.key, 'source'))}>{w.sourceTake}</ui.Button>
              <ui.Button onClick={() => say(st().resolvePriceConflict(p.key, 'manual'))}>{w.manualKeep}</ui.Button>
            </ui.Row>
          </ui.Section>
        );
      }
      case 'artkonflikt': {
        const k = p.kindConflict;
        if (!k) return null;
        return (
          <ui.Section title={w.conflict}>
            <ui.Row kind="aktionen">
              <span className={classes.strong}>{w.kindConflict(POSITION_KIND_LABEL[k.source], POSITION_KIND_LABEL[k.manual])}</span>
              <ui.Button onClick={() => say(st().setPositionKind([p.key], k.source))}>{w.kindSource}</ui.Button>
              <ui.Button onClick={() => say(st().setPositionKind([p.key], k.manual))}>{w.kindKeep}</ui.Button>
            </ui.Row>
          </ui.Section>
        );
      }
      case 'abgleich': {
        const z = comparisonFor(p.key);
        if (!z) return null;
        return (
          <ui.Section title={w.comparison} lead={z.wort}>
            {z.felder.map((f) => (
              <p key={f.feld} className={classes.small}>
                {f.feld}: {f.lv} → {f.ava}
                {f.sperre ? ` · ${f.sperre.grund}` : ''}
              </p>
            ))}
            {z.hinweise.map((h) => (
              <p key={h} className={classes.quiet}>
                {h}
              </p>
            ))}
          </ui.Section>
        );
      }
      case 'ki':
        return <p className={classes.strong}>{w.ai(ai)}</p>;
      case 'preismanuell': {
        const m = p.manualPrice;
        if (!m) return null;
        return (
          <ui.Row kind="aktionen">
            <span className={classes.strong}>{w.priceManual(m.original === null ? w.withoutPrice : eur(m.original), eur(m.value), m.reason)}</span>
            <ui.Button label={`EP ${w.reset}`} onClick={() => say(st().resetManualPrice(p.key))}>
              {w.reset}
            </ui.Button>
          </ui.Row>
        );
      }
      default:
        return null;
    }
  };
  return (
    <div data-positionsteile={p.key}>
      {parts.map((t) => (
        <div key={t} data-teil={t}>
          {show(t)}
        </div>
      ))}
    </div>
  );
}
