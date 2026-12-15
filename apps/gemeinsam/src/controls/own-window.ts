/**
 * A browser window of its own for a part of the app (a second screen): the slips, the Referenz-LV and
 * any `WindowFrame` moved out by ⧉. `window.open` gives an empty window and React draws into it by a
 * portal; the engine, the design and the words stay the same. Loads no engine: the window frame of the
 * standalone tools uses it too. `lv/slip.tsx` names the slips' window and what happens when it closes.
 */
import { useEffect, useState } from 'react';

const WINDOW_DIMENSIONS = 'popup,width=1100,height=780';

/**
 * Open the window right in the click: a browser lets a page open a window only while a click is
 * fresh. The effect that fills it later finds it again by its name.
 */
export function openWindowInClick(name: string): void {
  try {
    window.open('', name, WINDOW_DIMENSIONS);
  } catch {
    /* blocked: the effect reports it and the content stays where it was */
  }
}

/**
 * An empty window the content is drawn into by a portal. It gets the attributes of `<html>` (layout,
 * theme) and the styles of this window; when someone closes it, `closed` is called. When the main
 * window closes, it closes too.
 */
export function useOwnWindowCore(
  on: boolean,
  title: string,
  locked: () => void,
  anchor: { current: HTMLElement | null },
  name: string,
  closed: () => void,
): HTMLElement | null {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: opens and closes with `on` only
  useEffect(() => {
    if (!on || typeof window === 'undefined') return;
    const w = window.open('', name, WINDOW_DIMENSIONS);
    if (!w) {
      locked();
      return;
    }
    const d = w.document;
    for (const at of Array.from(document.documentElement.attributes)) d.documentElement.setAttribute(at.name, at.value);
    d.head.replaceChildren(...Array.from(document.head.querySelectorAll('style, link[rel="stylesheet"]')).map((n) => d.importNode(n, true)));
    const meta = d.createElement('meta');
    meta.setAttribute('charset', 'utf-8');
    d.head.prepend(meta);
    // After the head is replaced: set before, the <title> would go with the replaced head.
    d.title = title;
    d.body.className = document.body.className;
    const colour = getComputedStyle(anchor.current?.parentElement ?? document.body);
    d.body.style.margin = '0';
    // The layout's colours and type often hang on its root element (`.xl`, `.kl` …), not on :root:
    // the chain of classes around the anchor is rebuilt, its own layout (grid, height) neutralised.
    let outside: HTMLElement = d.body;
    const chain: Element[] = [];
    for (let e = anchor.current?.parentElement ?? null; e && e !== document.body; e = e.parentElement) chain.unshift(e);
    for (const e of chain) {
      const div = d.createElement('div');
      if (e.className && typeof e.className === 'string') div.className = e.className;
      for (const at of Array.from(e.attributes)) if (at.name.startsWith('data-') && !at.name.startsWith('data-pa-')) div.setAttribute(at.name, at.value);
      div.style.cssText = 'display:block;position:static;height:auto;min-height:0;width:auto;overflow:visible;padding:0;margin:0;border:0;';
      outside.appendChild(div);
      outside = div;
    }
    const root = d.createElement('div');
    root.setAttribute('data-pa-zettel-fenster', '');
    root.style.cssText = `min-height:100vh;background:${colour.backgroundColor};color:${colour.color};font-family:${colour.fontFamily};`;
    outside.appendChild(root);
    if (chain.length === 0) d.body.replaceChildren(root);
    setTarget(root);
    let self = false;
    const to = () => {
      if (!self) closed();
    };
    const withTo = () => w.close();
    w.addEventListener('pagehide', to);
    window.addEventListener('pagehide', withTo);
    return () => {
      self = true;
      w.removeEventListener('pagehide', to);
      window.removeEventListener('pagehide', withTo);
      w.close();
      setTarget(null);
    };
  }, [on]);
  return target;
}
