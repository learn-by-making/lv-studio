/**
 * The Preisspiegel as shared building blocks. A layout arranges the parts; each part draws
 * itself with the layout's controls and words (`useDesign`).
 *
 * The figures come from `modulErgebnisse.preisspiegel` (the engine's `preisspiegel()`): the
 * Rangfolge by the recalculated sum, the outliers against the bidder field, the Schätzpreis, a
 * budget and the office's earlier prices. Nothing here computes what the engine answers; a
 * missing price stays „—", a missing quantity says „fehlt". What is shown is the block's config
 * (`anzeige`, `bezugsBand`, `referenz`, `budget`) — so it travels with the project.
 */
import { downloadBytes, type BidComparisonFormat, projectIndexFrom, useStack, useStore } from '@lv-studio/app-state';
import { asBlockFile } from '../block-file.js';
import { blockAt, blockOf } from '@lv-studio/workflow';
import { indexState } from '@lv-studio/preisdatenbank';
import { eur, fmt } from '@lv-studio/lv-model';
import {
  outlierList,
  type BandValue,
  type BidComparison,
  type ComparisonSum,
  PRINT_LAYOUTS,
  type PrintLayout,
  type PrintColumns,
  type SubstituteRule,
  substituteKey,
  defaultReferenceBand,
  ratingWithSubstitutes,
} from '@lv-studio/rueckimport';
import { type ReactNode, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { Fields, FieldText } from '../controls/kit.js';
import { blockFileLoaded, loadIntoBlock } from '../motor.js';
import { PriceDatabaseAdoption } from './preisuebernahme.js';
import type { BidComparisonDisplay } from '../texts.js';
import { AssignmentProposals } from './assignment.js';

const BLOCK = 'preisspiegel';
const st = () => useStore.getState();

const MIME: Record<BidComparisonFormat, string> = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv;charset=utf-8',
};

export const STANDARD_DISPLAY: BidComparisonDisplay = {
  mittel: true,
  minMax: true,
  ausreisser: true,
  budget: true,
  referenz: true,
};

/** The Preisspiegel of the last run, or undefined before any offer is read. */
export function useBidComparison() {
  return useStore((s) => s.moduleResults.preisspiegel.at(-1));
}

function useBidComparisonBlock() {
  return useStore((s) => blockOf(s.workflow, BLOCK) ?? null);
}

/** What the block shows (its config), with the defaults filled in. */
export function useBidComparisonDisplay(): BidComparisonDisplay {
  const block = useBidComparisonBlock();
  return { ...STANDARD_DISPLAY, ...((block?.config.anzeige ?? {}) as Partial<BidComparisonDisplay>) };
}


/** Bidder name and „Angebot wählen": the file goes into the block (added if missing), then the chain. */
export function BidComparisonBids() {
  const { ui, texts, services } = useDesign();
  const t = texts.bidComparison;
  const [bidder, setBidder] = useState('');
  const choose = () =>
    services.chooseFile('.x84,.X84,.x82,.X82,.xml', (f) => {
      void (async () => {
        // Loading does not recalculate: the block shows the offer, the rest is „nicht aktuell“.
        await loadIntoBlock(BLOCK, await asBlockFile(f, bidder.trim()), { replace: false });
        services.reportMessage(t.loaded(f.name));
      })();
    });
  return (
    <ui.Row kind="aktionen" data={{ 'data-ps-angebote': '' }}>
      <ui.Input label={t.bidder} value={bidder} onChange={setBidder} />
      <ui.Button kind="haupt" onClick={choose}>
        {t.chooseBid}
      </ui.Button>
    </ui.Row>
  );
}

