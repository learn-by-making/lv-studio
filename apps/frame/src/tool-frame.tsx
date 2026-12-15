/**
 * The frame for the standalone tools (`apps/pdf-werkzeug`, `apps/wandler-werkzeug`): the same frame as
 * LV-Studio's — dark top bar, a dark side rail at each side, dockable windows with the standard heads,
 * the dark status line, the four skins by day and in the evening, the density — around a tool's own
 * middle. It loads no engine and no `@lv-studio/app-state` (`tool-frame.test.ts` walks the import graph
 * of both tools): it reads `frame-state.ts` (the same store and keys as LV-Studio, one authority for the
 * skin, light or dark and the density), the engine-free pieces of `frame-core.tsx` and the single-file
 * entries of `@lv-studio/gemeinsam`; its stylesheets are the frame's own, not a copy.
 *
 * The top bar: ☰ (the tool's entries, then Einstellungen and „Über …“), the tool's name, its open
 * documents as tabs in place of the Workflow tabs (choose, × close, „+“ open another), the tool's
 * slot for undo, redo and save (`actions`), light/dark and full screen. No Fahrplan, no Baukasten, no ×
 * that closes the app (8 Dec 2026). The rails: the tool's windows and entries, at the
 * right Einstellungen and Info at the foot, at the foot of the left one the logo. The status line: the
 * tool's text at the left (the document and its page), the last message, the density and the version
 * at the right.
 *
 * A tool adds a window by `windows` (a dock window with its rail entry at its side), a rail entry of
 * its own by `rails`, tabs by `documents`, the status text by `status`; the person's initials for
 * stamps, comments and replies are `useInitials()` / `initialsNow()` (the field: `InitialsSetting`).
 */
import './skin-standard.css';
import './frame.css';
// The other skins after Standard, in the order of layout.tsx: each one's day outweighs Standard's evening.
import './skin-system-os.css';
import './skin-system-ms.css';
import './skin-architekt.css';
import { AboutLvStudio, LV_STUDIO_VERSION } from '@lv-studio/gemeinsam/about';
import type { Design } from '@lv-studio/gemeinsam/controls';
import { PlainFrame } from '@lv-studio/gemeinsam/design-core';
import { plainDesign } from '@lv-studio/gemeinsam/design-plain';
import type { DockRailSlot, RailItem } from '@lv-studio/gemeinsam/dock';
import { DockFrame, type DockWindowContent, useDock } from '@lv-studio/gemeinsam/dock-frame';
import { closeWindow, type DockConfig, openWindow, type DockPlace, type DockSpot, resetArrangement } from '@lv-studio/gemeinsam/dock-model';
import { Button, FieldGroup, Fields, WindowHead } from '@lv-studio/gemeinsam/kit';
import { ContextMenu, MenuItem } from '@lv-studio/gemeinsam/menu';
import { createContext, type KeyboardEvent, type MouseEvent, type ReactNode, useContext, useMemo, useRef, useState } from 'react';
import { DisplaySettings, FRAME_DOCK_WORDS, FrameMenu, InitialsSetting, LogoSetting, MenuWindowShell, Messages, RAIL_WORDS, RailLogo, SettingRow, ThemeButton, useThemeOnRoot } from './frame-core.js';
import { say, setDensity, unsay, useFrame, warn } from './frame-state.js';
import { CloseSign, InfoSign, RedoSign, SaveSign, SettingsSign, UndoSign } from './icons.js';
import { STATUS_WORDS, T } from './strings.js';

export { initialsNow, say, useInitials, warn } from './frame-state.js';
/** The frame's own signs a tool's rail entries use, so a window looks the same as LV-Studio's. */
export { HistorySign, OutlineSign, PropertiesSign, SearchSign } from './icons.js';

/** The window „Einstellungen“ of a tool (its id in the tool's arrangement). */
export const TOOL_SETTINGS_WINDOW_ID = 'einstellungen';

