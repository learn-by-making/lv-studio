/**
 * Kennwerte and Preisauffächerung as shared parts: the tables a planner reads beside the
 * Kostenberechnung and while estimating.
 *
 * The parts only read and call. What a lead quantity is, how a difference splits into quantity and
 * price, which reference matches and what is an outlier are `@lv-studio/kosten`'s answers
 * (`kennwertAbgleich`, `preisauffaecherung`); the block runners put them on the module results.
 * The one thing a part writes is the planner's lead position, into the block's config, and then the
 * chain runs again. Status is a word (and an arrow), never a colour alone; missing stays missing.
 */
import { downloadBytes, estimatedPricesOf, useStore } from '@lv-studio/app-state';
import { blockOf } from '@lv-studio/workflow';
import {
  fanTable,
  type FanRow,
  normalUnit,
  type KeyFigureRow,
  keyFigureTable,
  ruleText,
} from '@lv-studio/kosten';
import { fmt } from '@lv-studio/lv-model';
import { type ConvertedTable, tableToCsv, tableToXlsx } from '@lv-studio/wandler';
import { type ReactNode, useState } from 'react';
import { type ComparisonRule, readComparisonRules, writeComparisonRules } from '@lv-studio/kosten';
import { useDesign } from '../controls/design.js';
import { showHint } from '../controls/hint.js';

const st = () => useStore.getState();
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const QUANTITY = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });

const money = (n: number | null, missing: string) => (n === null ? missing : `${fmt(n)} €`);
const quantity = (n: number | null, missing: string) => (n === null ? missing : QUANTITY.format(n));
const percent = (n: number | null) => (n === null ? '' : ` (${n > 0 ? '+' : ''}${fmt(n)} %)`);
const sign = (n: number | null, missing: string) =>
  n === null ? missing : `${n > 0 ? '+' : ''}${fmt(n)} €`;

function useExport(): (tab: ConvertedTable, format: 'xlsx' | 'csv') => void {
  const { services } = useDesign();
  return (tab, format) => {
    if (format === 'xlsx') {
      const x = tableToXlsx(tab);
      if (x.ok) downloadBytes(x.ergebnis.dateiname, x.ergebnis.bytes, XLSX);
      else services.reportMessage(x.fehler);
    } else {
      const x = tableToCsv(tab);
      if (x.ok) downloadBytes(x.ergebnis.dateiname, x.ergebnis.text, 'text/csv;charset=utf-8');
      else services.reportMessage(x.fehler);
    }
  };
}

/* ---------------- Kennwerte ---------------- */

/** The eigene Einstellungen kept in the comparison block's config. */
function useOwnRules(): [ComparisonRule[], (r: ComparisonRule[]) => void] {
  const { services } = useDesign();
  const block = useStore((s) => blockOf(s.workflow, 'kostenabgleich'));
  const rules = (Array.isArray(block?.config.eigeneVergleichsregeln) ? block?.config.eigeneVergleichsregeln : []) as ComparisonRule[];
  return [
    rules,
    (r) => {
      if (!block) return;
      st().setBlockConfig(block.id, { eigeneVergleichsregeln: r });
      void services.recalculate();
    },
  ];
}

function OwnSetting() {
  const { ui, texts, services } = useDesign();
  const t = texts.costs.keyFigures.own;
  const [rules, set] = useOwnRules();
  const [message, setMessage] = useState<string | null>(null);
  return (
    <ui.Expand title={`${t.title} · ${t.count(rules.length)}`}>
      {rules.length > 0 ? (
        <ui.List
          data={{ 'data-eigene-vergleichsregeln': '' }}
          columns={[
            { key: 'kg', label: 'KG' },
            { key: 'wort', label: 'Stichwort' },
            { key: 'weg', label: '' },
          ]}
          rows={rules.map((r) => ({
            key: r.kg,
            cells: {
              kg: r.kg,
              wort: `„${r.leitWort}“${r.notiz ? ` · ${r.notiz}` : ''}`,
              weg: (
                <ui.Button kind="link" label={t.remove(r.kg)} onClick={() => set(rules.filter((x) => x.kg !== r.kg))}>
                  ×
                </ui.Button>
              ),
            },
          }))}
        />
      ) : null}
      <ui.Row kind="aktionen">
        <ui.Button
          onClick={() =>
            services.chooseFile('.json,application/json', (f) => {
              void f.text().then((text) => {
                const r = readComparisonRules(text);
                if (!r.ok) {
                  setMessage(r.fehler);
                  return;
                }
                set(r.regeln);
                setMessage([t.loaded(r.regeln.length, r.bericht.length), ...r.bericht].join(' '));
              });
            })
          }
        >
          {t.load}
        </ui.Button>
        <ui.Button disabled={rules.length === 0} onClick={() => downloadBytes('Vergleichsregeln.vergleichsregeln.json', writeComparisonRules(rules, t.provenance), 'application/json')}>
          {t.backUp}
        </ui.Button>
      </ui.Row>
      {message ? <ui.Hint kind="meldung">{message}</ui.Hint> : null}
    </ui.Expand>
  );
}

