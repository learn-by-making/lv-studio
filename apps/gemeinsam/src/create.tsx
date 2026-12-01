/**
 * The create dialog of the Baukasten (0058; compact like TouchDesigner's OP Create)
 * as a shared part: opened from a block's output (or input, or from nowhere), it
 * shows every family as a block in its own tone (`data-bk-family`) — the layout stacks them in
 * a few columns so the whole kit fits one screen — each block as „KÜRZEL Name", and a sentence about
 * the block under the pointer or the focus at the foot. Typing searches name, Kürzel, family and
 * description. Only the blocks that fit the wire's end are choosable — the others stay in their
 * column, dimmed, with their reason in the foot and in their label, never hidden. Arrow keys move
 * through the columns, Enter places, Escape closes. Choosing places the block and wires it
 * (`attachBlock`).
 */
import { useStore } from '@lv-studio/app-state';
import {
  outputKinds,
  BLOCKS,
  blockById,
  inputKinds,
  FAMILIES,
  instanceLabel,
  type Candidate,
  candidates,
  blockCode,
  names,
  type PortKind,
  workflowAtPath,
} from '@lv-studio/workflow';
import {
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useDesign } from './design.js';
import { wasPanned } from './graph-zoom.js';
import { attachBlock } from './motor.js';

export interface Port {
  /** Instance id of the block whose output the new block hangs on. */
  from?: string;
  /** Instance id of the block whose input the new block feeds. */
  to?: string;
  /** The kind of the wire's end, when it was drawn out of one port (0058). */
  port?: PortKind;
}

/** Move the focus through the columns with the arrow keys; up from the top goes to the search. */
function moveWithArrows(e: KeyboardEvent<HTMLDivElement>, search: HTMLElement | null): void {
  const now = (e.target as HTMLElement).closest('[data-kandidat]');
  if (!now) return;
  const columns = [...e.currentTarget.querySelectorAll('[data-create-column]')]
    .map((s) => [...s.querySelectorAll<HTMLElement>('[data-kandidat][data-passt="ja"]')])
    .filter((s) => s.length > 0);
  let si = columns.findIndex((s) => s.includes(now as HTMLElement));
  if (si < 0) return;
  let bi = columns[si]?.indexOf(now as HTMLElement) ?? 0;
  // Families are stacked: down past the last block goes on into the next family, up past
  // the first back into the one before, and up from the very first block to the search.
  if (e.key === 'ArrowDown') {
    if (bi < (columns[si]?.length ?? 1) - 1) bi += 1;
    else if (si < columns.length - 1) {
      si += 1;
      bi = 0;
    }
  } else if (e.key === 'ArrowUp') {
    if (bi > 0) bi -= 1;
    else if (si > 0) {
      si -= 1;
      bi = (columns[si]?.length ?? 1) - 1;
    } else {
      e.preventDefault();
      search?.focus();
      return;
    }
  } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    si = e.key === 'ArrowRight' ? Math.min(si + 1, columns.length - 1) : Math.max(si - 1, 0);
    bi = Math.min(bi, (columns[si]?.length ?? 1) - 1);
  } else return;
  e.preventDefault();
  columns[si]?.[bi]?.focus();
}

/**
 * The fixed columns along the work: the families in the order a Workflow uses them,
 * the Workflow family last with the tile „Eigenen Baustein erstellen“ under it. A narrow dialog
 * lays the same columns in two or three rows; the order stays.
 */
export const FLOW_COLUMNS: readonly (readonly string[])[] = [['PLN', 'MOD', 'ELM'], ['REG', 'PRD', 'POS'], ['TXT'], ['LV'], ['PRS', 'KOS', 'TRM', 'HIN'], ['BEF'], ['WFL']];