/** The planner's budget beside the offers: load, show, remove. */
export function BidComparisonBudget() {
  const block = useBidComparisonBlock();
  const { ui, texts, services, classes } = useDesign();
  if (!block) return null;
  const t = texts.bidComparison;
  const name = typeof block.config.budget === 'string' ? block.config.budget : null;
  const load = () =>
    services.chooseFile('.x84,.X84,.x83,.X83,.x82,.X82,.x86,.X86,.xlsx,.csv', (f) => {
      void (async () => {
        const file = await asBlockFile(f, '');
        const r = await st().bidComparisonBudgetLoad(file);
        const id = blockOf(st().workflow, BLOCK)?.id;
        if (id) await blockFileLoaded(BLOCK, id, file.name);
        services.reportMessage(r.text);
      })();
    });
  return (
    <ui.Row kind="aktionen" data={{ 'data-ps-budget': '' }}>
      <ui.Button tip={t.budgetTip} onClick={load}>{t.loadBudget}</ui.Button>
      {name ? (
        <>
          <span className={classes.small}>{t.budgetLoaded(name)}</span>
          <ui.Button
            onClick={() => {
              services.reportMessage(st().bidComparisonBudgetRemove().text);
              void services.recalculate();
            }}
          >
            {t.removeBudget}
          </ui.Button>
        </>
      ) : null}
    </ui.Row>
  );
}

/** What the table shows, the band around Schätz-, Budget- and Referenzpreis, the reference switch. */
export function BidComparisonSettings() {
  const block = useBidComparisonBlock();
  const display = useBidComparisonDisplay();
  const { ui, texts, services, classes } = useDesign();
  const band: BandValue = (block?.config.bezugsBand as BandValue | undefined) ?? defaultReferenceBand();
  const [input, setInput] = useState(band.value === null ? '' : String(band.value).replace('.', ','));
  if (!block) return null;
  const t = texts.bidComparison;
  const set = (patch: Record<string, unknown>) => {
    st().setBlockConfig(block.id, patch);
    void services.recalculate();
  };
  const setBand = (text: string) => {
    setInput(text);
    const count = text.trim() === '' ? null : Number(text.replace(',', '.'));
    if (count !== null && (!Number.isFinite(count) || count < 0)) return;
    // Typing a value makes it the planner's — and unconfirmed until ticked.
    set({ bezugsBand: { value: count, source: 'planer', confirmed: false } satisfies BandValue });
  };
  return (
    <div data-ps-einstellungen>
      <ui.Subheading>{t.displayTitle}</ui.Subheading>
      <ui.Row kind="auswahl">
        {(Object.keys(STANDARD_DISPLAY) as (keyof BidComparisonDisplay)[]).map((k) => (
          <ui.Tick key={k} label={t.display[k]} on={display[k]} onSwitch={() => set({ anzeige: { ...display, [k]: !display[k] } })} />
        ))}
      </ui.Row>
      <ui.Row kind="aktionen" data={{ 'data-ps-bezugsband': '' }}>
        <ui.Input tip={t.referenceBandTip} label={t.referenceBand} value={input} onChange={setBand} />
        <ui.Tick
          label={t.confirmed}
          on={band.confirmed}
          onSwitch={() => set({ bezugsBand: { ...band, confirmed: !band.confirmed } satisfies BandValue })}
        />
        <span className={`${classes.quiet} ${classes.small}`}>
          {band.value === null ? t.referenceBandEmpty : band.confirmed ? t.confirmed : t.preset}
        </span>
      </ui.Row>
      <ui.Switch tip={t.referenceTip} on={block.config.referenz !== false} label={t.referenceOn} field="referenz" onSwitch={() => set({ referenz: block.config.referenz === false })} />
      {block.config.referenz !== false ? <PriceOld set={set} config={block.config} /> : null}
    </div>
  );
}

/**
 * How old the office's prices may be, and whether older ones are indexed to this year with the
 * office's Preisindex (Preisdatenbank) — one click instead of a calculation by hand.
 */
