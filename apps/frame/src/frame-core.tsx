/**
 * The pieces of the frame that load no engine, shared by LV-Studio's frame (`layout.tsx`) and the frame
 * of the standalone tools (`tool-frame.tsx`): the dock's and the rails' words with the frame's line
 * signs, the light/dark sign and what sets the look on `<html>`, the logo at the foot of the left rail,
 * the rows „Darstellung“, „Eigenes Logo“ and „Kürzel“ of Einstellungen, the failures at the foot, the shell of the menu ☰ and of a
 * window the menu opens. Everything here reads only `frame-state.ts`, the frame's words and the
 * engine-free single-file entries of `@lv-studio/gemeinsam` (never `/app`, `/dock` … by value).
 */
import { Button, Field, FieldChoice, FieldGroup, FieldText, Note, Segments } from '@lv-studio/gemeinsam/kit';
import { fileDialog } from '@lv-studio/gemeinsam/design-plain';
import type { DockWords } from '@lv-studio/gemeinsam/dock-frame';
import type { RailWords } from '@lv-studio/gemeinsam/dock';
import { WindowFrame } from '@lv-studio/gemeinsam/window-frame';
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { addressTheme, FRAME_SKINS, type FrameDensity, INITIALS_MAX, say, setInitials, setLogo, setSkin, setTheme, SKIN_ATTR, THEME_ATTR, useFrame, useInitials, warn } from './frame-state.js';
import { CloseSign, DockSideSign, FloatSign, FullSign, LearnbymakingMark, MenuSign, PopOutSign, UnfullSign } from './icons.js';
import { fileAsDataAddress, type FrameLogo, isLogoSource, LOGO_ACCEPT, LOGO_TEXT_MAX, logoRefusal } from './logo.js';
import { DOCK_WORDS, T } from './strings.js';

/** The dock's words with the frame's line signs for the group at the right of each title line. */
export const FRAME_DOCK_WORDS: DockWords = {
  ...DOCK_WORDS,
  to: {
    left: { ...DOCK_WORDS.to.left, sign: <DockSideSign side="left" /> },
    right: { ...DOCK_WORDS.to.right, sign: <DockSideSign side="right" /> },
    bottom: { ...DOCK_WORDS.to.bottom, sign: <DockSideSign side="bottom" /> },
    top: { ...DOCK_WORDS.to.top, sign: <DockSideSign side="top" /> },
    float: { ...DOCK_WORDS.to.float, sign: <FloatSign /> },
  },
  large: { ...DOCK_WORDS.large, sign: <FullSign /> },
  unlarge: { ...DOCK_WORDS.unlarge, sign: <UnfullSign /> },
  middleFull: { ...DOCK_WORDS.middleFull, signOff: <FullSign />, signOn: <UnfullSign /> },
  signs: { popOut: <PopOutSign />, close: <CloseSign /> },
};

/** The words of the two rails. */
export const RAIL_WORDS: RailWords = {
  name: (side: 'left' | 'right') => (side === 'left' ? T.rails.left : T.rails.right),
  expand: T.rails.expand,
  collapse: T.rails.collapse,
};

/* ---------- light and dark ---------- */

/** How long the colours fade when the switch is pressed (frame.css: under 200 ms; none with reduced motion). */
const THEME_FADE_MS = 180;

/**
 * Light or dark: a sign between the window switches and full screen. Its name stays
 * „Dunkel“ and `aria-pressed` says whether it is on (as the host's own button did); the tooltip says
 * where a press leads („Dunkel“ / „Hell“). Only a press fades the colours.
 */
export function ThemeButton() {
  const dark = useFrame((u) => u.theme) === 'dunkel';
  const fade = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (fade.current && clearTimeout(fade.current)), []);
  const press = () => {
    const html = document.documentElement;
    html.setAttribute('data-frame-theme-fade', '');
    if (fade.current) clearTimeout(fade.current);
    fade.current = setTimeout(() => html.removeAttribute('data-frame-theme-fade'), THEME_FADE_MS + 40);
    setTheme(dark ? 'hell' : 'dunkel');
  };
  return (
    <button type="button" className="fr-zeichen-knopf" data-frame-theme-button="" aria-pressed={dark} aria-label={T.top.toDark} title={dark ? T.top.toLight : T.top.toDark} onClick={press}>
      <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        {dark ? (
          <>
            <circle cx="8" cy="8" r="2.75" />
            <path d="M8 1.75v1.5 M8 12.75v1.5 M1.75 8h1.5 M12.75 8h1.5 M3.6 3.6l1 1 M11.4 11.4l1 1 M3.6 12.4l1-1 M11.4 4.6l1-1" />
          </>
        ) : (
          <path d="M12.6 10.1A5.25 5.25 0 0 1 5.9 3.4a5.25 5.25 0 1 0 6.7 6.7z" />
        )}
      </svg>
    </button>
  );
}

