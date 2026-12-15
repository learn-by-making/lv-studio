/**
 * Spur pages as shared parts: Ausführung (notes per title and the long texts per position,
 * on one page), Unterlagen of the Grundlagen, Übergabe an die AVA (mark a file as sent), Titel 00.
 *
 * Which LV a page is about differs by layout (Stapel reads the Gewerk's LV from its Mengen Spur,
 * Reiter the engine's open project), so the LV and editing a long text come in as props.
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { longTextOf, type Project, plainText, shortTextOf, textForEditing, textFromEditing } from '@lv-studio/lv-model';
import { outputLabel } from '@lv-studio/stapel';
import { type ReactNode, useState } from 'react';
import { OutputBlocks } from './output-blocks.js';
import { useDesign } from '../controls/design.js';

const st = () => useStore.getState();

function when(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/* ---------------------------------------------------------------- Ausführung */

function LongText({ oz, value, onDone }: { oz: string; value: string; onDone: (v: string) => void }) {
  const { ui, texts } = useDesign();
  const [v, setV] = useState(value);
  return <ui.TextField label={texts.trackPages.longTextOf(oz)} value={v} rows={3} onChange={setV} onDone={() => v !== value && onDone(v)} />;
}

/**
 * Ausführung: a text per title of the LV (the office's notes, scoped to the title) and the long
 * texts of the positions. `changeLongText` is missing where the LV is not the open one: then
 * the long texts are shown, and where to edit them is said.
 */
export function ExecutionPart({ lv, changeLongText }: { lv: Project | null; changeLongText?: (positionKey: string, text: string) => void }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.trackPages;
  const notes = useStore((s) => s.notes);
  const titles = lv?.titles ?? [];
  const live = (lv?.positions ?? []).filter((p) => !p.flags.isRemoved);
  return (
    <ui.Section title={t.executionTitle} data={{ 'data-ausfuehrung': '' }}>
      {titles.length === 0 ? <p className={classes.quiet}>{t.noTitle}</p> : null}
      {titles.map((ti) => {
        const mine = notes.filter((n) => n.scope === ti.key);
        return (
          <div key={ti.key} data-ausfuehrung-titel={ti.key}>
            <ui.Subheading>
              <span className={`${classes.count} ${classes.quiet}`}>{ti.key}</span> {ti.name}
            </ui.Subheading>
            {mine.length === 0 ? (
              <ui.Row kind="aktionen">
                <span className={classes.quiet}>{t.executionEmpty}</span>
                <ui.Button
                  label={t.executionNewFor(ti.name)}
                  onClick={() => {
                    st().addNote();
                    const added = st().notes.at(-1);
                    if (added) st().setNote(added.id, { scope: ti.key, title: ti.name });
                  }}
                >
                  {t.executionNew}
                </ui.Button>
              </ui.Row>
            ) : null}
            {mine.map((n) => (
              <div key={n.id} data-ausfuehrung-text="">
                <ui.Input label={t.textTitle} value={n.title} onChange={(v) => st().setNote(n.id, { title: v })} />
                <ui.TextField label={t.textText(ti.name)} value={n.text} rows={3} onChange={(v) => st().setNote(n.id, { text: v })} />
                <ui.Row kind="aktionen">
                  <ui.Button onClick={() => st().removeNote(n.id)}>{t.remove}</ui.Button>
                </ui.Row>
              </div>
            ))}
          </div>
        );
      })}
      <ui.Subheading>{t.longTextsTitle}</ui.Subheading>
      {live.length === 0 ? <p className={classes.quiet}>{t.noPositions}</p> : null}
      {live.length > 0 ? (
        <ui.Table
          data={{ 'data-langtexte': '' }}
          columns={[
            { key: 'oz', label: 'OZ' },
            { key: 'kurz', label: 'Kurztext' },
            { key: 'lang', label: 'Langtext' },
          ]}
          rows={live.map((p) => ({
            key: p.key,
            cells: {
              oz: <span className={`${classes.count} ${classes.quiet}`}>{p.oz}</span>,
              kurz: shortTextOf(p),
              lang: changeLongText ? (
                <LongText
                  key={`${p.key}-${longTextOf(p).length}`}
                  oz={p.oz}
                  value={textForEditing(longTextOf(p), lv?.positions ?? [])}
                  onDone={(v) => changeLongText(p.key, textFromEditing(v, longTextOf(p), lv?.positions ?? []))}
                />
              ) : (
                <span className={classes.quiet} title={t.readLongTextsOnly}>
                  {plainText(longTextOf(p), { positions: lv?.positions ?? [] })}
                </span>
              ),
            },
          }))}
        />
      ) : null}
    </ui.Section>
  );
}

/* ---------------------------------------------------------------- Unterlagen */

/**
 * The outputs of the Grundlagen Spur with their revision and who reads them. `name` gives a
 * file's name where the layout knows it; `extra` is the layout's own row (examples, a demo).
 */
