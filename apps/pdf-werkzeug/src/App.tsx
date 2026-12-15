/**
 * Das PDF-Werkzeug von LV-Studio, eigenständig, im Rahmen von LV-Studio (`ToolFrame`), nach
 * `EigenstaendigPDFPlan` und `EigenstaendigPDFKommentar`: jede geöffnete PDF ein Tab in der Kopfleiste;
 * links „Seiten“, „Lesezeichen“ und „Ablage“; in der Mitte die Leiste, die Werkzeuge und der Plan;
 * darunter das Fenster „Markierungen“; rechts „Eigenschaften“, „Gliederung“ (Ebenen), „Kommentare“,
 * „Suche“ und „Werkzeugkasten“ (gemerkt in diesem Browser). Der Modus „Kommentieren“ zeigt „Kommentare“. Alles sind die gemeinsamen Teile der Plan- und
 * Kommentaransicht (`@lv-studio/gemeinsam/plan`), die LV-Studio genauso zeigt.
 *
 * Rückgängig, Wiederholen und Speichern stehen in der Kopfleiste (Strg+Z, Strg+Y, Strg+S); gespeichert
 * wird eine Markierungsdatei neben der PDF (Markierungen und Kommentare), geladen mit „Markierungen laden …“ im Menü ☰. Vor dem
 * Schließen des Tabs fragt der Browser nur, solange es Ungespeichertes gibt. Nichts verlässt den Rechner.
 *
 * Tipps: beim ersten Öffnen an, ein Kasten neben dem, was er erklärt (`PlanTipBox`, auf der leeren Seite die
 * Starttipps); der Schalter „Tipps“ steht in der Kopfleiste, mit und ohne PDF. Gemerkt in diesem Browser.
 */
import { fileDialog } from '@lv-studio/gemeinsam/design-plain';
import { Note } from '@lv-studio/gemeinsam/kit';
import { TipBox, TipsSwitch } from '@lv-studio/gemeinsam/tips';
import {
  BookmarkSign,
  CommentsSign,
  EXAMPLE_PAGES_COUNT,
  Explain,
  FolderSign,
  ListSign,
  loadMarkings,
  openExample,
  openPagesExample,
  type PagePictures,
  PagesSign,
  PlanBookmarks,
  PlanComments,
  PlanCommentsCount,
  PlanDesk,
  PlanLayers,
  PlanMarkings,
  PlanMarkingsCount,
  PlanMarkingsFilterButton,
  PlanPages,
  PlanProperties,
  PlanSearch,
  type PlanSession,
  PlanTipBox,
  PlanToolbox,
  PlanWorkspace,
  saveMarkings,
  SearchSign as PlanSearchSign,
  type TextRecognition,
  ToolboxSign,
  type ToolChestStore,
  useDesk,
  usePlan,
} from '@lv-studio/gemeinsam/plan';
import { TEXTS, TEXTS_PLANVIEWER } from '@lv-studio/gemeinsam/texts';
import { OutlineSign, PropertiesSign, SearchSign, say, ToolActions, ToolFrame, type ToolWindow, useInitials, useToolDock, warn } from '@lv-studio/layout-frame/tool-frame';
import { useEffect, useMemo, useRef, useState } from 'react';
import { T } from './strings.js';

const W = TEXTS_PLANVIEWER;
/** The empty page's tips: how to open a PDF, then the example. */
const EMPTY_TIPS = ['leer', 'leer:beispiel'] as const;
/** The design's widths: a narrow column of pages at the left, the properties at the right, the list below. */
const SIZES = { left: 200, right: 320, bottom: 210 } as const;
const isPdf = (f: File) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
const isMarkingFile = (f: File) => /\.json$/i.test(f.name) || f.type === 'application/json';

/** The search sign in the plan's bar: it shows the window „Suche“. */
function SearchButton() {
  const dock = useToolDock();
  return (
    <button type="button" data-plan-sign-button="" data-pw-search="" aria-label={W.search} title={W.search} onClick={() => dock.show('suche')}>
      <PlanSearchSign />
    </button>
  );
}

/**
 * The windows follow a switch of the mode, as the two screens of the design show them: into
 * „Kommentieren“ „Kommentare“ opens and the list „Markierungen“ below closes (its switch in the top bar
 * stays); into „Markieren“ or „Messen“ while „Kommentare“ is shown (from „Kommentieren“, or in another
 * PDF's tab) „Eigenschaften“ and „Markierungen“ open again. Only on such a switch: a window closed or
 * opened by hand afterwards stays so.
 */
function WindowsFollowMode({ session }: { session: PlanSession }) {
  const dock = useToolDock();
  const mode = usePlan(session, (s) => s.mode);
  const before = useRef(mode);
  useEffect(() => {
    const was = before.current;
    before.current = mode;
    if (was === mode) return;
    if (mode === 'kommentieren') {
      dock.show('kommentare');
      dock.hide('markierungen');
    } else if ((mode === 'markieren' || mode === 'messen') && (was === 'kommentieren' || dock.isShown('kommentare'))) {
      dock.show('eigenschaften');
      dock.open('markierungen');
    }
  }, [mode, dock]);
  return null;
}

