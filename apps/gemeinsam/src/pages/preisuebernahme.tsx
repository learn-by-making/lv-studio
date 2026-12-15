/**
 * The block „In Preisdatenbank übernehmen" as a shared part, shown under the Preisspiegel and on the block's
 * own page (NE8.5, `PriceAdoptionPage`, by the rule of every block's page: its step on top, left what arrived
 * and the choice, right what goes into the Preisdatenbank with where each price came from): lot, offer dates
 * (a Preisspiegel) or the price level (an LV) go into the block config, the last run's preview says what
 * would go in, and only the button „Übernehmen" writes — never a run.
 */
import { useStore } from '@lv-studio/app-state';
import { allBlocks, blockWithId } from '@lv-studio/workflow';
import { useState } from 'react';
import { useDesign } from '../controls/design.js';
import { BlockArrived, BlockOutput } from '../dock/block-flow.js';
import { BlockSteps, StepHalves } from '../dock/block-steps.js';

const BLOCK = 'preisdatenbank-uebernehmen';
const st = () => useStore.getState();

function BidDate({ blockId, bidder, value }: { blockId: string; bidder: string; value: string }) {
  const { ui, texts, services } = useDesign();
  const [d, setD] = useState(value);
  return (
    <ui.Input
      label={texts.priceDatabase.bidDate(bidder)}
      kind="datum"
      value={d}
      onChange={setD}
      onDone={() => {
        if (d === value) return;
        const old = (blockWithId(st().workflow, blockId)?.block.config.angebotsdatum ??
          {}) as Record<string, string>;
        st().setBlockConfig(blockId, { angebotsdatum: { ...old, [bidder]: d } });
        void services.recalculate();
      }}
    />
  );
}

function Adoption({ blockId, own = false }: { blockId: string; own?: boolean }) {
  const block = useStore((s) => blockWithId(s.workflow, blockId)?.block ?? null);
  const p = useStore(
    (s) => s.moduleResults.preisuebernahmen.filter((x) => x.block === blockId).at(-1) ?? null,
  );
  const { ui, texts, services, classes } = useDesign();
  const t = texts.priceDatabase;
  const [lot, setLot] = useState(typeof block?.config.los === 'string' ? block.config.los : '');
  if (!block) return null;
  const data = (block.config.angebotsdatum ?? {}) as Record<string, string>;
  // NE8.5: the prices of an LV carry one price level; a Preisspiegel's an offer date per bidder.
  const fromLv = !!p && p.aufnahmen.length > 0 && p.aufnahmen.every((a) => a.quelle.art === 'lv');
  const bidder = p && !fromLv ? p.aufnahmen.map((a) => a.quelle.bieter[0] ?? '') : [];
  const level = typeof block.config.preisstand === 'string' ? block.config.preisstand : '';
  return (
    <ui.Section title={t.adoptionTitle} data={{ 'data-pdb-uebernahme': blockId }}>
      <ui.Row kind="aktionen">
        <ui.Input
          label={t.lot}
          value={lot}
          placeholder={t.unknown}
          onChange={setLot}
          onDone={() => {
            st().setBlockConfig(blockId, { los: lot.trim() || null });
            void services.recalculate();
          }}
        />
      </ui.Row>
      {p ? (
        <>
          <p className={classes.small} data-pdb-uebernahme-vergabe="">
            {t.award(p.vergabe.projekt, p.vergabe.los, p.vergabe.gewerk)}
          </p>
          {fromLv ? (
            <div data-pdb-preisstand={level}>
              <PriceLevel key={level} blockId={blockId} value={level} />
            </div>
          ) : null}
          <ui.Row kind="auswahl">
            {bidder.map((b) => (
              <BidDate
                key={`${b}|${data[b] ?? ''}`}
                blockId={blockId}
                bidder={b}
                value={data[b] ?? ''}
              />
            ))}
          </ui.Row>
          <p className={classes.strong}>{t.ready(p.vorschau.preise)}</p>
          {p.vorschau.ohneDatum.map((b) => (
            <p key={b} className={classes.warning} title={t.notIndexableTip}>
              {fromLv ? t.withoutLevel(b) : t.withoutDate(b)}
            </p>
          ))}
          {Object.values(p.vorschau.doppelt).map((x) => (
            <p key={x} className={`${classes.quiet} ${classes.small}`}>
              {x}
            </p>
          ))}
          <ui.Row kind="aktionen">
            <ui.Button
              tip={fromLv ? t.adoptTipLv : t.adoptTip}
              kind="haupt"
              data={{ 'data-pdb-uebernehmen': '' }}
              onClick={() => services.reportMessage(st().pricesInDatabaseAdopt(blockId).text)}
            >
              {t.adopt}
            </ui.Button>
          </ui.Row>
        </>
      ) : (
        <p className={classes.quiet} title={own ? t.notRunAnyTip : t.notRunTip}>
          {t.notRun}
        </p>
      )}
    </ui.Section>
  );
}

