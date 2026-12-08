/**
 * The block „In Preisdatenbank übernehmen" as a shared part, shown under the Preisspiegel in
 * every layout: lot and offer dates go into the block config, the last run's preview says what
 * would go in, and only the button „Übernehmen" writes — never a run.
 */
import { useStore } from '@lv-studio/app-state';
import { allBlocks, blockWithId } from '@lv-studio/workflow';
import { useState } from 'react';
import { useDesign } from '../controls/design.js';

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

function Adoption({ blockId }: { blockId: string }) {
  const block = useStore((s) => blockWithId(s.workflow, blockId)?.block ?? null);
  const p = useStore(
    (s) => s.moduleResults.preisuebernahmen.filter((x) => x.block === blockId).at(-1) ?? null,
  );
  const { ui, texts, services, classes } = useDesign();
  const t = texts.priceDatabase;
  const [lot, setLot] = useState(typeof block?.config.los === 'string' ? block.config.los : '');
  if (!block) return null;
  const data = (block.config.angebotsdatum ?? {}) as Record<string, string>;
  const bidder = p ? p.aufnahmen.map((a) => a.quelle.bieter[0] ?? '') : [];
  return (
    <ui.Section
      title={t.adoptionTitle}
      lead={t.adoptionLead}
      data={{ 'data-pdb-uebernahme': blockId }}
    >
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
            <p key={b} className={classes.warning}>
              {t.withoutDate(b)}
            </p>
          ))}
          {Object.values(p.vorschau.doppelt).map((x) => (
            <p key={x} className={`${classes.quiet} ${classes.small}`}>
              {x}
            </p>
          ))}
          <ui.Row kind="aktionen">
            <ui.Button
              kind="haupt"
              data={{ 'data-pdb-uebernehmen': '' }}
              onClick={() => services.reportMessage(st().pricesInDatabaseAdopt(blockId).text)}
            >
              {t.adopt}
            </ui.Button>
          </ui.Row>
        </>
      ) : (
        <p className={classes.quiet}>{t.notRun}</p>
      )}
    </ui.Section>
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