/**
 * The tips of the open PDF: what the dock shows decides the tips of the list and of the Werkzeugkasten. The dock's
 * reach is new on every change of the arrangement, so this draws again when a window opens or closes.
 */
function PlanTips({ session }: { session: PlanSession }) {
  const dock = useToolDock();
  return <PlanTipBox session={session} markingsShown={dock.isShown('markierungen')} toolboxShown={dock.isShown('werkzeugkasten')} />;
}

/** Load a marking file into the open PDF (asked first where it would replace or does not fit). */
function loadInto(session: PlanSession | null, f: File): void {
  if (!session) {
    warn(W.noFileOpen);
    return;
  }
  void f.text().then((text) => {
    const said = loadMarkings(session, text, W, (q) => window.confirm(q));
    if (said) say(said);
  });
}

/**
 * `chest`: the Werkzeugkasten's store; this browser's by default (a test hands in its own). `recognition`: the text
 * recognition, handed in only by the second file's entry (`main-texterkennung.tsx`, PW15); `pictures` how a page is drawn
 * for it (a test's). Without `recognition` the tool is the normal one.
 */
export function App({ search = '', chest, recognition, pictures }: { search?: string; chest?: ToolChestStore; recognition?: TextRecognition; pictures?: PagePictures }) {
  const [desk] = useState(() => new PlanDesk({ ...(recognition ? { recognition } : {}), ...(pictures ? { pictures } : {}) }));
  const sessions = useDesk(desk, (d) => d.sessions);
  const current = useDesk(desk, (d) => d.current);
  const session = sessions.find((s) => s.id === current) ?? null;
  const initials = useInitials();
  useEffect(() => desk.setInitials(initials), [desk, initials]);
  // what the top bar and the status line say follows the open PDF
  const history = usePlan(session, (s) => s.history);
  const page = usePlan(session, (s) => s.page);
  const pages = usePlan(session, (s) => s.pages);

  const open = async (f: File) => {
    if (isMarkingFile(f)) {
      loadInto(desk.currentSession(), f);
      return;
    }
    if (!isPdf(f)) {
      warn(T.keinPdf(f.name));
      return;
    }
    desk.open(f.name, new Uint8Array(await f.arrayBuffer()));
  };
  const choose = () => fileDialog('.pdf,application/pdf', (f) => void open(f));
  // the example: the plan with its markings in a new tab, its tool set in the Werkzeugkasten (once)
  const example = () => {
    const r = openExample(desk, chest);
    say(T.beispielGeoeffnet(r.markings, r.toolSet, r.toolSetAdded));
  };
  // the second example (PF): a set of seven plans to try „Seiten“ on, without markings
  const pagesExample = () => {
    openPagesExample(desk);
    say(T.beispielSeitenGeoeffnet(EXAMPLE_PAGES_COUNT));
  };
  const save = () => {
    const s = desk.currentSession();
    if (s) say(saveMarkings(s, W));
  };
  const load = () => fileDialog('.json,application/json', (f) => loadInto(desk.currentSession(), f));

  // The browser asks before the tab closes only while a PDF has unsaved markings.
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      if (!desk.get().sessions.some((s) => s.unsaved())) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [desk]);

  // Ctrl+Z, Ctrl+Y (Ctrl+Shift+Z) and Ctrl+S: the markings of the open PDF; a field keeps its own undo.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.altKey || !(e.ctrlKey || e.metaKey)) return;
      const k = e.key.toLowerCase();
      const s = desk.currentSession();
      if (k === 's') {
        e.preventDefault();
        saveRef.current();
        return;
      }
      if (k !== 'z' && k !== 'y') return;
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || !s) return;
      e.preventDefault();
      if (k === 'y' || e.shiftKey) s.redo();
      else s.undo();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [desk]);

  // The whole window takes a dropped file: a PDF opens, a marking file loads into the open PDF.
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const f = e.dataTransfer?.files[0];
      if (f) void openRef.current(f);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);

  const close = (id: string) => {
    const gone = sessions.find((s) => s.id === id);
    if (gone?.unsaved() && !window.confirm(T.schliessenFrage(gone.name))) return;
    desk.close(id);
  };

  const windows: ToolWindow[] = useMemo(
    () => [
      { id: 'seiten', title: T.fenster.seiten, icon: <PagesSign />, side: 'left', start: 'left', content: <PlanPages key={session?.id} session={session} /> },
      { id: 'lesezeichen', title: T.fenster.lesezeichen, icon: <BookmarkSign />, side: 'left', content: <PlanBookmarks key={session?.id} session={session} /> },
      {
        id: 'ablage',
        title: T.fenster.ablage,
        icon: <FolderSign />,
        side: 'left',
        content: (
          <Note data={{ 'data-pw-ablage': '' }}>
            {T.ablageWort}
            <Explain text={T.ablageVorbereitung} />
          </Note>
        ),
      },
      {
        id: 'eigenschaften',
        title: T.fenster.eigenschaften,
        icon: <PropertiesSign />,
        side: 'right',
        start: 'right',
        places: ['right', 'bottom', 'float'],
        stacksWith: ['gliederung'],
        content: <PlanProperties key={session?.id} session={session} />,
      },
      {
        id: 'gliederung',
        title: T.fenster.gliederung,
        subject: W.layers,
        icon: <OutlineSign />,
        side: 'right',
        start: 'right',
        places: ['right', 'bottom', 'float'],
        stacksWith: ['eigenschaften'],
        content: <PlanLayers session={session} />,
      },
      {
        id: 'kommentare',
        title: T.fenster.kommentare,
        icon: <CommentsSign />,
        side: 'right',
        places: ['right', 'bottom', 'float'],
        ...(session ? { subject: <PlanCommentsCount session={session} /> } : {}),
        content: <PlanComments key={session?.id} session={session} />,
      },
      { id: 'suche', title: T.fenster.suche, icon: <SearchSign />, side: 'right', content: <PlanSearch key={session?.id} session={session} focus /> },
      {
        id: 'werkzeugkasten',
        title: T.fenster.werkzeugkasten,
        icon: <ToolboxSign />,
        side: 'right',
        places: ['right', 'bottom', 'float'],
        content: <PlanToolbox session={session} {...(chest ? { store: chest } : {})} />,
      },
      {
        id: 'markierungen',
        title: T.fenster.markierungen,
        icon: <ListSign />,
        side: 'bottom',
        start: 'bottom',
        places: ['bottom', 'float'],
        ...(session ? { subject: <PlanMarkingsCount session={session} />, bar: <PlanMarkingsFilterButton session={session} /> } : {}),
        content: session ? <PlanMarkings key={session.id} session={session} /> : <Note>{W.noDocument}</Note>,
      },
    ],
    [session, chest],
  );

  const undoable = !!history && history.past.length > 0;
  const redoable = !!history && history.future.length > 0;

  return (
    <ToolFrame
      name={recognition ? T.nameTexterkennung : T.name}
      storageKey="pdf-werkzeug"
      search={search}
      sizes={SIZES}
      subject={T.ansicht}
      documents={{
        list: sessions.map((s) => ({ id: s.id, label: s.name })),
        current,
        onChoose: (id) => desk.choose(id),
        onClose: close,
        add: { label: T.oeffnen, onAdd: choose },
      }}
      actions={
        <ToolActions
          undo={{ label: T.rueckgaengig, keys: 'Control+Z', keyHint: T.tasten.rueckgaengig, disabled: !undoable, onPress: () => session?.undo() }}
          redo={{ label: T.wiederholen, keys: 'Control+Y Control+Shift+Z', keyHint: T.tasten.wiederholen, disabled: !redoable, onPress: () => session?.redo() }}
          save={{ label: T.speichern, keys: 'Control+S', keyHint: T.tasten.speichern, disabled: !session, onPress: save, tipAnchor: 'markierungen-speichern' }}
        />
      }
      topTools={<TipsSwitch words={TEXTS.tips} />}
      windows={windows}
      menu={[
        { id: 'oeffnen', label: T.oeffnen, onPress: choose },
        { id: 'beispiel', label: T.beispiel, onPress: example },
        { id: 'beispiel-seiten', label: T.beispielSeitenMenue, onPress: pagesExample },
        { id: 'laden', label: T.laden, onPress: load, disabled: !session },
        { id: 'speichern', label: T.speichern, onPress: save, disabled: !session },
      ]}
      status={session ? T.status(session.name, pages ? W.page(page ?? 1, pages) : W.loads) : null}
    >
      {session ? (
        <>
          <PlanWorkspace key={session.id} session={session} barEnd={<SearchButton />} />
          <WindowsFollowMode key={`${session.id}-modus`} session={session} />
          <PlanTips key={`${session.id}-tipps`} session={session} />
        </>
      ) : (
        <div className="fr-leer" data-pw-leer="">
          {/* one line; what the tool does and how a file comes in are tips (PF) */}
          <p>
            {T.leer}
            <Explain text={T.zeile} />
          </p>
          <div className="fr-reihe">
            <button type="button" className="fr-k fr-k-haupt" title={T.ziehen} onClick={choose} data-tip-anchor="pdf-oeffnen">
              {T.oeffnen}
            </button>
            <button type="button" className="fr-k" title={T.beispielTipp} onClick={example} data-pw-beispiel="" data-tip-anchor="beispiel">
              {T.beispiel}
            </button>
            <button type="button" className="fr-k" title={T.beispielSeitenTipp} onClick={pagesExample} data-pw-beispiel="seiten">
              {T.beispielSeiten}
            </button>
          </div>
          <TipBox tips={TEXTS.planTips} context={EMPTY_TIPS} words={TEXTS.tips} />
        </div>
      )}
    </ToolFrame>
  );
}