/** The price level of an LV's prices (config `preisstand`, a date): a missing one is said, never guessed. */
function PriceLevel({ blockId, value }: { blockId: string; value: string }) {
  const { ui, texts, services } = useDesign();
  const [d, setD] = useState(value);
  return (
    <ui.Input
      label={texts.priceDatabase.priceLevelOf}
      kind="datum"
      value={d}
      onChange={setD}
      onDone={() => {
        if (d === value) return;
        st().setBlockConfig(blockId, { preisstand: d.trim() || null });
        void services.recalculate();
      }}
    />
  );
}

/** What would go into the Preisdatenbank, per source: every price with its OZ, unit, EP and where it came from. */
function Intakes({ blockId }: { blockId: string }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.priceDatabase;
  const p = useStore(
    (s) => s.moduleResults.preisuebernahmen.filter((x) => x.block === blockId).at(-1) ?? null,
  );
  if (!p) return null;
  const figure = (n: number) =>
    n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (
    <section data-pdb-aufnahmen={p.aufnahmen.length} aria-label={t.intakeHead}>
      <ui.Subheading>{t.intakeHead}</ui.Subheading>
      {p.aufnahmen.map((a) => (
        <div key={a.quelle.id} data-pdb-aufnahme={a.quelle.id}>
          <p className={classes.strong}>{t.intakeSource(a.quelle.datei, a.eintraege.length)}</p>
          <ui.Table
            columns={[
              { key: 'oz', label: t.intakeColumns.oz },
              { key: 'short', label: t.intakeColumns.short },
              { key: 'unit', label: t.intakeColumns.unit },
              { key: 'ep', label: t.intakeColumns.ep, count: true },
              { key: 'origin', label: t.intakeColumns.origin },
            ]}
            rows={a.eintraege.map((e) => ({
              key: e.id,
              cells: {
                oz: e.oz ?? '',
                short: e.kurztext,
                unit: e.einheit,
                ep: figure(e.ep),
                origin: e.herkunft ?? a.quelle.bieter[0] ?? '',
              },
            }))}
          />
          {a.ausgelassen.length > 0 ? (
            <p className={`${classes.quiet} ${classes.small}`} title={a.ausgelassen.join(' · ')}>
              {t.leftOut(a.ausgelassen.length)}
            </p>
          ) : null}
        </div>
      ))}
    </section>
  );
}

/** The page of the „In Preisdatenbank übernehmen“ block at report id `block` (NE8.5). */
export function PriceAdoptionPage({ block }: { block: string }) {
  const { texts } = useDesign();
  const plainId = block.split('/').at(-1) as string;
  return (
    <div data-pdb-seite={block}>
      <BlockSteps
        definition="preisdatenbank-uebernehmen"
        steps={{
          Übernehmen: {
            lead: texts.priceDatabase.adoptionStepLead,
            content: (
              <StepHalves
                step="Übernehmen"
                start={40}
                first={
                  <>
                    <BlockArrived block={block} />
                    <Adoption blockId={plainId} own />
                  </>
                }
                second={<BlockOutput block={block} after={<Intakes blockId={plainId} />} />}
              />
            ),
          },
        }}
      />
    </div>
  );
}

/** Every „In Preisdatenbank übernehmen" block of the open workflow. */
export function PriceDatabaseAdoption() {
  const ids = useStore((s) =>
    allBlocks(s.workflow)
      .filter((f) => f.block.definition === BLOCK)
      .map((f) => f.block.id)
      .join('|'),
  );
  if (!ids) return null;
  return (
    <>
      {ids.split('|').map((id) => (
        <Adoption key={id} blockId={id} />
      ))}
    </>
  );
}
