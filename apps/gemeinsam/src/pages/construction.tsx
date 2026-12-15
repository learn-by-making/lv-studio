/**
 * The Abrechnung (the tool of phase „Bau“) as shared building blocks: Auftrags-LV, Aufmaß, Spaltenprüfung,
 * Aufmaßprüfung, Nachträge, Rechnungsprüfung, Werte, Kostenverfolgung. Each part draws with the
 * layout's `Design`; every figure comes from `@lv-studio/abrechnung` through the store
 * (`bauAuswertung`). Nothing here writes the LV; a decision (status, sign-off, correction) is an
 * action with its reason.
 */
import { constructionEvaluation, constructionSave, downloadBytes, useStack, useStore } from '@lv-studio/app-state';
import { asBlockFile } from '../block-file.js';
import {
  type MeasurementField,
  CHANGE_ORDER_STATUS,
  type ChangeOrder,
  type ChangeOrderStatus,
  type CalculationApproach,
  type Invoice,
  costTracking,
  findConstructionPlanCosts,
  serviceProgress,
  agreementSum,
} from '@lv-studio/abrechnung';
import { contractFromContent, constructionAwards, awardWithoutContract } from '@lv-studio/app-state';
import { eur, fmt } from '@lv-studio/lv-model';
import { outputLabel, catchUp, trackTitle } from '@lv-studio/stapel';
import { germanDate } from '@lv-studio/termine';
import { CHARSET_NAME } from '@lv-studio/datei';
import { type ReactNode, useMemo, useState } from 'react';
import { useDesign } from '../controls/design.js';

const st = () => useStore.getState();
let counter = 0;
const newId = (p: string) => `${p}-${Date.now().toString(36)}-${(++counter).toString(36)}`;