/** One open document (a PDF, a conversion): a tab in the top bar. */
export interface ToolDocument {
  id: string;
  /** Its name on the tab (the file's name). */
  label: string;
}

/** The documents as tabs: which are open, which is shown, and what choosing, closing and „+“ do. */
export interface ToolDocuments {
  list: readonly ToolDocument[];
  current: string | null;
  onChoose: (id: string) => void;
  /** × on each tab; without it the tabs have none. */
  onClose?: (id: string) => void;
  /** „+“ behind the tabs: its name (the tooltip, e.g. „PDF öffnen …“) and what it does. */
  add?: { label: string; onAdd: () => void };
  /**
   * Naming a tab by hand (the Wandler's): a double-click on its name, F2 on the tab or „Umbenennen“ in its menu turn
   * the name into a field; Enter or leaving it takes the name, Escape gives it up. The tool decides what an empty
   * name means. Without it the names stay as they are (the PDF tool's).
   */
  onRename?: (id: string, name: string) => void;
  /**
   * The tab whose name is a field now, when the tool holds it (so ☰ can offer „Tab umbenennen“ for the open tab);
   * without it the tabs hold it themselves.
   */
  renaming?: string | null;
  onRenaming?: (id: string | null) => void;
  /**
   * The right-click menu of a tab (also the menu key and Umschalt+F10 on it): „Umbenennen“ first where `onRename`
   * is given, then these entries for that document. Whatever it offers must also stand at a visible place (☰).
   */
  menu?: (id: string) => readonly ToolMenuItem[];
}

/**
 * A window of the tool: docked at its side (or as `start` says), its switch in the rail of that side;
 * a window at the bottom (the list under the middle) has its switch in the top bar, as LV-Studio's
 * Fahrplan does.
 */
export interface ToolWindow {
  id: string;
  title: string;
  /** What the window shows now, quiet after its title („Ebenen“, a count). */
  subject?: ReactNode;
  icon: ReactNode;
  content: ReactNode;
  /** The window's own tools in its head, after the title. */
  bar?: ReactNode;
  /** Its rail (or the top bar, for `bottom`), and where it docks when it opens. */
  side: 'left' | 'right' | 'bottom';
  /** Where it stands at the first start (default: closed until its rail entry opens it). */
  start?: DockPlace;
  /** Where it may stand (default: its side and floating). */
  places?: readonly DockSpot[];
  /** Windows it shares its zone with (Eigenschaften and Gliederung); since 14 Dec 2026 no window replaces another, all stack. */
  stacksWith?: readonly string[];
}

/** An entry of ☰ of the tool's own (before Einstellungen and „Über …“). */
export interface ToolMenuItem {
  id: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
}

export interface ToolFrameProps {
  /** The tool's name in the top bar („PDF-Werkzeug“); also in „Über …“. */
  name: string;
  /** A short key for what this tool remembers in this browser (`lvs.dock.<key>`, its windows). */
  storageKey: string;
  /** The address's query (`?theme=dark` for a review link). */
  search?: string;
  /** The middle's head: the word for the kind of view („PDF-Werkzeug“, „Wandler“). */
  subject: string;
  /** Tools of the middle, in its head after the word. */
  middleTools?: ReactNode;
  /** The middle. */
  children: ReactNode;
  documents?: ToolDocuments;
  /** Undo, redo, save of the tool (only what it can do): at the right of the top bar. */
  actions?: ReactNode;
  /** The tool's switches of its own at the right of the top bar, before `actions` (the PDF tool's „Tipps“). */
  topTools?: ReactNode;
  windows?: readonly ToolWindow[];
  /** Entries of the rails that are no window of the dock (they stand before the standard ones). */
  rails?: { left?: readonly RailItem[]; right?: readonly RailItem[] };
  menu?: readonly ToolMenuItem[];
  /** The status line's left: the document and its page („Grundriss EG.pdf · Seite 1 / 4“). */
  status?: ReactNode;
  /** The start size of a zone where the tool's design differs from the frame's (a narrow page list at the left). */
  sizes?: DockConfig['sizes'];
}