/** Light or dark and the skin on `<html>`, where the frame's custom properties live; taken away when the frame goes. */
export function useThemeOnRoot(search: string): void {
  // The address (`?theme=dark`) holds for this visit, not remembered.
  useLayoutEffect(() => {
    const t = addressTheme(search);
    if (t) setTheme(t, false);
  }, [search]);
  const theme = useFrame((u) => u.theme);
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.setAttribute(THEME_ATTR, theme);
    return () => html.removeAttribute(THEME_ATTR);
  }, [theme]);
  const density = useFrame((u) => u.density);
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.setAttribute('data-density', density);
    return () => html.removeAttribute('data-density');
  }, [density]);
  const skin = useFrame((u) => u.skin);
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.setAttribute(SKIN_ATTR, skin);
    return () => html.removeAttribute(SKIN_ATTR);
  }, [skin]);
}

/* ---------- the logo ---------- */

/** The word beside the logo now: the planner's text, or „learnbymaking“ while nothing of hers is set. */
const logoWord = (logo: FrameLogo | null): string => (logo ? logo.text : T.logo.word);

/** The picture of the logo now: the planner's own (only ever an `<img>`) or the learnbymaking mark. */
function LogoPicture({ logo }: { logo: FrameLogo | null }) {
  return logo?.src ? <img src={logo.src} alt={logoWord(logo) || T.logo.own} data-frame-logo-image="" /> : <LearnbymakingMark label={T.logo.mark} />;
}

/**
 * The logo at the foot of the left rail: the learnbymaking mark with „learnbymaking“ beside it, or the
 * planner's own picture (always as wide as the closed rail, at its left) and her text, each on its own
 * (Einstellungen → „Eigenes Logo“, `LogoSetting`). The word stands only while the rail is open
 * (frame.css). The same in LV-Studio and the tools.
 */
export function RailLogo() {
  const logo = useFrame((u) => u.logo);
  const word = logoWord(logo);
  return (
    <span data-frame-logo={logo?.src ? 'eigen' : 'standard'} title={word || (logo?.src ? T.logo.own : T.logo.word)}>
      <span data-frame-logo-box="">
        <LogoPicture logo={logo} />
      </span>
      {word ? (
        <span data-frame-logo-word="" aria-hidden="true">
          {word}
        </span>
      ) : null}
    </span>
  );
}

/* ---------- Einstellungen ---------- */

/** One line of Einstellungen: the name right, the value left (the kit's field). */
export function SettingRow({ name, set = false, children }: { name: string; set?: boolean; children: ReactNode }) {
  return (
    <Field name={name} set={set} data={{ 'data-settings-value': '' }}>
      {children}
    </Field>
  );
}

/**
 * Two or more choices as the kit's segmented switch (the pressed one by weight and ground): two fill the
 * value's column, more keep their words whole and wrap.
 */
export function Choice<T extends string>({ name, value, options, onChoose }: { name: string; value: T; options: readonly (readonly [T, string])[]; onChoose: (v: T) => void }) {
  return <Segments label={name} value={value} options={options} onChoose={onChoose} wide={options.length <= 2} data={{ 'data-settings-choice': '' }} />;
}

/**
 * The group „Darstellung“ of Einstellungen, its first rows: the skin (what System MS does by night in its tooltip, NF8a),
 * the density. Inside the window's `Fields`; `onDensity` is what a choice of density does (LV-Studio
 * also sets the grid's rows).
 */
/**
 * The person's Kürzel (Einstellungen → Benutzerdefiniert), one piece for LV-Studio's Einstellungen and the
 * tools': the field and the sentence that says what carries it (stamps, comments and replies of the
 * PDF-Werkzeug), remembered in this browser (`lvs.frame.kuerzel`).
 */
