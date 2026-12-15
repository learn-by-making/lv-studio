/**
 * The create dialog of the Baukasten (compact like TouchDesigner's OP Create)
 * as a shared part: opened from a block's output (or input, or from nowhere), it shows the catalogue;
 * what a block does, what it takes and gives is its tooltip (NF8b). Typing searches name,
 * Kürzel, family and description. Only the blocks that fit the wire's end are choosable — the others
 * stay in their column, dimmed, with their reason in their tooltip and label, never hidden; a click on one
 * shows the reason as a hint at it (`showHint`, `baustein-einfuegen.passt-nicht`) (what
 * fits is `candidates()`, which asks the catalogue; wiring is `attachBlock`). Arrow keys move through
 * the columns, Enter places, Escape closes.
 *
 * Two forms:
 * - `flow` (the frame): the box „Baustein einfügen“ — no head and no tabs (maintainer, 07.12.2026):
 *   the kit's search first, with its hits and „nur passende zeigen“; then a column per group of
 *   places (`CATEGORY_GROUPS`: the family groups, then the Strukturbausteine, then „KI (geplant)“ at
 *   the end) with a heading per place („LIS · Listen“, in its colour; a place without a family by its
 *   name) and its blocks below, each with its Kürzel on a plaque in the family's colour (no sign of
 *   its kind, maintainer 07.12.2026); inside a family the blocks stand as the catalogue orders them
 *   (`compareInFamily`); no sentence at the foot (NF8b): a block „in Vorbereitung“ is italic and grey and says so
 *   in its tooltip and accessible name. Esc closes, as does „Baustein“ again.
 * - otherwise (`CreateButton`): every place (`CATEGORIES`) as a column in its own tone.
 *
 * A block that fits is put in by a click or Enter, or dragged out of the box and let go on the plane, where it is set
 * (`BLOCK_DRAG`, the graph's drop; NF2: „um selbst zu bauen“). On the level of the Workflows of an LV-Erstellung the
 * Strukturbausteine offer „Workflow“: an own, empty Workflow that gets its tab (`addOwnWorkflow`, NF2).
 */
import { useStack, useStore } from '@lv-studio/app-state';
import { isLvTrack } from '@lv-studio/stapel';
import {
  outputKinds,
  BLOCKS,
  blockById,
  inputKinds,
  blockCategoryOf,
  CATEGORIES,
  CATEGORY_GROUPS,
  categoryInfo,
  type CategoryInfo,
  isFamily,
  instanceLabel,
  type Candidate,
  candidates,
  blockCode,
  names,
  type PortKind,
  WORKFLOW_NODE_ID,
  workflowAtPath,
  workflowInWorkflowProblem,
  workflowNode,
} from '@lv-studio/workflow';
import {
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useDesign } from '../controls/design.js';
import { showHint } from '../controls/hint.js';
import { SearchField } from '../controls/kit.js';
import { wasPanned } from './graph-zoom.js';
import { addOwnWorkflow, attachBlock } from '../motor.js';

/** The kind of data a block carries while it is dragged out of „Baustein hinzufügen“ onto the plane: its catalogue id. */
export const BLOCK_DRAG = 'application/x-lvstudio-baustein';

/**
 * Put block `id` in from the dialog: on the level shown, wired to the dialog's end (`port`), set at `at` when it was
 * let go on the plane; „Workflow“ is an own Workflow (`addOwnWorkflow`). The reason when refused, else null.
 */
export function insertFromDialog(id: string, port: Port, at?: { x: number; y: number }): Promise<string | null> {
  return id === WORKFLOW_NODE_ID ? addOwnWorkflow(at) : attachBlock(id, port, at);
}

/**
 * Whether „Workflow“ is offered here: on the level of the Workflows of an LV-Erstellung, where a Workflow node stands
 * beside the others (`workflowInWorkflowProblem`, the one rule that a Workflow contains no Workflows).
 */
function useWorkflowsHere(): boolean {
  const path = useStore((s) => s.kitPath);
  const lv = useStack((s) => {
    const track = s.stack?.tracks.find((t) => t.id === s.activeTrack);
    return track ? isLvTrack(track) : false;
  });
  return lv && workflowInWorkflowProblem(path) === null;
}