/**
 * How the tools' frame draws the shared parts: the frame's plain controls (`fr-…`), messages in its status
 * line (and taken back there), a notice or warning as the frame's note that pops up at the foot (`warn`).
 */
const plain = plainDesign('frame', 'fr');
export const TOOL_DESIGN: Design = { ...plain, services: { ...plain.services, reportMessage: say, withdrawMessage: unsay, reportWarning: warn } };

/** The arrangement of a tool's windows: theirs at their side or floating, Einstellungen at the right. */
export function toolDock(windows: readonly ToolWindow[], sizes?: DockConfig['sizes']): DockConfig {
  return {
    ...(sizes ? { sizes } : {}),
    windows: [
      ...windows.map((w) => ({
        id: w.id,
        start: w.start ?? ('closed' as const),
        back: w.side,
        places: w.places ?? [w.side, 'float' as const],
        ...(w.stacksWith ? { stacksWith: w.stacksWith } : {}),
      })),
      { id: TOOL_SETTINGS_WINDOW_ID, start: 'closed', back: 'right', places: ['right', 'float'] },
    ],
  };
}

/** The field that names a tab in its place: Enter or leaving takes the name, Escape gives it up. */
function TabNameField({ label, onDone }: { label: string; onDone: (name: string | null) => void }) {
  const done = useRef(false);
  const finish = (name: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(name);
  };
  return (
    <input
      type="text"
      data-tool-tab-rename=""
      defaultValue={label}
      aria-label={T.tool.renameField(label)}
      // biome-ignore lint/a11y/noAutofocus: the field opens on purpose, by a double-click, F2 or „Umbenennen“
      autoFocus
      onFocus={(e) => e.currentTarget.select()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // the tab's own keys (Enter chooses, Entf closes, the arrows move) are not the field's
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(e.currentTarget.value);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(null);
        }
      }}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}

