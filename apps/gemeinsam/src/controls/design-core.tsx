/**
 * The bare context of the Gestaltung, without the engine: what a shared part needs to ask
 * for its controls, words and classes. `design.tsx` adds the engine services (`motor.ts`) and
 * re-exports this, so every existing import stays as it is; the standalone tools (`ToolFrame` of
 * `apps/frame/src/tool-frame.tsx`), which have no project, use `PlainFrame` and do not load the engine.
 */
import { createContext, type ReactNode, useContext } from 'react';
import type { Design } from './design.js';

export const DesignContext = createContext<Design | null>(null);

/** A Gestaltung without engine services, for a tool that has no project. */
export function PlainFrame({ value, children }: { value: Design; children: ReactNode }) {
  return <DesignContext.Provider value={value}>{children}</DesignContext.Provider>;
}

export function useDesign(): Design {
  const g = useContext(DesignContext);
  if (!g) throw new Error('Gemeinsamer Baustein ohne Gestaltung: das Layout muss GestaltungsRahmen um seine Wurzel legen.');
  return g;
}
