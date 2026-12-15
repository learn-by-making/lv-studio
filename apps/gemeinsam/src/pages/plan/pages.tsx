/**
 * The PDF's pages as small pictures (and their editing, PW10, and names from the title block, PW11: each page's name
 * stands beside its number, „Seiten benennen …“ opens `PlanPageNames`), its own bookmarks, and the search in its text — the
 * windows „Seiten“, „Lesezeichen“ and „Suche“ of the standalone tool (LV-Studio shows pages and search in a
 * column beside the plan). A click shows the page (and marks a hit on it). Shared parts: no class, no
 * colour, no word of their own. The page on screen is marked by `aria-current` and drawn framed with
 * its number in bold, never by colour alone.
 */
import { isIdentityPlan, pageNameOf, planChanges, planOf, redactionReleased, splitKey } from '@lv-studio/plaene';
import { type DragEvent, type KeyboardEvent, type ReactNode, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Bar, Button, Note, SearchField, Tree, TreeRow } from '../../controls/kit.js';
import { Explain, useWarn } from './explain.js';
import { bookmarkCuts, extractChosenPages, type PagesWritten, savePagesAs, splitPagesAtBookmarks, splitPagesEvery } from './file.js';
import { PlanPageNames } from './page-names.js';
import { PlanRecognition } from './recognition.js';
import { type PlanBookmark, type PlanSession, type PlanState, usePlan } from './session.js';

/** The width of a page's picture, in CSS pixels. */
const THUMB_PX = 120;

/**
 * One page's picture, drawn once when it is due (one page after the other, not all at once), from the document it
 * comes from and with the turn the working copy gives it on top of its own `/Rotate`.
 */