/** The documents as tabs in the top bar, drawn like the Workflow tabs; the open one on the work area's ground. */
function DocumentTabs({ docs }: { docs: ToolDocuments }) {
  const first = docs.list[0]?.id ?? null;
  const [ownEditing, setOwnEditing] = useState<string | null>(null);
  const editing = docs.renaming !== undefined ? docs.renaming : ownEditing;
  const setEditing = docs.onRenaming ?? setOwnEditing;
  const [menu, setMenu] = useState<{ id: string; at: { x: number; y: number } } | null>(null);
  const hasMenu = !!docs.onRename || !!docs.menu;
  const tabOf = (id: string) => [...document.querySelectorAll<HTMLElement>('[data-tool-tab]')].find((t) => t.dataset.toolTab === id);
  const rename = (id: string) => {
    if (!docs.onRename) return;
    docs.onChoose(id);
    setEditing(id);
  };
  const openMenu = (id: string, at: { x: number; y: number }) => {
    if (hasMenu) setMenu({ id, at });
  };
  const key = (e: KeyboardEvent<HTMLElement>, id: string) => {
    if (e.key === 'F2' && docs.onRename) {
      e.preventDefault();
      rename(id);
    } else if (hasMenu && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) {
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      openMenu(id, { x: r.left, y: r.bottom });
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      docs.onChoose(id);
    } else if (e.key === 'Delete' && docs.onClose) {
      e.preventDefault();
      docs.onClose(id);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const tabs = [...(e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])];
      const at = tabs.indexOf(e.currentTarget);
      tabs[(at + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]?.focus();
      e.preventDefault();
    }
  };
  return (
    <div data-top-tabs="" data-tool-tabs="">
      <div role="tablist" aria-label={T.tool.documents} data-top-tabs-list="">
        {docs.list.map((d) => {
          const current = d.id === docs.current;
          return (
            <div
              key={d.id}
              role="tab"
              data-top-tab="dokument"
              data-tool-tab={d.id}
              aria-selected={current}
              aria-current={current ? 'true' : undefined}
              tabIndex={current || (docs.current === null && d.id === first) ? 0 : -1}
              title={d.label}
              onClick={() => docs.onChoose(d.id)}
              onKeyDown={(e) => key(e, d.id)}
              {...(hasMenu
                ? {
                    onContextMenu: (e: MouseEvent<HTMLElement>) => {
                      e.preventDefault();
                      openMenu(d.id, { x: e.clientX, y: e.clientY });
                    },
                  }
                : {})}
            >
              {editing === d.id ? (
                <TabNameField
                  label={d.label}
                  onDone={(name) => {
                    setEditing(null);
                    if (name !== null) docs.onRename?.(d.id, name);
                    tabOf(d.id)?.focus();
                  }}
                />
              ) : (
                <span data-top-tab-label="" {...(docs.onRename ? { onDoubleClick: () => rename(d.id) } : {})}>
                  {d.label}
                </span>
              )}
              {docs.onClose ? (
                <button
                  type="button"
                  data-tool-tab-close=""
                  tabIndex={-1}
                  aria-label={T.tool.close(d.label)}
                  title={T.tool.close(d.label)}
                  onClick={(e) => {
                    e.stopPropagation();
                    docs.onClose?.(d.id);
                  }}
                >
                  <CloseSign />
                </button>
              ) : null}
            </div>
          );
        })}
      </div>
      {menu ? (
        <ContextMenu
          at={menu.at}
          label={T.tool.menu(docs.list.find((d) => d.id === menu.id)?.label ?? '')}
          data={{ 'data-tool-tab-menu': menu.id }}
          onClose={() => {
            setMenu(null);
            tabOf(menu.id)?.focus();
          }}
        >
          {docs.onRename ? (
            <MenuItem
              id="umbenennen"
              label={T.tool.rename}
              keys={T.tool.renameKeys}
              onClick={() => {
                setMenu(null);
                rename(menu.id);
              }}
            />
          ) : null}
          {(docs.menu?.(menu.id) ?? [])
            .filter((m) => !m.disabled)
            .map((m) => (
              <MenuItem
                key={m.id}
                id={m.id}
                label={m.label}
                onClick={() => {
                  setMenu(null);
                  m.onPress();
                }}
              />
            ))}
        </ContextMenu>
      ) : null}
      {docs.add ? (
        <span data-top-tabs-after="">
          <button type="button" data-tool-tab-add="" aria-label={docs.add.label} title={docs.add.label} onClick={docs.add.onAdd}>
            <span aria-hidden="true">+</span>
          </button>
        </span>
      ) : null}
    </div>
  );
}

/** The window „Einstellungen“ of a tool: Darstellung (skin, density), Layout, Benutzerdefiniert („Eigenes Logo“ and the Kürzel, as in LV-Studio). */
function ToolSettings({ onReset }: { onReset: () => void }) {
  const S = T.settings;
  return (
    <div data-frame-settings="">
      <Fields names="wide">
        <DisplaySettings onDensity={setDensity} />
        <FieldGroup>{S.layout}</FieldGroup>
        <SettingRow name="">
          <Button small data={{ 'data-settings-reset': '' }} onClick={onReset}>
            {S.reset}
          </Button>
        </SettingRow>
        <FieldGroup>{S.own}</FieldGroup>
        <LogoSetting />
        <InitialsSetting />
      </Fields>
    </div>
  );
}

/** Density and version at the right end of the status line: words, not a colour. */
function StatusEnd() {
  const density = useFrame((u) => u.density);
  return (
    <>
      <span data-frame-density="">{T.densityWord(T.settings.densities[density])}</span>
      <span className="fr-beta" data-frame-beta="" title={T.beta.markTip}>
        {T.beta.mark(LV_STUDIO_VERSION)}
      </span>
    </>
  );
}

