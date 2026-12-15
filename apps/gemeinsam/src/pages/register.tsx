/**
 * Grundlagenregister as a shared page: every plan and document of the project with
 * Plannummer, Index, Stand and Prüfvermerk. Built after the page `Register()` of the layout Stapel, without the PDF plan view and the IFC view below it. Every
 * change is a store action of `packages/app-state/src/areas/plans.ts`: taking a file, comparing with a
 * plan list (changes nothing), the Prüfvermerk, CSV and XLSX. The register lives in the project stack
 * (`tools.register`), so it is saved with the project. The part only reads and calls.
 */
import { downloadBytes, type LvResult, useStack, useStore } from '@lv-studio/app-state';
import { useState } from 'react';
import { asBlockFile } from '../block-file.js';
import { useDesign } from '../controls/design.js';

const st = () => useStore.getState();
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const SHOWN_REPORT = 30;

export function FoundationsRegisterPage() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.trackPages.register;
  // The register is in the stack: a change there draws the page again.
  useStack((s) => s.stack);
  const payload = useStore((s) => s.moduleResults.grundlagenregister.at(-1));
  const register = st().registerRead();
  const [all, setAll] = useState(false);
  const entries = (register?.eintraege ?? []).filter((e) => all || e.status === 'aktuell');
  const nameOf = (id: string) => register?.eintraege.find((x) => x.id === id)?.name ?? id;

  const say = (r: LvResult) => services.reportMessage(r.ok ? [r.text, ...(r.meldungen ?? [])].join(' ') : r.grund);
  const save = (format: 'csv' | 'xlsx') => {
    const d = st().registerFile(format);
    if (!d) {
      services.reportMessage(t.nothingToSave);
      return;
    }
    downloadBytes(d.name, d.bytes, format === 'csv' ? 'text/csv;charset=utf-8' : XLSX);
  };

  return (
    // No title of its own (NF8b): „Grundlagenregister“ stands in the window's head already.
    <div data-register={String(register?.eintraege.length ?? 0)}>
      <ui.Row kind="aktionen">
        <ui.Button
          kind="haupt"
          data={{ 'data-register-aufnehmen': '' }}
          onClick={() =>
            services.chooseFile('.pdf,.dwg,.dxf,.ifc,.xlsx,.csv,.docx,.txt', (f) =>
              void (async () => {
                say(await st().registerFileTake(await asBlockFile(f)));
                await services.recalculate();
              })(),
            )
          }
        >
          {t.take}
        </ui.Button>
        <ui.Button
          data={{ 'data-register-planliste': '' }}
          onClick={() =>
            services.chooseFile('.xlsx,.csv', (f) =>
              void (async () => {
                const r = await st().registerPlanlisteVergleichen(await asBlockFile(f));
                services.reportMessage(r.ok ? t.planListText(r.zeilen.length, r.ohnePlannummer) : r.reason);
              })(),
            )
          }
        >
          {t.planList}
        </ui.Button>
        <ui.Button onClick={() => save('csv')}>{t.csv}</ui.Button>
        <ui.Button onClick={() => save('xlsx')}>{t.xlsx}</ui.Button>
        <ui.Tick label={t.alsoOutdated} on={all} onSwitch={() => setAll(!all)} />
      </ui.Row>
      {payload ? (
        <p className={`${classes.quiet} ${classes.small}`} data-register-zahlen="">
          {t.count(payload.aktuell, payload.ueberholt, payload.nichtImRegister.length)}
        </p>
      ) : null}
      {entries.length === 0 ? (
        <p className={classes.quiet}>{t.empty}</p>
      ) : (
        <ui.Table
          data={{ 'data-register-liste': '' }}
          columns={[
            { key: 'planNumber', label: t.columns.planNumber },
            { key: 'index', label: t.columns.index },
            { key: 'name', label: t.columns.name },
            { key: 'planKind', label: t.columns.planKind },
            { key: 'state', label: t.columns.state },
            { key: 'status', label: t.columns.status },
            { key: 'checkNote', label: t.columns.checkNote },
          ]}
          rows={entries.map((e) => {
            const provenance = (e.plannummerHerkunft as { text?: unknown } | null)?.text;
            const note = e.pruefvermerk as { von?: string; am?: string } | null;
            return {
              key: e.id,
              cells: {
                // Missing is shown as missing, never as empty.
                planNumber: e.plannummer ?? <span className={classes.quiet}>{t.missing}</span>,
                index: e.index ?? <span className={classes.quiet}>{t.missing}</span>,
                name: (
                  <>
                    {e.name}
                    {typeof provenance === 'string' ? <span className={`${classes.quiet} ${classes.small}`}>{` · ${provenance}`}</span> : null}
                  </>
                ),
                planKind: e.planart ?? <span className={classes.quiet}>{t.missing}</span>,
                state: e.stand ?? <span className={classes.quiet}>{t.missing}</span>,
                // A word, and bold for „überholt“: never colour alone.
                status: (
                  <span data-register-status={e.status} className={e.status === 'ueberholt' ? classes.strong : undefined}>
                    {e.status === 'ueberholt' ? t.outdated : t.current}
                    {e.ueberholtDurch ? <span className={classes.small}>{` ${t.by(nameOf(e.ueberholtDurch))}`}</span> : null}
                  </span>
                ),
                checkNote:
                  note?.von && note.am ? (
                    <span className={classes.small}>{t.reviewed(note.von, note.am)}</span>
                  ) : (
                    <ui.Button label={t.markReviewed(e.name)} data={{ 'data-register-gesichtet': e.id }} onClick={() => say(st().registerPruefvermerk(e.id, t.reviewer))}>
                      {t.markReviewedShort}
                    </ui.Button>
                  ),
              },
            };
          })}
        />
      )}
      {payload && payload.bericht.length > 0 ? (
        <ui.Expand title={t.report}>
          <ul data-register-bericht={payload.bericht.length}>
            {payload.bericht.slice(0, SHOWN_REPORT).map((m, i) => (
              <li key={`${i}-${m}`}>{m}</li>
            ))}
            {payload.bericht.length > SHOWN_REPORT ? <li className={classes.quiet}>{t.moreRows(payload.bericht.length - SHOWN_REPORT)}</li> : null}
          </ul>
        </ui.Expand>
      ) : null}
    </div>
  );
}