export function CreateDialog({
  port,
  onClose,
  flow = false,
}: {
  port: Port;
  onClose: () => void;
  /**
   * The families in the fixed columns of `FLOW_COLUMNS` (`data-create-slot`), the tile „Eigenen
   * Baustein erstellen“ (in preparation) at the foot of the last, and, when the dialog was opened from
   * a port, the switch „nur passende zeigen“. Without it (the older layouts): one column per family.
   */
  flow?: boolean;
}) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.create;
  // The level the Baukasten shows (0058): the wire's end is a block there, as `attachBlock` places it.
  const workflow = useStore((s) => workflowAtPath(s.workflow, s.kitPath));
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState<string | null>(null);
  const [onlyFitting, setOnlyFitting] = useState(false);
  const header = useRef<HTMLDivElement>(null);
  const inst = (id?: string) => (id ? workflow.blocks.find((b) => b.id === id) : undefined);
  const from = inst(port.from);
  const to = inst(port.to);
  const fromDef = from ? blockById(from.definition) : undefined;
  const byDef = to ? blockById(to.definition) : undefined;
  const fromKinds = fromDef ? (port.port ? [port.port] : outputKinds(fromDef)) : [];
  const byKinds = byDef ? (port.port ? [port.port] : inputKinds(byDef)) : [];
  const all = candidates(BLOCKS, {
    ...(from && fromDef ? { from: { name: instanceLabel(from), outputs: fromKinds } } : {}),
    ...(to && byDef ? { to: { name: instanceLabel(to), inputs: byKinds } } : {}),
  });
  const q = search.trim().toLowerCase();
  const hit = (k: Candidate) =>
    !q ||
    `${blockCode(k.id, k.name)} ${k.name} ${k.description} ${k.classification?.family ?? ''} ${FAMILIES.find((f) => f.code === k.classification?.family)?.name ?? ''}`
      .toLowerCase()
      .includes(q);
  const filter = fromKinds.length > 0 ? t.onlyWithInput(names(fromKinds)) : byKinds.length > 0 ? t.onlyWithOutput(names(byKinds)) : null;
  const showsOnlyFitting = flow && filter !== null && onlyFitting;
  const columns = FAMILIES.map((f) => ({
    f,
    ks: all.filter((k) => k.classification?.family === f.code && hit(k) && (!showsOnlyFitting || k.fits)),
  })).filter((s) => s.ks.length > 0);
  const insert = async (id: string, name: string) => {
    const problem = await attachBlock(id, port);
    if (problem) return services.reportMessage(problem);
    services.reportMessage(t.inserted(name));
    onClose();
  };
  const title = from ? t.titleOf(instanceLabel(from)) : to ? t.titleTo(instanceLabel(to)) : t.title;
  const footer = all.find((k) => k.id === shown);
  const footerDef = footer ? blockById(footer.id) : undefined;
  const first = () => columns.flatMap((s) => s.ks).find((k) => k.fits);
  const family = ({ f, ks }: (typeof columns)[number]) => (
    <section key={f.code} data-create-column={f.code} data-bk-family={f.code} aria-label={t.family(f.code, f.name, ks.filter((k) => k.fits).length)}>
      <h3 data-create-family="">{t.columnHead(f.code, f.name)}</h3>
      {ks.map((k) => (
        <button
          key={k.id}
          type="button"
          data-kandidat={k.id}
          data-passt={k.fits ? 'ja' : 'nein'}
          data-vorbereitung={k.preparing ? '' : undefined}
          data-art={k.classification?.role ?? ''}
          aria-disabled={k.fits ? undefined : 'true'}
          tabIndex={k.fits ? 0 : -1}
          aria-label={k.fits ? t.insertOf(k.name) : k.preparing ? t.inPreparationOf(k.name) : t.doesNotFit(k.name, k.reason ?? '')}
          title={k.fits || k.preparing ? k.description : (k.reason ?? undefined)}
          onClick={() => {
            if (k.fits) void insert(k.id, k.name);
            else setShown(k.id);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && k.fits) {
              e.preventDefault();
              void insert(k.id, k.name);
            }
          }}
        >
          <span data-code="">{blockCode(k.id, k.name)}</span>
          <span>{k.name}</span>
        </button>
      ))}
    </section>
  );
  return (
    <div
      role="dialog"
      aria-label={title}
      data-erstelldialog=""
      data-create-flow={flow ? '' : undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else moveWithArrows(e, header.current?.querySelector('input') ?? null);
      }}
      onMouseOver={(e) => {
        const k = (e.target as HTMLElement).closest('[data-kandidat]')?.getAttribute('data-kandidat');
        if (k) setShown(k);
      }}
      onFocus={(e) => {
        const k = (e.target as HTMLElement).closest('[data-kandidat]')?.getAttribute('data-kandidat');
        if (k) setShown(k);
      }}
    >
      <div data-create-head="" ref={header}>
        <span className={classes.strong}>{title}</span>
        <ui.Input
          label={t.search}
          value={search}
          onChange={setSearch}
          fokus
          onEnter={() => {
            const k = first();
            if (k) void insert(k.id, k.name);
          }}
        />
        {filter ? <span data-create-filter="">{filter}</span> : null}
        {flow && filter ? (
          <span data-create-only-fitting="">
            <ui.Tick label={t.onlyFitting} on={onlyFitting} onSwitch={() => setOnlyFitting(!onlyFitting)} />
          </span>
        ) : null}
        {/* ✕ in the corner like every window, no word link */}
        <button type="button" data-create-close="" aria-label={t.close} title={t.close} onClick={onClose}>
          {texts.window.closeSign}
        </button>
      </div>
      {columns.length === 0 ? <p className={classes.quiet}>{t.noHit}</p> : null}
      {flow || columns.some((s) => s.ks.some((k) => k.preparing)) ? (
        <p data-vorbereitung-zeile="" className={`${classes.small} ${classes.quiet}`}>
          {t.preparingLine}
        </p>
      ) : null}
      <div data-create-columns="">
        {flow
          ? FLOW_COLUMNS.map((codes, n) => {
              const here = columns.filter((c) => codes.includes(c.f.code));
              const last = n === FLOW_COLUMNS.length - 1;
              if (here.length === 0 && !last) return null;
              return (
                <div key={codes.join('-')} data-create-slot={n + 1}>
                  {here.map(family)}
                  {last ? (
                    // The assistant behind it is not built: the tile stands, in preparation and not choosable.
                    <button
                      type="button"
                      data-eigener-baustein=""
                      data-vorbereitung=""
                      aria-disabled="true"
                      tabIndex={-1}
                      aria-label={t.ownBlockPreparing}
                      title={t.ownBlockPreparing}
                    >
                      {t.ownBlock}
                    </button>
                  ) : null}
                </div>
              );
            })
          : columns.map(family)}
      </div>
      <p data-create-sentence="" aria-live="polite" className={footer ? undefined : classes.quiet}>
        {footer
          ? t.sentence(
              blockCode(footer.id, footer.name),
              footer.name,
              footer.fits || footer.preparing ? footer.description : (footer.reason ?? ''),
              footerDef ? names(inputKinds(footerDef)) : '',
              footerDef ? names(outputKinds(footerDef)) : '',
            )
          : t.sentenceEmpty}
      </p>
    </div>
  );
}