/** The status line: the tool's text at the left, the last message, density and version at the right. */
function ToolStatus({ text }: { text: ReactNode }) {
  const said = useFrame((u) => u.said);
  return (
    <section data-status-line="" aria-label={STATUS_WORDS.line}>
      {text ? (
        <span data-status-part="ort">
          <span data-status-place="dokument">{text}</span>
        </span>
      ) : null}
      <span data-status-space="" />
      <span role="status" aria-live="polite" data-status-said="">
        {said ? (
          <span data-status-part="meldung" className={TOOL_DESIGN.classes.quiet}>
            {said}
          </span>
        ) : null}
      </span>
      <span data-status-space="" />
      <span data-status-part="ende">
        <StatusEnd />
      </span>
    </section>
  );
}

/**
 * What the tool's own parts may ask of the frame's dock: show a window (open and seen), switch it, or —
 * as a step on top of the steps before it in the same moment — open or close it.
 */
export interface ToolDockReach {
  show: (id: string) => void;
  toggle: (id: string) => void;
  open: (id: string) => void;
  hide: (id: string) => void;
  /** Whether a window is open and seen now. */
  isShown: (id: string) => boolean;
}

const ToolDockContext = createContext<ToolDockReach>({ show: () => undefined, toggle: () => undefined, open: () => undefined, hide: () => undefined, isShown: () => false });

/** The dock of the tool's frame, for a part inside it (the middle's search sign opens „Suche“). */
export const useToolDock = (): ToolDockReach => useContext(ToolDockContext);

/** One action of the top bar: its name (tooltip), its keys, whether it can act now, what it does. */
export interface ToolAction {
  label: string;
  /** The keys as `aria-keyshortcuts` says them („Control+Z“). */
  keys?: string;
  /** The keys in words for the tooltip („Strg+Z“). */
  keyHint?: string;
  disabled?: boolean;
  onPress: () => void;
  /** The anchor a tip of the tool points at (`data-tip-anchor`), where one explains this action. */
  tipAnchor?: string;
}

/**
 * Undo, redo and save of a tool in the top bar (`actions`), drawn as LV-Studio's: the frame's signs, the
 * name and the keys in the tooltip. Only what the tool can do is given.
 */
export function ToolActions({ undo, redo, save }: { undo?: ToolAction; redo?: ToolAction; save?: ToolAction }) {
  const one = (which: string, a: ToolAction | undefined, sign: ReactNode) =>
    a ? (
      <button
        type="button"
        className="fr-zeichen-knopf"
        data-frame-action={which}
        data-tip-anchor={a.tipAnchor}
        aria-label={a.label}
        aria-keyshortcuts={a.keys}
        disabled={a.disabled}
        title={a.keyHint ? `${a.label} (${a.keyHint})` : a.label}
        onClick={a.onPress}
      >
        {sign}
      </button>
    ) : null;
  return (
    <>
      {one('rueckgaengig', undo, <UndoSign />)}
      {one('wiederholen', redo, <RedoSign />)}
      {one('speichern', save, <SaveSign />)}
    </>
  );
}