export function PriceOld({ config, set }: { config: Record<string, unknown>; set: (patch: Record<string, unknown>) => void }) {
  const { ui, texts, classes } = useDesign();
  const indices = useStore((s) => s.priceDatabase.indizes);
  const stack = useStack((s) => s.stack);
  const t = texts.bidComparison;
  const year = new Date().getFullYear();
  const [since, setSince] = useState(typeof config.seitJahr === 'number' ? String(config.seitJahr) : '');
  return (
    <ui.Row kind="aktionen" data={{ 'data-ps-preisalter': '' }}>
      <ui.Input
        label={t.sinceYear}
        value={since}
        onChange={(v) => {
          setSince(v);
          const n = Number(v);
          if (v.trim() === '') set({ seitJahr: null });
          else if (Number.isInteger(n) && n > 1900 && n <= year) set({ seitJahr: n });
        }}
      />
      <ui.Tick label={t.index(year)} on={config.indexieren === true} onSwitch={() => set({ indexieren: config.indexieren !== true })} />
      <span className={`${classes.quiet} ${classes.small}`}>{t.indexState(indexState(indices, projectIndexFrom(stack)))}</span>
    </ui.Row>
  );
}

/**
 * Per bidder Σ (own quantity × EP), how many prices are missing and how many priced positions have no
 * quantity in the own LV (outside the sum, not a missing price); Schätz- and Budgetsumme beside.
 */
export function BidComparisonSums() {
  const sp = useBidComparison();
  const { texts, classes } = useDesign();
  if (!sp) return null;
  const t = texts.bidComparison;
  const sum = (s: ComparisonSum) => {
    const gaps = [...(s.ohnePreis ? [t.withoutPrice(s.ohnePreis)] : []), ...(s.withoutQuantity ? [t.withoutQuantity(s.withoutQuantity)] : [])];
    return `${s.ohnePreis === sp.zeilen.length ? t.noPrices : eur(s.summe)}${gaps.length > 0 ? ` (${gaps.join(', ')})` : ''}`;
  };
  return (
    <p className={classes.small} data-ps-summen>
      {sp.summen.map((s) => `${s.bieter}: ${sum(s)}`).join(' · ')} · {t.estimatedSum} {sum(sp.schaetzsumme)}
      {sp.budgetsumme ? ` · ${t.budgetSum} ${sum(sp.budgetsumme)}` : ''}
    </p>
  );
}

/** The Rangfolge by the recalculated sum; an incomplete bid is a red warning, not ranked. */
export function BidComparisonRating() {
  const sp = useBidComparison();
  const { ui, texts, classes } = useDesign();
  if (!sp) return null;
  const t = texts.bidComparison;
  const withDiscount = sp.wertung.zeilen.some((w) => w.nachlass !== null || w.skonto !== null);
  const rows = sp.wertung.zeilen.map((w) => ({
    key: `${w.index}`,
    cells: {
      rang: w.rang === null ? <span className={classes.warning}>{t.notOrdered}</span> : <span className={w.rang === 1 ? classes.strong : undefined}>{w.rang}</span>,
      bieter: w.bieter,
      summe: w.summe === null ? '—' : eur(w.summe),
      nachlass: w.nachlass === null ? '—' : `− ${eur(w.nachlass)}`,
      wertungssumme: w.wertungssumme === null ? '—' : eur(w.wertungssumme),
      skonto: w.skonto ?? '—',
      abstand: w.abstandProzent === null ? (w.grund ? <span className={classes.warning}>{w.grund}</span> : '—') : w.abstandProzent === 0 ? '—' : `+${fmt(w.abstandProzent)} %`,
    } as Record<string, ReactNode>,
  }));
  const incomplete = sp.wertung.zeilen.filter((w) => w.ohnePreis > 0);
  const proposals = sp.zuordnungsVorschlaege ?? [];
  return (
    <div data-ps-wertung>
      <ui.Subheading>{t.ratingTitle}</ui.Subheading>
      <div title={withDiscount ? t.cashDiscountTip : undefined}>
        <ui.Table
          columns={[
            { key: 'rang', label: t.rank, count: true },
            { key: 'bieter', label: t.bidder },
            { key: 'summe', label: t.sum, count: true },
            ...(withDiscount
              ? [
                  { key: 'nachlass', label: t.discount, count: true },
                  { key: 'wertungssumme', label: t.ratingSum, count: true },
                  { key: 'skonto', label: t.cashDiscount },
                ]
              : []),
            { key: 'abstand', label: t.distance, count: true },
          ]}
          rows={rows}
        />
      </div>
      <BidComparisonDiscounts />
      {incomplete.map((w) => {
        const open = proposals.filter((v) => v.bieter === w.bieter).length;
        return (
          <p key={w.index} className={classes.warning} data-ps-fehlt={w.bieter}>
            {t.missingPrice(w.bieter, w.ohnePreis)}
            {open > 0 ? t.ofWhichAssignment(open) : ''}
          </p>
        );
      })}
      <AssignmentProposals
        questions={proposals.map((v) => ({
          id: `${v.bieter}|${v.zuordnung.dateiOz}`,
          source: v.bieter,
          fileOz: v.zuordnung.dateiOz,
          fileShortText: v.zuordnung.dateiKurztext,
          lvOz: v.oz,
          lvShortText: v.kurztext,
          positionKey: v.positionKey,
          how: v.zuordnung.wie === 'text' ? 'text' : 'ozSchwach',
          reason: v.zuordnung.grund,
          ep: v.ep,
        }))}
      />
      <p className={`${classes.quiet} ${classes.small}`}>{sp.wertung.hinweis}</p>
      {incomplete.length > 0 ? <BidComparisonSubstitute /> : null}
    </div>
  );
}