/** Per KG: the current lead position's first word, taken into the eigene Einstellungen with one click. */
function AsOwnSetting({ z }: { z: KeyFigureRow }) {
  const { ui, texts } = useDesign();
  const t = texts.costs.keyFigures.own;
  const [rules, set] = useOwnRules();
  const reference = z.bestandteile.find((x) => x.leit);
  const [word, setWord] = useState(rules.find((r) => r.kg === z.kg)?.leitWort ?? reference?.kurztext.split(/[\s,]+/)[0] ?? '');
  if (!reference && !word) return null;
  return (
    <ui.Row kind="auswahl" data={{ 'data-eigene-vergleichsregel': z.kg }}>
      <ui.Input label={t.keyword(z.kg)} value={word} onChange={setWord} />
      <ui.Button disabled={!word.trim()} onClick={() => set([...rules.filter((r) => r.kg !== z.kg), { kg: z.kg, leitWort: word.trim() }])}>
        {t.adopt(z.kg)}
      </ui.Button>
    </ui.Row>
  );
}

function Breakdown({ z }: { z: KeyFigureRow }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.costs.keyFigures;
  const own = t.own;
  const block = useStore((s) => blockOf(s.workflow, 'kostenabgleich'));
  const b = t.parts;
  const inUnit = z.bestandteile.filter(
    (x) => x.menge !== null && normalUnit(x.einheit) === normalUnit(z.kb.einheit),
  );
  const chosen = ((block?.config.leitpositionen ?? {}) as Record<string, string>)[z.kg] ?? '';
  const setReference = (key: string) => {
    if (!block) return;
    const old = { ...((block.config.leitpositionen ?? {}) as Record<string, string>) };
    if (key) old[z.kg] = key;
    else delete old[z.kg];
    st().setBlockConfig(block.id, { leitpositionen: old });
    void services.recalculate();
  };
  return (
    <ui.Expand title={t.breakdown(z.kg)}>
      <p className={`${classes.quiet} ${classes.small}`} data-leitweg={z.kg} title={own.orderTip}>
        {t.guideQuantity}: {z.lv.leitWeg}
      </p>
      <AsOwnSetting z={z} />
      {block && inUnit.length > 1 ? (
        <ui.Choice
          label={t.referenceChoice(z.kg)}
          name={`leit-${z.kg}`}
          list
          value={chosen}
          options={[
            { value: '', label: t.referencePreset },
            ...inUnit.map((x) => ({
              value: x.key,
              label: `${x.oz} ${x.kurztext} — ${quantity(x.menge, t.missing)} ${x.einheit ?? ''}`,
            })),
          ]}
          onChoice={setReference}
        />
      ) : null}
      <ui.Table
        data={{ 'data-bestandteile': z.kg }}
        columns={[
          { key: 'oz', label: b.oz },
          { key: 'kurztext', label: b.shortText },
          { key: 'menge', label: b.menge, count: true },
          { key: 'verhaeltnis', label: b.ratio, count: true },
          { key: 'ep', label: b.ep, count: true },
          { key: 'gp', label: b.gp, count: true },
          { key: 'anteil', label: b.share, count: true },
        ]}
        rows={z.bestandteile.map((x) => ({
          key: x.key,
          cells: {
            oz: x.leit ? <span className={classes.strong}>{`${x.oz} · ${b.reference}`}</span> : x.oz,
            kurztext: x.kurztext,
            menge: `${quantity(x.menge, t.missing)} ${x.einheit ?? ''}`,
            verhaeltnis:
              x.verhaeltnis === null
                ? t.missing
                : `${QUANTITY.format(x.verhaeltnis)} ${x.einheit ?? ''}/${z.kb.einheit ?? ''}`,
            ep: money(x.ep, t.missing),
            gp: money(x.gp, t.missing),
            anteil: x.anteil === null ? t.missing : `${fmt(x.anteil)} €/${z.kb.einheit ?? ''}`,
          },
        }))}
      />
    </ui.Expand>
  );
}

