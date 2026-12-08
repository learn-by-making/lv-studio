/**
 * „Hinweise“ in the top bar of the frame, in two sections: one
 * button and, under it, the tasks of the open LV, then one section „Fehlende Werte“ with one line per
 * kind of missing value (`projectNoticesNow` in app-state collects and sorts them; nothing is judged
 * here). Only tasks are counted.
 *
 * - With tasks the button says „! n Hinweise“ („! 1 Hinweis“): the sign and the number together,
 *   never colour alone. Without, the word alone, quiet; the list then says so („Keine Hinweise.“).
 * - Missing values are not counted at the button. Their section carries its one name and no other
 *   heading or sentence; it is drawn only when the layout gives its words (`missingHead`, `missing`).
 * - A click opens the list under the button; Escape and a click outside close it (Escape gives the
 *   focus back to the button). Whether it was opened by the keyboard stands on the list
 *   (`data-opened-by="key"`), so the layout gives it no motion then.
 * - A notice whose source knows its place is a button: a click goes through `navigate` and closes the
 *   list. A notice without a place is plain text.
 *
 * - The list is the open Workflow's: its tasks, then its missing values. Work
 *   waiting in another Workflow of the LV (or the project) is never mixed in: below, one line per such
 *   Workflow with how many of its Stationen need work („3 in LV-Erstellung“, `otherWorkOf`), a click
 *   opens it. Drawn only when the layout gives its words (`others`); the button counts only the open
 *   Workflow's tasks.
 *
 * Like every shared part it writes no class, no colour and no word of its own: `data-notices` (with
 * `data-notices-empty` when there is no task), `data-notices-button`, `data-notices-sign`,
 * `data-notices-list`, `data-notice` with `data-kind`, `data-notices-count` (with a sign, in a rail), and inside a notice `data-notice-kind`,
 * `data-notice-text`, `data-notice-line`; the second section `data-notices-missing` with
 * `data-notices-missing-head` and one `data-missing` with `data-kind` per line; words from the layout
 * (`NoticesWords`). Where the list stands is geometry: `--notices-top` and `--notices-right` inline,
 * measured from the button.
 */
import {
  type MissingValue,
  type OtherWork,
  otherWorkOf,
  workflowTabsOf,
  type MissingValueKind,
  type ProjectNotice,
  type ProjectNoticeKind,
  type ProjectNotices,
  type RetiredNoticeKind,
  projectNoticesNow,
  useProjectFolder,
  useStack,
  useStore,
} from '@lv-studio/app-state';
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { navigate, useNavigation } from './frame.js';

/** The words of „Hinweise“, from the layout. */
export interface NoticesWords {
  /** The button without notices, and the list's accessible name. */
  button: string;
  /** „1 Hinweis“, „n Hinweise“: the button with notices. */
  count: (n: number) => string;
  /** The sign before the count („!“). */
  sign: string;
  /**
   * The short form for a narrow bar (optional): drawn beside the full words as `data-notices-short`,
   * hidden from a screen reader; the layout's CSS chooses which of the two is seen. The button's name
   * stays the full words.
   */
  short?: (n: number) => string;
  /** The tooltip of the button. */
  tip: (n: number) => string;
  /** The list without notices. */
  none: string;
  /**
   * The word for a kind of task — what to do — before the notice's text (`count` where the source
   * counts). `regeln` is optional, as not every layout has it; the retired kinds
   * (`nichtGeprueft`, `version`) are not asked for.
   */
  kind: Record<Exclude<ProjectNoticeKind, 'regeln'>, NoticeWord> & Partial<Record<'regeln' | RetiredNoticeKind, NoticeWord>>;
  /** After the first sentence behind a notice: how many more there are. */
  more: (n: number) => string;
  /** The tooltip of a notice that leads somewhere. */
  open: string;
  /** The one name of the second section („Fehlende Werte“). Absent: the section is not drawn. */
  missingHead?: string;
  /** One line per kind of missing value, with its count („5 Mengen“). */
  missing?: Record<MissingValueKind, (count: number) => string>;
  /**
   * The third section: work in the Workflows that are not open, one line each. Absent: the
   * section is not drawn. `line` is the line („3 in LV-Erstellung“), `tip` its tooltip.
   */
  others?: { head: string; line: (count: number, workflow: string) => string; tip: (count: number, workflow: string) => string };
}