export function SupportingDocumentPart({ name, extra }: { name?: (output: string, revision: number) => string | undefined; extra?: ReactNode }) {
  const { ui, texts, classes } = useDesign();
  const t = texts.trackPages;
  const stack = useStack((s) => s.stack);
  if (!stack) return null;
  const reason = stack.tracks.find((s) => s.phase === 'grundlagen');
  const outputs = stack.outputs.filter((a) => a.track === reason?.id);
  const reader = (output: string) =>
    stack.inflows
      .filter((z) => z.from.track === reason?.id && z.from.output === output)
      .map((z) => stack.tracks.find((s) => s.id === z.to.track))
      .filter((s) => s !== undefined)
      .map((s) => `${s.trade ? `${stack.trades.find((g) => g.id === s.trade)?.name} · ` : ''}${s.name}`);
  return (
    <ui.Section title={t.supportingDocumentTitle} data={{ 'data-unterlagen': '' }}>
      {outputs.length === 0 ? (
        <p className={classes.quiet} title={t.supportingDocumentEmptyTip}>
          {t.supportingDocumentEmpty}
        </p>
      ) : (
        <ui.Table
          columns={[
            { key: 'ausgang', label: t.supportingDocumentColumns.output },
            { key: 'datei', label: t.supportingDocumentColumns.file },
            { key: 'stand', label: t.supportingDocumentColumns.state, count: true },
            { key: 'leser', label: t.supportingDocumentColumns.reader },
            { key: 'am', label: t.supportingDocumentColumns.at },
          ]}
          rows={[...outputs].reverse().map((a) => ({
            key: `${a.name}-${a.revision}`,
            cells: {
              ausgang: outputLabel(a.name),
              datei: name?.(a.name, a.revision) ?? a.occasion,
              stand: a.revision,
              leser: <span className={classes.quiet}>{reader(a.name).join(', ') || '—'}</span>,
              am: <span className={classes.quiet}>{when(a.at)}</span>,
            },
          }))}
        />
      )}
      {extra}
    </ui.Section>
  );
}

/* ---------------------------------------------------------------- Übergabe an die AVA */

/**
 * Every exported file with its checksum; marking one as sent records to whom and when. Above it
 * the Ausgabe-Bausteine of the workflow, whose „Schreiben“ adds a file to this list.
 */
export function OutputDispatch() {
  return (
    <>
      <OutputBlocks />
      <DispatchList />
    </>
  );
}

const NO_OUTPUTS: readonly never[] = [];

function DispatchList() {
  const { ui, texts, classes } = useDesign();
  const t = texts.trackPages;
  // One empty list for „no project“: a new one per read would make the store redraw without end.
  const outputs = useStore((s) => s.project?.outputs ?? NO_OUTPUTS);
  const [on, setOn] = useState('');
  return (
    <ui.Section title={t.avaTitle} data={{ 'data-ausgabenversand': '' }}>
      {outputs.length === 0 ? (
        <p className={classes.quiet}>{t.noOutputs}</p>
      ) : (
        <>
          <ui.Row kind="auswahl">
            <ui.Input label={t.recipient} value={on} onChange={setOn} />
          </ui.Row>
          <ui.Table
            columns={[
              { key: 'datei', label: t.outputColumns.file },
              { key: 'art', label: t.outputColumns.kind },
              { key: 'am', label: t.outputColumns.at },
              { key: 'pruefsumme', label: t.outputColumns.checksum },
              { key: 'stand', label: t.outputColumns.state },
            ]}
            rows={outputs.map((o) => ({
              key: o.id,
              cells: {
                datei: o.fileName,
                art: <span className={classes.quiet}>{o.kind.toUpperCase()}</span>,
                am: <span className={classes.quiet}>{when(o.createdAt)}</span>,
                pruefsumme: <span className={`${classes.count} ${classes.quiet}`}>{o.checksum.slice(0, 12)}</span>,
                stand:
                  o.purpose === 'versendet' ? (
                    <span className={classes.strong}>
                      {t.sent}
                      {o.recipient ? ` · ${o.recipient}` : ''}
                      {o.sentAt ? ` · ${when(o.sentAt)}` : ''}
                    </span>
                  ) : (
                    <ui.Button label={`${t.note}: ${o.fileName}`} onClick={() => void st().markOutputSent(o.id, on)}>
                      {t.note}
                    </ui.Button>
                  ),
              },
            }))}
          />
        </>
      )}
    </ui.Section>
  );
}

/* ---------------------------------------------------------------- Titel 00 */

/** Make Titel 00 „Übergeordnete Positionen" and add a position by hand into it. */
export function TitleNull({ toLv }: { toLv: () => void }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.trackPages;
  const project = useStore((s) => s.project);
  if (!project) return <p className={classes.quiet}>{t.noLv}</p>;
  const title = project.titles.find((x) => x.key === '00');
  const n = project.positions.filter((p) => p.title === '00' && !p.flags.isRemoved).length;
  const create = () => {
    const p = st().project;
    if (!p) return;
    if (!p.titles.some((x) => x.key === '00')) useStore.setState({ project: { ...p, titles: [{ key: '00', name: t.overarchingName }, ...p.titles] }, dirty: true, saved: false });
    const r = st().insertPosition({ title: '00' }, { unit: 'psch' });
    if (!r.ok) return services.reportMessage(r.grund);
    toLv();
  };
  return (
    <ui.Section title={t.overarchingTitle} data={{ 'data-titelnull': '' }}>
      <ui.Row kind="aktionen">
        {title ? <span>{t.overarchingExisting(n)}</span> : null}
        <ui.Button kind="haupt" onClick={create}>
          {title ? t.overarchingPosition : t.createOverarching}
        </ui.Button>
      </ui.Row>
    </ui.Section>
  );
}