export function InitialsSetting() {
  const S = T.settings;
  const initials = useInitials();
  return (
    <>
      <FieldText name={S.initials} value={initials} placeholder={S.initialsHint} onChange={(v) => setInitials(v.slice(0, INITIALS_MAX))} data={{ 'data-settings-initials': '' }} />
      {/* Kept as a sentence for now (NF8a): the PDF-Werkzeug's own test asserts it, and that tool is swept by its own run (PF). */}
      <Note>{S.initialsTip}</Note>
    </>
  );
}

/** „Logo laden …“: the file dialog for a picture; `takeLogo` checks and keeps it. */
export function loadLogo(): void {
  fileDialog(LOGO_ACCEPT, (f) => void takeLogo(f));
}

/**
 * Take a file as the planner's logo: refused with the reason when it is not a PNG, JPEG, WebP or SVG
 * of at most 200 KB (`logoRefusal`); kept as a data address in this browser and drawn as an `<img>`.
 * The text beside the logo stays as it stands in Einstellungen („learnbymaking“ until she types hers).
 */
export async function takeLogo(f: File): Promise<void> {
  const refusal = logoRefusal(f);
  if (refusal) {
    warn(refusal);
    return;
  }
  let src: string;
  try {
    src = await fileAsDataAddress(f);
  } catch {
    warn(T.logo.unreadable(f.name));
    return;
  }
  if (!isLogoSource(src)) {
    warn(T.logo.wrongType(f.name));
    return;
  }
  if (setLogo({ src, name: f.name, text: logoWord(useFrame.getState().logo) })) say(T.logo.loaded(f.name));
  else warn(T.logo.notKept);
}

/** The text beside the logo; with the standard mark and „learnbymaking“ again it is the standard (nothing kept). */
export function setLogoText(text: string): void {
  const now = useFrame.getState().logo;
  const words = text.slice(0, LOGO_TEXT_MAX);
  if (!now?.src && words === T.logo.word) setLogo(null);
  else setLogo({ src: now?.src ?? null, name: now?.name ?? '', text: words });
}

/** „zurücksetzen“: the learnbymaking mark with „learnbymaking“ again, the own picture and text forgotten. */
export function resetLogo(): void {
  setLogo(null);
  say(T.logo.reset);
}

/**
 * „Eigenes Logo“ in Einstellungen → Benutzerdefiniert, one piece for LV-Studio's Einstellungen and the
 * tools': the logo in use now, drawn as at the foot of the left rail (`data-settings-logo-preview`, on
 * the rail's ground) with the file's name or „Standard (learnbymaking)“, „Logo laden …“, „zurücksetzen“
 * (greyed while the standard is shown) and the text beside it. The field holds the word the rail shows,
 * „learnbymaking“ at the start, as a real value, not a placeholder: what stands in it is what stands in
 * the rail, and emptied, no word stands there. Kept in this browser (`lvs.frame.logo`).
 */
export function LogoSetting() {
  const S = T.settings;
  const logo = useFrame((u) => u.logo);
  return (
    <>
      <SettingRow name={S.logo}>
        <span data-settings-logo-preview="">
          <LogoPicture logo={logo} />
        </span>
        <span data-settings-logo-name="">{logo?.src ? logo.name : S.logoStandard}</span>
      </SettingRow>
      <SettingRow name="">
        <Button small tip={S.logoLoadTip} data={{ 'data-settings-logo-load': '' }} onClick={loadLogo}>
          {S.logoLoad}
        </Button>
        <Button small disabled={!logo} tip={S.logoResetTip} data={{ 'data-settings-logo-reset': '' }} onClick={resetLogo}>
          {S.logoReset}
        </Button>
      </SettingRow>
      <FieldText name={S.logoText} value={logoWord(logo)} tip={S.logoTextTip} onChange={setLogoText} data={{ 'data-settings-logo-text': '' }} />
    </>
  );
}