function countOrNull(text: string): number | null {
  if (text.trim() === '') return null;
  const n = Number(text.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}


function useConstruction() {
  const construction = useStore((s) => s.construction);
  return { bau: construction, a: useMemo(() => constructionEvaluation(construction), [construction]) };
}

function useReport() {
  const { services } = useDesign();
  return (r: { ok: boolean; text?: string; reason?: string }) => services.reportMessage(r.ok ? (r.text ?? '') : (r.reason ?? ''));
}

function Download({ lot }: { lot: (f: 'xlsx' | 'pdf' | 'csv') => { ok: true; name: string; inhalt: Uint8Array | string; mime: string } | { ok: false; grund: string } }) {
  const { ui, texts, services } = useDesign();
  const t = texts.construction;
  return (
    <ui.Output
      label={t.download}
      button={t.download}
      options={(['xlsx', 'pdf', 'csv'] as const).map((f) => ({ value: f, label: t.format[f] }))}
      onOutput={(f) => {
        const d = lot(f);
        if (d.ok) downloadBytes(d.name, d.inhalt, d.mime);
        else services.reportMessage(d.grund);
      }}
    />
  );
}

/** The title of the Vergabe that withdrew the Auftrag this Abrechnung still works with, or `null`. */
function useAwardWithoutContract(): string | null {
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const agreement = useStore((s) => s.construction.vertrag);
  const contract = useStore((s) => s.contract);
  if (!stack) return null;
  const id = awardWithoutContract(agreement, stack.tracks, { track: active, contract: contract });
  const track = id ? stack.tracks.find((x) => x.id === id) : undefined;
  return track ? trackTitle(stack, track) : null;
}

/** „Auftrag vom 02.11.2026" or „ohne Auftragsdatum": a missing date stays missing. */
function dateText(t: { contractFrom: (d: string) => string; withoutContractDate: string }, date: string | null): string {
  return date ? t.contractFrom(germanDate(date)) : t.withoutContractDate;
}

/* ---------------- Auftrags-LV ---------------- */

export function ConstructionAgreement() {
  const { bau: construction } = useConstruction();
  const mirror = useStore((s) => s.moduleResults.preisspiegel.at(-1));
  const { ui, texts, services, classes } = useDesign();
  const reportMessage = useReport();
  const t = texts.construction;
  const [bidder, setBidder] = useState('0');
  const [on, setOn] = useState('');
  const v = construction.vertrag;
  const sum = v ? agreementSum(v) : null;
  const back = useAwardWithoutContract();
  return (
    <div data-bau-vertrag>
      <ui.Subheading>{t.agreementTitle}</ui.Subheading>
      {v && back ? (
        <p className={`${classes.small} ${classes.strong} ${classes.warning}`} data-auftrag-zurueckgenommen="" role="status" title={t.undoneTip(v.auftragnehmer)}>
          {t.undone(back)}
        </p>
      ) : null}
      {v && sum ? (
        <p className={classes.small}>
          <span className={classes.strong}>{t.agreementRow(v.auftragnehmer, v.positionen.length, eur(sum.summe), sum.ohne)}</span>
          <span className={classes.quiet}>
            {' '}
            · {dateText(t, v.datum)} · {v.quelle}
          </span>
        </p>
      ) : (
        <p className={`${classes.quiet} ${classes.small}`} title={t.noAgreementTip}>
          {t.noAgreement}
        </p>
      )}
      <ui.Row kind="aktionen">
        {mirror && mirror.bieter.length > 0 ? (
          <>
            <ui.Choice label={t.bidderChoice} name="bau-bieter" value={bidder} options={mirror.bieter.map((b, i) => ({ value: String(i), label: b }))} onChoice={setBidder} />
            <ui.Button kind="haupt" onClick={() => reportMessage(st().constructionContractFromBidComparison(Number(bidder)))}>
              {t.fromBidComparison}
            </ui.Button>
          </>
        ) : null}
        <ui.Input label={t.contractor} value={on} onChange={setOn} />
        <ui.Button
          onClick={() =>
            services.chooseFile('.x86,.X86,.xml', (f) => {
              void asBlockFile(f).then((d) => reportMessage(st().constructionContractFromX86(d, on)));
            })
          }
        >
          {t.loadX86}
        </ui.Button>
        {v ? <ui.Button onClick={() => reportMessage(st().constructionContractRemove())}>{t.removeAgreement}</ui.Button> : null}
      </ui.Row>
    </div>
  );
}

/* ---------------- Vergabe: Auftrag ---------------- */

/**
 * The Auftrag of a Vergabe: the bidder chosen in the Preisspiegel becomes the Auftrags-LV and is
 * handed to the Gewerk's Abrechnung as `auftrag`. No ranking and no recommendation: the planner chooses.
 */
export function AwardContract() {
  const contract = useStore((s) => s.contract);
  const mirror = useStore((s) => s.moduleResults.preisspiegel.at(-1));
  const { ui, texts, classes } = useDesign();
  const reportMessage = useReport();
  const t = texts.construction;
  const [bidder, setBidder] = useState('0');
  // Empty stays empty: no date is ever filled in for the planner.
  const [date, setDate] = useState(contract?.datum ?? '');
  const sum = contract ? agreementSum(contract) : null;
  return (
    <div data-vergabe-auftrag>
      <ui.Subheading>{t.contractTitle}</ui.Subheading>
      {contract && sum ? (
        <p className={classes.small}>
          <span className={classes.strong}>{t.agreementRow(contract.auftragnehmer, contract.positionen.length, eur(sum.summe), sum.ohne)}</span>
          <span className={classes.quiet}>
            {' '}
            · {dateText(t, contract.datum)} · <span title={t.contractNextTip}>{t.contractNext}</span>
          </span>
        </p>
      ) : (
        <p className={`${classes.quiet} ${classes.small}`} title={mirror ? t.noContractTip : t.contractWithoutMirrorTip}>
          {mirror ? t.noContract : t.contractWithoutMirror}
        </p>
      )}
      <ui.Row kind="aktionen">
        {mirror && mirror.bieter.length > 0 ? (
          <>
            <ui.Choice label={t.contractBidder} name="vergabe-bieter" value={bidder} options={mirror.bieter.map((b, i) => ({ value: String(i), label: b }))} onChoice={setBidder} />
            <ui.Button kind="haupt" onClick={() => void st().contractFromBidComparison(Number(bidder), date || null).then(reportMessage)}>
              {t.contractSet}
            </ui.Button>
          </>
        ) : null}
        {mirror || contract ? <ui.Input label={t.contractDate} kind="datum" value={date} onChange={setDate} /> : null}
        {contract && (date || null) !== contract.datum ? (
          <ui.Button onClick={() => void st().contractDateSet(date || null).then(reportMessage)}>{t.setContractDate}</ui.Button>
        ) : null}
        {contract ? <ui.Button onClick={() => reportMessage(st().contractRemove())}>{t.contractBack}</ui.Button> : null}
      </ui.Row>
    </div>
  );
}

/**
 * What arrived from another workflow and the engine can take into this one: the
 * Gewerk's LV into its Vergabe, the Vergabe's Auftrag into the Abrechnung. Taken on a click, logged.
 */
export function InflowAdoption() {
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const { ui, texts, classes } = useDesign();
  const reportMessage = useReport();
  const t = texts.construction;
  const track = stack?.tracks.find((x) => x.id === active);
  if (!stack || !track) return null;
  const open = catchUp(stack, track.id).filter((n) => (n.output === 'lv' && track.phase === 'vergabe') || (n.output === 'auftrag' && track.phase === 'bau'));
  if (open.length === 0) return null;
  return (
    <div data-zufluss-uebernahme="">
      <ui.Subheading>{t.inflowTitle}</ui.Subheading>
      {open.map((n) => {
        const from = stack.tracks.find((x) => x.id === n.from);
        // A withdrawn Auftrag is heard, not taken over: nothing arrives to take.
        const back = n.output === 'auftrag' && !!from && !contractFromContent(from.content);
        return (
          <div key={`${n.from}-${n.output}`}>
            <p className={classes.small}>{t.inflowRow(outputLabel(n.output), from ? trackTitle(stack, from) : n.from, n.current, n.occasion)}</p>
            <ui.Row kind="aktionen">
              <ui.Button
                kind="haupt"
                onClick={() => {
                  const r = useStack.getState().inflowAdopt(n);
                  if (r) reportMessage(r);
                }}
              >
                {back ? t.toAcknowledgement : t.adopt}
              </ui.Button>
            </ui.Row>
          </div>
        );
      })}
    </div>
  );
}

/** Above a Preisspiegel that still sits in an Export Spur: where it belongs now. */
export function BidComparisonMoveHint() {
  const phase = useStack((s) => s.stack?.tracks.find((x) => x.id === s.activeTrack)?.phase ?? null);
  const { texts, classes } = useDesign();
  return phase === 'export' ? (
    <p className={`${classes.quiet} ${classes.small}`} title={texts.construction.mirrorInExportTip} data-preisspiegel-umzug="">
      {texts.construction.mirrorInExport}
    </p>
  ) : null;
}

/* ---------------- Aufmaß ---------------- */

function ApproachForm({ measurementId }: { measurementId: string }) {
  const { ui, texts } = useDesign();
  const reportMessage = useReport();
  const t = texts.construction;
  const [oz, setOz] = useState('');
  const [explanation, setExplanation] = useState('');
  const [expression, setExpression] = useState('');
  const [faktor, setFaktor] = useState('');
  const [deduction, setDeduction] = useState(false);
  return (
    <ui.Row kind="aktionen" data={{ 'data-bau-ansatz-neu': '' }}>
      <ui.Input label={t.oz} value={oz} onChange={setOz} />
      <ui.Input label={t.erlaeuterung} value={explanation} onChange={setExplanation} />
      <ui.Input label={t.approach} value={expression} onChange={setExpression} />
      <ui.Input label={t.faktor} value={faktor} onChange={setFaktor} />
      <ui.Tick label={t.abzug} on={deduction} onSwitch={() => setDeduction(!deduction)} />
      <ui.Button
        onClick={() => {
          const approach: CalculationApproach = { id: newId('ansatz'), oz: oz.trim(), v: '', kz: '', erlaeuterung: explanation.trim().slice(0, 9), abzug: deduction, faktor: countOrNull(faktor), fn: '91', ausdruck: expression.trim(), adresse: null };
          const r = st().constructionRateSet(measurementId, approach);
          reportMessage(r);
          if (r.ok) {
            setExpression('');
            setFaktor('');
            setDeduction(false);
          }
        }}
      >
        {t.approachAdd}
      </ui.Button>
    </ui.Row>
  );
}

export function ConstructionMeasurements() {
  const { bau: construction, a } = useConstruction();
  const { ui, texts, services, classes } = useDesign();
  const reportMessage = useReport();
  const t = texts.construction;
  const [name, setName] = useState('');
  const [charset, setCharset] = useState<'windows-1252' | 'cp850'>('windows-1252');
  return (
    <div data-bau-aufmasse>
      <ui.Subheading>{t.measurementTitle}</ui.Subheading>
      <ui.Row kind="aktionen">
        <ui.Button
          kind="haupt"
          onClick={() =>
            services.chooseFile('.d11,.D11,.da11,.reb,.txt,.xlsx,.csv', (f) => {
              void asBlockFile(f).then((d) => st().constructionMeasurementLoad(d).then(reportMessage));
            })
          }
        >
          {t.loadMeasurement}
        </ui.Button>
        <ui.Input label={t.measurementName} value={name} onChange={setName} />
        <ui.Button
          onClick={() => {
            reportMessage(st().constructionMeasurementNew(name, new Date().toISOString().slice(0, 10)));
            setName('');
          }}
        >
          {t.measurementNew}
        </ui.Button>
      </ui.Row>
      {a.aufmasse.map(({ aufmass: measurement, ergebnis: result }) => {
        const open = result.summen.reduce((n, s) => n + s.offen, 0);
        return (
          <div key={measurement.id} data-bau-aufmass={measurement.id}>
            <p className={classes.small}>
              <span className={classes.strong}>{measurement.name}</span> <span className={classes.quiet}>· {measurement.quelle} · {t.approaches(measurement.ansaetze.length, open)}</span>
            </p>
            {measurement.meldungen.length > 0 ? <p className={`${classes.quiet} ${classes.small}`}>{measurement.meldungen.slice(0, 5).join(' · ')}</p> : null}
            {measurement.ansaetze.length > 0 ? (
              <ui.Table
                columns={[
                  { key: 'oz', label: t.oz, count: true },
                  { key: 'erl', label: t.erlaeuterung },
                  { key: 'ansatz', label: t.approach },
                  { key: 'ergebnis', label: t.result, count: true },
                  { key: 'x', label: '' },
                ]}
                rows={measurement.ansaetze.map((z) => {
                  const e = result.ergebnisse.get(z.id);
                  return {
                    key: z.id,
                    cells: {
                      oz: z.oz,
                      erl: z.erlaeuterung,
                      ansatz: `${z.abzug ? '− ' : ''}${z.faktor && z.faktor !== 1 ? `${fmt(z.faktor)} × ` : ''}${z.ausdruck}${z.kz ? ` [${z.kz}]` : ''}`,
                      ergebnis: e?.wert == null ? <span className={classes.strong} title={e?.grund ?? undefined}>{t.withoutResult}</span> : fmt(e.wert),
                      x: <ui.Button onClick={() => reportMessage(st().constructionRateRemove(measurement.id, z.id))}>{t.removeMeasurement}</ui.Button>,
                    } as Record<string, ReactNode>,
                  };
                })}
                max={60}
              />
            ) : null}
            <ui.Table
              columns={[
                { key: 'oz', label: t.sumPerOz, count: true },
                { key: 'summe', label: t.result, count: true },
                { key: 'hinweis', label: '' },
              ]}
              rows={result.summen.map((s) => ({
                key: s.oz,
                cells: {
                  oz: s.oz,
                  summe: s.summe === null ? '—' : fmt(s.summe),
                  hinweis: [s.offen ? `${t.unvollstaendig}: ${s.gruende.join('; ')}` : '', s.schaetz ? t.estimated : ''].filter(Boolean).join(' · '),
                },
              }))}
            />
            <ApproachForm measurementId={measurement.id} />
            <ui.Row kind="aktionen">
              <ui.Choice
                label={t.measurementCharset}
                name={`zeichensatz-${measurement.id}`}
                list
                value={charset}
                options={(['windows-1252', 'cp850'] as const).map((z) => ({ value: z, label: CHARSET_NAME[z] }))}
                onChoice={setCharset}
              />
              <ui.Button
                onClick={() => {
                  const d = st().constructionMeasurementDa11(measurement.id, charset);
                  if (d.ok) {
                    downloadBytes(d.name, d.inhalt, d.mime);
                    if (d.hinweis) services.reportMessage(d.hinweis);
                  } else services.reportMessage(d.grund);
                }}
              >
                {t.measurementDa11}
              </ui.Button>
              <ui.Button onClick={() => reportMessage(st().constructionMeasurementRemove(measurement.id))}>{t.removeMeasurement}</ui.Button>
            </ui.Row>
          </div>
        );
      })}
      {construction.aufmasse.length === 0 ? null : null}
    </div>
  );
}

/** The intermediate step for a table: the proposed columns, confirmed by the planner. */
export function ConstructionColumnCheck() {
  const open = useStore((s) => s.constructionTableOpen);
  const { ui, texts, classes } = useDesign();
  const reportMessage = useReport();
  if (!open) return null;
  const t = texts.construction;
  const options = [{ value: '', label: t.noColumn }, ...open.table.spalten.map((s) => ({ value: s.key, label: s.label }))];
  return (
    <div data-bau-spalten>
      <ui.Subheading>{t.assignmentTitle(open.name)}</ui.Subheading>
      <ui.Row kind="auswahl">
        {(Object.keys(t.fields) as MeasurementField[]).map((f) => (
          <span key={f}>
            <span className={classes.small}>{t.fields[f]}: </span>
            <ui.Choice label={t.fields[f]} name={`bau-spalte-${f}`} value={open.assignment[f] ?? ''} options={options} onChoice={(w) => st().constructionTableAssign(f, w === '' ? null : w)} />
          </span>
        ))}
      </ui.Row>
      <ui.Table
        columns={open.table.spalten.map((s) => ({ key: s.key, label: s.label }))}
        rows={open.table.zeilen.slice(0, 8).map((z, i) => ({ key: String(i), cells: Object.fromEntries(open.table.spalten.map((s) => [s.key, z[s.key] == null ? '' : String(z[s.key])])) }))}
      />
      <ui.Row kind="aktionen">
        <ui.Button tip={t.assignmentTip} kind="haupt" onClick={() => reportMessage(st().constructionTableAdopt())}>
          {t.adopt}
        </ui.Button>
        <ui.Button onClick={() => st().constructionTableDiscard()}>{t.discard}</ui.Button>
      </ui.Row>
    </div>
  );
}

/* ---------------- Aufmaßprüfung ---------------- */

export function ConstructionMeasurementCheck() {
  const { bau: construction, a } = useConstruction();
  const { ui, texts, classes } = useDesign();
  const t = texts.construction;
  const [band, setBand] = useState(construction.mengenBand.value === null ? '' : String(construction.mengenBand.value));
  if (!a.pruefung) return null;
  const p = a.pruefung;
  return (
    <div data-bau-pruefung>
      <ui.Subheading>{t.checkTitle}</ui.Subheading>
      <ui.Row kind="aktionen">
        <ui.Input
          label={t.quantitiesBand}
          value={band}
          onChange={(w) => {
            setBand(w);
            const n = countOrNull(w);
            if (w.trim() === '' || (n !== null && n >= 0)) st().constructionValuesSet({ quantitiesBand: { value: n, source: 'planer', confirmed: false } });
          }}
        />
        <ui.Tick label={t.confirmed} on={construction.mengenBand.confirmed} onSwitch={() => st().constructionValuesSet({ quantitiesBand: { ...construction.mengenBand, confirmed: !construction.mengenBand.confirmed } })} />
        <span className={`${classes.quiet} ${classes.small}`}>{construction.mengenBand.value === null ? t.empty : construction.mengenBand.confirmed ? t.confirmed : t.preset}</span>
      </ui.Row>
      <p className={classes.small}>
        {(Object.keys(p.zahlen) as (keyof typeof p.zahlen)[])
          .filter((k) => p.zahlen[k] > 0)
          .map((k) => `${p.zahlen[k]} ${t.findings[k]}`)
          .join(' · ')}
      </p>
      <ui.Table
        columns={[
          { key: 'oz', label: t.oz, count: true },
          { key: 'kurztext', label: t.shortText },
          { key: 'vertrag', label: t.agreementQuantity, count: true },
          { key: 'aufmass', label: t.measuredQuantity, count: true },
          { key: 'abw', label: t.deviation, count: true },
          { key: 'befund', label: t.finding },
        ]}
        rows={p.zeilen.map((z) => ({
          key: z.oz,
          cells: {
            oz: z.oz,
            kurztext: z.kurztext,
            vertrag: z.vertragsmenge === null ? '—' : fmt(z.vertragsmenge),
            aufmass: z.aufmassmenge === null ? '—' : fmt(z.aufmassmenge),
            abw: z.abweichungProzent === null ? '—' : `${fmt(z.abweichungProzent)} %`,
            befund: (
              <span title={z.text}>
                <span className={z.befund === 'ok' ? undefined : classes.strong}>{t.findings[z.befund]}</span>
                <span className={`${classes.quiet} ${classes.small}`}> {z.befund === 'ok' ? '' : z.text}</span>
              </span>
            ),
          },
        }))}
        max={200}
      />
      <Download lot={(f) => st().constructionMeasurementCheckFile(f)} />
    </div>
  );
}

/* ---------------- Nachträge ---------------- */

function ChangeOrderCard({ nt }: { nt: ChangeOrder }) {
  const { a } = useConstruction();
  const { ui, texts, classes } = useDesign();
  const reportMessage = useReport();
  const t = texts.construction;
  const [status, setStatus] = useState<ChangeOrderStatus>(nt.status);
  const [reason, setReason] = useState('');
  const [pos, setPos] = useState({ oz: '', kurztext: '', einheit: '', menge: '', ep: '', bezugOz: '' });
  const pr = a.nachtraege.find((x) => x.nachtrag.id === nt.id)?.pruefung;
  const setPosition = (i: number, patch: Partial<ChangeOrder['positionen'][number]>) =>
    reportMessage(st().constructionChangeOrderSet({ ...nt, positionen: nt.positionen.map((p, k) => (k === i ? { ...p, ...patch } : p)) }));
  return (
    <div data-bau-nachtrag={nt.nr}>
      <p className={classes.small}>
        <span className={classes.strong}>
          {nt.nr} {nt.titel}
        </span>{' '}
        <span className={classes.quiet}>
          · {nt.ursache} · {t.status}: {nt.status}
          {pr ? ` · ${t.offered} ${pr.summeAngeboten === null ? '—' : eur(pr.summeAngeboten)} · ${t.checked} ${pr.summeGeprueft === null ? '—' : eur(pr.summeGeprueft)}` : ''}
          {pr?.ungeprueft ? ` · ${t.unchecked(pr.ungeprueft)}` : ''}
        </span>
      </p>
      {pr?.summenBefund ? <p className={`${classes.strong} ${classes.small}`}>{pr.summenBefund}</p> : null}
      {nt.positionen.length > 0 && pr ? (
        <ui.Table
          columns={[
            { key: 'oz', label: t.oz, count: true },
            { key: 'kurztext', label: t.shortText },
            { key: 'menge', label: t.menge, count: true },
            { key: 'ep', label: t.ep, count: true },
            { key: 'vep', label: t.agreementEp, count: true },
            { key: 'gep', label: t.epChecked, count: true },
            { key: 'befund', label: t.finding },
          ]}
          rows={pr.zeilen.map((z, i) => ({
            key: `${z.oz}-${i}`,
            cells: {
              oz: z.oz,
              kurztext: z.kurztext,
              menge: z.menge === null ? '—' : fmt(z.menge),
              ep: z.ep === null ? '—' : fmt(z.ep),
              vep: z.vertragsEp === null ? '—' : fmt(z.vertragsEp),
              gep: (
                <CheckedField
                  value={z.epGeprueft}
                  onSet={(ep, g) => setPosition(i, { epGeprueft: ep, grund: g })}
                />
              ),
              befund: z.befunde.length ? <span className={classes.small}>{z.befunde.join(' · ')}</span> : '',
            },
          }))}
        />
      ) : null}
      <ui.Row kind="aktionen">
        <ui.Input label={t.oz} value={pos.oz} onChange={(w) => setPos({ ...pos, oz: w })} />
        <ui.Input label={t.shortText} value={pos.kurztext} onChange={(w) => setPos({ ...pos, kurztext: w })} />
        <ui.Input label={t.einheit} value={pos.einheit} onChange={(w) => setPos({ ...pos, einheit: w })} />
        <ui.Input label={t.menge} value={pos.menge} onChange={(w) => setPos({ ...pos, menge: w })} />
        <ui.Input label={t.ep} value={pos.ep} onChange={(w) => setPos({ ...pos, ep: w })} />
        <ui.Input label={t.referenceOz} value={pos.bezugOz} onChange={(w) => setPos({ ...pos, bezugOz: w })} />
        <ui.Button
          onClick={() => {
            if (pos.oz.trim() === '') return;
            reportMessage(
              st().constructionChangeOrderSet({
                ...nt,
                positionen: [
                  ...nt.positionen,
                  { oz: pos.oz.trim(), kurztext: pos.kurztext.trim(), einheit: pos.einheit.trim(), menge: countOrNull(pos.menge), ep: countOrNull(pos.ep), bezugOz: pos.bezugOz.trim() || null, epGeprueft: null, grund: null },
                ],
              }),
            );
            setPos({ oz: '', kurztext: '', einheit: '', menge: '', ep: '', bezugOz: '' });
          }}
        >
          {t.positionAdd}
        </ui.Button>
      </ui.Row>
      <ui.Row kind="aktionen">
        <ui.Choice label={t.status} name={`nt-status-${nt.id}`} value={status} options={CHANGE_ORDER_STATUS.map((s) => ({ value: s, label: s }))} onChoice={setStatus} />
        <ui.Input label={t.statusReason} value={reason} onChange={setReason} />
        <ui.Button
          onClick={() => {
            const r = st().constructionChangeOrderStatus(nt.id, status, reason);
            reportMessage(r);
            if (r.ok) setReason('');
          }}
        >
          {t.setStatus}
        </ui.Button>
      </ui.Row>
    </div>
  );
}

function CheckedField({ value, onSet }: { value: number | null; onSet: (ep: number | null, reason: string | null) => void }) {
  const { ui, texts } = useDesign();
  const t = texts.construction;
  const [ep, setEp] = useState(value === null ? '' : String(value).replace('.', ','));
  const [reason, setReason] = useState('');
  return (
    <span>
      <ui.Input label={t.epChecked} value={ep} onChange={setEp} />
      <ui.Input label={t.reason} value={reason} onChange={setReason} />
      <ui.Button onClick={() => onSet(countOrNull(ep), reason.trim() || null)}>{t.adopt}</ui.Button>
    </span>
  );
}

export function ConstructionChangeOrders() {
  const { bau: construction } = useConstruction();
  const { ui, texts } = useDesign();
  const reportMessage = useReport();
  const t = texts.construction;
  const [number, setNumber] = useState('');
  const [title, setTitle] = useState('');
  const [cause, setCause] = useState('');
  return (
    <div data-bau-nachtraege>
      <ui.Subheading>{t.changeOrderTitle}</ui.Subheading>
      <ui.Row kind="aktionen">
        <ui.Input label={t.changeOrderNumber} value={number} onChange={setNumber} />
        <ui.Input label={t.changeOrderTitleField} value={title} onChange={setTitle} />
        <ui.Input label={t.cause} value={cause} onChange={setCause} />
        <ui.Button
          kind="haupt"
          onClick={() => {
            const r = st().constructionChangeOrderSet({ id: newId('nt'), nr: number.trim(), titel: title.trim(), ursache: cause.trim(), status: 'angemeldet', datum: new Date().toISOString().slice(0, 10), positionen: [], angebotssumme: null, historie: [] });
            reportMessage(r);
            if (r.ok) {
              setNumber('');
              setTitle('');
              setCause('');
            }
          }}
        >
          {t.changeOrderNew}
        </ui.Button>
      </ui.Row>
      {construction.nachtraege.map((n) => (
        <ChangeOrderCard key={n.id} nt={n} />
      ))}
    </div>
  );
}

/* ---------------- Rechnungen ---------------- */

function InvoiceCard({ r }: { r: Invoice }) {
  const { bau: construction, a } = useConstruction();
  const { ui, texts, classes } = useDesign();
  const reportMessage = useReport();
  const t = texts.construction;
  const p = a.rechnungen.find((x) => x.rechnung.id === r.id)?.pruefung;
  const to = r.status === 'geprüft';
  const [correction, setCorrection] = useState<Record<string, { quantity: string; reason: string }>>({});
  return (
    <div data-bau-rechnung={r.nr}>
      <p className={classes.small}>
        <span className={classes.strong}>{r.nr}</span>{' '}
        <span className={classes.quiet}>
          · {r.datum ?? ''} · {r.angefordertNetto === null ? '' : `${t.requested} ${eur(r.angefordertNetto)}`}
          {to && r.geprueftNetto !== null ? ` · ${t.checkedAt(eur(r.geprueftNetto))}` : ''}
        </span>
      </p>
      {!to ? (
        <ui.Row kind="auswahl">
          <span className={classes.small}>{t.measurementsTheInvoice}:</span>
          {construction.aufmasse.map((x) => (
            <ui.Tick
              key={x.id}
              label={x.name}
              on={r.aufmassIds.includes(x.id)}
              onSwitch={() => reportMessage(st().constructionInvoiceSet({ ...r, aufmassIds: r.aufmassIds.includes(x.id) ? r.aufmassIds.filter((y) => y !== x.id) : [...r.aufmassIds, x.id] }))}
            />
          ))}
        </ui.Row>
      ) : null}
      {p ? (
        <>
          <ui.Table
            columns={[
              { key: 'ok', label: t.ticked },
              { key: 'oz', label: t.oz, count: true },
              { key: 'kurztext', label: t.shortText },
              { key: 'menge', label: t.menge, count: true },
              { key: 'ep', label: 'EP', count: true },
              { key: 'betrag', label: '€', count: true },
              { key: 'korr', label: t.correction },
            ]}
            rows={p.zeilen.map((z) => ({
              key: z.oz,
              cells: {
                ok: to ? (z.abgehakt ? '✓' : '') : <ui.Tick label={`${z.oz} ${t.ticked}`} on={z.abgehakt} onSwitch={() => reportMessage(st().constructionInvoiceTick(r.id, z.oz))} />,
                oz: z.oz,
                kurztext: (
                  <span>
                    {z.kurztext}
                    {z.hinweis ? <span className={`${classes.quiet} ${classes.small}`}> · {z.hinweis}</span> : null}
                  </span>
                ),
                menge: z.menge === null ? '—' : fmt(z.menge),
                ep: z.ep === null ? '—' : fmt(z.ep),
                betrag: z.betrag === null ? '—' : fmt(z.betrag),
                korr: to ? (
                  ''
                ) : (
                  <span>
                    <ui.Input label={t.menge} value={correction[z.oz]?.quantity ?? ''} onChange={(w) => setCorrection({ ...correction, [z.oz]: { quantity: w, reason: correction[z.oz]?.reason ?? '' } })} />
                    <ui.Input label={t.correctionReason} value={correction[z.oz]?.reason ?? ''} onChange={(w) => setCorrection({ ...correction, [z.oz]: { quantity: correction[z.oz]?.quantity ?? '', reason: w } })} />
                    <ui.Button onClick={() => reportMessage(st().constructionInvoiceCorrect(r.id, z.oz, countOrNull(correction[z.oz]?.quantity ?? ''), correction[z.oz]?.reason ?? ''))}>{t.adopt}</ui.Button>
                  </span>
                ),
              },
            }))}
            max={300}
          />
          <ui.Table
            columns={[
              { key: 'was', label: '' },
              { key: 'wert', label: '€', count: true },
            ]}
            rows={[
              ...p.nachtraege.map((n) => ({ key: n.nr, cells: { was: n.nr, wert: n.betrag === null ? '—' : fmt(n.betrag) } })),
              { key: 'l', cells: { was: <span className={classes.strong}>{t.service}</span>, wert: fmt(p.leistungNetto) } },
              { key: 'v', cells: { was: t.before, wert: fmt(-p.vorherGeprueft) } },
              { key: 'e', cells: { was: t.retention, wert: p.einbehalt === null ? t.notSet : fmt(-p.einbehalt) } },
              { key: 'n', cells: { was: <span className={classes.strong}>{t.payableNet}</span>, wert: fmt(p.zahlbarNetto) } },
              { key: 'u', cells: { was: t.vat, wert: p.umsatzsteuer === null ? t.notSet : fmt(p.umsatzsteuer) } },
              { key: 'b', cells: { was: <span className={classes.strong}>{t.payableGross}</span>, wert: p.zahlbarBrutto === null ? '—' : fmt(p.zahlbarBrutto) } },
              ...(p.skonto !== null ? [{ key: 's', cells: { was: t.cashDiscount, wert: fmt(p.skonto) } }] : []),
              ...(p.differenzZurForderung !== null ? [{ key: 'd', cells: { was: t.difference, wert: fmt(p.differenzZurForderung) } }] : []),
            ]}
          />
          {p.hinweise.length > 0 ? <p className={`${classes.quiet} ${classes.small}`}>{p.hinweise.join(' · ')}</p> : null}
        </>
      ) : null}
      <ui.Row kind="aktionen">
        {!to ? (
          <>
            <ui.Button kind="haupt" onClick={() => reportMessage(st().constructionInvoiceRelease(r.id))}>
              {t.release}
            </ui.Button>
            <ui.Button onClick={() => reportMessage(st().constructionInvoiceRemove(r.id))}>{t.removeMeasurement}</ui.Button>
          </>
        ) : null}
        <Download lot={(f) => st().constructionInvoiceFile(r.id, f === 'csv' ? 'xlsx' : f)} />
      </ui.Row>
    </div>
  );
}

export function ConstructionInvoices() {
  const { bau: construction } = useConstruction();
  const { ui, texts } = useDesign();
  const reportMessage = useReport();
  const t = texts.construction;
  const [number, setNumber] = useState('');
  const [amount, setAmount] = useState('');
  const [end, setEnd] = useState(false);
  if (!construction.vertrag) return null;
  return (
    <div data-bau-rechnungen>
      <ui.Subheading>{t.invoiceTitle}</ui.Subheading>
      <ui.Row kind="aktionen">
        <ui.Input label={t.invoiceNumber} value={number} onChange={setNumber} />
        <ui.Input label={t.requested} value={amount} onChange={setAmount} />
        <ui.Tick label={t.end} on={end} onSwitch={() => setEnd(!end)} />
        <ui.Button
          kind="haupt"
          onClick={() => {
            const r = st().constructionInvoiceSet({
              id: newId('rechnung'),
              nr: number.trim() || `${construction.rechnungen.length + 1}. ${end ? 'SR' : 'AR'}`,
              art: end ? 'schluss' : 'abschlag',
              datum: new Date().toISOString().slice(0, 10),
              angefordertNetto: countOrNull(amount),
              aufmassIds: construction.aufmasse.map((x) => x.id),
              abgehakt: {},
              korrekturen: {},
              geprueftNetto: null,
              status: 'offen',
            });
            reportMessage(r);
            if (r.ok) {
              setNumber('');
              setAmount('');
            }
          }}
        >
          {t.invoiceNew}
        </ui.Button>
      </ui.Row>
      {construction.rechnungen.map((r) => (
        <InvoiceCard key={r.id} r={r} />
      ))}
    </div>
  );
}

/* ---------------- Werte und Kosten ---------------- */

function ValueField({ label, value, onSet }: { label: string; value: { value: number | null; source: string; confirmed: boolean }; onSet: (w: { value: number | null; source: 'planer' | 'vorbelegt'; confirmed: boolean }) => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.construction;
  const [text, setText] = useState(value.value === null ? '' : String(value.value).replace('.', ','));
  return (
    <span>
      <ui.Input
        label={label}
        value={text}
        onChange={(w) => {
          setText(w);
          const n = countOrNull(w);
          if (w.trim() === '' || n !== null) onSet({ value: n, source: 'planer', confirmed: false });
        }}
      />
      <ui.Tick label={t.confirmed} on={value.confirmed} onSwitch={() => onSet({ value: value.value, source: value.source === 'planer' ? 'planer' : 'vorbelegt', confirmed: !value.confirmed })} />
      <span className={`${classes.quiet} ${classes.small}`}> {value.value === null ? t.empty : value.confirmed ? t.confirmed : value.source === 'vorbelegt' ? t.preset : ''}</span>
    </span>
  );
}

export function ConstructionValues() {
  const { bau: construction } = useConstruction();
  const { ui, texts } = useDesign();
  const t = texts.construction;
  const [budget, setBudget] = useState(construction.budget === null ? '' : String(construction.budget).replace('.', ','));
  const [kg, setKg] = useState(construction.kg ?? '');
  return (
    <div data-bau-werte>
      <ui.Subheading>{t.valueTitle}</ui.Subheading>
      <ui.Row kind="aktionen">
        <ValueField label={t.valueVat} value={construction.werte.umsatzsteuerProzent} onSet={(w) => st().constructionValuesSet({ umsatzsteuerProzent: w })} />
        <ValueField label={t.valueRetention} value={construction.werte.einbehaltProzent} onSet={(w) => st().constructionValuesSet({ einbehaltProzent: w })} />
        <ValueField label={t.valueCashDiscount} value={construction.werte.skontoProzent} onSet={(w) => st().constructionValuesSet({ skontoProzent: w })} />
      </ui.Row>
      <ui.Row kind="aktionen">
        <ui.Input
          label={t.budget}
          value={budget}
          onChange={(w) => {
            setBudget(w);
            if (w.trim() === '' || countOrNull(w) !== null) st().constructionValuesSet({ budget: countOrNull(w) });
          }}
        />
        <ui.Input
          label={t.kg}
          value={kg}
          onChange={(w) => {
            setKg(w);
            st().constructionValuesSet({ costGroup: w.trim() || null });
          }}
        />
      </ui.Row>
    </div>
  );
}

export function ConstructionCostTracking() {
  const s = useStore();
  const { ui, texts, classes } = useDesign();
  const t = texts.construction;
  const k = costTracking(constructionAwards(s));
  const row = (z: (typeof k.zeilen)[number]) => ({
    key: z.name,
    cells: {
      name:
        z.name === 'Summe' ? (
          <span className={classes.strong}>{z.name}</span>
        ) : z.auftragZurueckgenommen ? (
          <span data-auftrag-zurueckgenommen="">
            {z.name} · <span className={classes.strong}>{t.undoneShort}</span>
          </span>
        ) : (
          z.name
        ),
      budget: z.budget === null ? '—' : eur(z.budget),
      auftrag: z.auftrag === null ? '—' : eur(z.auftrag),
      ntBeauftragt: eur(z.ntBeauftragt),
      ntOffen: eur(z.ntOffen),
      prognose: z.prognose === null ? '—' : eur(z.prognose),
      abgerechnet: z.abgerechnet === null ? '—' : eur(z.abgerechnet),
      abweichung: z.abweichungBudget === null ? '—' : `${eur(z.abweichungBudget)}${z.abweichungProzent === null ? '' : ` (${fmt(z.abweichungProzent)} %)`}`,
    },
  });
  return (
    <div data-bau-kosten>
      <ui.Subheading>{t.costsTitle}</ui.Subheading>
      <ui.Table
        columns={(Object.keys(t.columns) as (keyof typeof t.columns)[]).map((key) => ({ key, label: t.columns[key], zahl: key !== 'name' }))}
        rows={[...k.zeilen.map(row), row(k.summe)]}
      />
      <Download lot={(f) => st().constructionCostTrackingFile(f)} />
    </div>
  );
}

/* ---------------- Leistungsstand aus Bauablauf-Studio ---------------- */

/** The cost file of Bauablauf-Studio as the project keeps it (from the Terminplan or read here). */
function constructionSequenceCosts(): unknown {
  return (useStack.getState().stack?.tools.constructionPlan as { kosten?: unknown } | undefined)?.kosten ?? null;
}

/**
 * The Leistungsmeldung of Bauablauf-Studio next to the contract: matched by Los and OZ,
 * never an LV quantity; the weeks as the time axis of the Kostenverfolgung.
 */
export function ConstructionServiceProgress() {
  const { bau: construction } = useConstruction();
  useStack((s) => s.stack);
  const { ui, texts, services, classes } = useDesign();
  const t = texts.construction;
  const costs = constructionSequenceCosts();
  const read = (f: File) =>
    void (async () => {
      let data: unknown;
      try {
        data = JSON.parse(await f.text());
      } catch {
        return services.reportMessage(t.serviceNoJson(f.name));
      }
      const k = findConstructionPlanCosts(data);
      if (!k) return services.reportMessage(t.serviceNotFound(f.name));
      useStack.getState().aendere((s) => ({
        ...s,
        tools: { ...s.tools, constructionPlan: { ...((s.tools.constructionPlan as object | undefined) ?? { datei: f.name, statusdatum: null, basisplan: null, sollIst: [], vorlauf: {} }), kosten: k } },
      }));
    })();
  const r = costs && construction.vertrag ? serviceProgress(costs, construction.vertrag) : null;
  return (
    <div data-bau-leistung="">
      <ui.Subheading>{t.serviceTitle}</ui.Subheading>
      <p className={`${classes.quiet} ${classes.small}`} data-bauablauf-hinweis="">{t.constructionSequenceHint}</p>
      <ui.Row kind="aktionen">
        <ui.Button tip={t.readServiceTip} onClick={() => services.chooseFile('.json', read)}>{t.readService}</ui.Button>
      </ui.Row>
      {!costs ? (
        <p className={classes.quiet} title={t.serviceNoTip}>
          {t.serviceNo}
        </p>
      ) : null}
      {costs && !construction.vertrag ? (
        <p className={classes.quiet} title={t.serviceWithoutAgreementTip}>
          {t.serviceWithoutAgreement}
        </p>
      ) : null}
      {r && !r.ok ? <p className={classes.strong}>{r.grund}</p> : null}
      {r?.ok ? (
        <>
          <p className={classes.small}>
            {t.serviceState(r.stichtag ? germanDate(r.stichtag) : '—', r.basisplan)} · {t.serviceSum(r.leistungswert === null ? '—' : eur(r.leistungswert))}
          </p>
          {r.meldungen.map((m) => (
            <div key={m} className={`${classes.small} ${classes.strong}`}>
              {m}
            </div>
          ))}
          <ui.Table
            columns={(Object.keys(t.serviceColumns) as (keyof typeof t.serviceColumns)[]).map((key) => ({
              key,
              label: t.serviceColumns[key],
              zahl: !['oz', 'kurztext', 'einheit'].includes(key),
            }))}
            rows={r.zeilen.map((z) => ({
              key: z.oz,
              cells: {
                oz: <span className={classes.count}>{z.oz}</span>,
                kurztext: z.kurztext,
                einheit: z.einheit,
                lvMenge: z.lvMenge === null ? '—' : fmt(z.lvMenge),
                sollMenge: z.sollMenge === null ? '—' : fmt(z.sollMenge),
                istMenge: z.istMenge === null ? '—' : fmt(z.istMenge),
                prozent: z.prozent === null ? '—' : fmt(z.prozent),
                leistungswert:
                  z.leistungswert === null ? '—' : (
                    <span title={z.preisAus === 'datei' ? t.priceFromFile : undefined}>
                      {eur(z.leistungswert)}
                      {z.preisAus === 'datei' ? '*' : ''}
                    </span>
                  ),
              },
            }))}
          />
          {r.wochen.length > 0 ? (
            <>
              <ui.Subheading>{t.timelineTitle}</ui.Subheading>
              <ui.Table
                max={60}
                columns={(Object.keys(t.timelineColumns) as (keyof typeof t.timelineColumns)[]).map((key) => ({ key, label: t.timelineColumns[key], zahl: key !== 'kw' && key !== 'bis' }))}
                rows={r.wochen.map((w) => ({
                  key: w.kw || w.von,
                  cells: {
                    kw: w.kw,
                    bis: germanDate(w.bis),
                    sollBasis: w.sollBasisKum === null ? '—' : eur(w.sollBasisKum),
                    sollAktuell: w.sollAktuellKum === null ? '—' : eur(w.sollAktuellKum),
                    ev: w.evKum === null ? '—' : eur(w.evKum),
                    ac: w.acKum === null ? '—' : eur(w.acKum),
                  },
                }))}
              />
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** What the Bau Spur's first opening moved or left in place. */
export function ConstructionHint() {
  const hint = useStore((s) => s.constructionHint);
  const { classes } = useDesign();
  return hint ? (
    <p className={`${classes.small} ${classes.strong}`} data-bau-hinweis="" role="status">
      {hint}
    </p>
  ) : null;
}

/**
 * The whole Abrechnung in the order of the work — a default arrangement a layout can use or replace.
 * It belongs to the Gewerk's Bau workflow: with `toConstruction`, any other Spur shows the way
 * there and the project-wide Kostenverfolgung, unless it still carries an older state of its own.
 */
export function Billing({ toConstruction }: { toConstruction?: () => void } = {}) {
  const { ui, texts, classes } = useDesign();
  const t = texts.construction;
  const track = useStack((s) => s.stack?.tracks.find((x) => x.id === s.activeTrack) ?? null);
  const trade = useStack((s) => s.stack?.trades.find((g) => g.id === (track?.trade ?? s.activeTrade))?.name ?? null);
  const oldState = useStore((s) => constructionSave(s) !== undefined);
  const elsewhere = !!toConstruction && !!track && track.phase !== 'bau';
  if (elsewhere && !oldState) {
    return (
      <div data-abrechnung data-abrechnung-weg="">
        {trade ? (
          <ui.Row kind="aktionen">
            <ui.Button tip={t.toConstructionTip(trade)} kind="haupt" onClick={toConstruction}>
              {t.toConstruction}
            </ui.Button>
          </ui.Row>
        ) : (
          <p className={classes.small} title={t.noTradeTip}>
            {t.noTrade}
          </p>
        )}
        <ConstructionCostTracking />
      </div>
    );
  }
  return (
    <div data-abrechnung>
      <ConstructionHint />
      {elsewhere && trade ? (
        <>
          <p className={`${classes.small} ${classes.strong}`} title={t.oldStateTip}>
            {t.oldState}
          </p>
          <ui.Row kind="aktionen">
            <ui.Button onClick={toConstruction}>{t.toConstruction}</ui.Button>
          </ui.Row>
        </>
      ) : null}
      <InflowAdoption />
      <ConstructionAgreement />
      <ConstructionValues />
      <ConstructionMeasurements />
      <ConstructionColumnCheck />
      <ConstructionMeasurementCheck />
      <ConstructionChangeOrders />
      <ConstructionInvoices />
      <ConstructionServiceProgress />
      <ConstructionCostTracking />
    </div>
  );
}
