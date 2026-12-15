/**
 * The window „Demo“ in the frame (NE5.4, NF4): the shared `DemoWindow`, floating while a guided demo runs,
 * with a frame in the colour of the open tab (`--fr-reiter-farbe`, frame.css), so it is seen at once. It is not
 * one of the right windows and has no sign in a rail: „Demo starten“ opens it, closing it ends the demo (the
 * project stays as it is), and opening another project ends it too. At the start of a demo the windows of the
 * left side are closed: its first steps show how to open them. The ring and the box at the place to click are
 * the shared `DemoPointer`, drawn inside the frame under its menus. „weiter“ in both opens a step's window through the dock (NF4b).
 */
import { EXAMPLE_PROJECTS, type DemoWindowKey, useStack } from '@lv-studio/app-state';
import { type Dock, DemoPointer, DemoWindow, type DemoWindowIds, endDemo, useDemo } from '@lv-studio/gemeinsam/dock';
import { closeWindow, type DockRect, type DockView, moveWindow, setFloatRect } from '@lv-studio/gemeinsam/dock-model';
import { useEffect, useRef } from 'react';
import { DemoSign } from './icons.js';
import { DEMO_WORDS, T } from './strings.js';

export const DEMO_WINDOW_ID = 'demo';

/** The window's place in the dock: closed until a demo starts, then floating; never in a zone. */
export function demoDockWindow() {
  return { id: DEMO_WINDOW_ID, start: 'closed' as const, back: 'float' as const, places: ['float'] as const };
}

/** Where the window floats at the start: low at the right, over „Gliederung“, clear of „Eigenschaften“ above. */
export function demoStartRect(view: DockView): DockRect {
  const w = 340;
  const h = Math.min(320, Math.max(200, Math.round((view.vh - view.top) * 0.4)));
  return { x: Math.max(8, view.vw - 44 - w - 12), y: Math.max(view.top + 8, view.vh - 20 - h - 12), w, h };
}

/** The windows a step names that are open now. */
function openWindows(dock: Dock, ids: DemoWindowIds): DemoWindowKey[] {
  return (Object.keys(ids) as DemoWindowKey[]).filter((k) => dock.isShown(ids[k]));
}

/** The window for the dock's list, showing a step's window through `ids` (the frame's ids). */
export function demoWindow(dock: Dock, ids: DemoWindowIds) {
  return {
    id: DEMO_WINDOW_ID,
    title: T.windows.demo,
    // No sign in a rail or the top bar: the demo opens it, its × ends the demo.
    switchAt: 'rail' as const,
    icon: <DemoSign />,
    content: <DemoWindow words={DEMO_WORDS} ids={ids} windows={openWindows(dock, ids)} onShowWindow={(name) => dock.show(ids[name])} />,
  };
}

/**
 * The ring and the box at the place to click, drawn inside the frame (DockFrame's `over`): the frame is fixed and so
 * a layer of its own, and only inside it does the demo's layer stand under ☰, the menus and the floating windows.
 */
export function DemoMark({ dock, ids }: { dock: Dock; ids: DemoWindowIds }) {
  return <DemoPointer words={DEMO_WORDS} ids={ids} windows={openWindows(dock, ids)} onShowWindow={(name) => dock.show(ids[name])} />;
}

/** Whether a demo runs. */
export function useDemoRuns(): boolean {
  return useDemo().example !== null;
}

/**
 * The window follows the demo: shown floating when one starts, with the windows of the left side (`left`)
 * closed; closed when it ends; closing the window ends it, and so does another project.
 */
export function useDemoFollows(dock: Dock, left: readonly string[]): void {
  const demo = useDemo();
  const stackName = useStack((s) => s.stack?.name ?? null);
  const place = dock.arrangement.windows[DEMO_WINDOW_ID]?.place ?? 'closed';
  const opened = useRef(false);
  const runs = demo.example !== null;
  useEffect(() => {
    if (!runs) {
      opened.current = false;
      if (place !== 'closed') dock.toggle(DEMO_WINDOW_ID);
      return;
    }
    if (!opened.current) {
      opened.current = true;
      dock.act((a, view) => {
        let next = a;
        for (const id of left) if (next.windows[id] && next.windows[id]?.place !== 'closed') next = closeWindow(next, id, dock.setup.config);
        if (next.windows[DEMO_WINDOW_ID]?.place === 'closed') next = moveWindow(next, DEMO_WINDOW_ID, 'float', view, undefined, dock.setup.config);
        return setFloatRect(next, DEMO_WINDOW_ID, demoStartRect(view), view);
      });
      return;
    }
    if (place === 'closed') endDemo();
  }, [runs, place, dock, left]);
  // Another project (or none): the demo of the example is over.
  const name = EXAMPLE_PROJECTS.find((e) => e.id === demo.example)?.name ?? null;
  useEffect(() => {
    if (name !== null && stackName !== name) endDemo();
  }, [name, stackName]);
}