/** Kostenberechnung ↔ LV per cost group: quantity, Kennwert and amount, the difference split in two. */
export function KeyFigureTable() {
  const k = useStore((s) => s.moduleResults.kostenabgleiche.at(-1)?.kennwerte);
  const { ui, texts, services, classes } = useDesign();
  const runExport = useExport();
  const t = texts.costs.keyFigures;
  const sp = t.columns;
  if (!k) {
    // Not run: the state in a word and the main action; what to switch comes as a hint when „Neu rechnen“ still
    // brings no comparison (NF8b).
    const recalculate = async () => {
      await services.recalculate();
      if (!st().moduleResults.kostenabgleiche.at(-1)?.kennwerte) {
        showHint('kennwerte.kein-abgleich', document.querySelector('[data-kennwerte-rechnen]'), t.notRunTip);
      }
    };
    return (
      <div data-kennwerte="">
        <p className={classes.quiet} title={t.notRunTip} data-kennwerte-zustand="">
          {t.notRun}
        </p>
        <ui.Button onClick={() => void recalculate()} data={{ 'data-kennwerte-rechnen': '' }}>
          {t.recalculate}
        </ui.Button>
      </div>
    );
  }
  const arrow = (kb: string, lv: string, p: number | null) => `${kb} → ${lv}${percent(p)}`;
  return (
    <ui.Section title={t.title} data={{ 'data-kennwerte': '' }}>
      <OwnSetting />
      <ui.Row kind="aktionen">
        <ui.Button
          disabled={k.zeilen.length === 0}
          onClick={() => runExport(keyFigureTable(k), 'xlsx')}
        >
          {t.exportXlsx}
        </ui.Button>
        <ui.Button
          disabled={k.zeilen.length === 0}
          onClick={() => runExport(keyFigureTable(k), 'csv')}
        >
          {t.exportCsv}
        </ui.Button>
      </ui.Row>
      {k.zeilen.length === 0 ? (
        <p className={classes.quiet} title={t.noRowsTip} data-kennwerte-zustand="">
          {t.noRows}
        </p>
      ) : null}
      {k.zeilen.length > 0 ? (
        <ui.Table
          data={{ 'data-kennwert-tabelle': '' }}
          columns={[
            { key: 'kg', label: sp.kg },
            { key: 'name', label: sp.name },
            { key: 'menge', label: sp.menge, count: true },
            { key: 'kennwert', label: sp.keyFigure, count: true },
            { key: 'betrag', label: sp.amount, count: true },
            { key: 'differenz', label: sp.difference, count: true },
            { key: 'mengenEffekt', label: sp.quantityEffect, count: true },
            { key: 'preisEffekt', label: sp.priceEffect, count: true },
            { key: 'ursache', label: sp.cause },
            { key: 'status', label: sp.status },
          ]}
          rows={k.zeilen.map((z) => ({
            key: z.kg,
            cells: {
              kg: z.kg,
              name: z.name ?? '',
              menge: `${arrow(quantity(z.kb.menge, t.missing), quantity(z.lv.leitmenge, t.missing), z.mengenProzent)} ${z.kb.einheit ?? ''}`,
              kennwert: arrow(
                money(z.kb.kennwert, t.missing),
                money(z.lv.kennwert, t.missing),
                z.kennwertProzent,
              ),
              betrag: `${money(z.kb.betrag, t.missing)} → ${fmt(z.lv.betrag)} €`,
              differenz: sign(z.differenz, t.missing) + percent(z.differenzProzent),
              mengenEffekt: <span title={t.quantityEffectTip}>{sign(z.mengenEffekt, t.missing)}</span>,
              preisEffekt: <span title={t.priceEffectTip}>{sign(z.preisEffekt, t.missing)}</span>,
              ursache: z.ursache ? t.cause[z.ursache] : '',
              status: (
                <span
                  className={z.status === 'auffaellig' ? classes.warning : classes.quiet}
                  title={z.grund}
                  data-kennwert-status={z.status}
                >
                  {z.status === 'auffaellig' ? '▲ ' : ''}
                  {t.status[z.status]}
                </span>
              ),
            },
          }))}
        />
      ) : null}
      {k.zeilen.map((z) => (
        <div key={z.kg}>
          <p className={`${classes.quiet} ${classes.small}`}>{`KG ${z.kg}: ${z.grund}`}</p>
          <Breakdown z={z} />
        </div>
      ))}
      {k.nurBetrag.length > 0 ? (
        <ui.Section title={t.onlyAmount}>
          {k.nurBetrag.map((n) => (
            <p
              key={n.was}
              className={`${classes.quiet} ${classes.small}`}
            >{`${n.was}: ${n.grund}`}</p>
          ))}
        </ui.Section>
      ) : null}
      <p className={`${classes.quiet} ${classes.small}`}>{ruleText(k.toleranz)}</p>
    </ui.Section>
  );
}

/* ---------------- Preisauffächerung ---------------- */

function ownCell(
  z: FanRow,
  t: ReturnType<typeof useDesign>['texts']['costs']['fanOut'],
  classes: ReturnType<typeof useDesign>['classes'],
): ReactNode {
  if (z.eigenerEp === null) return <i className={classes.quiet}>{t.layer['ohne-preis']}</i>;
  return z.eigenerAuffaellig ? (
    <span className={classes.warning} data-eigener-auffaellig="">
      ▲ {fmt(z.eigenerEp)} € · {t.notable}
    </span>
  ) : (
    `${fmt(z.eigenerEp)} €`
  );
}

