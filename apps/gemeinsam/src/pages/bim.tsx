/**
 * The BIM-Prüfung tool as a shared part: an IFC model (and an older one to
 * compare) against a rule set — an example set, an IDS or a rule-set file —, rules switched on
 * and off, the report with „nicht geprüft" apart from „nichts gefunden", a decision per finding
 * that stays in the project (never in the model), BCF out and its status back in, and an
 * evaluation handed to „Listen → Positionen".
 *
 * `@lv-studio/bim-pruefung` checks; nothing here does. Handing a list to the LV is the layout's
 * (`onList`): it knows how a workflow gets its „Listen → Positionen" block.
 */
import { downloadBytes, useStack } from '@lv-studio/app-state';
import {
  evaluation,
  bcfExport,
  readBcfStatusAsync,
  exampleRuleSets,
  type IdsNotSupported,
  readIds,
  withStatus,
  type CheckReport,
  type CheckModel,
  checkValue,
  checkModelOf,
  type RuleSet,
  ruleSwitch,
  readRuleSet,
  type Status,
  type StatusBook,
  setFindingStatus,
} from '@lv-studio/bim-pruefung';
import { useMemo, useState } from 'react';
import { useDesign } from '../controls/design.js';

const STATUS: readonly Status[] = ['offen', 'erledigt', 'abgelehnt', 'akzeptiert'];
const PER_GROUP = 40;

/** What the project keeps. A project saved by Stapel carries the decisions as `status`; both are read. */
interface BimData {
  statusbuch?: StatusBook;
  status?: StatusBook;
  regelsatz?: RuleSet;
}

function saved(): BimData {
  return (useStack.getState().stack?.tools.bimCheck as BimData | undefined) ?? {};
}

function save(patch: { statusbuch?: StatusBook; regelsatz?: RuleSet }): void {
  const old = saved();
  const fresh = { statusbuch: old.statusbuch ?? old.status ?? {}, ...(old.regelsatz ? { regelsatz: old.regelsatz } : {}), ...patch };
  useStack.getState().aendere((s) => ({ ...s, tools: { ...s.tools, bimCheck: fresh } }));
}

export interface BimList {
  table: ReturnType<typeof evaluation>['liste']['table'];
  name: string;
  count: number;
}

/**
 * `beispiele`: the layout's example files matching a pattern (Stapel: its demo folder);
 * `onList`: hand an evaluation to „Listen → Positionen" (the layout adds the block and recalculates).
 */
