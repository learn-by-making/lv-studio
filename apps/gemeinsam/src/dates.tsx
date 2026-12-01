/**
 * The Terminplan tool (0018) as a shared part (0055): read a Bauzeitenplan (Excel, CSV or a plan
 * from Bauablauf-Studio, 0057), compute the Vergabeterminplan per Los backwards from the start
 * of works, show it as bars, per Los and per Gewerk (the LV dates of the Spuren), propose the
 * 80/20 contingent, report findings and what was not checked, let the planner confirm project
 * values and edit durations, and write the Excel files (0041) and a calendar.
 *
 * Everything is computed by `@lv-studio/termine`; nothing here decides a date. A plan a
 * „Vergabeterminplan" block computed reaches the project only by „übernehmen".
 *
 * The bar chart carries data attributes (`data-gantt`, `data-balken`, `data-meilenstein` …) for
 * the layout's CSS, never a class of its own.
 */
import { downloadBytes, useStack, useStore, useLeadTimeOwn } from '@lv-studio/app-state';
import { appendLog } from '@lv-studio/core';
import { writeCsv, writeXlsx } from '@lv-studio/datei';
import {
  type OutputTable,
  type Calculation,
  confirmRule,
  calculateSchedule,
  DEMO_TODAY,
  germanDate,
  demoSchedule,
  type GanttModel,
  ganttModel,
  constructionPlanGantt,
  quotaProposal,
  constructionPlanTargetActual,
  type ConstructionPlanTargetActual,
  earliestStartFile,
  earliestStartEntries,
  findLeadTime,
  type StepLayer,
  daysText,
  leadTimeData,
  leadTimeOf,
  calendarDeviations,
  readConstructionPlanPlan,
  readConstructionSchedule,
  lvDates,
  lvScheduleTable,
  newSchedule,
  setDuration,
  setSettings,
  setQuota,
  defaultCalendar,
  type DateReturnFlow,
  type Schedule,
  scheduleFromCsv,
  scheduleFromWorkbook,
  scheduleFiles,
  scheduleFileName,
  scheduleIcs,
  scheduleVbaBytes,
  scheduleVbaReadme,
  scheduleWorkbookCompressed,
  adoptActualProposals,
  awardScheduleTable,
  processesToLot,
  quoteText,
} from '@lv-studio/termine';
import { csvToTable, excelToTable } from '@lv-studio/wandler';
import { useEffect, useMemo, useState } from 'react';
import { useDesign } from './design.js';
import { LeadTimePerTrade } from './lead-time.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const DEMO_PROJECT = 'Grundschule Am Weidengrund';
const RULES = ['schwellenwertBau', 'kontingentAnteil', 'losgrenze', 'maxSubmissionenProWoche', 'bindefristEu', 'bindefristNational'] as const;

const today = () => new Date().toISOString().slice(0, 10);
const euro = (n: number | null | undefined) => (n == null ? '—' : n.toLocaleString('de-DE'));
const asRows = (a: OutputTable) => [a.kopf, ...a.zeilen];

function save(p: Schedule): void {
  useStack.getState().aendere((s) => ({ ...s, tools: { ...s.tools, dates: p } }));
}

/** What a plan from Bauablauf-Studio brought beside the schedule (0061), and the planner's lead times. */
interface ConstructionSequenceState {
  datei: string;
  statusdatum: string | null;
  basisplan: string | null;
  sollIst: ConstructionPlanTargetActual[];
  /** Lead time per Los id, typed by the planner for this project; missing = not set. */
  vorlauf: Record<string, number>;
  /**
   * The value from the eigene Einstellungen per Los id as it was taken over (0062): the project keeps this state; a later
   * change in the eigene Einstellungen is reported, never applied silently.
   */
  vorlaufEigene?: Record<string, { gewerk: string; tage: number; lagen: StepLayer[]; stand: string | null }>;
  /** `bauablauf-kosten/1` as the plan carried it, for the Abrechnung; unread here. */
  kosten: unknown | null;
}

export function constructionSequenceState(): ConstructionSequenceState | null {
  return (useStack.getState().stack?.tools.constructionPlan as ConstructionSequenceState | undefined) ?? null;
}

function setConstructionSequence(b: ConstructionSequenceState): void {
  useStack.getState().aendere((s) => ({ ...s, tools: { ...s.tools, constructionPlan: b } }));
}

/** An import is a fact of the project: it goes into the log (append-only). */
function log(text: string): void {
  const project = useStore.getState().project;
  if (project) useStore.setState({ project: { ...project, log: appendLog(project.log, 'import', text, new Date().toISOString()) } });
}

/* ---------------------------------------------------------------- the bars */

