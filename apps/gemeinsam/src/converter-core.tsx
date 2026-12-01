/**
 * The Wandler tool (0017, 0042) as shared parts (0055), without the engine:
 * - `ConverterHub`: the `KONVERTIERUNGEN` grid (von × nach, available or the reason), a
 *   dropped or picked file, the conversion through `konvertiere`, the table every chain passes
 *   through, the report by step, the download and, for GAEB, the check list next to it;
 * - `SingleConverter`: the catalogue one converter at a time, with the empty LV template and the
 *   table's way out to XLSX, CSV or GAEB.
 * The package decides what converts; nothing here does. Nothing reaches the LV until somebody
 * loads the result as a source. This file loads no project state, so the standalone Wandler can
 * use it; `wandler.tsx` adds what only LV-Studio has (the files its Wandler blocks wrote).
 */
import {
  cellText,
  csvToTable,
  excelToTable,
  gaebToTable,
  ifcToTable,
  lvTemplate,
  type Message,
  type ConvertedTable,
  tableToCsv,
  tableToGaeb,
  tableToXlsx,
  CONVERTERS,
  type ConverterEntry,
} from '@lv-studio/wandler';
import { FILE_FORMATS, type FileFormat, FORMAT_NAME, formatFromFileName, type ConversionResult, CONVERSIONS, convertFile } from '@lv-studio/wandler/drehscheibe';
import { type ReactNode, useEffect, useState } from 'react';
import { useDesign } from './design-core.js';
import { download } from './download.js';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** A table the converters produced, in the layout's table. */
export function ConverterTable({ t, max = 30 }: { t: ConvertedTable; max?: number }) {
  const { ui, texts, classes } = useDesign();
  return (
    <>
      <p className={`${classes.quiet} ${classes.small}`}>
        {t.name} · {texts.converter.rows(t.zeilen.length, t.spalten.length)}
      </p>
      <ui.Table
        max={max}
        columns={t.spalten.map((s) => ({ key: s.key, label: s.label }))}
        rows={t.zeilen.map((z, i) => ({ key: String(i), cells: Object.fromEntries(t.spalten.map((s) => [s.key, cellText(z[s.key], s)])) }))}
      />
    </>
  );
}

/** The report: what was dropped, what is unclear, grouped by step where the chain had several. */
function MessageList({ list }: { list: readonly Message[] }) {
  const { texts, classes } = useDesign();
  const t = texts.converter;
  const steps = [...new Set(list.map((m) => m.schritt ?? ''))];
  return (
    <div data-wandlerbericht="">
      {steps.map((s) => (
        <div key={s || 'ohne'}>
          {s ? <div className={classes.strong}>{s}</div> : null}
          {list
            .filter((m) => (m.schritt ?? '') === s)
            .map((m, i) => (
              <div key={`${i}-${m.text}`} className={`${classes.small} ${m.art === 'info' ? classes.quiet : ''}`}>
                <span className={m.art === 'info' ? undefined : classes.strong}>{t.message[m.art] ?? m.art}</span>
                {m.zeile ? ` · ${t.row(m.zeile)}` : ''} · {m.text}
              </div>
            ))}
        </div>
      ))}
    </div>
  );
}

/* ---------------------------------------------------------------- the grid */

/**
 * `fileAccept`: the layout's own drop target (Stapel takes a file dropped anywhere on the
 * window); it gets the part's reader and returns how to let go of it. `unten`: what the host adds
 * at the end of the section.
 */
export interface HubProps {
  fileAccept?: (take: (f: File) => void) => () => void;
  bottom?: ReactNode;
}

/** The GAEB phase the Drehscheibe writes; empty = the converter's default (X82 with prices, else X83). */
type GaebOutput = NonNullable<NonNullable<Parameters<typeof convertFile>[3]>['phase']>;
const GAEB_OUTPUTS: readonly GaebOutput[] = ['81', '83', '82'];