function Thumb({ source, page, turn, due, onDrawn }: { source: PlanSession; page: number; turn: number; due: boolean; onDrawn: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const doc = usePlan(source, (s) => s.doc) ?? null;
  const done = useRef(false);
  const drawnRef = useRef(onDrawn);
  drawnRef.current = onDrawn;
  useEffect(() => {
    if (!doc) source.open();
  }, [doc, source]);
  useEffect(() => {
    if (!doc || !due || done.current) return;
    done.current = true;
    let gone = false;
    let finished = false;
    void (async () => {
      try {
        const p = await doc.getPage(page);
        const rotation = ((((p as { rotate?: number }).rotate ?? 0) + turn) % 360 + 360) % 360;
        const v1 = p.getViewport({ scale: 1, rotation });
        const scale = THUMB_PX / (v1.width || THUMB_PX);
        if (!gone) setSize({ w: THUMB_PX, h: Math.round((v1.height || THUMB_PX) * scale) });
        const c = canvas.current;
        if (c && !gone) {
          const density = window.devicePixelRatio || 1;
          const v = p.getViewport({ scale: scale * density, rotation });
          c.width = Math.max(1, Math.floor(v.width));
          c.height = Math.max(1, Math.floor(v.height));
          await p.render({ canvas: c, viewport: v }).promise;
        }
        finished = !gone;
      } catch {
        /* a page that does not draw stays an empty frame with its number */
        finished = true;
      } finally {
        drawnRef.current();
      }
    })();
    return () => {
      gone = true;
      // left before its picture was drawn (the document read anew, the page turned): the next run draws it, never an empty frame (PF)
      if (!finished) done.current = false;
    };
  }, [doc, page, turn, due]);
  return <canvas ref={canvas} data-plan-thumb-picture="" style={size ? { width: size.w, height: size.h } : undefined} />;
}

/** Wait until `s` is open (its pages known) or failed; `true` when open. */
function whenOpen(s: PlanSession): Promise<boolean> {
  s.open();
  return new Promise((resolve) => {
    const check = () => {
      const st = s.get();
      if (st.doc || st.error) {
        stop();
        resolve(st.doc !== null);
        return true;
      }
      return false;
    };
    const stop = s.subscribe(() => void check());
    check();
  });
}

type Panel = 'einfuegen' | 'zusammenfuehren' | 'teilen' | null;

const NO_OWNER = () => () => undefined;

/** The other PDFs open beside `session` (the desk's), drawn again when one is opened or closed. */
function useOtherDocuments(session: PlanSession | null): PlanSession[] {
  useSyncExternalStore(
    session ? session.subscribeOwner : NO_OWNER,
    () => (session ? session.documents().map((d) => d.id).join('|') : ''),
    () => '',
  );
  return session ? session.documents().filter((d) => d.id !== session.id) : [];
}

/** An open PDF in words with its pages, opened when it is shown so its pages are known. */
function DocumentWords({ doc }: { doc: PlanSession }) {
  const { texts } = useDesign();
  const pages = usePlan(doc, (s) => s.pages) ?? 0;
  useEffect(() => doc.open(), [doc]);
  return <>{texts.planviewer.pagesEdit.insertOpen(doc.name, pages)}</>;
}

/**
 * „Seiten“ (PW10): the pages of the working copy as pictures, to choose (click, Shift-click, Ctrl-click; the arrows,
 * Shift+arrows, Space), turn, delete, move (drag with a drop line, or Alt+arrow), take out, insert another PDF,
 * merge open PDFs, split, and write as a new PDF („Speichern als …“). Everything acts on the working copy (the
 * session's `pagePlan`, in the undo history); the open PDF is never changed. A click on one of the PDF's own pages
 * also shows it on the plan, as before. A page chosen is marked by `aria-selected`, a ✓ and its frame, never by
 * colour alone; the page on screen by `aria-current` and its bold number.
 */
export function PlanPages({ session }: { session: PlanSession | null }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer;
  const e = t.pagesEdit;
  const st = usePlan(session, (s) => s);
  const [drawnUpTo, setDrawnUpTo] = useState(1);
  const [panel, setPanel] = useState<Panel>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [result, setResult] = useState<PagesWritten | null>(null);
  const [dropAt, setDropAt] = useState<number | null>(null);
  const [every, setEvery] = useState(1);
  const [mergeChoice, setMergeChoice] = useState<readonly string[]>([]);
  const anchor = useRef<number | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const otherDocs = useOtherDocuments(session);
  if (!session || !st) return <Note>{t.noDocument}</Note>;
  if (!st.doc) return <Note>{st.error ?? t.loads}</Note>;
  const plan = planOf(st.history.present, session.id, st.pages);
  const chosen = new Set(st.pageSelection);
  const cursor = st.pageCursor;
  const writing = st.writingPages;
  const ask = (q: string) => (services.confirm ? services.confirm(q) : globalThis.confirm?.(q) === true);
  const tell = (s: string | null, written: PagesWritten | null = null) => {
    setSaid(s);
    setResult(written);
    if (s) services.reportMessage(s);
  };
  const ownFirst = new Map<number, number>();
  plan.forEach((p, i) => {
    if (p.doc === session.id && !ownFirst.has(p.page)) ownFirst.set(p.page, i);
  });
  const show = (i: number) => {
    const p = plan[i];
    if (p && p.doc === session.id) session.goPage(p.page);
  };
  const choose = (positions: readonly number[], at: number | null) => {
    session.choosePages(positions, at);
    if (at !== null) show(at);
  };
  const range = (a: number, b: number) => Array.from({ length: Math.abs(b - a) + 1 }, (_, k) => Math.min(a, b) + k);
  const click = (i: number, ev: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    if (ev.shiftKey && anchor.current !== null) choose(range(anchor.current, i), i);
    else if (ev.ctrlKey || ev.metaKey) {
      anchor.current = i;
      session.choosePages(chosen.has(i) ? st.pageSelection.filter((x) => x !== i) : [...st.pageSelection, i], i);
    } else {
      anchor.current = i;
      choose([i], i);
    }
  };
  const remove = () => {
    if (st.pageSelection.length === 0) return;
    const items = e.items(session.leavingWithPages());
    if (items !== '' && !ask(e.deleteAsk(st.pageSelection.length, items))) return;
    session.deletePages();
    tell(null);
  };
  const onKeyDown = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (plan.length === 0) return;
    const k = ev.key;
    const at = cursor ?? -1;
    // a key the list answers is its own: neither the page scrolls nor a host's shortcut sees it
    const done = () => {
      ev.preventDefault();
      ev.stopPropagation();
    };
    const step = k === 'ArrowDown' || k === 'ArrowRight' ? 1 : k === 'ArrowUp' || k === 'ArrowLeft' ? -1 : 0;
    if (step !== 0 && ev.altKey) {
      done();
      if (st.pageSelection.length > 0) session.nudgePages(step as -1 | 1);
      return;
    }
    const target = step !== 0 ? Math.max(0, Math.min(plan.length - 1, at + step)) : k === 'Home' ? 0 : k === 'End' ? plan.length - 1 : null;
    if (target !== null) {
      done();
      if (ev.shiftKey) {
        anchor.current ??= at >= 0 ? at : target;
        choose(range(anchor.current, target), target);
      } else if (ev.ctrlKey || ev.metaKey) session.choosePages(st.pageSelection, target);
      else {
        anchor.current = target;
        choose([target], target);
      }
      return;
    }
    if (k === ' ' && at >= 0) {
      done();
      anchor.current = at;
      session.choosePages(chosen.has(at) ? st.pageSelection.filter((x) => x !== at) : [...st.pageSelection, at], at);
    } else if (k === 'Enter' && at >= 0) {
      done();
      show(at);
    } else if ((k === 'Delete' || k === 'Backspace') && st.pageSelection.length > 0) {
      done();
      remove();
    } else if ((ev.ctrlKey || ev.metaKey) && k.toLowerCase() === 'a') {
      done();
      session.choosePages(
        plan.map((_, i) => i),
        at >= 0 ? at : 0,
      );
    }
  };
  // dragging: the chosen pages (or the one taken, when it is not chosen) go before the page under the pointer's half
  const dragStart = (i: number, ev: DragEvent<HTMLDivElement>) => {
    if (!chosen.has(i)) {
      anchor.current = i;
      session.choosePages([i], i);
    }
    ev.dataTransfer?.setData('text/plain', String(i + 1));
    if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
  };
  const dragOver = (i: number, ev: DragEvent<HTMLDivElement>) => {
    ev.preventDefault();
    const r = ev.currentTarget.getBoundingClientRect();
    const before = r.height > 0 && ev.clientY > r.top + r.height / 2 ? i + 1 : i;
    if (before !== dropAt) setDropAt(before);
  };
  const drop = (ev: DragEvent<HTMLDivElement>) => {
    ev.preventDefault();
    if (dropAt !== null) session.movePagesTo(dropAt);
    setDropAt(null);
  };
  const after = cursor !== null && st.pageSelection.length > 0 ? cursor + 1 : plan.length;
  const insertFile = () =>
    services.chooseFile('.pdf,application/pdf', (f) => {
      if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') {
        tell(e.notPdf(f.name));
        return;
      }
      void f.arrayBuffer().then(async (buf) => {
        const s = session.openBeside(f.name, new Uint8Array(buf));
        if (!s) {
          tell(e.insertNoHost);
          return;
        }
        if (!(await whenOpen(s))) {
          tell(s.get().error ?? e.notOpenYet(f.name));
          return;
        }
        if (session.insertDocuments([s.id], after).length > 0) tell(e.inserted(f.name, s.get().pages));
        setPanel(null);
      });
    });
  const insertOpen = (d: PlanSession) => {
    if (session.insertDocuments([d.id], after).length === 0) tell(e.notOpenYet(d.name));
    else {
      tell(e.inserted(d.name, d.get().pages));
      setPanel(null);
    }
  };
  const mergeNow = () => {
    const done = session.insertDocuments(mergeChoice, plan.length);
    const names = done.map((id) => session.sourceSession(id)?.name ?? id);
    tell(names.length > 0 ? e.merged(names) : e.mergeNone);
    if (names.length > 0) setPanel(null);
  };
  const splitAtBookmarks = () =>
    void bookmarkCuts(session).then((cuts) => {
      if (cuts.length === 0) tell(e.splitNoBookmarks);
      else void splitPagesAtBookmarks(session, cuts, e).then((s) => tell(s));
    });
  const changes = planChanges(plan, session.id, st.pages);
  const identity = isIdentityPlan(plan, session.id, st.pages);
  const savedName = st.pagesSaved && st.pagesSaved.plan === plan ? st.pagesSaved.name : null;
  const line = identity && !savedName ? e.unchanged : e.changes(changes, savedName);
  const none = st.pageSelection.length === 0;
  const optionId = (i: number) => `${session.id}-seite-${i}`;
  const parts = Math.ceil(plan.length / Math.max(1, every));
  return (
    <div data-plan-pages-edit="" data-tip-anchor="seiten-bearbeiten">
      <Bar data={{ 'data-plan-pages-bar': '' }}>
        <span role="group" aria-label={e.actions} data-plan-pages-actions="">
          <Button small disabled={none} label={e.turnLeftTip} onClick={() => session.turnPages(-90)} data={{ 'data-plan-pages-action': 'links' }}>
            {e.turnLeft}
          </Button>
          <Button small disabled={none} label={e.turnRightTip} onClick={() => session.turnPages(90)} data={{ 'data-plan-pages-action': 'rechts' }}>
            {e.turnRight}
          </Button>
          <Button small disabled={none} label={e.deleteTip} onClick={remove} data={{ 'data-plan-pages-action': 'loeschen' }}>
            {e.delete}
          </Button>
          <Button small disabled={none || writing} label={e.extractTip} onClick={() => void extractChosenPages(session, e).then((s) => tell(s))} data={{ 'data-plan-pages-action': 'herausnehmen' }}>
            {e.extract}
          </Button>
          <Button small pressed={panel === 'einfuegen'} label={e.insertTip} onClick={() => setPanel(panel === 'einfuegen' ? null : 'einfuegen')} data={{ 'data-plan-pages-action': 'einfuegen' }}>
            {e.insert}
          </Button>
          <Button small pressed={panel === 'zusammenfuehren'} label={e.mergeTip} onClick={() => setPanel(panel === 'zusammenfuehren' ? null : 'zusammenfuehren')} data={{ 'data-plan-pages-action': 'zusammenfuehren' }}>
            {e.merge}
          </Button>
          <Button small pressed={panel === 'teilen'} disabled={writing} label={e.splitTip} onClick={() => setPanel(panel === 'teilen' ? null : 'teilen')} data={{ 'data-plan-pages-action': 'teilen' }}>
            {e.split}
          </Button>
          <Button small pressed={st.naming !== null} label={e.nameTip} onClick={() => (st.naming ? session.endNaming() : session.startNaming())} data={{ 'data-plan-pages-action': 'benennen' }}>
            {e.name}
          </Button>
          <Button small kind="primary" disabled={writing || plan.length === 0} label={e.saveAsTip} onClick={() => void savePagesAs(session, e).then((r) => tell(r.said, r.written))} data={{ 'data-plan-pages-action': 'speichern-als' }}>
            {writing ? e.writing : e.saveAs}
          </Button>
          <Button small kind="link" disabled={identity} label={e.resetTip} onClick={() => session.resetPages()} data={{ 'data-plan-pages-action': 'verwerfen' }}>
            {e.reset}
          </Button>
        </span>
      </Bar>
      {panel === 'einfuegen' ? (
        <div data-plan-pages-panel="einfuegen" role="group" aria-label={e.insert}>
          <b>{e.insertWhere(after === plan.length ? null : after)}</b>
          {otherDocs.map((d) => (
            <Button key={d.id} small onClick={() => insertOpen(d)} data={{ 'data-plan-pages-insert': d.name }}>
              <DocumentWords doc={d} />
            </Button>
          ))}
          <Button small label={e.insertFileTip} onClick={insertFile} data={{ 'data-plan-pages-insert-file': '' }}>
            {e.insertFile}
          </Button>
        </div>
      ) : null}
      {panel === 'zusammenfuehren' ? (
        <div data-plan-pages-panel="zusammenfuehren" role="group" aria-label={e.mergeHead}>
          <b>{e.mergeHead}</b>
          {otherDocs.length === 0 ? <Note>{e.mergeNone}</Note> : null}
          {otherDocs.map((d) => (
            <label key={d.id} data-plan-input="">
              <input
                type="checkbox"
                checked={mergeChoice.includes(d.id)}
                onChange={(ev) => setMergeChoice(ev.target.checked ? [...mergeChoice, d.id] : mergeChoice.filter((x) => x !== d.id))}
                data-plan-pages-merge={d.name}
              />
              <span>
                <DocumentWords doc={d} />
              </span>
            </label>
          ))}
          <Button small disabled={mergeChoice.length === 0} onClick={mergeNow} data={{ 'data-plan-pages-merge-now': '' }}>
            {e.mergeNow}
          </Button>
        </div>
      ) : null}
      {panel === 'teilen' ? (
        <div data-plan-pages-panel="teilen" role="group" aria-label={e.split}>
          <label data-plan-input="">
            <span>{e.splitEvery}</span>
            <input type="number" min={1} max={Math.max(1, plan.length)} value={every} onChange={(ev) => setEvery(Math.max(1, Math.floor(Number(ev.target.value) || 1)))} data-plan-pages-every="" />
            <span>{e.splitEveryUnit}</span>
          </label>
          <Button small disabled={writing} label={e.splitEveryTip(every, parts)} onClick={() => void splitPagesEvery(session, every, e).then((s) => tell(s))} data={{ 'data-plan-pages-split': 'n' }}>
            {e.splitEveryNow}
          </Button>
          <Button small disabled={writing || (st.bookmarks ?? []).length === 0} label={e.splitBookmarksTip} onClick={splitAtBookmarks} data={{ 'data-plan-pages-split': 'lesezeichen' }}>
            {e.splitBookmarks}
          </Button>
          <Explain text={e.splitDownloads} />
        </div>
      ) : null}
      <PlanPageNames session={session} />
      <PlanRecognition session={session} />
      <div
        ref={list}
        role="listbox"
        aria-multiselectable="true"
        aria-label={e.list}
        title={e.listTip}
        tabIndex={0}
        aria-activedescendant={cursor !== null && cursor < plan.length ? optionId(cursor) : undefined}
        onKeyDown={onKeyDown}
        onDragLeave={(ev) => {
          if (!list.current?.contains(ev.relatedTarget as Node | null)) setDropAt(null);
        }}
        data-plan-pages=""
      >
        {plan.map((p, i) => {
          const own = p.doc === session.id;
          const current = own && p.page === st.page && ownFirst.get(p.page) === i;
          const source = own ? null : (session.sourceSession(p.doc) ?? null);
          // a page of its own file names no former place (the maintainer, 14 Dec 2026: no „war S. …“); a page of another PDF says where it comes from
          const where = own ? null : e.fromOther(source?.name ?? p.doc, p.page);
          const isChosen = chosen.has(i);
          // its name (PW11) from its own document: it follows the page wherever it stands
          const name = p.name ?? pageNameOf(own ? st.history.present : source?.markings, p.page);
          return (
            // biome-ignore lint/a11y/useKeyWithClickEvents: the keys are the listbox's (arrows, Shift, Space, Alt+arrow, Entf), which holds the focus and names the page by aria-activedescendant
            <div
              key={`${i}-${p.doc}-${p.page}`}
              id={optionId(i)}
              role="option"
              tabIndex={-1}
              aria-selected={isChosen}
              aria-current={current ? 'page' : undefined}
              aria-label={e.pageOption(i + 1, where, p.turn, isChosen, name)}
              title={name ? `${t.pageLabel(i + 1)} · ${name}` : t.pageLabel(i + 1)}
              draggable
              data-plan-page={i + 1}
              data-plan-page-current={current ? '' : undefined}
              data-plan-page-selected={isChosen ? '' : undefined}
              data-plan-page-cursor={cursor === i ? '' : undefined}
              data-plan-drop={dropAt === i ? 'vor' : dropAt === plan.length && i === plan.length - 1 ? 'nach' : undefined}
              onClick={(ev) => click(i, ev)}
              onDragStart={(ev) => dragStart(i, ev)}
              onDragOver={(ev) => dragOver(i, ev)}
              onDrop={drop}
              onDragEnd={() => setDropAt(null)}
            >
              {source || own ? <Thumb key={`${p.doc}-${p.page}-${p.turn}`} source={source ?? session} page={p.page} turn={p.turn} due={i + 1 <= drawnUpTo} onDrawn={() => setDrawnUpTo((n) => Math.max(n, i + 2))} /> : null}
              <span data-plan-page-number="">
                {isChosen ? `${e.chosenSign} ` : ''}
                {i + 1}
              </span>
              {name ? <span data-plan-page-name="">{name}</span> : null}
              {where || p.turn ? (
                <span data-plan-page-source="">
                  {[where, p.turn ? e.turned(p.turn) : null].filter((x) => x !== null).join(' · ')}
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
      <Note data={{ 'data-plan-pages-changes': identity && !savedName ? 'gleich' : 'geaendert' }}>
        {line}
        {st.pageSelection.length > 0 ? ` ${e.chosen(st.pageSelection.length)}.` : ''}
      </Note>
      {said ? (
        <p data-plan-pages-said="" role="status">
          {said}
          {result ? (
            <Button small kind="link" label={e.openResultTip} onClick={() => session.openShown(result.name, result.bytes, result.markings) && setResult(null)} data={{ 'data-plan-pages-open-result': '' }}>
              {e.openResult}
            </Button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
}

/** The working copy differs from the file: a notice over the plan, in words (the plan shows the file as opened). */
export function PlanPagesNotice({ session }: { session: PlanSession }) {
  const { texts } = useDesign();
  const e = texts.planviewer.pagesEdit;
  const plan = usePlan(session, (s) => s.history.present.pagePlan);
  const pages = usePlan(session, (s) => s.pages) ?? 0;
  const saved = usePlan(session, (s) => s.pagesSaved);
  if (!plan) return null;
  const savedName = saved && saved.plan === plan ? saved.name : null;
  return (
    <Note data={{ 'data-plan-pages-notice': '' }}>
      {e.notice(e.changes(planChanges(plan, session.id, pages), savedName))}
      <Explain text={e.noticeTip} />
    </Note>
  );
}

function BookmarkRows({ session, items, depth, said }: { session: PlanSession; items: readonly PlanBookmark[]; depth: number; said: (s: string | null) => void }): ReactNode {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const [open, setOpen] = useState<Record<number, boolean>>({});
  return items.map((b, i) => {
    const isOpen = open[i] ?? depth === 1;
    const go = () =>
      void session.bookmarkPage(b).then((p) => {
        if (p === null) said(t.bookmarkNoPage(b.title));
        else {
          said(null);
          session.goPage(p);
        }
      });
    return (
      <div key={`${depth}-${i}`} role="listitem">
        <TreeRow
          item={false}
          depth={depth}
          {...(b.items.length > 0 ? { open: isOpen, onToggle: () => setOpen({ ...open, [i]: !isOpen }), toggleLabel: isOpen ? t.close_(b.title) : t.open_(b.title) } : {})}
          onOpen={go}
          labelData={{ 'data-plan-bookmark': b.title }}
          hint={b.title}
        >
          {b.title}
        </TreeRow>
        {isOpen && b.items.length > 0 ? (
          <div role="list">
            <BookmarkRows session={session} items={b.items} depth={depth + 1} said={said} />
          </div>
        ) : null}
      </div>
    );
  });
}

export function PlanBookmarks({ session }: { session: PlanSession | null }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const bookmarks = usePlan(session, (s) => s.bookmarks);
  const error = usePlan(session, (s) => s.error);
  // a bookmark without a page of this PDF: a notice that pops up (PF)
  const warn = useWarn();
  if (!session) return <Note>{t.noDocument}</Note>;
  if (!bookmarks) return <Note>{error ?? t.readingBookmarks}</Note>;
  if (bookmarks.length === 0) return <Note data={{ 'data-plan-no-bookmarks': '' }}>{t.noBookmarks}</Note>;
  return (
    <div data-plan-bookmarks="">
      <Tree label={t.bookmarks}>
        <BookmarkRows session={session} items={bookmarks} depth={1} said={(s) => s && warn(s)} />
      </Tree>
    </div>
  );
}

/**
 * The one search (PW12): the same matching and sources as the redaction (text runs, across runs and in reading order;
 * annotations; drawn text the runs do not hold), a hit shown on the plan by a click; a hit in an annotation or one the
 * tool cannot show is listed with its page and says so. „Alle Treffer schwärzen“ is offered whenever there is a hit and
 * marks the term on every page (checked in the whole new file afterwards); a hit's own „Schwärzen“ marks only that
 * place, as an area. No hit: the words say what the search cannot find. Pages whose text holds characters the search
 * cannot read (a font's letters not mapped) are named. While „Schwärzen“ is not released (`redactionReleased`) none of
 * its buttons shows: one quiet line „in Vorbereitung“ stands where they would be.
 */
export function PlanSearch({ session, focus = false }: { session: PlanSession | null; focus?: boolean }) {
  const { texts, services } = useDesign();
  const t = texts.planviewer;
  const search = usePlan(session, (s) => s.search) as PlanState['search'] | undefined;
  const doc = usePlan(session, (s) => s.doc);
  const waved = (usePlan(session, (s) => s.redact.waved) ?? {}) as Readonly<Record<string, boolean>>;
  const [said, setSaid] = useState<string | null>(null);
  if (!session || !search) return <Note>{t.noDocument}</Note>;
  // „Schwärzen“ released (`redactionReleased`): else no button of it, one line instead
  const released = redactionReleased();
  const markAll = () => {
    const term = search.query;
    void session.markTermHits(term).then((n) => {
      const s = n === 'zu-kurz' ? t.redact.hitsTooShort(term.trim()) : t.redact.hitsMarked(term.trim(), n);
      setSaid(s);
      services.reportMessage(s);
    });
  };
  const pages = [...new Set(search.hits.map((h) => h.page))];
  const answer = (() => {
    if (!doc) return t.loads;
    if (search.query.trim() === '') return null;
    if (search.reading) return search.progress ? t.searchReadingPages(search.progress.done, search.progress.of) : t.searchReading;
    if (search.hits.length > 0) return null;
    return search.noText ? t.searchNoText : t.searchNone(search.query.trim());
  })();
  // nothing found: what the search cannot find, and (without the host's recognition) which file reads scans, as tips (PF)
  const none = !!doc && !search.reading && search.query.trim() !== '' && search.hits.length === 0;
  return (
    <div data-plan-search="">
      <SearchField
        label={t.searchField}
        placeholder={t.searchStart}
        value={search.query}
        focus={focus}
        onChange={(q) => void session.search(q)}
        onEscape={() => void session.search('')}
        count={search.hits.length > 0 ? t.searchHits(search.hits.length) : undefined}
      />
      {answer ? (
        <Note>
          {answer}
          {none ? <Explain text={t.searchNoneLimit} data={{ 'data-plan-search-limits': '' }} /> : null}
          {/* PW15: without the host's recognition, which file reads scans; with it, the window „Seiten“ offers it */}
          {none && search.noText && !session.recognitionCapability() ? <Explain text={t.recognition.elsewhere} data={{ 'data-plan-recognition-elsewhere': '' }} /> : null}
        </Note>
      ) : null}
      {search.hits.some((h) => h.erkannt) ? (
        <Note data={{ 'data-plan-search-recognised': '' }}>
          {t.recognition.pageMark}
          <Explain text={t.recognition.limits} />
        </Note>
      ) : null}
      {/* fifth review: pages whose text holds characters the search cannot read — a term may stand there unfound */}
      {!search.reading && search.query.trim() !== '' && (search.unreadable ?? []).length > 0 ? <Note data={{ 'data-plan-search-unreadable': '' }}>{t.redact.uncheckedChars(search.unreadable ?? [])}</Note> : null}
      {search.hits.length > 0 && released ? (
        <Bar data={{ 'data-plan-search-redact': '' }}>
          <Button small label={t.redact.hitsAllTip} onClick={markAll} data={{ 'data-plan-redact-hits': '' }}>
            {t.redact.hitsAll}
          </Button>
        </Bar>
      ) : null}
      {/* not released: one quiet line where the buttons of „Schwärzen“ would be */}
      {search.hits.length > 0 && !released ? <Note data={{ 'data-plan-search-redact-preparing': '' }}>{t.redact.inPreparation}</Note> : null}
      {said ? <Note data={{ 'data-plan-redact-hits-said': '' }}>{said}</Note> : null}
      {!search.reading && (search.split ?? []).length > 0 ? (
        <ul data-plan-search-split="" aria-label={t.redact.splitTitle}>
          {(search.split ?? []).map((sp) => (
            <li key={sp.page} data-plan-search-split-page={sp.page}>
              <Button small kind="link" label={t.redact.showTip} onClick={() => session.goPage(sp.page)} data={{ 'data-plan-search-split-show': String(sp.page) }}>
                {t.redact.splitHead(sp.page, sp.term, sp.words)}
              </Button>{' '}
              <span>{t.redact.splitWords(sp.words)}</span>{' '}
              {released ? (
                <>
                  <Button
                    small
                    label={t.redact.splitMarkTip}
                    onClick={() =>
                      void session.markWordsSingly(sp.page, sp.words).then((k) => {
                        const s = t.redact.splitMarked(sp.page, k);
                        setSaid(s);
                        services.reportMessage(s);
                      })
                    }
                    data={{ 'data-plan-search-split-mark': String(sp.page) }}
                  >
                    {t.redact.splitMark}
                  </Button>
                  <label data-plan-input="" title={t.redact.splitNotMeantTip}>
                    <input type="checkbox" checked={waved[splitKey(sp.page, sp.term)] === true} onChange={(ev) => session.waveSplit(splitKey(sp.page, sp.term), ev.target.checked)} data-plan-search-split-wave={String(sp.page)} />
                    <span>{t.redact.splitNotMeant}</span>
                  </label>
                </>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {search.hits.length > 0 ? (
        <Tree label={t.searchHits(search.hits.length)}>
          {pages.map((p) => (
            <div key={p} role="listitem">
              <TreeRow item={false} head depth={1}>
                {t.pageLabel(p)}
              </TreeRow>
              {search.hits.map((h, i) =>
                h.page === p ? (
                  <TreeRow
                    key={i}
                    item={false}
                    depth={2}
                    current={search.current === i}
                    onOpen={() => session.showHit(i)}
                    labelData={{ 'data-plan-hit-row': String(i), ...(h.how && h.how !== 'text' ? { 'data-plan-hit-where': h.how } : {}), ...(h.erkannt ? { 'data-plan-hit-recognised': '' } : {}) }}
                    hint={h.how && h.how !== 'text' ? [h.snippet, t.redact.hitWhere[h.how]].filter((x) => x).join(' · ') : h.erkannt ? `${h.snippet} · ${t.recognition.mark}` : h.snippet}
                    meta={
                      h.box && released ? (
                        <Button small kind="link" label={t.redact.hitOneTip} onClick={() => session.markHit(i)} data={{ 'data-plan-redact-hit': String(i) }}>
                          {t.redact.hitOne}
                        </Button>
                      ) : undefined
                    }
                  >
                    {h.how && h.how !== 'text' ? [h.snippet, t.redact.hitWhere[h.how]].filter((x) => x).join(' · ') : h.erkannt ? `${h.snippet} · ${t.recognition.mark}` : h.snippet}
                  </TreeRow>
                ) : null,
              )}
            </div>
          ))}
        </Tree>
      ) : null}
    </div>
  );
}
