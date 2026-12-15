/**
 * Werkzeug „Preisdatenbank" as shared parts: the office's own prices across projects.
 *
 * The parts only read and call: the search, the statistic and every rule about what is a price live
 * in `@lv-studio/preisdatenbank`, keeping and saving in the store (`own-settings/price-database.ts`). Status is
 * a word — „beauftragt", „auffällig" — never a colour alone; a missing value is shown as missing.
 */
import { downloadBytes, projectIndexFrom, useStack, useStore } from '@lv-studio/app-state';
import { asBlockFile } from '../block-file.js';
import { blockAt, blockOf } from '@lv-studio/workflow';
import { fmt } from '@lv-studio/lv-model';
import {
  asSeries,
  stockNumbers,
  type DestatisResult,
  tradeKey,
  type IndexSeries,
  indexState,
  readDestatisConstructionPriceIndex,
  type PriceSource,
  type ProjectIndexChoice,
  SOURCE_WORD,
  type SearchResult,
  search,
  seriesFromDestatis,
  searchResultTable,
  sameAward,
} from '@lv-studio/preisdatenbank';
import { tableToCsv, tableToXlsx } from '@lv-studio/wandler';
import { useMemo, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { SearchField } from '../controls/kit.js';
import { PriceOld } from './bid-comparison.js';
import { ConfirmButton } from '../controls/parts.js';

const st = () => useStore.getState();
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const money = (n: number) => `${fmt(n)} €`;


/* ---------------- Bestand ---------------- */

export function PriceDatabaseStock() {
  const db = useStore((s) => s.priceDatabase);
  const example = useStore((s) => s.priceDatabaseExample);
  const message = useStore((s) => s.priceDatabaseMessage);
  const { ui, texts, services, classes } = useDesign();
  const t = texts.priceDatabase;
  const z = stockNumbers(db);
  const backUp = () => {
    const d = st().priceDatabaseFile();
    downloadBytes(d.name, d.content, 'application/json');
  };
  return (
    <div data-pdb-bestand>
      {example ? (
        <ui.Hint kind="beispiel" data={{ 'data-pdb-beispiel': '' }}>
          {t.example}{' '}
          <ui.Button onClick={() => void st().priceDatabaseExampleShow(false).then((r) => services.reportMessage(r.text))}>{t.exampleBack}</ui.Button>
        </ui.Hint>
      ) : null}
      {message ? <ui.Hint kind="meldung">{message}</ui.Hint> : null}
      <p className={classes.strong} data-pdb-zahlen>
        {t.numbers(z.quellen, z.preise, z.projekte, z.beauftragt)}
      </p>
      {z.preise === 0 ? (
        <p className={`${classes.quiet} ${classes.small}`} title={t.emptyTip}>
          {t.empty}
        </p>
      ) : null}
      <p className={`${classes.quiet} ${classes.small}`} title={t.localTip}>
        {t.local}
      </p>
      <ui.Row kind="aktionen">
        {!example ? (
          <ui.Button onClick={() => void st().priceDatabaseExampleShow(true, services.exampleFiles()).then((r) => services.reportMessage(r.text))}>
            {t.showExample}
          </ui.Button>
        ) : null}
        <ui.Button onClick={backUp}>{t.backUpFile}</ui.Button>
        <ui.Button onClick={() => services.chooseFile('.json', (f) => void f.text().then((x) => services.reportMessage(st().priceDatabaseRead(x).text)))}>
          {t.readFile}
        </ui.Button>
        {!example && z.preise > 0 ? (
          <ConfirmButton question={t.clearYes} tip={t.clearTip} onYes={() => services.reportMessage(st().priceDatabaseClear().text)}>
            {t.clear}
          </ConfirmButton>
        ) : null}
      </ui.Row>
    </div>
  );
}

/* ---------------- Suche ---------------- */

function Result({ r }: { r: SearchResult }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.priceDatabase;
  const runExport = (format: 'xlsx' | 'csv') => {
    const tab = searchResultTable(r);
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
  const sp = t.columns;
  return (
    <div data-pdb-ergebnis>
      <ui.Row kind="aktionen">
        <span className={classes.strong}>{t.hit(r.anzahl)}</span>
        {r.anzahl > 0 ? (
          <>
            <ui.Button onClick={() => runExport('xlsx')}>{t.exportXlsx}</ui.Button>
            <ui.Button onClick={() => runExport('csv')}>{t.exportCsv}</ui.Button>
          </>
        ) : null}
      </ui.Row>
      {r.hinweise.map((h) => (
        <p key={h} className={`${classes.quiet} ${classes.small}`}>
          {h}
        </p>
      ))}
      {r.gruppen.map((g) => (
        <ui.Section key={g.einheit} title={g.einheit} data={{ 'data-pdb-gruppe': g.einheit }}>
          {g.statistik ? (
            <p className={classes.small} data-pdb-statistik>
              {t.statistics(g.statistik.anzahl, money(g.statistik.min), money(g.statistik.median), money(g.statistik.mittelwert), money(g.statistik.max))}
              {g.indexiert ? ` (${t.indexed})` : ''}
              {g.beauftragt ? <span className={classes.strong}> · {t.commissionedMedian(g.beauftragt.anzahl, money(g.beauftragt.median))}</span> : null}
            </p>
          ) : null}
          {g.bandHinweis ? <p className={`${classes.quiet} ${classes.small}`}>{g.bandHinweis}</p> : null}
          <ui.Table
            data={{ 'data-pdb-treffer': g.einheit }}
            columns={[
              { key: 'kurztext', label: sp.shortText },
              { key: 'ep', label: sp.ep, count: true },
              { key: 'indexiert', label: sp.indexed, count: true },
              { key: 'bieter', label: sp.bidder },
              { key: 'stand', label: sp.state },
              { key: 'projekt', label: sp.project },
              { key: 'gewerk', label: sp.trade },
              { key: 'preisstand', label: sp.priceLevel },
              { key: 'auffaellig', label: sp.notable },
            ]}
            rows={g.treffer.map((x) => ({
              key: x.eintrag.id,
              cells: {
                kurztext: x.eintrag.kurztext,
                ep: fmt(x.eintrag.ep),
                indexiert: (
                  <>
                    {g.indexiert ? fmt(x.preis) : '—'}
                    {x.indexWeg ? <span className={`${classes.quiet} ${classes.small}`}> {x.indexWeg}</span> : null}
                  </>
                ),
                bieter: x.eintrag.bieter,
                stand: <span className={x.beauftragt ? classes.strong : classes.quiet}>{x.beauftragt ? t.commissioned : t.bid}</span>,
                projekt: x.quelle.projekt,
                gewerk: x.quelle.gewerk ?? '—',
                preisstand: x.quelle.preisstand ?? t.unknown,
                auffaellig: x.ausreisser ? (
                  <span title={x.ausreisser.text}>
                    <span className={classes.strong}>{t.notable}</span> <span className={`${classes.quiet} ${classes.small}`}>{x.ausreisser.text}</span>
                  </span>
                ) : null,
              },
            }))}
          />
        </ui.Section>
      ))}
    </div>
  );
}

export function PriceDatabaseSearch() {
  const db = useStore((s) => s.priceDatabase);
  const { ui, texts } = useDesign();
  const t = texts.priceDatabase;
  const [text, setText] = useState('');
  const [unit, setUnit] = useState('');
  const [trade, setTrade] = useState('');
  const [fromYear, setFromYear] = useState('');
  const trades = useMemo(() => [...new Set(db.quellen.map((q) => q.gewerk).filter((g): g is string => !!g))].sort(), [db]);
  const projectIndex = useProjectIndex().choice;
  // Searched as typed: every word must occur, so a half-typed word only narrows.
  const result = useMemo(
    () =>
      text.trim() || unit.trim()
        ? search(
            db,
            {
              text,
              einheit: unit.trim() || null,
              gewerk: trade || null,
              seitJahr: /^\d{4}$/.test(fromYear.trim()) ? Number(fromYear.trim()) : null,
              projektIndex: projectIndex,
            },
            { jetzt: new Date().toISOString() },
          )
        : null,
    [db, text, unit, trade, fromYear, projectIndex],
  );
  return (
    <ui.Section title={t.searchTitle} data={{ 'data-pdb-suche': '' }}>
      <ui.Row kind="aktionen">
        <SearchField label={t.searchText} value={text} onChange={setText} onEscape={() => setText('')} inputData={{ title: t.searchTip }} />
        <ui.Input label={t.unit} value={unit} onChange={setUnit} />
        <ui.Choice
          label={t.trade}
          name="pdb-gewerk"
          list
          value={trade}
          options={[{ value: '', label: t.allTrades }, ...trades.map((g) => ({ value: g, label: g }))]}
          onChoice={setTrade}
        />
        <ui.Input label={t.fromYear} value={fromYear} onChange={(v) => setFromYear(v.replace(/\D/g, '').slice(0, 4))} />
      </ui.Row>
      {result ? <Result r={result} /> : null}
    </ui.Section>
  );
}

/* ---------------- Aufnehmen ---------------- */

export function IngestPriceDatabase() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.priceDatabase;
  const [file, setFile] = useState<File | null>(null);
  const [lv, setLv] = useState<File | null>(null);
  const [project, setProject] = useState('');
  const [trade, setTrade] = useState('');
  const [bidder, setBidder] = useState('');
  const [priceLevel, setPriceLevel] = useState('');
  const [answer, setAnswer] = useState<string | null>(null);
  const lot = async () => {
    if (!file) {
      setAnswer(t.noFile);
      return;
    }
    const r = await st().pricesTake({
      datei: await asBlockFile(file),
      projekt: project,
      gewerk: trade.trim() || null,
      ...(bidder.trim() ? { bieter: bidder.trim() } : {}),
      ...(priceLevel.trim() ? { preisstand: priceLevel.trim() } : {}),
      ...(lv ? { lv: await asBlockFile(lv) } : {}),
    });
    setAnswer(r.text);
    services.reportMessage(r.text);
    if (r.ok) setFile(null);
  };
  return (
    <ui.Section title={t.ingestTitle} data={{ 'data-pdb-aufnehmen': '' }}>
      <ui.Row kind="aktionen">
        <ui.Button tip={t.chooseFileTip} onClick={() => services.chooseFile('.x84,.X84,.x86,.X86,.xlsx,.csv', setFile)}>{file ? file.name : t.chooseFile}</ui.Button>
        <ui.Button tip={t.chooseLvTip} onClick={() => services.chooseFile('.x81,.X81,.x83,.X83,.x84,.X84,.xlsx,.csv', setLv)}>{lv ? t.lvChosen(lv.name) : t.chooseLv}</ui.Button>
        <ui.Input label={t.project} value={project} onChange={setProject} />
        <ui.Input label={t.trade} value={trade} onChange={setTrade} />
        <ui.Input label={t.bidder} value={bidder} onChange={setBidder} />
        <ui.Input label={t.priceLevel} value={priceLevel} onChange={setPriceLevel} />
        <ui.Button kind="haupt" onClick={() => void lot()}>
          {t.ingest}
        </ui.Button>
      </ui.Row>
      {answer ? <p className={`${classes.small} ${classes.strong}`}>{answer}</p> : null}
    </ui.Section>
  );
}

/* ---------------- Quellen und Zuschläge ---------------- */

/**
 * The Preisstand of one source, saved when the field is left. Without one the source cannot be
 * indexed: it says so in red and asks for year and quarter.
 */
function PriceLevel({ q }: { q: PriceSource }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.priceDatabase;
  const [state, setState] = useState(q.preisstand ?? '');
  const [year, setYear] = useState('');
  const [quarter, setQuarter] = useState<'1' | '2' | '3' | '4' | ''>('');
  if (q.preisstand === null) {
    return (
      <div data-pdb-preisstand-fehlt={q.datei}>
        <span className={classes.warning} title={t.priceLevelMissingTip}>
          {t.priceLevelMissing}
        </span>
        <ui.Row kind="auswahl">
          <ui.Input label={`${t.priceLevelYear} ${q.datei}`} value={year} onChange={setYear} placeholder="2024" />
          <ui.Choice
            label={`${t.priceLevelQuarter} ${q.datei}`}
            name={`quartal-${q.id}`}
            list
            value={quarter}
            options={[{ value: '' as const, label: t.priceLevelQuarterUnknown }, ...(['1', '2', '3', '4'] as const).map((n) => ({ value: n, label: `Q${n}` }))]}
            onChoice={setQuarter}
          />
          <ui.Button
            disabled={!/^\d{4}$/.test(year.trim())}
            onClick={() => services.reportMessage(st().priceSourceChange(q.id, { preisstand: quarter ? `${year.trim()}-Q${quarter}` : year.trim() }).text)}
          >
            {t.setPriceLevel}
          </ui.Button>
        </ui.Row>
      </div>
    );
  }
  return (
    <ui.Input
      label={`${t.priceLevel} ${q.datei}`}
      placeholder={t.unknown}
      value={state}
      onChange={setState}
      onDone={() => {
        if ((q.preisstand ?? '') === state.trim()) return;
        services.reportMessage(st().priceSourceChange(q.id, { preisstand: state.trim() || null }).text);
      }}
    />
  );
}

export function PriceDatabaseSources() {
  const db = useStore((s) => s.priceDatabase);
  const { ui, texts, services, classes } = useDesign();
  const t = texts.priceDatabase;
  if (db.quellen.length === 0) return null;
  const count = new Map<string, number>();
  for (const e of db.eintraege) count.set(e.quelle, (count.get(e.quelle) ?? 0) + 1);
  // One row per Vergabe (project + Gewerk), with every bidder that offered in it.
  const awards: { projekt: string; gewerk: string | null; bidder: string[] }[] = [];
  for (const q of db.quellen) {
    const v = awards.find((x) => sameAward(x, q));
    if (v) v.bidder = [...new Set([...v.bidder, ...q.bieter])];
    else awards.push({ projekt: q.projekt, gewerk: q.gewerk, bidder: [...q.bieter] });
  }
  const sp = t.sourceColumns;
  return (
    <>
      <ui.Section title={t.sourceTitle} data={{ 'data-pdb-quellen': '' }}>
        <ui.List
          columns={[
            { key: 'datei', label: sp.file },
            { key: 'art', label: sp.kind },
            { key: 'projekt', label: sp.project },
            { key: 'gewerk', label: sp.trade },
            { key: 'preisstand', label: sp.priceLevel },
            { key: 'bieter', label: sp.bidder },
            { key: 'preise', label: sp.prices, count: true },
            { key: 'aktion', label: sp.action },
          ]}
          rows={db.quellen.map((q) => ({
            key: q.id,
            cells: {
              datei: <span title={q.bericht.join(' · ')}>{q.datei}</span>,
              art: SOURCE_WORD[q.art],
              projekt: q.projekt,
              gewerk: q.gewerk ?? '—',
              preisstand: <PriceLevel q={q} />,
              bieter: q.bieter.join(', '),
              preise: count.get(q.id) ?? 0,
              aktion: (
                <ConfirmButton question={t.really} onYes={() => services.reportMessage(st().priceSourceRemove(q.id).text)}>
                  {t.remove}
                </ConfirmButton>
              ),
            },
          }))}
        />
      </ui.Section>
      <ui.Section title={t.surchargeTitle} data={{ 'data-pdb-zuschlaege': '' }}>
        {awards.map((v) => {
          const z = db.zuschlaege.find((x) => sameAward(x, v));
          const label = `${v.projekt}${v.gewerk ? ` · ${v.gewerk}` : ''}`;
          return (
            <ui.Row key={label} kind="aktionen" data={{ 'data-pdb-vergabe': label }}>
              <span>{label}</span>
              <ui.Choice
                tip={t.surchargeTip}
                label={`${t.surchargeTitle}: ${label}`}
                name={`pdb-zuschlag-${label}`}
                list
                value={z?.bieter ?? ''}
                options={[{ value: '', label: t.noSurcharge }, ...v.bidder.map((b) => ({ value: b, label: b }))]}
                onChoice={(b) => services.reportMessage(st().priceSurchargeSet(v, b || null).text)}
              />
              {z ? <span className={`${classes.quiet} ${classes.small}`}>{t.surchargeProvenance(z.herkunft === 'x86', z.datum)}</span> : null}
            </ui.Row>
          );
        })}
      </ui.Section>
    </>
  );
}

/* ---------------- Synonyme und Preisindex ---------------- */

export function PriceDatabaseSynonyms() {
  const db = useStore((s) => s.priceDatabase);
  const { ui, texts, services } = useDesign();
  const t = texts.priceDatabase;
  const [text, setText] = useState(() => db.synonyme.map((g) => g.join(', ')).join('\n'));
  return (
    <ui.Section title={t.synonymsTitle} data={{ 'data-pdb-synonyme': '' }}>
      <ui.TextField tip={t.synonymsTip} label={t.synonymsTitle} value={text} onChange={setText} rows={3} />
      <ui.Button onClick={() => services.reportMessage(st().priceSynonymsSet(text.split('\n').map((z) => z.split(','))).text)}>{t.save}</ui.Button>
    </ui.Section>
  );
}

/** „2023=100" or „2024-Q2=131,5" per line; a comma or a point is the decimal separator. */
export function readIndexValues(text: string): Record<string, number> {
  const values: Record<string, number> = {};
  for (const z of text.split('\n')) {
    const m = /^\s*(\d{4}(?:-Q[1-4])?)\s*=\s*(\d+(?:[.,]\d+)?)\s*$/.exec(z);
    if (!m) continue;
    const w = Number((m[2] as string).replace(',', '.'));
    if (Number.isFinite(w) && w > 0) values[m[1] as string] = w;
  }
  return values;
}

/** The project's part of the index chain (4d3), from the open stack; `null` without a project. */
function useProjectIndex(): { choice: ProjectIndexChoice | null; trades: string[] } {
  const stack = useStack((s) => s.stack);
  return useMemo(() => ({ choice: projectIndexFrom(stack), trades: (stack?.trades ?? []).map((g) => g.name) }), [stack]);
}

/** One series typed by hand: name, source, „Jahr=Wert" per line. The same name replaces it. */
function ManualRow() {
  const { ui, texts, services } = useDesign();
  const t = texts.priceDatabase;
  const [name, setName] = useState('');
  const [source, setSource] = useState('');
  const [values, setValues] = useState('');
  const adopt = () => {
    const r = st().priceIndexRowsSet([asSeries({ name: name.trim() || t.indexTitle, quelle: source.trim(), werte: readIndexValues(values) })]);
    services.reportMessage(r.text);
    if (r.ok) setValues('');
  };
  return (
    <div data-pdb-index-hand="">
      <ui.Subheading>{t.manualTitle}</ui.Subheading>
      <ui.Row kind="aktionen">
        <ui.Input label={t.indexName} value={name} onChange={setName} />
        <ui.Input label={t.indexSource} value={source} onChange={setSource} wide />
      </ui.Row>
      <ui.TextField label={t.indexValues} value={values} onChange={setValues} rows={3} placeholder="2023=100" />
      <ui.Button onClick={adopt}>{t.save}</ui.Button>
    </div>
  );
}

/**
 * The Destatis construction price index from the planner's own download: every series of
 * the file goes into the own settings (4d3); one can be looked at, and set as the Standard at once.
 */
function DestatisImport() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.priceDatabase;
  const [read, setRead] = useState<Extract<DestatisResult, { ok: true }> | null>(null);
  const [filter, setFilter] = useState('');
  const [choice, setChoice] = useState('');
  const readFile = (f: File) =>
    void f.text().then((text) => {
      const r = readDestatisConstructionPriceIndex(text);
      if (!r.ok) return services.reportMessage(r.grund);
      setRead(r);
      setChoice(r.reihen[0]?.schluessel ?? '');
      services.reportMessage(t.destatisRead(r.reihen.length, r.meldungen));
    });
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const matching = (read?.reihen ?? []).filter((r) => words.every((w) => r.name.toLowerCase().includes(w)));
  const chosen = matching.find((r) => r.schluessel === choice) ?? matching[0] ?? null;
  const all = (standard: boolean) => {
    if (!read) return;
    const rows = seriesFromDestatis(read, new Date().toLocaleDateString('de-DE'));
    const r = st().priceIndexRowsSet(rows);
    if (standard && chosen && r.ok) services.reportMessage(`${r.text} ${st().priceIndexStandardSet(`destatis:${read.tabelle}:${chosen.schluessel}`).text}`);
    else services.reportMessage(r.text);
  };
  return (
    <div data-pdb-destatis="">
      <ui.Row kind="aktionen">
        <ui.Button tip={t.destatisTip} onClick={() => services.chooseFile('.csv', readFile)}>{t.readDestatis}</ui.Button>
      </ui.Row>
      {read ? (
        <>
          <ui.Button kind="haupt" onClick={() => all(false)}>
            {t.destatisAll(read.reihen.length)}
          </ui.Button>
          <ui.Input label={t.destatisFilter} value={filter} onChange={setFilter} placeholder={t.destatisFilterExample} wide />
          {matching.length === 0 ? (
            <p className={classes.quiet}>{t.destatisNo}</p>
          ) : (
            <ui.Choice
              label={t.destatisRow}
              name="destatis-reihe"
              list
              value={chosen?.schluessel ?? ''}
              options={matching.slice(0, 200).map((r) => ({ value: r.schluessel, label: `${r.name} (${Object.keys(r.werte).length})` }))}
              onChoice={setChoice}
            />
          )}
          {chosen ? (
            <>
              <p className={classes.small}>
                {Object.entries(chosen.werte)
                  .sort(([a], [b]) => a.localeCompare(b))
                  .map(([k, w]) => `${k}: ${fmt(w)}`)
                  .join(' · ')}{' '}
                ({chosen.einheit})
              </p>
              <ui.Button onClick={() => all(true)}>{t.adoptDestatis}</ui.Button>
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** A choice of one series of the own settings, or none. */
function RowsChoice({
  label,
  name,
  value,
  rows,
  onChoice,
  tip,
}: {
  label: string;
  name: string;
  value: string | null;
  rows: readonly IndexSeries[];
  onChoice: (k: string | null) => void;
  tip?: string;
}) {
  const { ui, texts } = useDesign();
  return (
    <ui.Choice
      label={label}
      tip={tip}
      name={name}
      list
      value={value ?? ''}
      options={[{ value: '', label: texts.priceDatabase.noRow }, ...rows.map((r) => ({ value: r.schluessel, label: r.name }))]}
      onChoice={(k) => onChoice(k || null)}
    />
  );
}

/**
 * The series of the own settings and the chain (4d3): which series is the Standard, which Gewerk
 * uses which series — eigene Einstellungen — and, in an open project, the Projekteinstellungen.
 * Default: everything empty, prices as offered.
 */
export function PriceDatabaseIndex() {
  const indices = useStore((s) => s.priceDatabase.indizes);
  const sources = useStore((s) => s.priceDatabase.quellen);
  const project = useProjectIndex();
  const { ui, texts, services, classes } = useDesign();
  const t = texts.priceDatabase;
  const e = t.tag;
  const role = (k: string) =>
    [
      indices.standard === k ? e.ownStandard : '',
      ...Object.entries(indices.gewerke)
        .filter(([, x]) => x === k)
        .map(([g]) => `${e.ownTrade} ${g}`),
      project.choice?.bauwerksart === k ? e.projectBuildingType : '',
      ...Object.entries(project.choice?.gewerke ?? {})
        .filter(([, x]) => x === k)
        .map(([g]) => `${e.projectTrade} ${g}`),
    ]
      .filter(Boolean)
      .join(', ') || '—';
  // The Gewerke prices come from, those of the project, and those already assigned.
  const trades = [...new Set([...sources.map((q) => q.gewerk).filter((g): g is string => !!g), ...project.trades, ...Object.keys(indices.gewerke)])].sort((a, b) => a.localeCompare(b, 'de'));
  const assigned = (z: Readonly<Record<string, string>>, g: string) => Object.entries(z).find(([n]) => tradeKey(n) === tradeKey(g))?.[1] ?? null;
  const sp = t.rowsColumns;
  return (
    <ui.Section title={t.indexTitle} data={{ 'data-pdb-index': '' }}>
      <p className={classes.small} title={t.indexTip} data-pdb-index-stand="">
        {indexState(indices, project.choice)}
      </p>
      {indices.reihen.length > 0 ? (
        <div data-pdb-reihen="">
          <ui.List
            max={50}
            columns={[
              { key: 'name', label: sp.name },
              { key: 'werte', label: sp.values },
              { key: 'quelle', label: sp.source },
              { key: 'rolle', label: sp.role },
              { key: 'aktion', label: sp.action },
            ]}
            rows={indices.reihen.map((r) => {
              const keys = Object.keys(r.werte).sort();
              return {
                key: r.schluessel,
                cells: {
                  name: r.name,
                  werte: `${keys.length} (${keys[0] ?? ''} … ${keys.at(-1) ?? ''})`,
                  quelle: r.quelle || '—',
                  rolle: role(r.schluessel),
                  aktion: (
                    <ConfirmButton question={t.really} onYes={() => services.reportMessage(st().priceIndexRowRemove(r.schluessel).text)}>
                      {t.remove}
                    </ConfirmButton>
                  ),
                },
              };
            })}
          />
        </div>
      ) : null}
      {indices.reihen.length > 0 ? (
        <div data-pdb-index-eigene="">
          <ui.Subheading>{t.ownTitle}</ui.Subheading>
          <RowsChoice label={t.standardChoice} name="pdb-index-standard" value={indices.standard} rows={indices.reihen} onChoice={(k) => services.reportMessage(st().priceIndexStandardSet(k).text)} />
          {trades.map((g) => (
            <RowsChoice
              key={g}
              label={t.tradeRow(g)}
              name={`pdb-index-gewerk-${g}`}
              value={assigned(indices.gewerke, g)}
              rows={indices.reihen}
              onChoice={(k) => services.reportMessage(st().priceIndexTradeSet(g, k).text)}
              tip={t.tradeTip}
            />
          ))}
        </div>
      ) : null}
      {indices.reihen.length > 0 ? (
        <div data-pdb-index-projekt="">
          <ui.Subheading>{t.projectTitle}</ui.Subheading>
          {project.choice ? (
            <>
              <RowsChoice
                label={t.buildingType}
                name="pdb-index-bauwerksart"
                value={project.choice.bauwerksart}
                rows={indices.reihen}
                onChoice={(k) => services.reportMessage(st().projectIndexSet({ bauwerksart: k }).text)}
                tip={t.projectTip}
              />
              {project.trades.map((g) => (
                <RowsChoice
                  key={g}
                  label={t.projectTradeRow(g)}
                  name={`pdb-index-projekt-${g}`}
                  value={assigned(project.choice?.gewerke ?? {}, g)}
                  rows={indices.reihen}
                  onChoice={(k) => services.reportMessage(st().projectIndexSet({ trade: { name: g, key: k } }).text)}
                  tip={t.projectTip}
                />
              ))}
            </>
          ) : (
            <p className={`${classes.quiet} ${classes.small}`}>{t.noProject}</p>
          )}
        </div>
      ) : null}
      <ManualRow />
      <DestatisImport />
    </ui.Section>
  );
}

/** The whole tool, in the order both layouts showed it. */
export function PriceDatabase() {
  return (
    <div data-preisdatenbank>
      <PriceDatabaseStock />
      <PriceDatabaseSearch />
      <IngestPriceDatabase />
      <PriceDatabaseSources />
      <PriceDatabaseSynonyms />
      <PriceDatabaseIndex />
    </div>
  );
}

/* ---------------- Schätzpreise: die Preisdatenbank als Preisbasis ---------------- */

/**
 * On the Schätzpreise page (NB4.6): the price basis of the `schaetzpreise` block at report id `block`
 * (else the first one) — the Preisdatenbank as a price basis, how old a price may
 * be or whether it is indexed (the same settings as in the Preisspiegel) — and whether positions that
 * already have a price get a proposal too. A setting recalculates at once.
 */
export function EstimatedPricesBase({ block: rid }: { block?: string } = {}) {
  const block = useStore((s) => (rid ? blockAt(s.workflow, rid) : undefined) ?? blockOf(s.workflow, 'schaetzpreise') ?? null);
  const n = useStore((s) => s.priceDatabase.eintraege.length);
  const { ui, texts, services, classes } = useDesign();
  if (!block) return null;
  const t = texts.priceDatabase;
  const set = (patch: Record<string, unknown>) => {
    st().setBlockConfig(block.id, patch);
    void services.recalculate();
  };
  const fromDb = block.config.preisdatenbank !== false;
  const withPrice = block.config.auchMitPreis === true;
  return (
    <ui.Section title={texts.estimates.baseTitle} data={{ 'data-schaetz-db': '' }}>
      <ui.Row kind="aktionen">
        <ui.Switch on={fromDb} label={t.asBase} field="preisdatenbank" onSwitch={() => set({ preisdatenbank: !fromDb })} />
        <ui.Switch on={withPrice} label={texts.estimates.withPrice} field="auchMitPreis" onSwitch={() => set({ auchMitPreis: !withPrice })} />
      </ui.Row>
      {fromDb ? <PriceOld config={block.config} set={set} /> : null}
      <p className={`${classes.quiet} ${classes.small}`} title={t.baseTip}>
        {t.baseCount(n)}
      </p>
    </ui.Section>
  );
}
