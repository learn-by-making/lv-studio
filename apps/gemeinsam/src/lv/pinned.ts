/**
 * Pinned positions: a position's text pinned like a post-it — it stays when the
 * cursor moves, the view changes or the layout switches, until it is released. A pin may come from
 * this LV or from the LV of another Spur (the second window), and the pins are shown one of three
 * ways: in a column at the side (`rand`), as free boxes over the screen that can be moved and sized
 * (`schwebend`), or arranged in a grid in a window of their own that can go to a second screen
 * (`fenster`). Only which positions are pinned, where and how is kept (per browser); the text is
 * always read from the engine, so a pinned card never shows an old text.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'lvs-angeheftet';

/** Where the pinned texts are shown. */
export type SlipKind = 'rand' | 'schwebend' | 'fenster';
export const SLIP_KINDS: readonly SlipKind[] = ['rand', 'schwebend', 'fenster'];

export interface Slip {
  /** `dieses` = the open LV; `ref:<id>` = a reference LV loaded from a file; otherwise the id of the Spur whose LV it is from. */
  quelle: string;
  key: string;
  /** Place and size of a free box (`schwebend`), in CSS pixels; missing = not moved yet. */
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  /** Mode `kopie`: the text as it stood when the copy was made, and what has been written into it since. */
  kopie?: { oz: string; kurz: string; lang: string; am: string };
}

/** How the window of its own lays the pinned texts out. */
export type WindowView = 'karten' | 'tabelle' | 'liste';
export const WINDOW_VIEWS: readonly WindowView[] = ['karten', 'tabelle', 'liste'];

/**
 * `original`: the pinned texts are the LV's — an edit there is an edit in the LV, with its reason.
 * `kopie`: a frozen copy to work on freely (a draft, a text to send on); the LV stays as it is.
 */
export type SlipMode = 'original' | 'kopie';

export interface Pinned {
  art: SlipKind;
  sicht: WindowView;
  modus: SlipMode;
  zettel: Slip[];
}

const EMPTY: Pinned = { art: 'rand', sicht: 'karten', modus: 'original', zettel: [] };

export const slipId = (z: Pick<Slip, 'quelle' | 'key'>): string => `${z.quelle}|${z.key}`;

const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

/** Read what was kept; a plain list of keys of this LV, as kept in the first format, is read too. */
export function readPinned(raw: unknown): Pinned {
  if (Array.isArray(raw)) return { ...EMPTY, zettel: raw.filter((x): x is string => typeof x === 'string').map((key) => ({ quelle: 'dieses', key })) };
  if (!raw || typeof raw !== 'object') return EMPTY;
  const o = raw as { art?: unknown; sicht?: unknown; modus?: unknown; zettel?: unknown };
  const kind = SLIP_KINDS.includes(o.art as SlipKind) ? (o.art as SlipKind) : 'rand';
  const view = WINDOW_VIEWS.includes(o.sicht as WindowView) ? (o.sicht as WindowView) : 'karten';
  const mode: SlipMode = o.modus === 'kopie' ? 'kopie' : 'original';
  const slip: Slip[] = [];
  for (const z of Array.isArray(o.zettel) ? o.zettel : []) {
    if (!z || typeof z !== 'object') continue;
    const e = z as Record<string, unknown>;
    if (typeof e.key !== 'string' || typeof e.quelle !== 'string') continue;
    const k = e.kopie as Record<string, unknown> | undefined;
    const copy =
      k && typeof k === 'object' && typeof k.lang === 'string'
        ? { oz: String(k.oz ?? ''), kurz: String(k.kurz ?? ''), lang: k.lang, am: String(k.am ?? '') }
        : undefined;
    slip.push({ quelle: e.quelle, key: e.key, x: count(e.x), y: count(e.y), w: count(e.w), h: count(e.h), kopie: copy });
  }
  return { art: kind, sicht: view, modus: mode, zettel: slip };
}

function remembered(): Pinned {
  try {
    return readPinned(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return EMPTY;
  }
}

let state: Pinned = remembered();
const listener = new Set<() => void>();

function set(fresh: Pinned): void {
  state = fresh;
  for (const h of listener) h();
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* nur nicht gemerkt */
  }
}

export function pinned(): Pinned {
  return state;
}

export function usePinned(): Pinned {
  return useSyncExternalStore(
    (h) => {
      listener.add(h);
      return () => listener.delete(h);
    },
    () => state,
  );
}