function Frame(props: ToolFrameProps) {
  const { name, storageKey, subject, middleTools, children, documents, actions, topTools, menu = [], status } = props;
  const toolWindows = props.windows ?? [];
  const config = useMemo(() => toolDock(toolWindows, props.sizes), [toolWindows, props.sizes]);
  const setup = useMemo(() => ({ storageKey: `lvs.dock.${storageKey}`, config, words: FRAME_DOCK_WORDS }), [storageKey, config]);
  const dock = useDock(setup);
  const [about, setAbout] = useState(false);
  const windows: DockWindowContent[] = [
    ...toolWindows.map((w) => ({
      id: w.id,
      title: w.title,
      icon: w.icon,
      content: w.content,
      switchAt: w.side === 'bottom' ? ('bar' as const) : ('rail' as const),
      ...(w.subject !== undefined ? { subject: w.subject } : {}),
      ...(w.bar ? { bar: w.bar } : {}),
    })),
    {
      id: TOOL_SETTINGS_WINDOW_ID,
      title: T.settings.title,
      switchAt: 'rail',
      icon: <SettingsSign />,
      content: (
        <ToolSettings
          onReset={() => {
            dock.act((_a, v) => resetArrangement(config, v));
            say(T.settings.resetDone);
          }}
        />
      ),
    },
  ];
  const side = (s: 'left' | 'right'): DockRailSlot[] => toolWindows.filter((w) => w.side === s).map((w) => ({ window: w.id }));
  const rails = {
    words: RAIL_WORDS,
    foot: <RailLogo />,
    left: [...side('left'), ...(props.rails?.left ?? [])],
    right: [
      ...side('right'),
      ...(props.rails?.right ?? []),
      { window: TOOL_SETTINGS_WINDOW_ID, end: true },
      { id: 'info', label: T.rails.info, icon: <InfoSign />, marked: about, end: true, onPress: () => setAbout(!about) },
    ],
  };
  const { act } = dock;
  const reach = useMemo(
    () => ({
      show: dock.show,
      toggle: dock.toggle,
      open: (id: string) => act((a, v) => (a.windows[id]?.place === 'closed' ? openWindow(a, id, v, config) : a)),
      hide: (id: string) => act((a) => closeWindow(a, id, config)),
      isShown: dock.isShown,
    }),
    [dock.show, dock.toggle, dock.isShown, act, config],
  );
  return (
    <ToolDockContext.Provider value={reach}>
      <DockFrame
        dock={dock}
        windows={windows}
        brand={
          <>
            <FrameMenu label={name}>
              {(run) => (
                <>
                  {menu.map((m) => (
                    <button key={m.id} type="button" role="menuitem" data-frame-menu-item={m.id} disabled={m.disabled} onClick={run(m.onPress)}>
                      {m.label}
                    </button>
                  ))}
                  {menu.length > 0 ? <hr className="fr-menu-linie" /> : null}
                  <button type="button" role="menuitem" data-frame-menu-item="einstellungen" onClick={run(() => dock.show(TOOL_SETTINGS_WINDOW_ID))}>
                    {T.menu.settings}
                  </button>
                  <hr className="fr-menu-linie" />
                  <button type="button" role="menuitem" data-frame-menu-item="ueber" onClick={run(() => setAbout(true))}>
                    {T.tool.about(name)}
                  </button>
                </>
              )}
            </FrameMenu>
            <span className="fr-name" data-frame-name="">
              {name}
            </span>
            {documents ? <DocumentTabs docs={documents} /> : null}
          </>
        }
        tail={
          <>
            {topTools}
            {actions ? (
              <span data-frame-actions="" role="group" aria-label={T.top.actions}>
                {actions}
              </span>
            ) : null}
            <ThemeButton />
          </>
        }
        rails={rails}
        middleHead={
          <>
            <WindowHead subject={subject} />
            <span data-frame-middle-slot="">{middleTools}</span>
          </>
        }
        middle={children}
        status={<ToolStatus text={status} />}
        onMessage={say}
      />
      <Messages />
      {about ? (
        <MenuWindowShell which="ueber" id={`${storageKey}-ueber`} title={T.tool.about(name)} onClose={() => setAbout(false)}>
          {/* The fixed wording of the notice (AGPL § 7), with the tool's name. */}
          <AboutLvStudio name={name} />
        </MenuWindowShell>
      ) : null}
    </ToolDockContext.Provider>
  );
}

/** The frame of a standalone tool, around its middle. */
export function ToolFrame(props: ToolFrameProps) {
  useThemeOnRoot(props.search ?? '');
  return (
    <PlainFrame value={TOOL_DESIGN}>
      <div className="fr" data-layout-wurzel="werkzeug">
        <Frame {...props} />
      </div>
    </PlainFrame>
  );
}
