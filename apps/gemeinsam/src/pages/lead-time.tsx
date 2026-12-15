/**
 * Vorlauf je Gewerk as a shared part: the table of lead times (eigene Einstellungen) from the award to
 * the earliest assembly on site, one row per Gewerk, each optionally broken down into steps the
 * planner names (kickoff, Werkplanung, Freigabeläufe, Bemusterung, Materialbestellung …). Steps
 * may overlap; the table shows where each lies and computes the latest end. The values are the
 * planner's own — empty in the default settings — and they live outside every project (`useVorlaufEigene`).
 */
import { downloadBytes, useStack, useLeadTimeOwn } from '@lv-studio/app-state';
import {
  barText,
  findLeadTime,
  daysFromInput,
  daysText,
  type LeadTimeTrade,
  type LeadTimeStep,
  leadTimeOf,
} from '@lv-studio/termine';
import { useEffect, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { showHint } from '../controls/hint.js';

let nextId = 0;
const newId = (prefix: string) => `${prefix}${Date.now().toString(36)}${(nextId++).toString(36)}`;

/** A field for days that takes „6 W" too; it commits when left or on Enter, so typing is not cut short. */
function DayField({ label, days, onDays }: { label: string; days: number | null; onDays: (t: number | null) => void }) {
  const { ui, texts } = useDesign();
  const [text, setText] = useState(days === null ? '' : String(days));
  const at = useRef<HTMLSpanElement>(null);
  useEffect(() => setText(days === null ? '' : String(days)), [days]);
  const done = () => {
    const t = text.trim() === '' ? null : daysFromInput(text);
    // An unreadable entry keeps the old value instead of becoming empty or 0; the format comes as a hint (NF8b).
    if (text.trim() !== '' && t === null) {
      showHint('vorlauf.tage-format', at.current, texts.dates.leadTimeFormat);
      return setText(days === null ? '' : String(days));
    }
    if (t !== days) onDays(t);
  };
  return (
    <span ref={at}>
      <ui.Input label={label} value={text} onChange={setText} onDone={done} />
    </span>
  );
}

function Breakdown({ g, change }: { g: LeadTimeTrade; change: (fn: (g: LeadTimeTrade) => LeadTimeTrade) => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.dates;
  const e = leadTimeOf(g);
  const layer = new Map(e.lagen.map((l) => [l.id, l]));
  const step = (id: string, fn: (s: LeadTimeStep) => LeadTimeStep) =>
    change((x) => ({ ...x, schritte: x.schritte.map((s) => (s.id === id ? fn(s) : s)) }));
  const byOptions = (s: LeadTimeStep) => [
    { value: '', label: t.leadTimeFromSurcharge },
    ...g.schritte.filter((x) => x.id !== s.id).map((x, i) => ({ value: x.id, label: t.leadTimeTo(x.vorgang || t.leadTimeRow(i + 1)) })),
  ];
  return (
    <div data-vorlauf-aufschluesselung={g.gewerk}>
      <ui.Table
        columns={[
          { key: 'vorgang', label: t.leadTimeColumns.process },
          { key: 'nach', label: t.leadTimeColumns.to },
          { key: 'beginn', label: t.leadTimeColumns.start },
          { key: 'dauer', label: t.leadTimeColumns.duration },
          { key: 'lage', label: t.leadTimeColumns.layer },
          { key: 'ende', label: t.leadTimeColumns.end, count: true },
          { key: 'weg', label: '' },
        ]}
        rows={g.schritte.map((s, i) => {
          const l = layer.get(s.id);
          return {
            key: s.id,
            cells: {
              vorgang: (
                <ui.Input
                  label={t.leadTimeProcessOf(g.gewerk, i + 1)}
                  value={s.vorgang}
                  placeholder={t.leadTimeProcessExample}
                  onChange={(w) => step(s.id, (x) => ({ ...x, vorgang: w }))}
                />
              ),
              nach: (
                <ui.Choice
                  label={t.leadTimeToOf(g.gewerk, i + 1)}
                  name={`nach-${s.id}`}
                  list
                  value={s.nach ?? ''}
                  options={byOptions(s)}
                  onChoice={(w) => step(s.id, (x) => ({ ...x, nach: w === '' ? null : w }))}
                />
              ),
              beginn: <DayField label={t.leadTimeStartOf(g.gewerk, i + 1)} days={s.beginn} onDays={(n) => step(s.id, (x) => ({ ...x, beginn: n }))} />,
              dauer: <DayField label={t.leadTimeDurationOf(g.gewerk, i + 1)} days={s.dauer} onDays={(n) => step(s.id, (x) => ({ ...x, dauer: n }))} />,
              lage: l && e.tage ? <span className={classes.count} aria-hidden="true">{barText(l, e.tage)}</span> : '—',
              ende: l ? t.leadTimeTag(l.ende) : '—',
              weg: (
                <ui.Button kind="link" label={t.leadTimeRowRemove(i + 1)} onClick={() => change((x) => ({ ...x, schritte: x.schritte.filter((y) => y.id !== s.id).map((y) => (y.nach === s.id ? { ...y, nach: null } : y)) }))}>
                  ×
                </ui.Button>
              ),
            },
          };
        })}
      />
      <ui.Row kind="aktionen">
        <ui.Button onClick={() => change((x) => ({ ...x, schritte: [...x.schritte, { id: newId('s'), vorgang: '', nach: x.schritte.at(-1)?.id ?? null, beginn: x.schritte.length === 0 ? 0 : null, dauer: null }] }))}>
          {t.leadTimeRowAdd}
        </ui.Button>
      </ui.Row>
      {e.quelle === 'aufschluesselung' ? <p className={classes.strong}>{t.leadTimeAssembly(daysText(e.tage))}</p> : null}
      {e.meldungen.map((m) => (
        <p key={m} className={`${classes.small} ${classes.strong}`}>
          {m}
        </p>
      ))}
    </div>
  );
}

/** The table „Vorlauf je Gewerk" in the eigene Einstellungen. */
export function LeadTimePerTrade() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.dates;
  const { table: tabelle, message: meldung, change: aendern, file: datei, read: einlesen } = useLeadTimeOwn();
  const projectTrades = useStack((s) => s.stack?.trades ?? []);
  const [open, setOpen] = useState<string | null>(null);
  const change = (id: string) => (fn: (g: LeadTimeTrade) => LeadTimeTrade) => aendern((gs) => gs.map((g) => (g.id === id ? fn(g) : g)));
  const missing = projectTrades.filter((g) => !findLeadTime(tabelle, g.name));
  return (
    <div data-vorlauf-je-gewerk="">
      <ui.Subheading>{t.leadTimeTitle}</ui.Subheading>
      {meldung ? <p className={classes.strong}>{meldung}</p> : null}
      {tabelle.gewerke.length === 0 ? <p className={classes.quiet}>{t.leadTimeEmpty}</p> : null}
      {tabelle.gewerke.length > 0 ? (
        <ui.Table
          columns={[
            { key: 'gewerk', label: t.leadTimeColumns.trade },
            { key: 'gesamt', label: t.leadTimeColumns.total },
            { key: 'ergebnis', label: t.leadTimeColumns.result },
            { key: 'aktionen', label: '' },
          ]}
          rows={tabelle.gewerke.map((g) => {
            const e = leadTimeOf(g);
            return {
              key: g.id,
              cells: {
                gewerk: <ui.Input label={t.leadTimeTradeOf(g.gewerk)} value={g.gewerk} onChange={(w) => change(g.id)((x) => ({ ...x, gewerk: w }))} />,
                gesamt: <DayField label={t.leadTimeTotalOf(g.gewerk)} days={g.tage} onDays={(n) => change(g.id)((x) => ({ ...x, tage: n }))} />,
                ergebnis: (
                  <span className={e.quelle === 'aufschluesselung' ? classes.strong : undefined}>
                    {daysText(e.tage)}
                    {e.quelle === 'aufschluesselung' ? ` · ${t.leadTimeFromBreakdown}` : ''}
                  </span>
                ),
                aktionen: (
                  <ui.Row kind="aktionen">
                    <ui.Button kind="link" pressed={open === g.id} onClick={() => setOpen(open === g.id ? null : g.id)}>
                      {t.leadTimeBreakDown(g.schritte.length)}
                    </ui.Button>
                    <ui.Button kind="link" label={t.leadTimeTradeRemove(g.gewerk)} onClick={() => aendern((gs) => gs.filter((x) => x.id !== g.id))}>
                      ×
                    </ui.Button>
                  </ui.Row>
                ),
              },
            };
          })}
        />
      ) : null}
      {tabelle.gewerke
        .filter((g) => g.id === open)
        .map((g) => (
          <Breakdown key={g.id} g={g} change={change(g.id)} />
        ))}
      <ui.Row kind="aktionen">
        <ui.Button onClick={() => aendern((gs) => [...gs, { id: newId('g'), gewerk: '', tage: null, schritte: [] }])}>{t.leadTimeTradeAdd}</ui.Button>
        {missing.length > 0 ? (
          <ui.Button onClick={() => aendern((gs) => [...gs, ...missing.map((p) => ({ id: newId('g'), gewerk: p.name, tage: null, schritte: [] }))])}>
            {t.leadTimeFromProject(missing.length)}
          </ui.Button>
        ) : null}
        <ui.Button kind="link" onClick={() => downloadBytes('vorlauf-je-gewerk.json', datei(), 'application/json')}>
          {t.exportLeadTime}
        </ui.Button>
        <ui.Button
          kind="link"
          onClick={() =>
            services.chooseFile('.json', (f) =>
              void f.text().then((text) => {
                const r = einlesen(text);
                services.reportMessage(r.ok ? t.leadTimeRead(r.messages) : r.grund);
              }),
            )
          }
        >
          {t.readLeadTime}
        </ui.Button>
      </ui.Row>
    </div>
  );
}