export function DisplaySettings({ onDensity }: { onDensity: (d: FrameDensity) => void }) {
  const S = T.settings;
  const skin = useFrame((u) => u.skin);
  const density = useFrame((u) => u.density);
  return (
    <>
      <FieldGroup>{S.display}</FieldGroup>
      <FieldChoice name={S.skin} value={skin} options={FRAME_SKINS.map((s) => [s, S.skins[s]] as const)} onChoose={setSkin} tip={S.skinTip} data={{ 'data-settings-skin': '' }} />
      <SettingRow name={S.density}>
        <Choice name={S.density} value={density} options={[['kompakt', S.densities.kompakt], ['komfort', S.densities.komfort]]} onChoose={onDensity} />
      </SettingRow>
    </>
  );
}

/* ---------- the failures at the foot ---------- */

/** Failures (`warn`) as short notes at the foot; a plain message stands in the status line instead. */
export function Messages() {
  const list = useFrame((u) => u.messages);
  return (
    <div className="fr-meldungen" role="alert" aria-live="assertive" data-frame-messages="">
      {list.map((m) => (
        <div key={m.id} className="fr-nachricht">
          <span>{m.text}</span>
          <button
            type="button"
            aria-label={T.message.close}
            onClick={() => useFrame.setState((s) => ({ messages: s.messages.filter((x) => x.id !== m.id) }))}
          >
            ×
          </button>
        </div>
      ))}
    </div>
  );
}

/* ---------- the menu ☰ ---------- */

/** The entries of the menu the arrows move between: its actions and its switches (a check mark: „Hinweise zeigen“). */
const menuEntries = (root: Element | null): HTMLElement[] =>
  [...(root?.querySelectorAll<HTMLElement>('[role="menuitem"], [role="menuitemcheckbox"]') ?? [])].filter((el) => !(el as HTMLButtonElement).disabled);

/** What an entry of the menu does: the menu closes, the focus goes back to ☰, then `what` runs. */
export type MenuRun = (what: () => void) => () => void;

/**
 * ☰ at the left of the top bar and its list: the arrows move between the entries, Escape closes and
 * gives the focus back to the button, a click elsewhere closes. The entries are the layout's
 * (`children`, with `run` for each entry's click).
 */
export function FrameMenu({ label, children }: { label: string; children: (run: MenuRun) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (open) menuEntries(root.current)[0]?.focus();
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        button.current?.focus();
      } else if (root.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', away);
    };
  }, [open]);
  const run: MenuRun = (what) => () => {
    setOpen(false);
    button.current?.focus();
    what();
  };
  return (
    <div className="fr-menu" ref={root} data-frame-menu="">
      <button
        ref={button}
        type="button"
        className="fr-menu-knopf"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={T.menu.button}
        title={T.menu.button}
        onClick={() => setOpen(!open)}
      >
        <MenuSign />
      </button>
      {open ? (
        <div
          className="fr-menu-liste"
          role="menu"
          aria-label={label}
          onKeyDown={(e) => {
            const items = menuEntries(e.currentTarget);
            const i = items.indexOf(document.activeElement as HTMLElement);
            const to = e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowUp' ? i - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : null;
            if (to === null || items.length === 0) return;
            e.preventDefault();
            items[(to + items.length) % items.length]?.focus();
          }}
        >
          {children(run)}
        </div>
      ) : null}
    </div>
  );
}

/* ---------- a window the menu or a rail opens („Über …“) ---------- */

/** Where a window of the menu starts the first time: in the middle under the top bar, not over the whole frame. */
function menuWindowRect(w: number, h: number) {
  const vw = globalThis.innerWidth || 1280;
  const vh = globalThis.innerHeight || 800;
  const width = Math.min(w, vw - 32);
  return { x: Math.max(16, Math.round((vw - width) / 2)), y: 64, w: width, h: Math.min(h, Math.max(240, vh - 120)) };
}

/**
 * One window of the menu: the shared `WindowFrame` on its own (— □ ⧉ ✕), Escape closes it, the focus
 * goes in and back. `id` keys its remembered place (`lvs.window.<id>`).
 */
export function MenuWindowShell({ which, id, title, onClose, children }: { which: string; id: string; title: string; onClose: () => void; children: ReactNode }) {
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    holder.current?.querySelector<HTMLElement>('[data-window-close]')?.focus();
  }, []);
  return (
    <div
      ref={holder}
      data-frame-menu-window={which}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        onClose();
      }}
    >
      <WindowFrame id={id} title={title} onClose={onClose} initial={menuWindowRect(560, 440)}>
        {children}
      </WindowFrame>
    </div>
  );
}