export interface Port {
  /** Instance id of the block whose output the new block hangs on. */
  from?: string;
  /** Instance id of the block whose input the new block feeds. */
  to?: string;
  /** The kind of the wire's end, when it was drawn out of one port. */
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

export function CreateDialog({
  port,
  onClose,
  flow = false,
}: {
  port: Port;
  onClose: () => void;
  /**
   * The box „Baustein einfügen“: the kit's search, a column per group of families with the families'
   * headings and, when the dialog was opened from a port, the switch „nur
   * passende zeigen“. Without it (the older layouts): one column per family.
   */
  flow?: boolean;
}) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.create;
  // The level the Baukasten shows: the wire's end is a block there, as `attachBlock` places it.
  const workflow = useStore((s) => workflowAtPath(s.workflow, s.kitPath));
  const [search, setSearch] = useState('');
  const [onlyFitting, setOnlyFitting] = useState(false);
  // While a block is dragged out of the box, the box lets the plane under it take the drop (NF2).
  const [dragging, setDragging] = useState(false);
  const header = useRef<HTMLDivElement>(null);
  const inst = (id?: string) => (id ? workflow.blocks.find((b) => b.id === id) : undefined);
  const from = inst(port.from);
  const to = inst(port.to);
  const fromDef = from ? blockById(from.definition) : undefined;
  const byDef = to ? blockById(to.definition) : undefined;
  const fromKinds = fromDef ? (port.port ? [port.port] : outputKinds(fromDef)) : [];
  const byKinds = byDef ? (port.port ? [port.port] : inputKinds(byDef)) : [];
  const own = useWorkflowsHere() ? workflowNode(WORKFLOW_NODE_ID) : undefined;
  const all = candidates(own ? [...BLOCKS, own] : BLOCKS, {
    ...(from && fromDef ? { from: { name: instanceLabel(from), outputs: fromKinds } } : {}),
    ...(to && byDef ? { to: { name: instanceLabel(to), inputs: byKinds } } : {}),
  });
  const q = search.trim().toLowerCase();
  const hit = (k: Candidate) =>
    !q ||
    `${blockCode(k.id, k.name)} ${k.name} ${k.description} ${k.classification?.family ?? ''} ${CATEGORIES.find((f) => f.code === blockCategoryOf(k.id))?.name ?? ''}`
      .toLowerCase()
      .includes(q);
  const filter = fromKinds.length > 0 ? t.onlyWithInput(names(fromKinds)) : byKinds.length > 0 ? t.onlyWithOutput(names(byKinds)) : null;
  const showsOnlyFitting = flow && filter !== null && onlyFitting;
  const columns = CATEGORIES.map((f) => ({
    f,
    ks: all.filter((k) => blockCategoryOf(k.id) === f.code && hit(k) && (!showsOnlyFitting || k.fits)),
  })).filter((s) => s.ks.length > 0);
  /** A family's three letters, or nothing for the Strukturbausteine and „KI (geplant)“. */
  const letters = (f: CategoryInfo) => (isFamily(f.code) ? f.code : '');
  /** The colour's attribute: only a family has one. */
  const fam = (f: CategoryInfo) => (isFamily(f.code) ? f.code : undefined);
  const insert = async (id: string, name: string) => {
    const problem = await insertFromDialog(id, port);
    if (problem) return services.reportMessage(problem);
    services.reportMessage(t.inserted(name));
    onClose();
  };
  const title = from ? t.titleOf(instanceLabel(from)) : to ? t.titleTo(instanceLabel(to)) : t.title;
  /** A block's tooltip: its Kürzel, name, what it does (or why it does not fit), what it takes and gives (NF8b). */
  const tipOf = (k: Candidate) => {
    const def = blockById(k.id);
    const said = t.sentence(
      blockCode(k.id, k.name),
      k.name,
      k.fits || k.preparing ? k.description : (k.reason ?? ''),
      def ? names(inputKinds(def)) : '',
      def ? names(outputKinds(def)) : '',
    );
    return k.preparing ? `${said} · ${t.preparing}` : said;
  };
  /** A click on a block that cannot go in: why, as a hint at it (an action that could not do what was asked). */
  const refused = (k: Candidate, at: Element) =>
    showHint('baustein-einfuegen.passt-nicht', at, k.preparing ? t.inPreparationOf(k.name) : t.doesNotFit(k.name, k.reason ?? ''));
  const first = () => columns.flatMap((s) => s.ks).find((k) => k.fits);
  const family = ({ f, ks }: (typeof columns)[number]) => (
    <section key={f.code} data-create-column={f.code} data-bk-family={fam(f)} aria-label={t.family(letters(f), f.name, ks.filter((k) => k.fits).length)}>
      <h3 data-create-family="">{t.columnHead(letters(f), f.name)}</h3>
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
          title={tipOf(k)}
          onClick={(e) => {
            if (k.fits) void insert(k.id, k.name);
            else refused(k, e.currentTarget);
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
  if (flow) {
    const byGroup = CATEGORY_GROUPS.map((g) => {
      const families = g.categories
        .map((f) => ({ f: categoryInfo(f), ks: columns.find((c) => c.f.code === f)?.ks ?? [] }))
        .filter((x) => x.ks.length > 0);
      return { g, families, ks: families.flatMap((x) => x.ks) };
    });
    const hits = q ? byGroup.reduce((n, x) => n + x.ks.filter((k) => k.fits).length, 0) : null;
    const groupWord = (x: (typeof byGroup)[number]) => x.g.categories.map((f) => t.columnHead(letters(categoryInfo(f)), categoryInfo(f).name)).join(' · ');
    return (
      <div
        role="dialog"
        aria-label={from || to ? title : t.window}
        data-erstelldialog=""
        data-create-flow=""
        data-create-dragging={dragging ? '' : undefined}
        onDragEnd={() => setDragging(false)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
          else moveWithArrows(e, header.current?.querySelector('input') ?? null);
        }}
      >
        <div data-create-search="" ref={header}>
          <SearchField
            label={t.searchBlock}
            value={search}
            onChange={setSearch}
            focus
            onEscape={onClose}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              const k = first();
              if (k) void insert(k.id, k.name);
            }}
            {...(hits !== null ? { count: hits > 0 ? t.hits(hits) : t.noHit } : {})}
          />
          {/* ✕ beside the search, as the wide window has it in its head: Escape is not the only way out */}
          <button type="button" data-create-close="" aria-label={t.close} title={t.close} onClick={onClose}>
            {texts.window.closeSign}
          </button>
          {filter ? <span data-create-filter="">{filter}</span> : null}
          {filter ? (
            <span data-create-only-fitting="">
              <ui.Tick label={t.onlyFitting} on={onlyFitting} onSwitch={() => setOnlyFitting(!onlyFitting)} />
            </span>
          ) : null}
        </div>
        <div data-create-columns="">
          {byGroup
            .filter((x) => x.ks.length > 0)
            .map((x) => (
              <section
                key={x.g.key}
                data-create-column={x.g.key}
                aria-label={t.groupCount(groupWord(x), x.ks.filter((k) => k.fits).length)}
              >
                {x.families.map(({ f, ks }) => (
                  <div key={f.code} data-create-family-block={f.code} data-fam={fam(f)} role="group" aria-label={t.family(letters(f), f.name, ks.filter((k) => k.fits).length)}>
                    <h3 data-create-family={f.code} data-fam={fam(f)}>
                      {t.columnHead(letters(f), f.name)}
                    </h3>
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
                        title={tipOf(k)}
                        // A block that fits is also dragged onto the plane and set where it is let go (NF2).
                        draggable={k.fits}
                        onDragStart={(e) => {
                          if (!k.fits) return;
                          e.dataTransfer.setData(BLOCK_DRAG, k.id);
                          e.dataTransfer.effectAllowed = 'copy';
                          // After the browser took the drag: a change of the box within dragstart would end it.
                          setTimeout(() => setDragging(true), 0);
                        }}
                        onClick={(e) => {
                          if (k.fits) void insert(k.id, k.name);
                          else refused(k, e.currentTarget);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && k.fits) {
                            e.preventDefault();
                            void insert(k.id, k.name);
                          }
                        }}
                      >
                        <span data-kit-plaque="" data-fam={fam(f)}>
                          {blockCode(k.id, k.name)}
                        </span>
                        <span data-kandidat-name="">{k.name}</span>
                      </button>
                    ))}
                  </div>
                ))}
              </section>
            ))}
        </div>
      </div>
    );
  }
  return (
    <div
      role="dialog"
      aria-label={title}
      data-erstelldialog=""
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else moveWithArrows(e, header.current?.querySelector('input') ?? null);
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
        {/* ✕ in the corner like every window, no word link */}
        <button type="button" data-create-close="" aria-label={t.close} title={t.close} onClick={onClose}>
          {texts.window.closeSign}
        </button>
      </div>
      {columns.length === 0 ? <p className={classes.quiet}>{t.noHit}</p> : null}
      <div data-create-columns="">{columns.map(family)}</div>
    </div>
  );
}

/**
 * How the create dialog opens on a Baukasten plane: Tab while the pointer is over
 * the plane (like TouchDesigner's OP Create), Tab on the focused plane itself (the keyboard's way),
 * and a click with the middle button (the scroll wheel) on an empty spot. A plain click on the empty
 * plane does not open it: it would go up whenever somebody only wants to deselect.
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
