/**
 * LV-Studio, Beta: the app is the frame (`apps/frame`), nothing else.
 *
 * The frame draws full screen, with light/dark in its own top bar. An address that names a layout
 * of the time before the Beta (`?layout=stapel`, …) opens the frame too and says, politely, that this
 * layout is not part of the Beta. The rest of the address (demo, Spur, theme …) goes to the frame.
 */

import { frameLayout } from '@lv-studio/layout-frame/layout';
import { useLayoutEffect, useState } from 'react';
import { FRAME_LAYOUT, type LayoutKey } from './choice.js';
import { DemoHint } from './demo.js';
import { T } from './strings.js';

/** Names of the layouts before the Beta, for the note on an address that asks for one. */
const OLD_LAYOUTS: Record<string, string> = {
  stapel: T.old.stapel,
  reiter: T.old.reiter,
  tabelle: T.old.tabelle,
  klassisch: T.old.klassisch,
  explorer: T.old.explorer,
};

/** The layout to start with: always the frame. */
export function startLayout(): LayoutKey {
  return FRAME_LAYOUT.key;
}

/** The name of an old layout the address asks for, or null (no `layout`, `frame`, or a word nobody knows). */
export function oldLayoutAsked(search: string): string | null {
  const p = new URLSearchParams(search).get('layout');
  return p ? (OLD_LAYOUTS[p] ?? null) : null;
}

/** The note on an address that names an old layout: what is shown instead. Closing it lasts for this view. */
function OldLayoutNote({ name }: { name: string }) {
  const [closed, setClosed] = useState(false);
  if (closed) return null;
  return (
    <aside className="studio-demo" data-studio-hinweis="" aria-label={T.old.title}>
      <span role="status">{T.old.text(name)}</span>
      <button type="button" aria-label={T.old.close} title={T.old.close} onClick={() => setClosed(true)}>
        ×
      </button>
    </aside>
  );
}

export function Studio({ search = '' }: { search?: string }) {
  // Before paint: the frame's stylesheet applies only under <html data-layout="frame">.
  useLayoutEffect(() => {
    document.documentElement.dataset.layout = startLayout();
  }, []);
  const old = oldLayoutAsked(search);
  const Component = frameLayout.Component;
  return (
    <>
      <Component search={search} />
      {old ? <OldLayoutNote name={old} /> : null}
      <DemoHint />
    </>
  );
}
