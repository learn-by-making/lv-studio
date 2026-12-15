/**
 * „Eigenschaften“ of a conversion (`EigenstaendigWandler`, `AnsichtWandler`): the first line „Umwandlung
 * X83 → XLSX“ (no plaque: a Kürzel stands only in the Baukasten), then four tabs — Quelle (the file, its
 * format, size, what was read), Ziel (the format, the file written, the GAEB phase, and for Excel what
 * its writer guarantees: the sheets, the heading row bold and frozen, money with two decimals), Kette (the
 * two steps) and Bericht (the error, the lines counted by kind). All read only: the one option the writer
 * has, the GAEB phase, is chosen under „Zielformat“. Only what the engine knows is said.
 * A shared part: no class, no colour, no word of its own.
 */
import {
  chainOf,
  conversionTags,
  type ConverterDesk,
  excelFacts,
  FORMAT_NAME,
  fileSize,
  fileTag,
  reportCounts,
  reportOf,
} from '@lv-studio/drehscheibe';
import { useMemo, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Field, Fields, Note, Tabs, TypeRow } from '../../controls/kit.js';
import { useCurrent } from './session.js';

type Tab = 'quelle' | 'ziel' | 'kette' | 'bericht';

/** The tab each desk showed last. */
const tabNow = new WeakMap<ConverterDesk, Tab>();

export function ConverterProperties({ desk }: { desk: ConverterDesk }) {
  const { texts } = useDesign();
  const t = texts.converter;
  const P = t.properties;
  const { conversion, source } = useCurrent(desk);
  const [tab, setTabState] = useState<Tab>(tabNow.get(desk) ?? 'quelle');
  const setTab = (x: Tab) => {
    tabNow.set(desk, x);
    setTabState(x);
  };
  const lines = useMemo(() => reportOf(source, conversion), [source, conversion]);
  if (!source)
    return (
      <Note data={{ 'data-converter-properties': 'leer' }} hint={P.noneTip}>
        {P.none}
      </Note>
    );
  const tags = conversionTags(source, conversion);
  const r = source.reading;
  const w = conversion.written;
  const written = w.state === 'written' ? w.result : null;
  const counts = reportCounts(lines);
  const chain = chainOf(source, conversion);
  const summary =
    r.state === 'read'
      ? r.counts.kind === 'lv'
        ? t.summaryLv(r.counts.titles, r.counts.positions)
        : t.summaryTables(r.counts.tables, r.counts.rows, r.counts.columns)
      : null;
  const error = r.state === 'failed' ? r.error : w.state === 'failed' ? w.error : null;
  const facts = written && conversion.target === 'xlsx' ? excelFacts(written) : null;
  return (
    <div data-converter-properties="">
      <TypeRow
        kind={P.kind}
        number={tags ? (tags.to ? `${tags.from} → ${tags.to}` : tags.from) : undefined}
        data={{ 'data-converter-type': '' }}
      />
      <Tabs<Tab>
        label={P.tabs}
        tabs={(['quelle', 'ziel', 'kette', 'bericht'] as const).map((x) => [x, P.tab[x]] as const)}
        value={tab}
        onChoose={setTab}
        each="data-converter-properties-tab"
      />
      {tab === 'quelle' ? (
        <Fields names="narrow">
          <Field name={P.file} set data={{ 'data-converter-field': 'datei' }}>
            {source.name}
          </Field>
          <Field name={P.format} set data={{ 'data-converter-field': 'format' }}>
            {source.format
              ? source.format === 'gaeb'
                ? `${FORMAT_NAME.gaeb} · ${fileTag(source.name, 'gaeb')}`
                : FORMAT_NAME[source.format]
              : fileTag(source.name, null)}
          </Field>
          <Field name={P.size} set>
            {fileSize(source.bytes.length)}
          </Field>
          <Field name={P.content} set data={{ 'data-converter-field': 'inhalt' }}>
            {summary ?? (r.state === 'reading' ? t.reading : t.notRead)}
          </Field>
          {source.origin ? (
            <Field name={P.origin} set>
              {source.origin}
            </Field>
          ) : null}
        </Fields>
      ) : null}
      {tab === 'ziel' ? (
        <Fields names="narrow">
          <Field name={P.format} set data={{ 'data-converter-field': 'zielformat' }}>
            {conversion.target ? FORMAT_NAME[conversion.target] : P.notChosen}
          </Field>
          {written?.datei ? (
            <>
              <Field name={P.file} set data={{ 'data-converter-field': 'zieldatei' }}>
                {written.datei.name}
              </Field>
              <Field name={P.size} set>
                {fileSize(
                  typeof written.datei.inhalt === 'string'
                    ? new TextEncoder().encode(written.datei.inhalt).length
                    : written.datei.inhalt.length,
                )}
              </Field>
            </>
          ) : null}
          {conversion.target === 'gaeb' ? (
            <Field name={P.phase} set data={{ 'data-converter-field': 'phase' }}>
              {conversion.phase
                ? (t.gaebPhases[conversion.phase] ?? `X${conversion.phase}`)
                : t.gaebPhaseAuto}
            </Field>
          ) : null}
          {facts ? (
            <>
              <Field name={P.sheets} set data={{ 'data-converter-field': 'blaetter' }}>
                {facts.sheets.join(', ')}
              </Field>
              <Field name={P.header} set>
                {P.headerValue}
              </Field>
              {facts.moneyColumns.length > 0 ? (
                <Field name={P.prices} set>
                  {P.pricesValue(facts.moneyColumns)}
                </Field>
              ) : null}
            </>
          ) : null}
        </Fields>
      ) : null}
      {tab === 'kette' ? (
        chain.length === 0 ? (
          <Note>{P.noChain}</Note>
        ) : (
          <Fields names="narrow">
            {chain.map((step, i) => (
              <Field
                key={step}
                name={P.step(i + 1)}
                set
                data={{ 'data-converter-field': `schritt-${i + 1}` }}
              >
                {step}
              </Field>
            ))}
            {!written ? <Note>{P.planned}</Note> : null}
          </Fields>
        )
      ) : null}
      {tab === 'bericht' ? (
        <Fields names="narrow">
          <Field name={P.errors} set data={{ 'data-converter-field': 'fehler' }}>
            {error ?? P.errorNone}
          </Field>
          {summary ? (
            <Field name={t.reportKind.gelesen} set>
              {summary}
            </Field>
          ) : null}
          {(['verworfen', 'unklar', 'info'] as const).map((k) => (
            <Field key={k} name={t.reportKind[k]} set data={{ 'data-converter-field': k }}>
              {String(counts[k])}
            </Field>
          ))}
        </Fields>
      ) : null}
    </div>
  );
}