type DiscountInput = { prozent?: number; betrag?: number; skontoProzent?: number; skontoTage?: number };

/**
 * NE14.3: the offers this Preisspiegel compared in its last run, each with the file its prices came from and
 * the bidder's name — the planner's for that file (`config.bieter`, by file name), else the X84's. The offers
 * themselves come by the Rolle of their plug at IN; nothing is loaded here.
 */
export function BidComparisonOffers({ block }: { block: string }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.bidComparison;
  const instance = useStore((s) => blockAt(s.workflow, block));
  const sp = useStore((s) => (s.runReport?.outputs.get(block)?.prices?.[0] as { kind?: string; spiegel?: BidComparison } | undefined)?.spiegel);
  const [names, setNames] = useState<Record<string, string>>({});
  if (!instance) return null;
  const own = (instance.config.bieter ?? {}) as Record<string, string>;
  const files = sp?.dateien ?? [];
  const rename = (file: string) => {
    const typed = names[file];
    if (typed === undefined) return;
    const { [file]: _, ...rest } = own;
    st().setBlockConfig(instance.id, { bieter: typed.trim() ? { ...rest, [file]: typed.trim() } : rest });
    setNames(({ [file]: _x, ...r }) => r);
    services.reportMessage(t.offerRenamed(file, typed.trim()));
    void services.recalculate();
  };
  return (
    <section data-ps-offers={block} aria-label={t.offersTitle}>
      <ui.Subheading>{t.offersTitle}</ui.Subheading>
      {!sp || files.length === 0 ? (
        <p className={classes.quiet} title={t.offersNoneTip}>
          {t.offersNone}
        </p>
      ) : (
        <>
          {/* One field per offer: the file is its name, the bidder its value (the planner's, else the X84's). */}
          <Fields names="wide" label={t.offersTitle} data={{ 'data-ps-offer-list': '' }}>
            {files.map((file, i) => (
              <FieldText
                key={file}
                name={file}
                value={names[file] ?? own[file] ?? sp.bieter[i] ?? ''}
                onChange={(v) => setNames((x) => ({ ...x, [file]: v }))}
                onDone={() => rename(file)}
                tip={t.offerTip}
                data={{ 'data-ps-offer': file }}
              />
            ))}
          </Fields>
        </>
      )}
    </section>
  );
}

