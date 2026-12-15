/**
 * The Legende of a column on the page of the block „Liste“ (NE13): in the view of a column's values,
 * each abbreviation as it stands in the Liste with its count, beside it the full word to type, and in
 * a word whether it has an entry („eingetragen“, „ohne Eintrag“). Below, the values without an entry
 * named, the lines of the legend this Liste does not have, the empty cells said as missing; a legend
 * of the library to take and the column's legend to save there.
 *
 * Everything is read from the engine: the legends of the block's config (`legendsOf`), the column's
 * values (`columnValues`) beside them (`legendView`), the library's offers (`legendsOffered`). A word
 * typed goes into the block's config (`legendLinePatch`) and the chain runs; the Liste that goes out
 * keeps its values, and `ListeLegendsOut` says beside it in words which legends go with it.
 *
 * Like every shared part it writes no class of its own and no colour: `data-liste-legende` (the part),
 * `data-liste-legende-zeile` (a value's row), `data-liste-legende-stand` (`eingetragen`/`ohne-eintrag`),
 * `data-liste-legende-offen` (the values without an entry), `data-liste-legende-aus` (the words beside
 * what goes out).
 */
import {
  type ListeOnWire,
  legendLinePatch,
  legendsOf,
  legendsOffered,
  listeOfBlock,
  useStore,
} from '@lv-studio/app-state';
import { legendText, legendView } from '@lv-studio/lv-model';
import { columnValues } from '@lv-studio/wandler';
import { useMemo, useState } from 'react';
import { useDesign } from '../controls/design.js';

const st = () => useStore.getState();