/**
 * How the create dialog opens on a Baukasten plane: Tab while the pointer is over
 * the plane (like TouchDesigner's OP Create), Tab on the focused plane itself (the keyboard's way),
 * and a click with the middle button (the scroll wheel) on an empty spot. A plain click on the empty
 * plane no longer opens it — it went up whenever somebody only wanted to deselect.
 *
 * Returns props for the plane and a key handler the plane calls from its own `onKeyDown`. The Tab
 * listener sits on the plane's own document, so it also works when the graph is drawn in a second
 * window.
 */
export function useCreateDialogOpeners(canOpen: () => boolean, isEmpty: (target: EventTarget) => boolean, open: () => void) {
  const latest = useRef({ canOpen, open });
  latest.current = { canOpen, open };
  const hovered = useRef<Document | null>(null);
  const onKey = useRef((e: globalThis.KeyboardEvent) => {
    if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
    const active = hovered.current?.activeElement;
    if (active?.closest('input, textarea, select, [contenteditable="true"], [data-erstelldialog], [data-knoten-parameter]')) return;
    if (!latest.current.canOpen()) return;
    e.preventDefault();
    latest.current.open();
  });
  useEffect(
    () => () => {
      hovered.current?.removeEventListener('keydown', onKey.current);
      hovered.current = null;
    },
    [],
  );
  return {
    props: {
      onPointerEnter: (e: ReactPointerEvent<HTMLElement>) => {
        const doc = e.currentTarget.ownerDocument;
        if (hovered.current === doc) return;
        hovered.current?.removeEventListener('keydown', onKey.current);
        doc.addEventListener('keydown', onKey.current);
        hovered.current = doc;
      },
      onPointerLeave: () => {
        hovered.current?.removeEventListener('keydown', onKey.current);
        hovered.current = null;
      },
      onMouseDown: (e: ReactMouseEvent<HTMLElement>) => {
        // Stop the browser's autoscroll on the middle button where it would open the dialog.
        if (e.button === 1 && isEmpty(e.target)) e.preventDefault();
      },
      onAuxClick: (e: ReactMouseEvent<HTMLElement>) => {
        // A middle-button drag moves the view (graph-zoom.ts); only a click opens the dialog.
        if (e.button !== 1 || wasPanned() || !isEmpty(e.target) || !latest.current.canOpen()) return;
        e.preventDefault();
        latest.current.open();
      },
    },
    /** Tab on the focused plane itself, while the pointer is elsewhere. */
    onPlaneKey: (e: KeyboardEvent<HTMLElement>) => {
      if (hovered.current || e.key !== 'Tab' || e.shiftKey || e.target !== e.currentTarget || !latest.current.canOpen()) return;
      e.preventDefault();
      latest.current.open();
    },
  };
}

/**
 * A button that opens the create dialog for one wire end (or none). With `onOpen` the layout
 * opens the dialog itself (its store, the same path as a wire let go on the canvas): a button that
 * lives inside a graph node unmounts as soon as the node's arming is cleared, and a dialog held in
 * its own state would go with it.
 */
export function CreateButton({
  port = {},
  label,
  onOpen,
}: {
  port?: Port;
  label?: string;
  onOpen?: (port: Port) => void;
}) {
  const { ui, texts } = useDesign();
  const t = texts.create;
  const [open, setOpen] = useState(false);
  return (
    <>
      <ui.Button
        pressed={open}
        data={{ 'data-erstellen': port.from ?? port.to ?? '' }}
        onClick={() => (onOpen ? onOpen(port) : setOpen(!open))}
      >
        {label ?? (port.from ? t.attach : port.to ? t.before : t.open)}
      </ui.Button>
      {open ? <CreateDialog port={port} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