/** Discount and cash discount per offer, typed by the planner; saved in the block. */
function BidComparisonDiscounts() {
  const sp = useBidComparison();
  const block = useBidComparisonBlock();
  const { ui, texts, services } = useDesign();
  if (!sp || !block) return null;
  const t = texts.bidComparison;
  const all = (block.config.nachlaesse ?? {}) as Record<string, DiscountInput>;
  const set = (bidder: string, field: keyof DiscountInput, text: string) => {
    const count = text.trim() === '' ? undefined : Number(text.replace(/\./g, '').replace(',', '.'));
    if (count !== undefined && (!Number.isFinite(count) || count < 0)) return;
    const fresh = { ...(all[bidder] ?? {}) };
    if (count === undefined) delete fresh[field];
    else fresh[field] = count;
    st().setBlockConfig(block.id, { nachlaesse: { ...all, [bidder]: fresh } });
    void services.recalculate();
  };
  const fields: (keyof DiscountInput)[] = ['prozent', 'betrag', 'skontoProzent', 'skontoTage'];
  return (
    <ui.Expand title={t.discountTitle}>
      <ui.Table
        data={{ 'data-ps-nachlaesse': '' }}
        columns={[{ key: 'bieter', label: t.bidder }, ...fields.map((f) => ({ key: f, label: t.discountColumn[f] }))]}
        rows={sp.bieter.map((b) => ({
          key: b,
          cells: {
            bieter: b,
            ...Object.fromEntries(
              fields.map((f) => [f, <DiscountField key={f} label={t.discountField(f, b)} value={all[b]?.[f]} onDone={(text) => set(b, f, text)} />]),
            ),
          },
        }))}
      />
    </ui.Expand>
  );
}

function DiscountField({ label, value, onDone }: { label: string; value: number | undefined; onDone: (text: string) => void }) {
  const { ui } = useDesign();
  const [text, setText] = useState(value === undefined ? '' : String(value).replace('.', ','));
  return <ui.Input label={label} value={text} onChange={setText} onDone={() => onDone(text)} />;
}

/**
 * The test with replacement prices: only after the planner says so, marked red, never stored
 * or exported — the bids are not touched. It answers one question: would the order change?
 */
function BidComparisonSubstitute() {
  const sp = useBidComparison();
  const { ui, texts, classes } = useDesign();
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<SubstituteRule['art']>('hoechster');
  const [manual, setManual] = useState<Record<string, string>>({});
  const [rule, setRule] = useState<SubstituteRule | null>(null);
  if (!sp) return null;
  const t = texts.bidComparison;
  const missing = sp.zeilen.flatMap((z) => (z.menge === null ? [] : z.eps.flatMap((ep, i) => (ep === null ? [{ oz: z.oz, i }] : []))));
  const manualPrices = () =>
    Object.fromEntries(
      Object.entries(manual)
        .map(([k, v]) => [k, Number.parseFloat(v.replace(/\./g, '').replace(',', '.'))] as const)
        .filter(([, v]) => Number.isFinite(v) && v >= 0),
    );
  const check = rule ? ratingWithSubstitutes(sp.bieter, sp.zeilen, rule, sp.nachlaesse ?? []) : null;
  return (
    <div data-ps-ersatz="">
      {!open && !check ? <ui.Button onClick={() => setOpen(true)}>{t.substituteQuestion}</ui.Button> : null}
      {open && !check ? (
        <>
          <ui.Choice
            label={t.substituteRule}
            name="ersatzregel"
            value={kind}
            options={(['hoechster', 'mittel', 'hand'] as const).map((w) => ({ value: w, label: t.substituteRules[w] }))}
            onChoice={setKind}
          />
          {kind === 'hand'
            ? missing.map(({ oz, i }) => (
                <ui.Input
                  key={substituteKey(oz, i)}
                  label={t.substitutePriceOf(oz, sp.bieter[i] ?? '')}
                  value={manual[substituteKey(oz, i)] ?? ''}
                  onChange={(w) => setManual({ ...manual, [substituteKey(oz, i)]: w })}
                />
              ))
            : null}
          <ui.Row kind="aktionen">
            <ui.Button tip={t.substituteTip} kind="ziel" onClick={() => setRule(kind === 'hand' ? { art: kind, preise: manualPrices() } : { art: kind })}>
              {t.substituteInsert}
            </ui.Button>
            <ui.Button onClick={() => setOpen(false)}>{t.discardSubstitute}</ui.Button>
          </ui.Row>
        </>
      ) : null}
      {check ? (
        <>
          <ui.Subheading>{t.substituteTitle}</ui.Subheading>
          {check.ersatz.map((e) => (
            <p key={substituteKey(e.oz, e.bieterIndex)} className={classes.warning} title={e.preis === null ? t.substituteNoTip : undefined}>
              {e.preis === null ? t.substituteNo(e.oz, e.bieter) : t.substituteRow(e.oz, e.kurztext, e.bieter, `${eur(e.preis)} (${t.substituteRules[rule?.art ?? 'hoechster']})`)}
            </p>
          ))}
          <p className={classes.strong}>
            {(check.reihenfolgeAendert ? t.substituteChanges : t.substituteStays)(check.reihenfolge.join(' · '))}
          </p>
          <ui.Button
            onClick={() => {
              setRule(null);
              setOpen(false);
            }}
          >
            {t.discardSubstitute}
          </ui.Button>
        </>
      ) : null}
    </div>
  );
}