/** The word for a kind of task, with the count where the source counts. */
export type NoticeWord = (count: number | undefined) => string;

const NONE: ProjectNotices = { tasks: [], missing: [] };

/** „Hinweise“ of the open LV (tasks and missing values), fresh whenever a source changes. */
export function useProjectNotices(): ProjectNotices {
  const report = useStore((s) => s.runReport);
  const workflow = useStore((s) => s.workflow);
  const fingerprints = useStore((s) => s.runFingerprints);
  const blockFiles = useStore((s) => s.blockFiles);
  const project = useStore((s) => s.project);
  const lastStand = useStore((s) => s.lastStand);
  const settings = useStore((s) => s.settings);
  const stack = useStack((s) => s.stack);
  const track = useStack((s) => s.activeTrack);
  const check = useProjectFolder((s) => s.check);
  const message = useProjectFolder((s) => s.message);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the sources are read inside `projectNoticesNow`; these say when to read again.
  return useMemo(
    () => projectNoticesNow(),
    [report, workflow, fingerprints, blockFiles, project, lastStand, settings, stack, track, check, message],
  );
}

/** One notice: the kind's word, the source's text, the first sentence behind it. */
function NoticeBody({ notice, words }: { notice: ProjectNotice; words: NoticesWords }) {
  const first = notice.lines?.[0];
  const rest = (notice.lines?.length ?? 0) - 1;
  return (
    <>
      <span data-notice-kind="">{words.kind[notice.kind]?.(notice.count) ?? ''}</span>
      {notice.text ? <span data-notice-text="">{notice.text}</span> : null}
      {first && first !== notice.text ? (
        <span data-notice-line="">
          {first}
          {rest > 0 ? ` ${words.more(rest)}` : ''}
        </span>
      ) : null}
    </>
  );
}