/** The legend of one column of the Liste `read` that the block at report id `block` put out. */
export function ListeLegend({
  block,
  read,
  config,
}: {
  block: string;
  read: ListeOnWire;
  config: Readonly<Record<string, unknown>>;
}) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.trackPages.liste.legend;
  const library = useStore((s) => s.library);
  const legends = useMemo(() => legendsOf(config), [config]);
  const textColumns = read.spalten.filter((s) => s.type === 'text');
  const first = textColumns.find((s) => legends[s.key]) ?? textColumns[0];
  const [chosen, setChosen] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [pick, setPick] = useState('');
  const [title, setTitle] = useState('');
  const column = textColumns.find((s) => s.key === chosen) ?? first;
  const view = useMemo(
    () => (column ? legendView(legends[column.key], columnValues(read, column.key)) : null),
    [column, legends, read],
  );
  const offers = useMemo(
    () => (column ? legendsOffered(library, read, column.key) : []),
    [library, read, column],
  );

  const plainId = block.split('/').at(-1) as string;
  const say = (r: { ok: boolean; text?: string; grund?: string }) =>
    services.reportMessage((r.ok ? r.text : r.grund) ?? '');

  return (
    <section data-liste-legende={column?.key ?? ''} aria-label={t.heading}>
      <ui.Subheading>{t.heading}</ui.Subheading>
      {!column || !view ? (
        <p className={classes.quiet} title={t.noTextColumnTip}>
          {t.noTextColumn}
        </p>
      ) : (
        <>
          <ui.Row kind="auswahl">
            <ui.Choice
              label={t.column}
              name={`liste-legende-${block}`}
              value={column.key}
              list
              options={textColumns.map((s) => ({
                value: s.key,
                label: t.columnOption(s.label, legends[s.key]?.length ?? 0),
              }))}
              onChoice={(v) => {
                setChosen(v);
                setPick('');
              }}
            />
          </ui.Row>
          {view.rows.length === 0 ? (
            <p className={classes.quiet}>{t.noValues}</p>
          ) : (
            <ui.Table
              columns={[
                { key: 'value', label: t.columns.value },
                { key: 'count', label: t.columns.count, count: true },
                { key: 'word', label: t.columns.word },
                { key: 'state', label: t.columns.state },
              ]}
              rows={view.rows.map((r) => {
                const draftKey = `${column.key}|${r.value}`;
                const draft = drafts[draftKey];
                return {
                  key: r.value,
                  cells: {
                    value: <span data-liste-legende-zeile={r.value}>{r.value}</span>,
                    count: String(r.count),
                    word: (
                      <ui.Input
                        label={t.wordLabel(r.value)}
                        value={draft ?? r.word ?? ''}
                        onChange={(v) => setDrafts({ ...drafts, [draftKey]: v })}
                        onDone={() => {
                          if (draft === undefined || draft.trim() === (r.word ?? '')) return;
                          st().setBlockConfig(
                            plainId,
                            legendLinePatch(config, column.key, r.value, draft),
                          );
                          const { [draftKey]: _, ...rest } = drafts;
                          setDrafts(rest);
                          void services.recalculate();
                        }}
                      />
                    ),
                    state:
                      r.word === null ? (
                        <span className={classes.warning} data-liste-legende-stand="ohne-eintrag">
                          {t.unknown}
                        </span>
                      ) : (
                        <span className={classes.quiet} data-liste-legende-stand="eingetragen">
                          {t.known}
                        </span>
                      ),
                  },
                };
              })}
            />
          )}
          {view.unknown.length > 0 ? (
            <p data-liste-legende-offen={view.unknown.length} title={t.unknownTip}>
              <span className={classes.strong}>
                {t.unknownLine(view.unknown.map((r) => t.valueCount(r.value, r.count)).join(', '))}
              </span>
            </p>
          ) : view.rows.length > 0 ? (
            <p className={classes.quiet}>{t.allKnown}</p>
          ) : null}
          {view.unused.length > 0 ? (
            <p className={classes.quiet}>{t.unused(legendText(view.unused))}</p>
          ) : null}
          {view.empty > 0 ? (
            <p className={classes.quiet} title={t.emptyCellsTip}>
              {t.emptyCells(view.empty)}
            </p>
          ) : null}
          {offers.length === 0 ? (
            <p className={`${classes.quiet} ${classes.small}`}>{t.noLibrary}</p>
          ) : (
            <ui.Row kind="auswahl">
              <ui.Choice
                label={t.libraryLegends}
                name={`liste-legende-bibliothek-${block}`}
                value={pick}
                list
                options={[
                  { value: '', label: t.choose },
                  ...offers.map((o) => ({
                    value: o.id,
                    label: t.offer(o.titel, o.spalte, o.fits),
                  })),
                ]}
                onChoice={setPick}
              />
              <ui.Button
                data={{ 'data-liste-legende-nehmen': '' }}
                disabled={pick === ''}
                onClick={() => {
                  const r = st().legendTake(block, column.key, pick);
                  say(r);
                  if (r.ok) {
                    setDrafts({});
                    void services.recalculate();
                  }
                }}
              >
                {t.take}
              </ui.Button>
            </ui.Row>
          )}
          <ui.Row kind="auswahl">
            <ui.Input label={t.saveTitle} value={title} onChange={setTitle} />
            <ui.Button
              data={{ 'data-liste-legende-sichern': '' }}
              disabled={title.trim() === '' || !legends[column.key]}
              onClick={() => say(st().legendSave(block, column.key, title))}
            >
              {t.save}
            </ui.Button>
          </ui.Row>
        </>
      )}
    </section>
  );
}

/** Beside what goes out: the legends that go with the Liste, in words; nothing without one. */
export function ListeLegendsOut({ block }: { block: string }) {
  const { ui, texts } = useDesign();
  const t = texts.trackPages.liste.legend;
  const outputs = useStore((s) => s.runReport?.outputs);
  const read = useMemo(() => listeOfBlock(outputs, block), [outputs, block]);
  const columns = (read?.spalten ?? []).filter((s) => (s.legende?.length ?? 0) > 0);
  if (columns.length === 0) return null;
  return (
    <div data-liste-legende-aus={columns.length} title={t.outNote}>
      <ui.Subheading>{t.outHeading}</ui.Subheading>
      {columns.map((s) => (
        <p key={s.key}>{t.outLine(s.label, legendText(s.legende))}</p>
      ))}
    </div>
  );
}