/** The bars of a computed Vergabeterminplan (`b`), or any `GanttModell` (the Bauablauf plan, 0061). */
export function DateGantt({ b, model }: { b?: Calculation; model?: GanttModel }) {
  const { texts } = useDesign();
  const t = texts.dates;
  const g = model ?? (b ? ganttModel(b) : null);
  if (!g) return null;
  const tagB = Math.max(0.6, Math.min(4, 900 / Math.max(1, g.tage)));
  const rowH = 24;
  const left = 180;
  const width = left + g.tage * tagB + 20;
  const height = 26 + g.zeilen.length * rowH + 8;
  // A month label needs about 52 px; where months are narrower, every second or third is labelled.
  const each = Math.max(1, Math.ceil(52 / Math.max(1, 30 * tagB)));
  return (
    <div data-gantt-rahmen="">
      <svg width={width} height={height} role="img" aria-label={t.gantt} data-gantt="">
        {g.monate.map((m, i) => (
          <g key={`${m.x}-${m.label}`}>
            <line x1={left + m.x * tagB} x2={left + m.x * tagB} y1={16} y2={height} data-gitter="" />
            {i % each === 0 ? (
              <text x={left + m.x * tagB + 3} y={12} data-monat="">
                {m.label}
              </text>
            ) : null}
          </g>
        ))}
        {g.heuteX != null ? <line x1={left + g.heuteX * tagB} x2={left + g.heuteX * tagB} y1={14} y2={height} data-heute="" /> : null}
        {g.zeilen.map((z) => {
          const y = 24 + z.y * rowH;
          return (
            <g key={z.losId}>
              <text x={4} y={y + 15} data-los="">
                {z.label.length > 24 ? `${z.label.slice(0, 23)}…` : z.label}
                {z.pufferAT != null ? ` · ${z.pufferAT} AT` : ''}
              </text>
              {z.balken.map((bk) =>
                bk.fruehX != null && bk.fruehBreite != null ? (
                  <rect key={`${bk.schrittId}-soll`} x={left + bk.fruehX * tagB} y={y + 2} width={Math.max(1, bk.fruehBreite * tagB)} height={rowH - 6} data-soll="">
                    <title>{t.targetBar}</title>
                  </rect>
                ) : null,
              )}
              {z.balken.map((bk) => (
                <rect key={bk.schrittId} x={left + bk.x * tagB} y={y + 4} width={Math.max(1, bk.breite * tagB)} height={rowH - 10} data-balken={bk.status} data-art={bk.art}>
                  <title>
                    {bk.label} · {bk.verantwortlich} · {bk.status}
                  </title>
                </rect>
              ))}
              {z.meilensteine.map((m) => (
                <path key={`${m.art}-${m.x}`} d={`M${left + m.x * tagB},${y + 4} l5,7 l-5,7 l-5,-7 z`} data-meilenstein={m.art}>
                  <title>{m.label}</title>
                </path>
              ))}
              {!z.berechnet ? (
                <text x={left + 4} y={y + 15} data-nichtberechnet="">
                  {t.notCalculated}
                </text>
              ) : null}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* ---------------------------------------------------------------- Excel (0041) */

export function DateExcel({ plan, b, cutoffDate }: { plan: Schedule; b: Calculation; cutoffDate: string }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.dates;
  const [grid, setGrid] = useState<'woche' | 'tag'>('woche');
  const [back, setBack] = useState<DateReturnFlow | null>(null);
  const [choice, setChoice] = useState<Record<string, boolean>>({});
  const vba = { projektName: plan.projektName, stand: cutoffDate };
  const proposals = back?.ok ? back.vorschlaege : [];
  const chosen = proposals.filter((v) => choice[v.schluessel]);
  const row = (button: React.ReactNode, what: string) => (
    <ui.Row kind="aktionen">
      {button}
      <span className={`${classes.quiet} ${classes.small}`}>{what}</span>
    </ui.Row>
  );
  return (
    <ui.Section title={t.excelTitle} data={{ 'data-terminexcel': '' }}>
      <ui.Row kind="auswahl">
        <ui.Choice label={t.grid} name="termin-raster" value={grid} options={(['woche', 'tag'] as const).map((r) => ({ value: r, label: t.gridWord[r] }))} onChoice={setGrid} />
      </ui.Row>
      {row(
        <ui.Button kind="haupt" onClick={() => void scheduleWorkbookCompressed(b, plan, { stand: cutoffDate, raster: grid }).then((bytes) => downloadBytes(scheduleFileName(plan.projektName), bytes, XLSX))}>
          {t.excelGantt}
        </ui.Button>,
        t.excelGanttWhat,
      )}
      {row(
        <ui.Button
          onClick={() => {
            for (const [n, bytes] of Object.entries(scheduleFiles(b, plan, { stand: cutoffDate, raster: grid }))) downloadBytes(n, bytes, XLSX);
          }}
        >
          {t.single}
        </ui.Button>,
        t.singleWhat,
      )}
      {row(
        <ui.Button
          onClick={() => {
            downloadBytes('Terminplan_Makros.bas', scheduleVbaBytes(vba), 'text/plain');
            downloadBytes('Terminplan_Makros_LIESMICH.txt', scheduleVbaReadme({ ...vba, basDatei: 'Terminplan_Makros.bas' }), 'text/plain;charset=utf-8');
          }}
        >
          {t.macro}
        </ui.Button>,
        t.macroWhat,
      )}
      {row(
        <ui.Button
          onClick={() =>
            services.chooseFile('.xlsx,.csv', (f) =>
              void f.arrayBuffer().then((buf) => {
                const bytes = new Uint8Array(buf);
                const r = /\.csv$/i.test(f.name) ? scheduleFromCsv(bytes, plan) : scheduleFromWorkbook(bytes, plan);
                setBack(r);
                if (r.ok) setChoice(Object.fromEntries(r.vorschlaege.map((v) => [v.schluessel, true])));
                else services.reportMessage(r.grund);
              }),
            )
          }
        >
          {t.back}
        </ui.Button>,
        t.backWhat,
      )}
      {back && !back.ok ? <ui.Hint kind="meldung">{back.grund}</ui.Hint> : null}
      {back?.ok ? (
        <div data-rueckfluss="">
          <p className={classes.strong}>{t.backSum(back.vorschlaege.length, back.unveraendert, back.meldungen.length)}</p>
          {back.vorschlaege.map((v) => (
            <ui.Tick key={v.schluessel} label={`${v.gewerkName} · ${v.label}: ${v.aenderungen.join(' · ')}`} on={choice[v.schluessel] === true} onSwitch={() => setChoice({ ...choice, [v.schluessel]: !choice[v.schluessel] })} />
          ))}
          {back.meldungen.map((m, i) => (
            <div key={`${m.schluessel}-${i}`} className={`${classes.small} ${m.schwere === 'fehler' ? classes.strong : classes.quiet}`}>
              {m.schwere}
              {t.backRow(m.zeile ?? undefined)} · {m.text}
            </div>
          ))}
          <ui.Row kind="aktionen">
            {proposals.length ? (
              <ui.Button
                kind="haupt"
                disabled={chosen.length === 0}
                onClick={() => {
                  save(adoptActualProposals(plan, chosen));
                  services.reportMessage(t.adopted(chosen.length));
                  setBack(null);
                }}
              >
                {t.adoptN(chosen.length)}
              </ui.Button>
            ) : null}
            <ui.Button onClick={() => setBack(null)}>{t.discard}</ui.Button>
          </ui.Row>
        </div>
      ) : null}
    </ui.Section>
  );
}

/* ---------------------------------------------------------------- the tool */

/** The plan a „Vergabeterminplan" block computed; it reaches the project only by „übernehmen". */
function FromBlock() {
  const { ui, texts, services } = useDesign();
  const t = texts.dates;
  const r = useStore((s) => s.moduleResults.vergabeterminplaene.at(-1));
  if (!r) return null;
  return (
    <ui.Row kind="aktionen" data={{ 'data-terminbaustein': '' }}>
      <span>{t.fromBlock(r.plan.lose.length, r.datei)}</span>
      <ui.Button
        onClick={() => {
          const e = useStore.getState().scheduleAdopt(r.block);
          services.reportMessage(e.ok ? e.text : e.grund);
        }}
      >
        {t.adoptFromBlock}
      </ui.Button>
    </ui.Row>
  );
}

/** Soll gegen Ist and the earliest start per Los for Bauablauf-Studio, once a plan from it was read. */
function ConstructionSequenceParts({ b }: { b: Calculation | null }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.dates;
  useStack((s) => s.stack);
  const ownTable = useLeadTimeOwn((s) => s.table);
  const state = constructionSequenceState();
  const withPlan = b !== null;
  const ownPerLot = (withPlan && state ? b.lose : []).map((l) => {
    const g = findLeadTime(ownTable, l.gewerkName);
    return { losId: l.losId, gewerk: l.gewerkName, e: g ? leadTimeOf(g) : null };
  });
  // A Los with neither a typed value nor a taken-over one gets the value from the eigene Einstellungen, and its state is kept (0062).
  const fresh = ownPerLot.filter((x) => state && x.e?.tage != null && state.vorlauf[x.losId] === undefined && !state.vorlaufEigene?.[x.losId]);
  useEffect(() => {
    const s = constructionSequenceState();
    if (!s || fresh.length === 0) return;
    const leadTimeOwn = { ...(s.vorlaufEigene ?? {}) };
    for (const x of fresh) leadTimeOwn[x.losId] = { gewerk: x.gewerk, tage: x.e?.tage as number, lagen: x.e?.lagen ?? [], stand: ownTable.geaendert };
    setConstructionSequence({ ...s, vorlaufEigene: leadTimeOwn });
  });
  if (!state) return null;
  const ownState = (lotId: string) => {
    const iso = state.vorlaufEigene?.[lotId]?.stand;
    return iso ? germanDate(iso.slice(0, 10)) : null;
  };
  const provenance = (lotId: string) => (state.vorlauf[lotId] !== undefined ? 'hand' : state.vorlaufEigene?.[lotId] ? 'eigene' : null);
  const lots = (withPlan ? b.lose : []).map((l) => {
    const z = l.schritte.find((s) => s.art === 'zuschlag');
    return { los: l, zuschlag: z?.istEnde ?? z?.spaetestEnde ?? null, vorlauf: state.vorlauf[l.losId] ?? state.vorlaufEigene?.[l.losId]?.tage ?? null };
  });
  const adopt = (lotId: string) => {
    const x = ownPerLot.find((y) => y.losId === lotId);
    if (!x?.e || x.e.tage === null) return;
    setConstructionSequence({ ...state, vorlaufEigene: { ...(state.vorlaufEigene ?? {}), [lotId]: { gewerk: x.gewerk, tage: x.e.tage, lagen: x.e.lagen, stand: ownTable.geaendert } } });
  };
  const changed = ownPerLot.filter((x) => {
    const u = state.vorlaufEigene?.[x.losId];
    return u && x.e && x.e.tage !== null && x.e.tage !== u.tage;
  });
  const inputs = lots.map((x) => ({ gewerk: x.los.gewerkName, los: x.los.losNr ?? null, zuschlag: x.zuschlag, vorlaufTage: x.vorlauf }));
  const entries = earliestStartEntries(inputs);
  const setLeadTime = (lotId: string, value: string) => {
    const n = value.trim() === '' ? null : Number.parseInt(value, 10);
    const leadTime = { ...state.vorlauf };
    if (n === null || !Number.isFinite(n) || n < 0) delete leadTime[lotId];
    else leadTime[lotId] = n;
    setConstructionSequence({ ...state, vorlauf: leadTime });
  };
  return (
    <>
      <ui.Subheading>{t.barChartTitle}</ui.Subheading>
      <p className={`${classes.quiet} ${classes.small}`} data-bauablauf-hinweis="">{t.constructionSequenceHint}</p>
      <p className={`${classes.quiet} ${classes.small}`}>{t.barChartLead}</p>
      <DateGantt model={constructionPlanGantt(state.sollIst, state.statusdatum)} />
      <ui.Subheading>{t.targetActualTitle}</ui.Subheading>
      <p className={`${classes.quiet} ${classes.small}`}>
        {state.basisplan ? t.targetActualLead(state.statusdatum ? germanDate(state.statusdatum) : t.withoutStatusDate, state.basisplan) : t.withoutBasePlan}
      </p>
      <ui.Table
        data={{ 'data-sollist': '' }}
        max={60}
        columns={[
          { key: 'vorgang', label: t.targetActualColumns.process },
          { key: 'lose', label: t.targetActualColumns.lots },
          { key: 'soll', label: t.targetActualColumns.target },
          { key: 'aktuell', label: t.targetActualColumns.current },
          { key: 'ist', label: t.targetActualColumns.actual },
          { key: 'verzug', label: t.targetActualColumns.delay },
        ]}
        rows={state.sollIst.map((v, i) => ({
          key: `${v.name}-${i}`,
          cells: {
            vorgang: (
              <>
                {v.name} <span className={`${classes.quiet} ${classes.small}`}>{v.gewerk}</span>
              </>
            ),
            lose: v.lose.join(', ') || '—',
            soll: v.soll ? `${germanDate(v.soll.beginn)} – ${germanDate(v.soll.ende)}` : '—',
            aktuell: `${germanDate(v.aktuell.beginn)} – ${germanDate(v.aktuell.ende)}`,
            ist: t.actualText(v.ist.beginn ? germanDate(v.ist.beginn) : null, v.ist.ende ? germanDate(v.ist.ende) : null, v.ist.fortschritt),
            verzug: v.verzugTage === null ? '—' : <span className={v.verzugTage > 0 ? classes.strong : classes.quiet}>{t.delay(v.verzugTage)}</span>,
          },
        }))}
      />

      {withPlan ? (
        <>
      <ui.Subheading>{t.earlyTitle}</ui.Subheading>
      <p className={`${classes.quiet} ${classes.small}`}>{t.earlyLead}</p>
      <ui.Table
        data={{ 'data-fruehester-beginn': '' }}
        columns={[
          { key: 'los', label: t.earlyColumns.lot },
          { key: 'gewerk', label: t.earlyColumns.trade },
          { key: 'zuschlag', label: t.earlyColumns.surcharge },
          { key: 'vorlauf', label: t.earlyColumns.leadTime },
          { key: 'herkunft', label: t.leadTimeProvenance },
          { key: 'nichtVor', label: t.earlyColumns.notBefore },
        ]}
        rows={lots.map((x, i) => {
          const e = earliestStartEntries([inputs[i] as (typeof inputs)[number]])[0];
          return {
            key: x.los.losId,
            cells: {
              los: x.los.losNr ?? '—',
              gewerk: x.los.gewerkName,
              zuschlag: x.zuschlag ? germanDate(x.zuschlag) : '—',
              vorlauf: <ui.Input label={t.leadTimeOf(x.los.losNr ?? x.los.gewerkName)} value={x.vorlauf === null ? '' : String(x.vorlauf)} onChange={(w) => setLeadTime(x.los.losId, w)} />,
              herkunft:
                provenance(x.los.losId) === 'hand'
                  ? t.leadTimeOfManual
                  : provenance(x.los.losId) === 'eigene'
                    ? t.leadTimeFromOwn(ownState(x.los.losId))
                    : '—',
              nichtVor: e ? <span className={classes.strong}>{germanDate(e.nichtVor)}</span> : '—',
            },
          };
        })}
      />
      <ui.Row kind="aktionen">
        <ui.Button
          disabled={entries.length === 0}
          onClick={() => {
            if (entries.length === 0) return services.reportMessage(t.earlyNo);
            downloadBytes('fruehester-beginn.json', earliestStartFile(inputs, today()), 'application/json');
            services.reportMessage(t.earlyExported(entries.length));
          }}
        >
          {t.exportEarly}
        </ui.Button>
      </ui.Row>
      {changed.map((x) => (
        <ui.Row key={x.losId} kind="aktionen" data={{ 'data-vorlauf-geaendert': x.losId }}>
          <span className={classes.strong}>
            {t.leadTimeOwnChanged(x.gewerk, daysText(x.e?.tage ?? null), daysText(state.vorlaufEigene?.[x.losId]?.tage ?? null))}
          </span>
          <ui.Button onClick={() => adopt(x.losId)}>{t.adoptLeadTime}</ui.Button>
        </ui.Row>
      ))}
      {lots
        .filter((x) => provenance(x.los.losId) === 'eigene' && x.zuschlag && (state.vorlaufEigene?.[x.los.losId]?.lagen.length ?? 0) > 0)
        .map((x) => {
          const u = state.vorlaufEigene?.[x.los.losId] as NonNullable<ConstructionSequenceState['vorlaufEigene']>[string];
          const d = leadTimeData(x.zuschlag as string, u);
          return (
            <div key={x.los.losId} data-vorlauf-daten={x.los.losId}>
              <p className={classes.small}>{t.leadTimeStepLot(`${x.los.losNr ?? ''} ${x.los.gewerkName}`.trim(), d.montage ? germanDate(d.montage) : '—')}</p>
              <ui.Table
                columns={[
                  { key: 'vorgang', label: t.leadTimeColumns.process },
                  { key: 'beginn', label: t.targetActualColumns.current },
                ]}
                rows={d.schritte.map((s, i) => ({ key: `${i}`, cells: { vorgang: s.vorgang || t.leadTimeRow(i + 1), beginn: `${germanDate(s.beginn)} – ${germanDate(s.ende)}` } }))}
              />
            </div>
          );
        })}
        </>
      ) : null}
    </>
  );
}

export function ScheduleTool() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.dates;
  const stack = useStack((s) => s.stack);
  const plan = (stack?.tools.dates as Schedule | undefined) ?? null;
  // The example plan is dated; a real one is looked at from today.
  const [cutoffDate, setCutoffDate] = useState(plan?.projektName === DEMO_PROJECT ? DEMO_TODAY : today());
  const [report, setReport] = useState<string[]>([]);
  const b = useMemo(() => (plan ? calculateSchedule(plan, cutoffDate) : null), [plan, cutoffDate]);
  const proposal = useMemo(() => (plan ? quotaProposal(plan, cutoffDate) : null), [plan, cutoffDate]);

  const read = async (f: File) => {
    let input: Parameters<typeof readConstructionSchedule>[0];
    const before: string[] = [];
    let fromConstructionSequence: Extract<ReturnType<typeof readConstructionPlanPlan>, { ok: true }> | null = null;
    if (/\.json$/i.test(f.name)) {
      // A plan from Bauablauf-Studio (bauablauf-plan/1, 0057, 0061) is read as a Bauzeitenplan.
      const p = readConstructionPlanPlan(await f.text());
      if (!p.ok) return services.reportMessage(p.grund);
      fromConstructionSequence = p;
      input = p.tabelle;
      before.push(...p.meldungen);
    } else {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const r = /\.xlsx?m?$/i.test(f.name) ? await excelToTable(bytes) : csvToTable(bytes, f.name);
      if (!r.ok) return services.reportMessage(r.fehler ?? t.notRead);
      const tab = r.ergebnis;
      input = { spalten: tab.spalten.map((s) => s.label), zeilen: tab.zeilen.map((z) => tab.spalten.map((s) => z[s.key] ?? null)) };
    }
    const e = readConstructionSchedule(input);
    // A plan from Bauablauf-Studio has no cost column by design: no hint per row for that.
    const hints = fromConstructionSequence ? e.hinweise.filter((h) => h.feld !== 'kosten') : e.hinweise;
    const rows = [...e.ausgelassen, ...hints].map((a) => t.row(a.zeile, a.feld, a.grund));
    if (e.vorgaenge.length === 0) {
      setReport(rows);
      return services.reportMessage(t.noProcesses);
    }
    let processes = e.vorgaenge;
    const project = useStack.getState().stack;
    if (fromConstructionSequence) {
      if (fromConstructionSequence.mitLosen) {
        // The Los decides the Gewerk: one Los of the Vergabeterminplan per Los of the plan.
        // `packages/termine` names the lot `losNr`; the stack's Gewerk calls it `lot` (lvprojekt/3).
        const m = processesToLot(processes, (project?.trades ?? []).map((g) => ({ id: g.id, name: g.name, ...(g.lot ? { losNr: g.lot } : {}) })));
        processes = m.vorgaenge;
        if (project && m.losOhneLv.length) before.push(t.lotWithoutLv(m.losOhneLv.join(', ')));
        if (project && m.lvOhneVorgang.length) before.push(t.lvWithoutProcess(m.lvOhneVorgang.join(', ')));
      }
      before.push(...calendarDeviations(fromConstructionSequence.kalender, plan?.kalender ?? defaultCalendar()));
      setConstructionSequence({
        datei: f.name,
        statusdatum: fromConstructionSequence.statusdatum,
        basisplan: fromConstructionSequence.basisplan,
        sollIst: constructionPlanTargetActual(fromConstructionSequence),
        vorlauf: constructionSequenceState()?.vorlauf ?? {},
        kosten: fromConstructionSequence.kosten,
      });
    }
    save(newSchedule({ projektName: project?.name ?? f.name, vorgaenge: processes }));
    setCutoffDate(today());
    setReport([t.read(f.name, e.vorgaenge.length), ...before, ...rows]);
    log(t.logRead(f.name, e.vorgaenge.length));
  };
  const load = () => services.chooseFile('.xlsx,.csv,.json', (f) => void read(f));
  const examples = Object.entries(services.exampleFiles()).filter(([n]) => /Bauzeitenplan.*\.xlsx$/i.test(n));

  const start = (
    <ui.Row kind="aktionen">
      <ui.Button kind={plan ? 'link' : 'haupt'} onClick={load}>
        {plan ? t.loadNew : t.load}
      </ui.Button>
      {examples.map(([path, bytes]) => {
        const name = path.split('/').at(-1) ?? path;
        return (
          <ui.Button key={path} onClick={() => void read(new File([bytes as BlobPart], name))}>
            {t.exampleFile(name)}
          </ui.Button>
        );
      })}
      <ui.Button
        onClick={() => {
          save(demoSchedule());
          setCutoffDate(DEMO_TODAY);
        }}
      >
        {t.demo}
      </ui.Button>
    </ui.Row>
  );
  const messages = report.length ? (
    <div data-terminbericht="">
      {report.slice(0, 30).map((l) => (
        <div key={l} className={classes.small}>
          {l}
        </div>
      ))}
    </div>
  ) : null;

  if (!plan || !b)
    return (
      <ui.Section title={t.title} lead={t.lead} data={{ 'data-termine': '' }}>
        <FromBlock />
        {start}
        {messages}
        <p className={classes.quiet}>{t.noPlan}</p>
      </ui.Section>
    );

  const settings = plan.einstellungen;
  const lv = Object.values(lvDates(b));
  return (
    <ui.Section title={t.title} lead={t.lead} data={{ 'data-termine': '' }}>
      <FromBlock />
      <ui.Row kind="auswahl">
        <span className={classes.strong}>{plan.projektName}</span>
        <ui.Input label={t.cutoffDate} kind="datum" value={cutoffDate} onChange={(x) => setCutoffDate(x || today())} />
      </ui.Row>
      {start}
      {messages}
      <p className={`${classes.quiet} ${classes.small}`}>{t.header(euro(b.vergabe.gesamtwert.summe), b.vergabe.euWeit, b.lose.length)}</p>
      <DateGantt b={b} />

      <ui.Subheading>{t.lotTitle}</ui.Subheading>
      <ui.Table
        data={{ 'data-lose': '' }}
        columns={[
          { key: 'los', label: t.lotColumns.lot },
          { key: 'gewerk', label: t.lotColumns.trade },
          { key: 'verfahren', label: t.lotColumns.procedure },
          { key: 'lvBis', label: t.lotColumns.lvUntil },
          { key: 'versand', label: t.lotColumns.versand },
          { key: 'ausfuehrung', label: t.lotColumns.execution },
          { key: 'puffer', label: t.lotColumns.buffer, count: true },
        ]}
        rows={b.lose.map((l) => {
          const lvStep = l.schritte.find((s) => s.art === 'lv-bearbeitung' || /lv/i.test(s.label));
          const dispatch = l.schritte.find((s) => /versand|veröffentlich|bekanntmach/i.test(s.label));
          const late = l.pufferAT !== null && l.pufferAT < 0;
          return {
            key: l.losId,
            cells: {
              los: l.losNr ?? '',
              gewerk: l.gewerkName,
              verfahren: (
                <>
                  {l.verfahrenLabel} <span className={`${classes.quiet} ${classes.small}`}>{t.procedureSource[l.verfahrenQuelle]}</span>
                  {l.imKontingent ? <span className={classes.small}> · {t.quotaMarker}</span> : null}
                </>
              ),
              lvBis: lvStep?.spaetestEnde ? germanDate(lvStep.spaetestEnde) : '—',
              versand: dispatch?.spaetestBeginn ? germanDate(dispatch.spaetestBeginn) : '—',
              ausfuehrung: germanDate(l.ausfuehrungsbeginn),
              puffer: <span className={late ? classes.strong : undefined}>{l.berechnet ? t.bufferAT(l.pufferAT) : (l.grund ?? t.notCalculated)}</span>,
            },
          };
        })}
      />

      <ui.Subheading>{t.lvDateTitle}</ui.Subheading>
      <p className={`${classes.quiet} ${classes.small}`}>{t.lvDatesLead}</p>
      <ui.Table
        columns={[
          { key: 'gewerk', label: t.lvColumns.trade },
          { key: 'bearbeitung', label: t.lvColumns.editing },
          { key: 'anAg', label: t.lvColumns.onAg },
          { key: 'versand', label: t.lvColumns.versand },
          { key: 'puffer', label: t.lvColumns.buffer },
        ]}
        rows={lv.map((x) => ({
          key: x.gewerk,
          cells: {
            gewerk: x.gewerkName,
            bearbeitung: `${x.lvBearbeitungVon ? germanDate(x.lvBearbeitungVon) : '—'} – ${x.lvBearbeitungBis ? germanDate(x.lvBearbeitungBis) : '—'}`,
            anAg: x.lvAnAg ? germanDate(x.lvAnAg) : '—',
            versand: x.versand ? germanDate(x.versand) : '—',
            puffer: <span className={x.pufferAT != null && x.pufferAT < 0 ? classes.strong : classes.quiet}>{x.pufferAT == null ? t.notCalculated : t.buffer(x.pufferAT)}</span>,
          },
        }))}
      />

      <ConstructionSequenceParts b={b} />
      <LeadTimePerTrade />

      {proposal && proposal.kandidaten.length > 0 ? (
        <>
          <ui.Subheading>{t.quota}</ui.Subheading>
          <p className={`${classes.quiet} ${classes.small}`}>
            {t.quotaLead} {proposal.heuristik}
          </p>
          <ui.Row kind="aktionen">
            <span className={classes.small}>{t.quotaSum(proposal.losIds.length, euro(proposal.summe), euro(proposal.budget))}</span>
            <ui.Button disabled={proposal.losIds.length === 0} onClick={() => save(setQuota(plan, proposal.losIds))}>
              {t.adoptProposal(proposal.losIds.length)}
            </ui.Button>
          </ui.Row>
          <ui.Table
            max={12}
            columns={[
              { key: 'gewerk', label: t.quotaColumns.trade },
              { key: 'loswert', label: t.quotaColumns.lotValue, count: true },
              { key: 'beginn', label: t.quotaColumns.start },
              { key: 'stand', label: t.quotaColumns.state },
            ]}
            rows={proposal.kandidaten.map((k) => ({
              key: k.losId,
              cells: {
                gewerk: k.gewerkName,
                loswert: `${euro(k.loswert)} €`,
                beginn: germanDate(k.ausfuehrungsbeginn),
                stand: (
                  <span className={proposal.losIds.includes(k.losId) ? classes.strong : classes.quiet}>
                    {proposal.losIds.includes(k.losId) ? t.inProposal : ''}
                    {k.reserveEuAT != null ? ` · EU ${k.reserveEuAT} AT` : ''}
                  </span>
                ),
              },
            }))}
          />
        </>
      ) : null}

      <ui.Subheading>{t.findings}</ui.Subheading>
      {b.befunde.length === 0 ? <p className={classes.quiet}>{t.noFindings}</p> : null}
      {b.befunde.map((f, i) => (
        <div key={`${f.code}-${i}`} className={classes.small}>
          <span className={f.schwere === 'hinweis' ? classes.quiet : classes.strong}>{f.schwere}</span> {f.text}{' '}
          <span className={classes.quiet}>
            {Object.entries(f.evidence)
              .map(([k, v]) => `${k}: ${v ?? '—'}`)
              .join(' · ')}
          </span>
        </div>
      ))}
      {b.nichtGeprueft.length > 0 ? (
        <>
          <ui.Subheading>{t.notChecked}</ui.Subheading>
          {b.nichtGeprueft.map((n) => (
            <div key={n.pruefung} className={classes.small}>
              <span className={classes.strong}>{n.pruefung}:</span> {n.grund}
            </div>
          ))}
        </>
      ) : null}

      <ui.Subheading>{t.rules}</ui.Subheading>
      <p className={`${classes.quiet} ${classes.small}`}>{t.rulesLead}</p>
      <ui.Table
        data={{ 'data-terminregeln': '' }}
        columns={[
          { key: 'regel', label: t.ruleColumns.rule },
          { key: 'wert', label: t.ruleColumns.value, count: true },
          { key: 'fundstelle', label: t.ruleColumns.foundBlock },
          { key: 'stand', label: t.ruleColumns.state },
        ]}
        rows={RULES.map((k) => {
          const r = settings[k];
          return {
            key: k,
            cells: {
              regel: r.label,
              wert: r.value == null ? <span className={classes.quiet}>{t.empty}</span> : `${r.value.toLocaleString('de-DE')} ${r.unit}`,
              fundstelle: <span className={`${classes.quiet} ${classes.small}`}>{quoteText(r.citation)}</span>,
              stand: r.confirmed ? (
                t.confirmed
              ) : r.value == null ? (
                <span className={classes.quiet}>{t.empty}</span>
              ) : (
                <>
                  <span className={classes.quiet}>{t.preset} · </span>
                  <ui.Button label={`${t.confirm}: ${r.label}`} onClick={() => save(setSettings(plan, { [k]: confirmRule(r) }))}>
                    {t.confirm}
                  </ui.Button>
                </>
              ),
            },
          };
        })}
      />

      <ui.Subheading>{t.rails}</ui.Subheading>
      <p className={`${classes.quiet} ${classes.small}`}>{t.railsLead}</p>
      {plan.terminschienen.map((s) => (
        <ui.Expand key={s.id} title={s.name}>
          {s.schritte.map((x) => (
            <Duration
              key={x.id}
              label={x.label}
              value={x.dauer.wert}
              unit={x.dauer.einheit}
              state={t.durationState(x.dauer.quelle, x.dauer.bestaetigt, x.mindestfrist ? t.deadline(x.mindestfrist.value ?? null, x.mindestfrist.citation?.clause ?? '') : null)}
              onValue={(v) => {
                try {
                  save(setDuration(plan, s.id, x.id, v));
                } catch (error) {
                  services.reportMessage(error instanceof Error ? error.message : String(error));
                }
              }}
            />
          ))}
        </ui.Expand>
      ))}

      <DateExcel plan={plan} b={b} cutoffDate={cutoffDate} />

      <ui.Subheading>{t.outputTitle}</ui.Subheading>
      <ui.Row kind="aktionen">
        <ui.Button
          kind="haupt"
          onClick={() =>
            downloadBytes(
              'Vergabeterminplan.xlsx',
              writeXlsx([
                { name: 'Vergabeterminplan', zeilen: asRows(awardScheduleTable(b)) },
                { name: 'LV-Termine', zeilen: asRows(lvScheduleTable(b)) },
              ]),
              XLSX,
            )
          }
        >
          {t.tables}
        </ui.Button>
        <ui.Button onClick={() => downloadBytes('Vergabeterminplan.csv', writeCsv(asRows(awardScheduleTable(b))), 'text/csv;charset=utf-8')}>{t.csv}</ui.Button>
        <ui.Button onClick={() => downloadBytes('LV-Terminplan.xlsx', writeXlsx([{ name: 'LV-Terminplan', zeilen: asRows(lvScheduleTable(b)) }]), XLSX)}>{t.lvSchedule}</ui.Button>
        <ui.Button
          onClick={() => {
            const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
            downloadBytes('Vergabeterminplan.ics', scheduleIcs(b, { dtstamp: stamp }), 'text/calendar');
          }}
        >
          {t.calendar}
        </ui.Button>
      </ui.Row>
    </ui.Section>
  );
}

/** One duration of a Terminschiene: typed out, then saved (empty = no value, never 0). */
function Duration({ label, value, unit, state, onValue }: { label: string; value: number | null; unit: string; state: string; onValue: (v: number | null) => void }) {
  const { ui, texts, classes } = useDesign();
  const [text, setText] = useState(value == null ? '' : String(value));
  return (
    <ui.Row kind="auswahl" data={{ 'data-dauer': '' }}>
      <span>{label}</span>
      <ui.Input
        label={texts.dates.duration(label)}
        placeholder="—"
        value={text}
        onChange={setText}
        onDone={() => {
          const v = text.trim() === '' ? null : Number.parseInt(text, 10);
          if (v === value || (v !== null && Number.isNaN(v))) return;
          onValue(v);
        }}
      />
      <span className={classes.quiet}>{unit}</span>
      <span className={`${classes.quiet} ${classes.small}`}>{state}</span>
    </ui.Row>
  );
}