/** The second section: one line per kind of missing value, with its count; a line with a place leads there. */
function MissingValues({ list, words, go }: { list: MissingValue[]; words: NoticesWords; go: (target: MissingValue['target']) => void }) {
  const head = words.missingHead;
  const line = words.missing;
  if (!head || !line || list.length === 0) return null;
  return (
    <div data-notices-missing="" role="group" aria-label={head}>
      <p data-notices-missing-head="">{head}</p>
      <ul>
        {list.map((m) => (
          <li key={m.id} data-missing="" data-kind={m.kind}>
            {m.target ? (
              <button type="button" title={words.open} onClick={() => go(m.target)}>
                {line[m.kind](m.count)}
              </button>
            ) : (
              <div>{line[m.kind](m.count)}</div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Work in the Workflows that are not open: one line per Workflow of the tabs, from the navigation model. */
export function useOtherWork(): OtherWork[] {
  const nav = useNavigation();
  const stack = useStack((s) => s.stack);
  return useMemo(() => (nav ? otherWorkOf(workflowTabsOf(nav, stack)) : []), [nav, stack]);
}

/** The third section: one line per other Workflow with work; a click opens it. */
function OtherWorkflows({ list, words, go }: { list: OtherWork[]; words: NoticesWords; go: (target: OtherWork['target']) => void }) {
  const w = words.others;
  if (!w || list.length === 0) return null;
  return (
    <div data-notices-others="" role="group" aria-label={w.head}>
      <p data-notices-others-head="">{w.head}</p>
      <ul>
        {list.map((o) => (
          <li key={o.track} data-notices-other={o.track}>
            <button type="button" title={w.tip(o.count, o.label)} onClick={() => go(o.target)}>
              {w.line(o.count, o.label)}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Notices({
  words,
  icon,
  opens = 'below',
}: {
  words: NoticesWords;
  /**
   * A sign before the words (an inline SVG): the button then stands in a side rail — the sign, the
   * words beside it (the layout's CSS shows them only in an open rail) and, with tasks, their number
   * (`data-notices-count`).
   */
  icon?: ReactNode;
  /** Where the list opens: under the button (default), or beside it towards the middle, its top at the button's (a rail at the right). */
  opens?: 'below' | 'beside';
}) {
  const { tasks: list, missing } = useProjectNotices() ?? NONE;
  const others = useOtherWork();
  const [open, setOpen] = useState<null | 'key' | 'pointer'>(null);
  const [place, setPlace] = useState<{ top: number; right: number } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const n = list.length;

  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => {
      if (e instanceof KeyboardEvent) {
        if (e.key !== 'Escape') return;
        button.current?.focus();
      } else if (root.current?.contains(e.target as Node)) return;
      setOpen(null);
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', away);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', away);
    };
  }, [open]);

  const toggle = (by: 'key' | 'pointer') => {
    if (open) return setOpen(null);
    const r = button.current?.getBoundingClientRect();
    const vw = globalThis.innerWidth || 0;
    setPlace(
      r
        ? opens === 'beside'
          ? { top: Math.round(r.top), right: Math.max(8, Math.round(vw - r.left + 6)) }
          : { top: Math.round(r.bottom + 6), right: Math.max(8, Math.round(vw - r.right)) }
        : null,
    );
    setOpen(by);
  };
  const go = (target: ProjectNotice['target']) => {
    if (!target) return;
    setOpen(null);
    navigate(target);
  };
  const style = place
    ? ({
        '--notices-top': `${place.top}px`,
        '--notices-right': `${place.right}px`,
      } as CSSProperties)
    : undefined;

  return (
    <div ref={root} data-notices="" data-notices-empty={n === 0 ? '' : undefined}>
      <button
        ref={button}
        type="button"
        data-notices-button=""
        aria-haspopup="true"
        aria-expanded={open !== null}
        aria-label={icon ? (n > 0 ? words.count(n) : words.button) : undefined}
        title={icon ? undefined : words.tip(n)}
        // A click from the keyboard (Enter, Space) has no pointer detail: the list opens without motion.
        onClick={(e) => toggle(e.detail === 0 ? 'key' : 'pointer')}
      >
        {icon ? (
          <>
            {icon}
            <span data-notices-word="">{n > 0 ? words.count(n) : words.button}</span>
            {n > 0 ? (
              <span data-notices-count="" aria-hidden="true">
                {n}
              </span>
            ) : null}
          </>
        ) : n > 0 ? (
          <>
            <span data-notices-sign="" aria-hidden="true">
              {words.sign}
            </span>
            <span data-notices-word="">{words.count(n)}</span>
          </>
        ) : words.short ? (
          <span data-notices-word="">{words.button}</span>
        ) : (
          words.button
        )}
        {words.short && !icon ? (
          <span data-notices-short="" aria-hidden="true">
            {words.short(n)}
          </span>
        ) : null}
      </button>
      {open ? (
        <div
          data-notices-list=""
          data-opened-by={open}
          role="group"
          aria-label={words.button}
          style={style}
        >
          {n === 0 ? (
            <p data-notices-none="">{words.none}</p>
          ) : (
            <ul>
              {list.map((x) => (
                <li key={x.id} data-notice="" data-kind={x.kind}>
                  {x.target ? (
                    <button type="button" title={words.open} onClick={() => go(x.target)}>
                      <NoticeBody notice={x} words={words} />
                    </button>
                  ) : (
                    <div>
                      <NoticeBody notice={x} words={words} />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
          <MissingValues list={missing} words={words} go={go} />
          <OtherWorkflows list={others} words={words} go={go} />
        </div>
      ) : null}
    </div>
  );
}
