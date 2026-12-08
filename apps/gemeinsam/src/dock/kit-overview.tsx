/**
 * The Baukasten-Übersicht as a shared part, knapp like TouchDesigner's OP-Create dialog:
 *
 *
 * - a search field on top; typing searches over every family;
 * - one tab per family in its family colour, with its three letters, then the Strukturbausteine and
 *   „KI (geplant)“ by their names, and „eigene" last (own blocks, like „Custom"), where „Eigenen
 *   Baustein bauen" stands first;
 * - below only the names, in a dense grid, reading in and writing out first, then by name;
 * - what cannot run here (planned) is greyed **and** marked with a sign,
 *   italic and `aria-disabled` with its reason — visible, never hidden;
 * - one line at the bottom: the first sentence about the block under the mouse or the focus.
 *
 * Click or Enter places the block through the one path every catalogue uses (`addBlockNow`); the
 * arrow keys walk the grid. The long description is not lost: it stays where the block is opened.
 *
 * What there is and in which state comes from `baukastenUebersicht()` in `packages/workflow`;
 * this part only draws it. Tiles carry their family colour as `data-bk-farbe`, the layout's CSS
 * paints it.
 */
import { useStore } from '@lv-studio/app-state';
import {
  kitOverview,
  firstSentence,
  type BlockCategory,
  isFamily,
  type OverviewBlock,
  type OverviewFamily,
  sortOverview,
  workflowAtPath,
  extraBlocks,
} from '@lv-studio/workflow';
import { type KeyboardEvent, useId, useRef, useState } from 'react';
import { type Data, useDesign } from '../controls/design.js';
import { SearchField } from '../controls/kit.js';
import { addBlockNow } from '../motor.js';

/** How a layout reaches its own-block editor. */
export interface OwnWays {
  /** Opens the layout's editor with a new draft. Without it, the line says where the editor is. */
  build?: () => void;
  /** The layout's way to read a block file (with its review). Without it, the file is taken in here. */
  load?: () => void;
  /** Extra attributes for the build button, e.g. the layout's tip anchor. */
  data?: Data;
}

type Tab = BlockCategory | 'eigene';

/** Cannot run yet or „in Vorbereitung“: greyed, `aria-disabled`, placed nowhere. */
function locked(b: OverviewBlock): boolean {
  return b.status === 'geplant' || b.preparing;
}

/** The tile left or right of `i` in a column-wise grid: nearest column, then nearest row. */
function side(tiles: readonly HTMLElement[], i: number, direction: 1 | -1): number {
  const here = tiles[i]?.getBoundingClientRect();
  if (!here || here.width === 0) return i + direction; // no layout (tests): along the order
  let best = i;
  let bestDx = Number.POSITIVE_INFINITY;
  let bestDy = Number.POSITIVE_INFINITY;
  tiles.forEach((k, j) => {
    const r = k.getBoundingClientRect();
    const dx = (r.left - here.left) * direction;
    if (dx <= 1) return;
    const dy = Math.abs(r.top - here.top);
    if (dx < bestDx - 1 || (Math.abs(dx - bestDx) <= 1 && dy < bestDy)) {
      best = j;
      bestDx = dx;
      bestDy = dy;
    }
  });
  return best;
}