/** The plausibility band: how many prices fell outside it, and with `liste` each of them. */
export function BidComparisonBand({ list = false }: { list?: boolean }) {
  const sp = useBidComparison();
  const { texts, classes } = useDesign();
  if (!sp) return null;
  const t = texts.bidComparison;
  const auff = sp.zeilen.flatMap((z) =>
    z.auffaellig.flatMap((a, i) => (a ? [{ oz: z.oz, kurztext: z.kurztext, bieter: sp.bieter[i] ?? '', a, mittel: z.mittelwert }] : [])),
  );
  return (
    <>
      <p className={classes.small} data-ps-band>
        <span className={classes.strong}>{t.band}:</span> {t.bandCount(sp.auffaellig)}
        {sp.bandHinweis ? <span className={classes.quiet}> · {sp.bandHinweis}</span> : null}
      </p>
      {list
        ? auff.map((x) => (
            <div className={classes.small} key={`${x.oz}-${x.bieter}`} data-auffaellig>
              <span className={classes.strong}>{t.notable}</span> {x.oz} {x.kurztext} · {x.bieter}: {x.a.text}
              {x.mittel != null ? (
                <span className={classes.quiet}>
                  {' '}
                  · {t.mittel} {eur(x.mittel)}
                </span>
              ) : null}
            </div>
          ))
        : null}
    </>
  );
}

/** Every outlier — against the bidder field, the Schätzpreis, the budget, the Preisdatenbank. */
export function BidComparisonOutlier() {
  const sp = useBidComparison();
  const { ui, texts, classes } = useDesign();
  if (!sp) return null;
  const t = texts.bidComparison;
  const list = outlierList(sp);
  return (
    <div data-ps-ausreisser>
      <ui.Subheading>{t.outlierTitle}</ui.Subheading>
      {list.length === 0 ? (
        <p className={classes.small}>{t.noOutlier}</p>
      ) : (
        <ui.Table
          columns={[
            { key: 'oz', label: t.oz, count: true },
            { key: 'kurztext', label: t.shortText },
            { key: 'bieter', label: t.bidder },
            { key: 'ep', label: 'EP', count: true },
            { key: 'bezug', label: t.comparedWith },
            { key: 'wert', label: t.referenceValue, count: true },
            { key: 'prozent', label: t.deviation, count: true },
          ]}
          rows={list.map((x, i) => ({
            key: `${x.oz}-${x.bieter}-${x.bezug}-${i}`,
            cells: {
              oz: x.oz,
              kurztext: x.kurztext,
              bieter: x.bieter,
              ep: fmt(x.ep),
              bezug: t.referenceName[x.bezug],
              wert: x.bezugswert === null ? '—' : fmt(x.bezugswert),
              prozent: (
                <span title={x.text}>
                  <span className={classes.strong}>{x.prozent > 0 ? '+' : ''}{fmt(x.prozent)} %</span>
                </span>
              ),
            },
          }))}
        />
      )}
    </div>
  );
}

/**
 * The offers side by side, per OZ. What it shows follows the block's `anzeige`. `notableInCell`:
 * the outlier note under the price (else the layout shows `BidComparisonOutlier`).
 */