/**
 * The LV against every reference: one column per source, the own EP against the range. `block`
 * (report id): that block's fan-out, made from the LV coming into it — a part workflow's part LV,
 * never the last one that ran; without it the last one. Not run since opening: what the block
 * kept.
 */
export function PriceFanTable({ block }: { block?: string } = {}) {
  const a = useStore((s) => estimatedPricesOf(s, block)?.auffaecherung);
  const { ui, texts, services, classes } = useDesign();
  const runExport = useExport();
  const [onlyNotable, setOnlyNotable] = useState(false);
  const t = texts.costs.fanOut;
  if (!a) {
    // Not run: the state in a word and the main action; what to switch comes as a hint when „Neu rechnen“ still
    // brings no fan-out (NF8b).
    const recalculate = async () => {
      await services.recalculate();
      if (!estimatedPricesOf(st(), block)?.auffaecherung) {
        showHint('auffaecherung.keine', document.querySelector('[data-auffaecherung-rechnen]'), t.notRunTip);
      }
    };
    return (
      <div data-auffaecherung="">
        <p className={classes.quiet} title={t.notRunTip} data-auffaecherung-zustand="">
          {t.notRun}
        </p>
        <ui.Button onClick={() => void recalculate()} data={{ 'data-auffaecherung-rechnen': '' }}>
          {t.recalculate}
        </ui.Button>
      </div>
    );
  }
  const sp = t.columns;
  const rows = onlyNotable
    ? a.zeilen.filter(
        (z) => z.eigenerAuffaellig || Object.values(z.zellen).some((c) => c.ausreisser),
      )
    : a.zeilen;
  return (
    <ui.Section title={t.title} data={{ 'data-auffaecherung': '' }}>
      <p className={classes.strong} data-auffaecherung-zahlen="">
        {t.numbers(
          a.zahlen.positionen,
          a.zahlen.mitReferenz,
          a.zahlen.eigeneAuffaellig,
          a.zahlen.ausreisser,
        )}
      </p>
      <p className={`${classes.quiet} ${classes.small}`} title={t.matchTip}>
        {t.band(ruleText(a.band))} · {t.minimum(ruleText(a.mindestAehnlichkeit))}
      </p>
      <ui.Row kind="aktionen">
        <ui.Tick
          label={t.onlyNotable}
          on={onlyNotable}
          onSwitch={() => setOnlyNotable(!onlyNotable)}
        />
        <ui.Button onClick={() => runExport(fanTable(a), 'xlsx')}>
          {t.exportXlsx}
        </ui.Button>
        <ui.Button onClick={() => runExport(fanTable(a), 'csv')}>
          {t.exportCsv}
        </ui.Button>
      </ui.Row>
      <ui.Table
        data={{ 'data-auffaecherung-tabelle': '' }}
        columns={[
          { key: 'oz', label: sp.oz },
          { key: 'kurztext', label: sp.shortText },
          { key: 'einheit', label: sp.unit },
          { key: 'eigener', label: sp.own, count: true },
          { key: 'spanne', label: sp.range, count: true },
          { key: 'abweichung', label: sp.deviation, count: true },
          { key: 'lage', label: sp.layer },
          ...a.quellen.map((q, i) => ({ key: `q${i}`, label: q, zahl: true })),
        ]}
        rows={rows.map((z) => {
          const cells: Record<string, ReactNode> = {
            oz: z.oz,
            kurztext: z.kurztext,
            einheit: z.einheit ?? '',
            eigener: ownCell(z, t, classes),
            spanne:
              z.median === null
                ? t.missing
                : `${fmt(z.min ?? 0)} · ${fmt(z.median)} · ${fmt(z.max ?? 0)}`,
            abweichung:
              z.abweichungProzent === null
                ? t.missing
                : `${z.abweichungProzent > 0 ? '+' : ''}${fmt(z.abweichungProzent)} %`,
            lage: t.layer[z.lage],
          };
          a.quellen.forEach((q, i) => {
            const c = z.zellen[q];
            cells[`q${i}`] = !c ? (
              t.missing
            ) : (
              <span
                className={c.ausreisser ? classes.warning : undefined}
                title={[c.kurztext, c.index ? t.indexed(c.index) : '', c.datum ?? '']
                  .filter(Boolean)
                  .join(' · ')}
                data-ausreisser={c.ausreisser ? '' : undefined}
              >
                {c.ausreisser ? `▲ ${t.outlier} ` : ''}
                {t.hit(fmt(c.ep), c.art === 'oz' ? 'OZ' : fmt(c.aehnlichkeit))}
              </span>
            );
          });
          return { key: z.positionKey, cells: cells };
        })}
      />
    </ui.Section>
  );
}