export function ConverterHub({ fileAccept, bottom }: HubProps) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.converter;
  const [file, setFile] = useState<{ name: string; inhalt: Uint8Array } | null>(null);
  const [from, setOf] = useState<FileFormat | ''>('');
  const [to, setTo] = useState<FileFormat | ''>('');
  const [gaebPhase, setGaebPhase] = useState<GaebOutput | ''>('');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ConversionResult | null>(null);
  const [error, setError] = useState('');
  const [report, setReport] = useState<Message[]>([]);

  const fresh = () => {
    setResult(null);
    setError('');
    setReport([]);
  };
  const take = async (f: File) => {
    setFile({ name: f.name, inhalt: new Uint8Array(await f.arrayBuffer()) });
    setOf(formatFromFileName(f.name) ?? '');
    fresh();
  };
  useEffect(() => fileAccept?.((f) => void take(f)));
  const convert = async () => {
    if (!file || !from || !to) return;
    setRunning(true);
    fresh();
    const r = await convertFile(from, to, file, { datum: new Date(), ...(to === 'gaeb' && gaebPhase ? { phase: gaebPhase } : {}) });
    setRunning(false);
    setReport(r.bericht);
    if (r.ok) setResult(r.ergebnis);
    else setError(r.fehler);
  };
  const k = from && to ? CONVERSIONS[from][to] : null;
  const remove = (e: (typeof CONVERSIONS)[FileFormat][FileFormat]) => (e.verfuegbar ? `${e.kette.join(' → ')}${e.bedingung ? ` · ${e.bedingung}` : ''}` : e.grund);
  const formats = [{ value: '' as const, label: '–' }, ...FILE_FORMATS.map((f) => ({ value: f, label: FORMAT_NAME[f] }))];
  return (
    <ui.Section title={t.gridTitle} lead={t.gridLead} data={{ 'data-wandlergrid': '' }}>
      <div data-wandlergrid-rahmen="">
        <table aria-label={t.grid}>
          <thead>
            <tr>
              <th scope="col">{t.fromTo}</th>
              {FILE_FORMATS.map((n) => (
                <th scope="col" key={n}>
                  {FORMAT_NAME[n]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FILE_FORMATS.map((v) => (
              <tr key={v} data-aktuell={from === v ? '' : undefined}>
                <th scope="row">{FORMAT_NAME[v]}</th>
                {FILE_FORMATS.map((n) => {
                  const e = CONVERSIONS[v][n];
                  const sel = from === v && to === n;
                  return (
                    <td key={n} data-geht={e.verfuegbar ? 'ja' : 'nein'} data-gewaehlt={sel ? '' : undefined}>
                      <button
                        type="button"
                        title={remove(e)}
                        aria-label={`${FORMAT_NAME[v]} → ${FORMAT_NAME[n]}: ${e.verfuegbar ? t.goes : `${t.goesNot} – ${e.grund}`}`}
                        aria-pressed={sel}
                        onClick={() => {
                          setOf(v);
                          setTo(n);
                          fresh();
                        }}
                      >
                        {e.verfuegbar ? (e.bedingung ? t.withCondition : t.yes) : '–'}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className={`${classes.quiet} ${classes.small}`}>{t.legend}</p>
      <div
        data-wandler-ablage=""
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          const f = e.dataTransfer.files[0];
          if (f) void take(f);
        }}
      >
        <ui.Row kind="aktionen">
          {file ? (
            <span>
              <span className={classes.strong}>{file.name}</span> · {from ? FORMAT_NAME[from] : t.formatUnknown}
            </span>
          ) : (
            <span className={classes.quiet}>{t.drop}</span>
          )}
          <ui.Button onClick={() => services.chooseFile('.xlsx,.xlsm,.csv,.pdf,.x81,.x83,.x82,.x84,.x86,.xml,.docx,.ifc,.json,.gbn,.txt', (f) => void take(f))}>{t.choose}</ui.Button>
        </ui.Row>
      </div>
      <ui.Row kind="aktionen">
        <ui.Choice label={t.from} name="wandler-von" list value={from} options={formats} onChoice={(x) => (setOf(x), fresh())} />
        <ui.Choice label={t.to} name="wandler-nach" list value={to} options={formats} onChoice={(x) => (setTo(x), fresh())} />
        {to === 'gaeb' ? (
          <ui.Choice
            label={t.gaebPhase}
            name="wandler-gaeb-phase"
            list
            value={gaebPhase}
            options={[{ value: '' as const, label: t.gaebPhaseAuto }, ...GAEB_OUTPUTS.map((p) => ({ value: p, label: t.gaebPhases[p] ?? `X${p}` }))]}
            onChoice={(x) => {
              setGaebPhase(x);
              fresh();
            }}
          />
        ) : null}
        <ui.Button kind="haupt" disabled={!file || !k?.verfuegbar || running} onClick={() => void convert()}>
          {running ? t.running : t.convert}
        </ui.Button>
        {k ? <span className={k.verfuegbar ? classes.quiet : classes.strong}>{remove(k)}</span> : null}
      </ui.Row>
      {error ? <ui.Hint kind="meldung">{error}</ui.Hint> : null}
      {result ? (
        <div data-wandlererg="">
          <ui.Row kind="aktionen">
            <span className={classes.small}>
              {t.chain}: {result.kette.join(' → ')}
            </span>
            {result.datei ? <ui.Button kind="haupt" onClick={() => result.datei && download(result.datei.name, result.datei.inhalt, result.datei.mime)}>{t.download(result.datei.name)}</ui.Button> : null}
            {result.pruefbericht ? (
              <ui.Button onClick={() => result.pruefbericht && download(result.pruefbericht.name, result.pruefbericht.inhalt, result.pruefbericht.mime)}>
                {t.checkReport(result.pruefbericht.name)}
              </ui.Button>
            ) : null}
          </ui.Row>
          {result.pruefbericht ? <p className={`${classes.quiet} ${classes.small}`}>{t.checkReportTip}</p> : null}
          {result.tabelle ? <ConverterTable t={result.tabelle as ConvertedTable} max={10} /> : null}
        </div>
      ) : null}
      {report.length ? (
        <ui.Expand title={t.report(report.length)}>
          <MessageList list={report} />
        </ui.Expand>
      ) : null}
      {bottom}
    </ui.Section>
  );
}

/* ---------------------------------------------------------------- one converter at a time */

function fromFile(name: string): ConverterEntry['von'] | null {
  if (/\.xlsx?m?$/i.test(name)) return 'xlsx';
  if (/\.(csv|txt)$/i.test(name)) return 'csv';
  if (/\.(x8\d|xml)$/i.test(name)) return 'gaeb';
  if (/\.ifc$/i.test(name)) return 'ifc';
  return null;
}

/** `beispiele`: example files the layout offers for this project (Stapel: its demo folder). */
export function SingleConverter({ examples }: { examples?: () => File[] }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.converter;
  const [source, setSource] = useState<{ name: string; bytes: Uint8Array } | null>(null);
  const [tables, setTables] = useState<ConvertedTable[]>([]);
  const [report, setReport] = useState<Message[]>([]);
  const [error, setError] = useState('');
  const [outFile, setOutFile] = useState<{ name: string; data: string | Uint8Array; mime: string } | null>(null);
  const from = source ? fromFile(source.name) : null;
  const tab = tables[0] ?? null;

  const take = async (f: File) => {
    setSource({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) });
    setTables([]);
    setReport([]);
    setError('');
    setOutFile(null);
  };
  /** A converter's answer: the report always, the result or the reason. */
  const answer = <E,>(r: { ok: true; ergebnis: E; bericht: Message[] } | { ok: false; fehler: string; bericht: Message[] }, next: (e: E) => void) => {
    setReport(r.bericht);
    if (r.ok) next(r.ergebnis);
    else setError(r.fehler);
  };
  const run = async (w: ConverterEntry) => {
    setError('');
    setOutFile(null);
    try {
      if (w.id === 'lv-vorlage') {
        const v = lvTemplate();
        setTables([v]);
        return answer(tableToXlsx(v), (e) => setOutFile({ name: e.dateiname, data: e.bytes, mime: XLSX }));
      }
      if (w.von === 'tabelle') {
        if (!tab) return;
        if (w.nach === 'xlsx') return answer(tableToXlsx(tables), (e) => setOutFile({ name: e.dateiname, data: e.bytes, mime: XLSX }));
        if (w.nach === 'csv') return answer(tableToCsv(tab), (e) => setOutFile({ name: e.dateiname, data: e.text, mime: 'text/csv' }));
        if (w.nach === 'gaeb') return answer(tableToGaeb(tab), (e) => setOutFile({ name: e.dateiname, data: e.xml, mime: 'application/xml' }));
        return;
      }
      if (!source) return;
      const text = () => new TextDecoder().decode(source.bytes);
      if (w.von === 'xlsx') return answer(await excelToTable(source.bytes), (e) => setTables([e]));
      if (w.von === 'csv') return answer(csvToTable(source.bytes, source.name), (e) => setTables([e]));
      if (w.von === 'gaeb') return answer(gaebToTable(text(), source.name), (e) => setTables([e.tabelle]));
      // An IFC model gives the rooms and one table per element kind; all go into the XLSX.
      if (w.von === 'ifc') return answer(ifcToTable(text(), source.name), (e) => setTables([e.raeume, ...e.elemente]));
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    }
  };
  const template = CONVERTERS.find((w) => w.id === 'lv-vorlage');

  return (
    <ui.Section title={t.singleTitle} lead={t.singleLead} data={{ 'data-einzelwandler': '' }}>
      <ui.Row kind="aktionen">
        <ui.Button kind="haupt" onClick={() => services.chooseFile('.xlsx,.xlsm,.csv,.txt,.x81,.x83,.x82,.X81,.X83,.X82,.xml,.ifc', (f) => void take(f))}>
          {t.chooseFile}
        </ui.Button>
        {(examples?.() ?? []).map((f) => (
          <ui.Button key={f.name} onClick={() => void take(f)}>
            {t.example(f.name)}
          </ui.Button>
        ))}
        {template ? <ui.Button onClick={() => void run(template)}>{t.lvTemplate}</ui.Button> : null}
      </ui.Row>
      {source ? <p className={classes.quiet}>{t.source(source.name)}</p> : null}
      <ui.Table
        data={{ 'data-wandlerkatalog': '' }}
        columns={[
          { key: 'name', label: '' },
          { key: 'was', label: '' },
          { key: 'tun', label: '' },
        ]}
        rows={CONVERTERS.filter((w) => w.id !== 'lv-vorlage').map((w) => {
          const fits = w.von === 'tabelle' ? tab !== null : source !== null && w.von === from;
          return {
            key: w.id,
            cells: {
              name: <span className={fits ? classes.strong : classes.quiet}>{w.name}</span>,
              was: <span className={`${classes.quiet} ${classes.small}`}>{w.beschreibung}</span>,
              tun: fits ? (
                <ui.Button label={`${t.apply}: ${w.name}`} onClick={() => void run(w)}>
                  {t.apply}
                </ui.Button>
              ) : (
                <span className={`${classes.quiet} ${classes.small}`}>{w.von === 'tabelle' ? t.fromTable : t.fitsNot}</span>
              ),
            },
          };
        })}
      />
      {error ? <ui.Hint kind="meldung">{error}</ui.Hint> : null}
      {report.length ? <MessageList list={report} /> : null}
      {outFile ? (
        <ui.Row kind="aktionen">
          <ui.Button kind="haupt" onClick={() => download(outFile.name, outFile.data, outFile.mime)}>
            {t.download(outFile.name)}
          </ui.Button>
        </ui.Row>
      ) : null}
      {tab ? (
        <div data-wandlertabelle="">
          <ConverterTable t={tab} />
          {tables.length > 1 ? <p className={`${classes.quiet} ${classes.small}`}>{t.furtherTables(tables.length - 1)}</p> : null}
        </div>
      ) : null}
    </ui.Section>
  );
}