export function BidComparisonTable({ notableInCell = true, max }: { notableInCell?: boolean; max?: number }) {
  const sp = useBidComparison();
  const display = useBidComparisonDisplay();
  const { ui, texts, classes } = useDesign();
  if (!sp) return null;
  const t = texts.bidComparison;
  const withBudget = display.budget && sp.zeilen.some((z) => z.budgetpreis !== null);
  const withReference = display.referenz && sp.zeilen.some((z) => z.referenz !== null);
  const columns = [
    { key: 'oz', label: t.oz, zahl: true },
    { key: 'kurztext', label: t.shortText },
    { key: 'menge', label: t.quantity, zahl: true },
    { key: 'schaetz', label: t.estimatedPrice, zahl: true },
    ...(withBudget ? [{ key: 'budget', label: t.budgetPrice, zahl: true }] : []),
    ...(withReference ? [{ key: 'referenz', label: t.referencePrice, zahl: true }] : []),
    ...sp.bieter.map((b, i) => ({ key: `b${i}`, label: b, zahl: true })),
    { key: 'statistik', label: t.statistics, zahl: true },
    ...(display.mittel ? [{ key: 'mittel', label: t.mittel, zahl: true }] : []),
  ];
  const rows = sp.zeilen.map((z) => {
    const cells: Record<string, ReactNode> = {
      oz: z.oz,
      kurztext: z.kurztext,
      menge: z.menge == null ? t.missing : fmt(z.menge),
      schaetz: z.schaetzpreis == null ? '—' : fmt(z.schaetzpreis),
      budget: z.budgetpreis == null ? '—' : fmt(z.budgetpreis),
      referenz: z.referenz == null ? '—' : <span title={z.referenz.quelle}>{fmt(z.referenz.median)}</span>,
      statistik: <span className={classes.quiet}>{z.min == null ? '—' : `${fmt(z.min)} · ${fmt(z.median)} · ${fmt(z.max)}`}</span>,
      mittel: <span className={classes.quiet}>{z.mittelwert == null ? '—' : fmt(z.mittelwert)}</span>,
    };
    z.eps.forEach((ep, i) => {
      const deviation = z.abweichungProzent[i];
      const isMin = display.minMax && ep !== null && z.anzahl > 1 && ep === z.min;
      const isMax = display.minMax && ep !== null && z.anzahl > 1 && ep === z.max;
      const findings = display.ausreisser
        ? [z.auffaellig[i], z.bezug.schaetzung[i], ...(withBudget ? [z.bezug.budget[i]] : []), ...(withReference ? [z.bezug.referenz[i]] : [])].filter(
            (a): a is NonNullable<typeof a> => !!a,
          )
        : [];
      cells[`b${i}`] = (
        <div title={findings.map((a) => a.text).join(' · ') || undefined} data-ep={isMin ? 'min' : isMax ? 'max' : undefined}>
          <span className={isMin || isMax ? classes.strong : undefined}>{ep == null ? '—' : fmt(ep)}</span>
          {isMin ? <span className={classes.small}> {t.min}</span> : null}
          {isMax ? <span className={classes.small}> {t.max}</span> : null}
          {deviation != null ? <span className={`${classes.quiet} ${classes.small}`}> {fmt(deviation)} %</span> : null}
          {findings.length > 0 && notableInCell
            ? findings.map((a) => (
                <div key={a.text} className={classes.small} data-auffaellig>
                  <span className={classes.strong}>{t.notable}</span> <span className={classes.quiet}>{a.text}</span>
                </div>
              ))
            : null}
        </div>
      );
    });
    return { key: z.oz, cells: cells };
  });
  return <ui.Table columns={columns} rows={rows} data={{ 'data-ps-tabelle': '' }} {...(max ? { max } : {})} />;
}

/**
 * Print and spreadsheet: the whole spiegel or only the outliers; layout, columns, bidders, marks,
 * the Rangfolge — the store builds the file (`preisspiegelDatei`).
 */