export function BimCheck({ examples, onList }: { examples?: (pattern: RegExp) => File[]; onList?: (list: BimList) => Promise<void> }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.bim;
  const stack = useStack((s) => s.stack);
  const data = (stack?.tools.bimCheck as BimData | undefined) ?? {};
  const statusBook = data.statusbuch ?? data.status ?? {};
  const exampleSentences = useMemo(() => exampleRuleSets(), []);
  const [loaded, setLoaded] = useState<RuleSet[]>([]);
  const [sentence, setSentence] = useState<RuleSet>(data.regelsatz ?? (exampleSentences[0] as RuleSet));
  const [model, setModel] = useState<CheckModel | null>(null);
  const [before, setBefore] = useState<CheckModel | null>(null);
  const [ids, setIds] = useState<IdsNotSupported[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [report, setReport] = useState<CheckReport | null>(null);
  const [reason, setReason] = useState<Record<string, string>>({});
  const comparison = report ? withStatus(report, statusBook) : null;
  const sentences = [...exampleSentences, ...loaded, ...([...exampleSentences, ...loaded].some((s) => s.name === sentence.name) ? [] : [sentence])];

  const choose = (s: RuleSet) => {
    setSentence(s);
    save({ regelsatz: s });
    setReport(null);
  };
  const ifc = async (f: File, as: 'jetzt' | 'vorher') => {
    try {
      const m = checkModelOf(await f.text(), f.name);
      if (as === 'jetzt') setModel(m);
      else setBefore(m);
      setReport(null);
    } catch (error) {
      services.reportMessage(error instanceof Error ? error.message : String(error));
    }
  };
  const rules = async (f: File) => {
    const text = await f.text();
    try {
      if (/\.json$/i.test(f.name)) {
        const r = readRuleSet(text);
        setProblems(r.probleme);
        setIds([]);
        if (r.regelsatz) {
          setLoaded((l) => [...l, r.regelsatz as RuleSet]);
          choose(r.regelsatz);
        }
      } else {
        const r = readIds(text);
        setIds(r.nichtUnterstuetzt);
        setProblems([]);
        setLoaded((l) => [...l, r.regelsatz]);
        choose(r.regelsatz);
      }
    } catch (error) {
      services.reportMessage(error instanceof Error ? error.message : String(error));
    }
  };
  const setStatus = (e: { schluessel: string; text: string }, s: Status) => {
    try {
      save({ statusbuch: setFindingStatus(statusBook, e, s, new Date().toISOString(), reason[e.schluessel] ?? '') });
    } catch (error) {
      services.reportMessage(error instanceof Error ? error.message : String(error));
    }
  };
  const exampleButtons = (pattern: RegExp, take: (f: File) => void) =>
    (examples?.(pattern) ?? []).map((f) => (
      <ui.Button key={f.name} onClick={() => take(f)}>
        {t.example(f.name)}
      </ui.Button>
    ));

  return (
    // No title of its own (NF8b): „BIM-Prüfung“ stands in the window's head already.
    <div data-bimpruefung="">
      <ui.Row kind="aktionen">
        <ui.Button kind="haupt" onClick={() => services.chooseFile('.ifc', (f) => void ifc(f, 'jetzt'))}>
          {t.chooseModel}
        </ui.Button>
        {exampleButtons(/\.ifc$/i, (f) => void ifc(f, 'jetzt'))}
      </ui.Row>
      {model ? (
        <ui.Row kind="aktionen">
          <span>{t.model(model.datei, model.schema)}</span>
          <ui.Button onClick={() => services.chooseFile('.ifc', (f) => void ifc(f, 'vorher'))}>{before ? t.beforeIs(before.datei) : t.chooseBefore}</ui.Button>
        </ui.Row>
      ) : null}

      <ui.Subheading>{t.ruleSet}</ui.Subheading>
      <ui.Row kind="aktionen">
        <ui.Choice
          label={t.ruleSet}
          name="bim-regelsatz"
          list
          value={sentence.name}
          options={sentences.map((s) => ({ value: s.name, label: s.name }))}
          onChoice={(n) => {
            const s = sentences.find((x) => x.name === n);
            if (s) choose(s);
          }}
        />
        <ui.Button onClick={() => services.chooseFile('.ids,.xml,.json', (f) => void rules(f))}>{t.loadRuleSet}</ui.Button>
        {exampleButtons(/\.ids$/i, (f) => void rules(f))}
      </ui.Row>
      <p className={`${classes.quiet} ${classes.small}`}>{sentence.beschreibung}</p>
      {ids.length || problems.length ? (
        <div data-bimhinweise="">
          <div className={classes.strong}>{t.notSupported}</div>
          {ids.map((n, i) => (
            <div key={`${n.facette}-${i}`} className={classes.small}>
              {n.spezifikation} · {n.facette}: {n.grund} ({n.folge})
            </div>
          ))}
          {problems.map((p) => (
            <div key={p} className={classes.small}>
              {p}
            </div>
          ))}
        </div>
      ) : null}
      <ui.Table
        data={{ 'data-bimregeln': '' }}
        columns={[
          { key: 'an', label: t.an },
          { key: 'titel', label: t.ruleSet },
          { key: 'schwere', label: '' },
        ]}
        rows={sentence.regeln.map((r) => ({
          key: r.id,
          cells: {
            an: <ui.Tick onlyBox label={`${r.titel}: ${t.an}`} on={r.aktiv} onSwitch={() => choose(ruleSwitch(sentence, r.id, !r.aktiv))} />,
            titel: r.titel,
            schwere: <span className={classes.quiet}>{r.schwere}</span>,
          },
        }))}
      />
      <ui.Row kind="aktionen">
        <ui.Button tip={model ? undefined : t.firstModel} kind="haupt" disabled={!model} onClick={() => model && setReport(checkValue(sentence, model, before ? { vorher: before } : {}))}>
          {t.check}
        </ui.Button>
        {report && comparison ? (
          <>
            <span className={classes.small}>
              {t.counter(report.zaehler.gesamt, report.zaehler.nachSchwere.kritisch, report.zaehler.nachSchwere.mittel, report.zaehler.nachSchwere.gering, comparison.nachStatus.offen)}
            </span>
            <ui.Button
              disabled={report.ergebnisse.length === 0}
              onClick={() => {
                const r = bcfExport(report.ergebnisse, { autor: 'lv-studio', datum: new Date().toISOString(), status: statusBook });
                downloadBytes(`${report.datei.replace(/\.[^.]+$/, '')}.bcfzip`, r.datei, 'application/zip');
              }}
            >
              {t.bcf}
            </ui.Button>
            <ui.Button
              onClick={() =>
                services.chooseFile('.bcfzip,.bcf,.zip', (f) =>
                  void f.arrayBuffer().then(async (buf) => {
                    const r = await readBcfStatusAsync(new Uint8Array(buf), report.ergebnisse);
                    save({ statusbuch: { ...statusBook, ...r.status } });
                    services.reportMessage(t.bcfRead(Object.keys(r.status).length, r.probleme.join(' ')));
                  }),
                )
              }
            >
              {t.readBcf}
            </ui.Button>
          </>
        ) : null}
      </ui.Row>

      {report && comparison ? (
        <div data-bimbericht="">
          <p className={classes.small}>
            {t.run(report.ran.length)}
            {report.ran.length > 0 && report.zaehler.gesamt === 0 ? ` · ${t.nothingFound}` : ''}
          </p>
          {report.notRun.length > 0 ? (
            <>
              <ui.Subheading>{t.notChecked}</ui.Subheading>
              {report.notRun.map((n) => (
                <div key={n.regelId} className={classes.small}>
                  {n.titel}: {n.grund}
                </div>
              ))}
            </>
          ) : null}
          <ui.Subheading>{t.checked}</ui.Subheading>
          {report.ran.map((r) => (
            <div key={r.regelId} className={classes.small}>
              {t.checkedRow(r.titel, r.anwendung.geprueft, r.anwendung.gesamt, r.ergebnisse, r.anwendung.unklar)}
              {r.hinweise.length ? <span className={classes.quiet}> · {r.hinweise.join(' ')}</span> : null}
            </div>
          ))}
          <ui.Subheading>{t.findings}</ui.Subheading>
          {report.gruppen.map((g) => {
            const rows = comparison.ergebnisse.filter((e) => e.regelId === g.regelId);
            if (rows.length === 0) return null;
            return (
              <div key={g.regelId} data-bimgruppe="">
                <p>
                  <span className={classes.strong}>{g.titel}</span> <span className={classes.quiet}>· {t.group(g.schwere, rows.length)}</span>
                </p>
                {rows.slice(0, PER_GROUP).map((e) => (
                  <div key={e.schluessel} data-befund={e.status}>
                    <div className={classes.small}>
                      <span className={classes.strong}>{e.befund}</span> · {e.element.name || e.element.globalId}{' '}
                      <span className={classes.quiet}>
                        {e.element.klasse} · {e.element.geschoss}
                      </span>{' '}
                      · {e.text}
                    </div>
                    <div className={`${classes.quiet} ${classes.small}`}>{e.belege.map((x) => `${x.label}: ${x.value}`).join(' · ')}</div>
                    <ui.Row kind="aktionen">
                      {STATUS.map((s) => (
                        <ui.Button key={s} pressed={e.status === s} onClick={() => setStatus(e, s)}>
                          {t.status[s] ?? s}
                        </ui.Button>
                      ))}
                      {e.status === 'akzeptiert' ? (
                        <span className={classes.quiet}>{e.statusGrund}</span>
                      ) : (
                        <ui.Input label={`${t.reason} ${e.schluessel}`} placeholder={t.reason} value={reason[e.schluessel] ?? ''} onChange={(x) => setReason((g2) => ({ ...g2, [e.schluessel]: x }))} />
                      )}
                    </ui.Row>
                  </div>
                ))}
                {rows.length > PER_GROUP ? (
                  <p className={`${classes.quiet} ${classes.small}`} title={t.moreTip}>
                    {t.more(rows.length - PER_GROUP)}
                  </p>
                ) : null}
              </div>
            );
          })}
          {comparison.nichtMehrGefunden.length > 0 ? (
            <p className={`${classes.quiet} ${classes.small}`} title={t.notMoreTip}>
              {t.notMore(comparison.nichtMehrGefunden.length)}
            </p>
          ) : null}
        </div>
      ) : null}

      {model && onList && sentence.auswertungen?.length ? (
        <>
          <ui.Subheading>{t.evaluations}</ui.Subheading>
          <ui.Row kind="aktionen">
            {sentence.auswertungen.map((a) => (
              <ui.Button
                key={a.id}
                onClick={() => {
                  const r = evaluation(a, model);
                  if (r.probleme.length) services.reportMessage(r.probleme.join(' '));
                  void onList({ table: r.liste.table, name: r.listenName, count: r.liste.count });
                }}
              >
                {t.evaluation(a.name)}
              </ui.Button>
            ))}
          </ui.Row>
        </>
      ) : null}
    </div>
  );
}