export function KitOverview({ own }: { own?: OwnWays } = {}) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.overview;
  const level = useStore((s) => workflowAtPath(s.workflow, s.kitPath));
  // Own blocks come and go with the library and the project.
  useStore((s) => s.ownBlockLibrary);
  useStore((s) => s.ownBlocksProject);
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<Tab>('LIS');
  const [show, setShow] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const rowId = useId();
  const q = search.trim();
  const families: OverviewFamily[] = kitOverview({
    inWorkflow: level.blocks.map((b) => b.definition),
    ownBlocks: extraBlocks(),
    search: q,
  });
  const all = families.flatMap((f) => f.blocks);
  const ownBs = all.filter((b) => b.own);
  const theFamily = (k: BlockCategory) => families.find((f) => f.info.code === k)?.blocks.filter((b) => !b.own) ?? [];
  const visible: OverviewBlock[] =
    q !== '' ? families.flatMap((f) => sortOverview(f.blocks)) : sortOverview(tab === 'eigene' ? ownBs : theFamily(tab));
  const fokusId = visible.some((b) => b.id === active) ? active : (visible[0]?.id ?? null);
  const shown = show ? (all.find((b) => b.id === show) ?? null) : null;

  // „In Vorbereitung“ has no reason of its own: the line above the tiles says it once.
  const reasonOf = (b: OverviewBlock): string | null =>
    b.preparing ? null : locked(b) || b.status === 'imWorkflow' ? (t.reason[b.status] ?? null) : null;
  const insert = async (b: OverviewBlock) => {
    setShow(b.id);
    if (locked(b) || b.status === 'imWorkflow') return; // the line says why
    const problem = await addBlockNow(b.id, { level: true });
    services.reportMessage(problem ?? t.inserted(b.name));
  };
  const tabChoice = (k: Tab) => {
    setTab(k);
    setSearch('');
    setShow(null);
    setMessage(null);
  };
  const build = () => {
    setShow(null);
    if (own?.build) return own.build();
    setMessage(t.buildHere);
    services.reportMessage(t.buildHere);
  };
  const load =
    own?.load ??
    (() =>
      services.chooseFile('.json,.lvbaustein.json', (f) => {
        void f.text().then((text) => services.reportMessage(useStore.getState().ownBlockImport(text).text));
      }));

  const tiles = () => [...(grid.current?.querySelectorAll<HTMLElement>('[data-bk-kachel]') ?? [])];
  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const list = tiles();
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (i < 0) return;
    let j: number | null = null;
    if (e.key === 'ArrowDown') j = i + 1;
    else if (e.key === 'ArrowUp') j = i - 1;
    else if (e.key === 'ArrowRight') j = side(list, i, 1);
    else if (e.key === 'ArrowLeft') j = side(list, i, -1);
    else if (e.key === 'Home') j = 0;
    else if (e.key === 'End') j = list.length - 1;
    else if (e.key === 'Enter') {
      e.preventDefault(); // no second click from the button itself
      const b = visible[i];
      if (b) void insert(b);
      return;
    }
    if (j === null) return;
    e.preventDefault();
    list[Math.max(0, Math.min(list.length - 1, j))]?.focus();
  };
  const tabKeys = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const allTabs: Tab[] = [...families.map((f) => f.info.code), 'eigene'];
    const i = allTabs.indexOf(tab);
    const k = allTabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + allTabs.length) % allTabs.length] as Tab;
    e.preventDefault();
    tabChoice(k);
    (e.currentTarget.querySelector(`[data-bk-tab="${k}"]`) as HTMLElement | null)?.focus();
  };

  const row = shown
    ? t.row(shown.name, [firstSentence(shown.description), reasonOf(shown)].filter(Boolean).join(' · '))
    : (message ?? (tab === 'eigene' && q === '' ? t.buildSentence : t.legend));

  return (
    <div data-bk-uebersicht="">
      <ui.Section title={t.title}>
        <SearchField
          label={t.search}
          placeholder={t.placeholder}
          value={search}
          onChange={setSearch}
          onKeyDown={(e) => {
            if (e.key === 'Enter') tiles()[0]?.focus();
          }}
        />
        <div data-bk-reiter="" role="tablist" aria-label={t.families} onKeyDown={tabKeys}>
          {families.map((f) => (
            <button
              key={f.info.code}
              type="button"
              role="tab"
              aria-selected={q === '' && tab === f.info.code}
              aria-label={t.family(isFamily(f.info.code) ? f.info.code : '', f.info.name, theFamily(f.info.code).length)}
              title={f.info.name}
              tabIndex={tab === f.info.code ? 0 : -1}
              data-bk-tab={f.info.code}
              data-bk-farbe={f.colour ?? undefined}
              data-bk-family={isFamily(f.info.code) ? f.info.code : undefined}
              data-bk-leer={theFamily(f.info.code).length === 0 ? '' : undefined}
              onClick={() => tabChoice(f.info.code)}
            >
              {isFamily(f.info.code) ? f.info.code : f.info.name}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={q === '' && tab === 'eigene'}
            aria-label={t.ownFamily(ownBs.length)}
            tabIndex={tab === 'eigene' ? 0 : -1}
            data-bk-tab="eigene"
            data-bk-leer={ownBs.length === 0 ? '' : undefined}
            onClick={() => tabChoice('eigene')}
          >
            {t.ownTab}
          </button>
        </div>
        {q === '' && tab === 'eigene' ? (
          <div data-bk-eigene="">
            <ui.Row kind="aktionen">
              <ui.Button kind="haupt" onClick={build} data={{ 'data-bk-bauen': '', ...own?.data }}>
                {t.build}
              </ui.Button>
              <ui.Button onClick={load} data={{ 'data-bk-laden': '' }}>
                {t.load}
              </ui.Button>
            </ui.Row>
          </div>
        ) : null}
        {q !== '' ? (
          <p className={`${classes.small} ${classes.quiet}`} data-bk-treffer="">
            {visible.length > 0 ? t.hit(visible.length) : t.noHit}
          </p>
        ) : null}
        {visible.some((b) => b.preparing) ? (
          <p data-vorbereitung-zeile="" className={`${classes.small} ${classes.quiet}`}>
            {t.preparingLine}
          </p>
        ) : null}
        <div data-bk-raster="" role="group" aria-label={t.grid} ref={grid} onKeyDown={keys}>
          {q === '' && visible.length === 0 ? <span className={classes.quiet}>{tab === 'eigene' ? t.noOwn : t.empty}</span> : null}
          {visible.map((b) => {
            const to = b.status === 'geplant' || b.status === 'imWorkflow' ? b.status : null;
            const addition = [b.readsIn ? t.readsInWord : t.kindWord[b.role], b.preparing ? t.preparingWord : reasonOf(b), b.own ? t.own : null].filter((x): x is string => Boolean(x));
            return (
              <button
                key={b.id}
                type="button"
                aria-label={t.tile(b.name, addition)}
                aria-disabled={locked(b) || undefined}
                aria-describedby={rowId}
                tabIndex={b.id === fokusId ? 0 : -1}
                data-bk-kachel={b.id}
                data-bk-farbe={b.colour ?? undefined}
                data-bk-family={b.family ?? undefined}
                // A tile that cannot be placed is not „verfügbar“: „in Vorbereitung“ says so here too.
                data-status={b.preparing && b.status === 'verfuegbar' ? 'vorbereitung' : b.status}
                data-vorbereitung={b.preparing ? '' : undefined}
                data-art={b.role}
                onClick={() => void insert(b)}
                onMouseEnter={() => setShow(b.id)}
                onFocus={() => {
                  setShow(b.id);
                  setActive(b.id);
                }}
              >
                {b.readsIn ? (
                  <span data-bk-pfeil="" aria-hidden="true">
                    {t.arrow}
                  </span>
                ) : null}
                <span data-bk-name="">{b.name}</span>
                {b.role === 'ausgabe' ? (
                  <span data-bk-pfeil="" aria-hidden="true">
                    {t.arrow}
                  </span>
                ) : null}
                {to ? (
                  <span data-bk-zeichen="" aria-hidden="true">
                    {t.sign[to]}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
        <p id={rowId} data-bk-zeile="" className={classes.small}>
          {row}
        </p>
      </ui.Section>
    </div>
  );
}