export function BidComparisonOutput() {
  const sp = useBidComparison();
  const { ui, texts, services } = useDesign();
  const [kind, setKind] = useState<'spiegel' | 'ausreisser'>('spiegel');
  const [layout, setLayout] = useState<PrintLayout>('ava');
  const [columns, setColumns] = useState<PrintColumns>(PRINT_LAYOUTS.eigen.spalten);
  const [without, setWithout] = useState<number[]>([]);
  const [minMax, setMinMax] = useState(true);
  const [outlier, setOutlier] = useState(true);
  const [rating, setRating] = useState(true);
  if (!sp) return null;
  const t = texts.bidComparison;
  const bidder = sp.bieter.map((_, i) => i).filter((i) => !without.includes(i));
  const emit = (format: BidComparisonFormat) => {
    const d = st().bidComparisonFile(layout, format, layout === 'eigen' ? columns : undefined, {
      art: kind,
      bieter: bidder,
      marken: { minMax, ausreisser: outlier },
      wertung: rating,
    });
    if (d.ok) downloadBytes(d.name, d.content, MIME[format]);
    else services.reportMessage(d.reason);
  };
  return (
    <ui.Row kind="auswahl" data={{ 'data-ps-druck': '' }}>
      <ui.Subheading>{t.printTitle}</ui.Subheading>
      <ui.Choice
        label={t.printTitle}
        name="preisspiegel-art"
        value={kind}
        options={(['spiegel', 'ausreisser'] as const).map((k) => ({ value: k, label: t.printKind[k] }))}
        onChoice={setKind}
      />
      {kind === 'spiegel' ? (
        <>
          <ui.Choice
            label={t.printLayout}
            name="preisspiegel-layout"
            value={layout}
            options={(Object.keys(PRINT_LAYOUTS) as PrintLayout[]).map((k) => ({ value: k, label: t.layout[k] }))}
            onChoice={setLayout}
          />
          {layout === 'eigen'
            ? (Object.keys(columns) as (keyof PrintColumns)[]).map((k) => (
                <ui.Tick key={k} label={t.columns[k]} on={columns[k]} onSwitch={() => setColumns({ ...columns, [k]: !columns[k] })} />
              ))
            : null}
          <ui.Tick label={t.markersMinMax} on={minMax} onSwitch={() => setMinMax(!minMax)} />
          <ui.Tick label={t.markerOutlier} on={outlier} onSwitch={() => setOutlier(!outlier)} />
          <ui.Tick label={t.printRating} on={rating} onSwitch={() => setRating(!rating)} />
        </>
      ) : null}
      {sp.bieter.length > 1
        ? sp.bieter.map((b, i) => (
            <ui.Tick
              key={b}
              label={`${t.printBidder}: ${b}`}
              on={!without.includes(i)}
              onSwitch={() => setWithout(without.includes(i) ? without.filter((x) => x !== i) : [...without, i])}
            />
          ))
        : null}
      <ui.Output
        label={t.download}
        button={t.download}
        options={(['pdf', 'xlsx', 'csv'] as const).map((f) => ({ value: f, label: t.format[f] }))}
        onOutput={emit}
      />
    </ui.Row>
  );
}

/** The switch „Angebote in die Preisdatenbank übernehmen" (default on) and „jetzt übernehmen". */
export function BidComparisonDatabase() {
  const block = useBidComparisonBlock();
  const { ui, texts, services } = useDesign();
  if (!block) return null;
  const t = texts.bidComparison;
  const on = block.config.preisdatenbank !== false;
  return (
    <>
      <ui.Row kind="aktionen" data={{ 'data-ps-datenbank': '' }}>
        <ui.Switch
          tip={t.inDatabaseTip}
          on={on}
          label={t.inDatabase}
          field="preisdatenbank"
          onSwitch={() => {
            st().setBlockConfig(block.id, { preisdatenbank: !on });
            void services.recalculate();
          }}
        />
        <ui.Button onClick={() => void st().pricesFromBidComparison().then((r) => services.reportMessage(r.text))}>{t.adoptNow}</ui.Button>
      </ui.Row>
      <PriceDatabaseAdoption />
    </>
  );
}

/** The engine's own sentence about the ranking (no award recommendation). */
export function BidComparisonHint() {
  const sp = useBidComparison();
  const { classes } = useDesign();
  return sp ? <p className={`${classes.quiet} ${classes.small}`}>{sp.hinweis}</p> : null;
}