export function isPinned(a: Pinned, key: string, source = 'dieses'): boolean {
  return a.zettel.some((z) => z.key === key && z.quelle === source);
}

/** Pin a position (again: it moves to the top and keeps its place on the screen). */
export function pin(key: string, source = 'dieses'): void {
  pinAll([key], source);
}

/**
 * Pin several at once (a multiple selection), in their order. More than one opens the window of
 * their own: a set of texts is read side by side, not stacked at the edge.
 */
export function pinAll(keys: readonly string[], source = 'dieses'): void {
  if (keys.length === 0) return;
  const fresh = keys.map((key) => state.zettel.find((z) => z.key === key && z.quelle === source) ?? { quelle: source, key });
  const rest = state.zettel.filter((z) => !fresh.includes(z));
  set({ ...state, art: keys.length > 1 ? 'fenster' : state.art, zettel: [...fresh, ...rest] });
}

export function detach(key: string, source = 'dieses'): void {
  set({ ...state, zettel: state.zettel.filter((z) => !(z.key === key && z.quelle === source)) });
}

/** Release every pin from one LV (a reference that was removed). */
export function detachAllFrom(source: string): void {
  if (state.zettel.some((z) => z.quelle === source)) set({ ...state, zettel: state.zettel.filter((z) => z.quelle !== source) });
}

export function detachAll(): void {
  set({ ...state, zettel: [] });
}

export function placeSlipKind(kind: SlipKind): void {
  if (kind !== state.art) set({ ...state, art: kind });
}

export function placeWindowView(view: WindowView): void {
  if (view !== state.sicht) set({ ...state, sicht: view });
}

/**
 * Switch between the LV's texts and a copy. Switching to `kopie` freezes every pin that has no copy
 * yet with the text `lies` gives for it; switching back keeps the copies (a later switch shows them again).
 */
export function placeSlipMode(mode: SlipMode, read: (z: Slip) => { oz: string; kurz: string; lang: string } | null, at: string): void {
  const copy = (z: Slip): Slip => {
    if (z.kopie) return z;
    const t = read(z);
    return t ? { ...z, kopie: { ...t, am: at } } : z;
  };
  const slip = mode === 'kopie' ? state.zettel.map(copy) : state.zettel;
  set({ ...state, modus: mode, zettel: slip });
}

/** Write into a copy (mode `kopie`); the LV is not touched. */
export function writeCopy(id: string, long: string): void {
  set({ ...state, zettel: state.zettel.map((z) => (slipId(z) === id && z.kopie ? { ...z, kopie: { ...z.kopie, lang: long } } : z)) });
}

/** Throw the copies away; the next switch to `kopie` copies the LV's texts again. */
export function discardCopy(): void {
  set({ ...state, zettel: state.zettel.map(({ kopie: _weg, ...z }) => z) });
}

/**
 * Rows as tab-separated text that Excel and LibreOffice paste into cells: a cell with a line break,
 * a tab or a quote is quoted, inner quotes doubled — so a long text stays one cell.
 */
export function asTablesText(rows: readonly (readonly string[])[]): string {
  const cell = (v: string) => (/[\t\n\r"]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((z) => z.map(cell).join('\t')).join('\r\n');
}

/** A free box was moved or sized. */
export function putSlip(id: string, layer: Pick<Slip, 'x' | 'y' | 'w' | 'h'>): void {
  set({ ...state, zettel: state.zettel.map((z) => (slipId(z) === id ? { ...z, ...layer } : z)) });
}

/**
 * Places for `n` boxes of one size in a grid over an area, left to right and top to bottom, as many
 * columns as fit (at least one). Pure, so „anordnen" and its test agree.
 */
export function slipGrid(
  n: number,
  area: { x: number; y: number; w: number; h: number },
  size: { w: number; h: number },
  distance = 12,
): { x: number; y: number }[] {
  const columns = Math.max(1, Math.floor((area.w + distance) / (size.w + distance)));
  const out: { x: number; y: number }[] = [];
  for (let i = 0; i < n; i++) {
    const s = i % columns;
    const r = Math.floor(i / columns);
    out.push({ x: area.x + s * (size.w + distance), y: area.y + r * (size.h + distance) });
  }
  return out;
}

/** Arrange every free box in a grid over the area (same size for all). */
export function slipArrange(area: { x: number; y: number; w: number; h: number }, size = { w: 320, h: 240 }): void {
  const layers = slipGrid(state.zettel.length, area, size);
  set({ ...state, zettel: state.zettel.map((z, i) => ({ ...z, ...layers[i], ...size })) });
}
