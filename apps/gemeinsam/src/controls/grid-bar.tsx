/**
 * What a page puts into the bar of the LV grid it shows (NF5f, Befund 26): the page's own actions
 * stand on one line with the grid's (views, filter, search, Eingabemodus, Prüfmarken), in the bar at the top
 * of the page, not in a block above the table. The page provides them around the grid it hands in
 * (`GridBarItems`); the grid draws them at the end of its bar (`useGridBarItems`), also when its bar stands in
 * the head of the frame's middle (a portal keeps the context). Nothing is drawn when no page gives any.
 */
import { createContext, useContext, type ReactNode } from 'react';

const GridBar = createContext<ReactNode>(null);

/** Around a grid: `items` stand at the end of its bar. */
export function GridBarItems({ items, children }: { items: ReactNode; children?: ReactNode }) {
  return <GridBar.Provider value={items}>{children}</GridBar.Provider>;
}

/** In the grid's bar: what the page around it gives, or null. */
export function useGridBarItems(): ReactNode {
  return useContext(GridBar);
}
