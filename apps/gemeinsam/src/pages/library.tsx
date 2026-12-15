/**
 * Vorlagenbibliothek as a shared page: the office's own standard LVs, positions and
 * text blocks, kept in the own settings, not in the project. Built after the page `Bibliothek()` of the layout Stapel; every change is a store action of
 * `packages/app-state/src/areas/templates.ts` — reading, searching, inserting through core's insert path,
 * removing, the file and its XLSX. The part only reads and calls.
 *
 * Opened from a station, the page also says which entries the block passes on (block config
 * `eintraege`, a tick per entry): without one ticked the block does not run, and it says so.
 */
import { downloadBytes, type LvResult, useStore } from '@lv-studio/app-state';
import { blockAt } from '@lv-studio/workflow';
import { useMemo, useState } from 'react';
import { asBlockFile } from '../block-file.js';
import { useDesign } from '../controls/design.js';
import { SearchField } from '../controls/kit.js';
import { ConfirmButton } from '../controls/parts.js';

const st = () => useStore.getState();
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const SHOWN = 40;

/** The library; `block` is the report id of the Vorlagenbibliothek block the page was opened for. */
export function TemplateLibrary({ block }: { block?: string }) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.trackPages.library;
  const library = useStore((s) => s.library);
  const message = useStore((s) => s.libraryMessage);
  const chosenRaw = useStore((s) => (block ? blockAt(s.workflow, block)?.config.eintraege : undefined));
  const [query, setQuery] = useState('');
  // biome-ignore lint/correctness/useExhaustiveDependencies: the search reads the store through st(); the library is what changes it
  const hits = useMemo(() => (query.trim() ? st().librarySearch(query).map((h) => h.eintrag) : null), [query, library]);
  const all = library.eintraege;
  const list = hits ?? all;
  const chosen = new Set(Array.isArray(chosenRaw) ? chosenRaw.filter((x): x is string => typeof x === 'string') : []);
  const plainId = block?.split('/').at(-1);

  const say = (r: LvResult) => services.reportMessage(r.ok ? [r.text, ...(r.meldungen ?? [])].join(' ') : r.grund);
  const pick = (accept: string, take: (f: File) => Promise<LvResult> | LvResult) =>
    services.chooseFile(accept, (f) => void Promise.resolve(take(f)).then(say));
  const choose = (id: string) => {
    if (!plainId) return;
    const next = chosen.has(id) ? [...chosen].filter((x) => x !== id) : [...chosen, id];
    st().setBlockConfig(plainId, { eintraege: next });
    void services.recalculate();
  };

  return (
    // No title of its own (NF8b): „Vorlagenbibliothek“ stands in the window's head already.
    <div data-bibliothek={String(all.length)}>
      <ui.Row kind="aktionen">
        <ui.Button
          kind="haupt"
          data={{ 'data-bibliothek-gaeb': '' }}
          onClick={() => pick('.x81,.X81,.x82,.X82,.x83,.X83,.xml', async (f) => st().libraryImportGaeb(await asBlockFile(f), { singlePositions: false }))}
        >
          {t.gaebIn}
        </ui.Button>
        <ui.Button onClick={() => pick('.xlsx,.csv', async (f) => st().libraryImportTable(await asBlockFile(f), { content: 'textbaustein' }))}>
          {t.textBlocksTable}
        </ui.Button>
        <ui.Button
          data={{ 'data-bibliothek-speichern': '' }}
          onClick={() => {
            const d = st().libraryFile();
            downloadBytes(d.name, d.text, 'application/json');
          }}
        >
          {t.save}
        </ui.Button>
        <ui.Button
          onClick={() => {
            const d = st().libraryXlsx();
            downloadBytes(d.name, d.bytes, XLSX);
          }}
        >
          {t.xlsx}
        </ui.Button>
        <ui.Button data={{ 'data-bibliothek-lesen': '' }} onClick={() => pick('.json', async (f) => st().libraryRead(await f.text()))}>
          {t.read}
        </ui.Button>
      </ui.Row>
      {message ? <ui.Hint kind="meldung">{message}</ui.Hint> : null}
      {plainId ? (
        <p
          className={chosen.size > 0 ? `${classes.quiet} ${classes.small}` : classes.warning}
          data-bibliothek-baustein={chosen.size}
          title={chosen.size > 0 ? t.inBlockLeadTip : undefined}
        >
          {chosen.size > 0 ? t.inBlockLead(chosen.size) : t.inBlockNone}
        </p>
      ) : null}
      {all.length === 0 ? (
        <p className={classes.quiet} title={t.emptyTip}>
          {t.empty}
        </p>
      ) : (
        <>
          <SearchField label={t.search} placeholder={t.searchPlaceholder} value={query} onChange={setQuery} onEscape={() => setQuery('')} />
          <p className={`${classes.quiet} ${classes.small}`} data-bibliothek-treffer={list.length}>
            {hits ? t.hits(hits.length, all.length) : t.entries(all.length)}
            {list.length > SHOWN ? ` · ${t.shown(SHOWN)}` : ''}
          </p>
          <ui.Table
            data={{ 'data-bibliothek-liste': '' }}
            columns={[
              { key: 'title', label: t.columns.title },
              { key: 'about', label: t.columns.about },
              { key: 'product', label: t.columns.product },
              ...(plainId ? [{ key: 'block', label: t.columns.block }] : []),
              { key: 'actions', label: t.columns.actions },
            ]}
            rows={list.slice(0, SHOWN).map((e) => ({
              key: e.id,
              cells: {
                title: <span className={classes.strong}>{e.titel}</span>,
                about: (
                  <span className={classes.small}>
                    {[e.gewerk, t.kind[e.art] ?? e.art, t.version(e.fassung), e.inhalt.art === 'lv' ? t.positions(e.inhalt.positionen.length) : null]
                      .filter((x) => !!x)
                      .join(' · ')}
                  </span>
                ),
                product:
                  e.produktHinweise.length > 0 ? <span className={`${classes.small} ${classes.strong}`}>{t.productNames(e.produktHinweise.flatMap((h) => h.namen).join(', '))}</span> : null,
                ...(plainId ? { block: <ui.Tick label={`${t.inBlock}: ${e.titel}`} onlyBox on={chosen.has(e.id)} onSwitch={() => choose(e.id)} /> } : {}),
                actions: (
                  <ui.Row kind="aktionen">
                    {e.art !== 'textbaustein' ? (
                      <ui.Button label={`${e.titel}: ${t.insert}`} data={{ 'data-bibliothek-einfuegen': e.id }} onClick={() => say(st().fromLibraryInsert(e.id))}>
                        {t.insert}
                      </ui.Button>
                    ) : null}
                    <ConfirmButton
                      label={e.titel}
                      question={t.removeQuestion(e.titel)}
                      data={{ 'data-bibliothek-entfernen': e.id }}
                      onYes={() => {
                        say(st().libraryRemove(e.id));
                        if (chosen.has(e.id)) choose(e.id);
                      }}
                    >
                      {t.remove}
                    </ConfirmButton>
                  </ui.Row>
                ),
              },
            }))}
          />
        </>
      )}
    </div>
  );
}
