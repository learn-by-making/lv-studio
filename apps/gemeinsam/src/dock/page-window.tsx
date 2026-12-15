/**
 * A block's page in a window of its own: Shift and a double-click on a node, or
 * „im eigenen Fenster“ beside „Seite öffnen“, put the page into the shared frame (`WindowFrame`:
 * — □ ⧉ ✕) instead of leaving the Baukasten. One window per block, opened again it comes to the
 * front. Only a shared page can stand there (`stationPage`: the LV grid or a `SharedPage`); a page
 * that is still the layout's own opens in the main window.
 *
 * The windows are drawn by the layout beside `FilePreviewWindows`; it hands in its LV grid and its
 * LV table, as for `LvStationPage`. Like every shared part it writes no class and no colour.
 */
import { useStore } from '@lv-studio/app-state';
import { type ReactNode, useSyncExternalStore } from 'react';
import { useDesign } from '../controls/design.js';
import type { LvTable } from '../lv/lv-table.js';
import { SharedPage } from '../pages.js';
import { BlockHead } from './block-head.js';
import { isMainLv, PartLv } from './part-lv.js';
import { WindowFrame } from './window-frame.js';
import { LV_GRID } from './workflow-tabs.js';

export interface PageWindow {
  /** `track/node/block`: one window per block. */
  key: string;
  /** The shared page (`stationPage`), `LV_GRID` for the LV grid. */
  page: string;
  /** The block's name. */
  name: string;
  /** The block's report id (`wf-x/id`): a part LV and a block's own values. */
  block?: string;
}

let open: PageWindow[] = [];
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const tell = () => {
  for (const l of listeners) l();
};

/** Open a page window (again: it comes to the front). */
export function openPageWindow(w: PageWindow): void {
  open = [...open.filter((x) => x.key !== w.key), w];
  tell();
}

/** Close the page window of `key`. */
export function closePageWindow(key: string): void {
  open = open.filter((x) => x.key !== key);
  tell();
}

/** Close every page window (the project they belong to was closed, „zurück zur Startseite“). */
export function closeAllPageWindows(): void {
  if (open.length === 0) return;
  open = [];
  tell();
}

/** The open page windows, in the order they were opened. */
export function usePageWindows(): readonly PageWindow[] {
  return useSyncExternalStore(subscribe, () => open, () => open);
}

/** The page windows, for the layout to draw beside `FilePreviewWindows`. */
export function PageWindows({ lvGrid, table, toLv }: { lvGrid: ReactNode; table: LvTable; toLv: () => void }) {
  const { texts } = useDesign();
  const windows = usePageWindows();
  const root = useStore((s) => s.workflow);
  return (
    <>
      {windows.map((w, i) => (
        <WindowFrame
          key={w.key}
          id={`page:${w.key}`}
          title={texts.node.pageWindowTitle(w.name)}
          onClose={() => closePageWindow(w.key)}
          initial={{ x: 120 + i * 24, y: 110 + i * 24, w: 860, h: 560 }}
        >
          <div data-page-window={w.key}>
            {w.page !== LV_GRID ? (
              <>
                {/* The head line of every block's page (NF5a). */}
                {w.block ? <BlockHead rid={w.block} /> : null}
                <SharedPage id={w.page} title={w.name} table={table} toLv={toLv} {...(w.block ? { block: w.block } : {})} />
              </>
            ) : w.block && !isMainLv(root, w.block) ? (
              <PartLv block={w.block} toLv={toLv} />
            ) : (
              lvGrid
            )}
          </div>
        </WindowFrame>
      ))}
    </>
  );
}
