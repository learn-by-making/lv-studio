/**
 * Der Wandler von LV-Studio, eigenständig, im Rahmen von LV-Studio (`ToolFrame`), nach `EigenstaendigWandler`:
 * jede Umwandlung ein Tab in der Kopfleiste („LV_Bodenbelag.x83 → XLSX“, × schließt, „+“ beginnt eine neue);
 * links „Ablage“ (ein verknüpfter Ordner als Baum, mit „Quelldateien“ und „Umgewandelt“; ☰ und das Fenster
 * sagen beide „Ablage verknüpfen …“, NF12) und „Zuletzt“ (die Umwandlungen dieser Sitzung);
 * in der Mitte Quelle, Vorschau Quelle, Vorschau Ziel, darunter Zielformat, Bericht, „Vorschau öffnen“ und
 * „Umwandeln“, dazu die Übersicht aller Paare und die einzelnen Wandler; rechts „Eigenschaften“ der
 * Umwandlung. Alles sind die gemeinsamen Teile (`@lv-studio/gemeinsam/converter`), die LV-Studio genauso
 * zeigt. Eine Datei, die irgendwo ins Fenster gezogen wird, kommt in die Liste der Quelle. Kein Rückgängig:
 * es gibt nichts zurückzunehmen. Nichts verlässt den Rechner; in die Ablage schreiben
 * „In „Umgewandelt“ speichern“ und eine Datei, die Quelle wird: aus der Ablage wird sie nach „Quelldateien“
 * verschoben, von außerhalb (☰ „Datei wählen …“, Ziehen) dorthin kopiert (NF12b).
 *
 * Die Umwandlungsdatei (14 Dec 2026, nur hier, nicht auf LV-Studios Seite „Wandler“): „Speichern“ (☰, Strg+S, das
 * Zeichen in der Kopfleiste) schreibt alle Tabs als `*.umwandlung.json` — Namen, Quelle, Ziel, Phase, nur Verweise;
 * nach dem ersten Speichern dieselbe Datei wieder, wo der Browser es erlaubt. „Speichern mit Dateien …“ fragt einmal
 * (nur Eingangsdateien · Eingangs- und Ausgangsdateien) und schreibt ein ZIP. „Tab speichern unter …“ (☰ und das
 * Menü eines Tabs) schreibt einen Tab; geöffnet kommt er zu den offenen Tabs hinzu. „Öffnen …“ und Ziehen öffnen
 * beides; eine Quelle, die nicht mitkam, nennt der Tab und wartet auf sie. Ein Tab heißt, wie er benannt wurde
 * (Doppelklick, F2, „Umbenennen“), sonst automatisch „Quelle → Ziel“. Ungespeichertes sagt die Statuszeile, und
 * der Browser fragt vor dem Schließen. „Beispiel öffnen“ (leere Liste und ☰) öffnet drei erfundene Dateien.
 */
import {
  CONVERSION_FILE_SUFFIX,
  CONVERSION_PACKAGE_SUFFIX,
  type ConversionFile,
  type ConversionTab,
  ConverterDesk,
  conversionFileKind,
  conversionFileName,
  conversionFileOf,
  conversionPackageName,
  conversionTags,
  FORMAT_TAG,
  LinkedFolder,
  type PackageFile,
  readConversionFile,
  readConversionPackage,
  restoredOf,
  type SourceFile,
  writeConversionFile,
  writeConversionPackage,
} from '@lv-studio/drehscheibe';
import {
  addFilesFrom,
  ConverterProperties,
  ConverterRecent,
  ConverterWorkspace,
  ConverterFolder,
  chooseFiles,
  FolderSign,
  linkFolder,
  useConverter,
  useLinked,
} from '@lv-studio/gemeinsam/converter';
import { fileDialog } from '@lv-studio/gemeinsam/design-plain';
import { Button, Note } from '@lv-studio/gemeinsam/kit';
import { TEXTS_CONVERTER } from '@lv-studio/gemeinsam/texts';
import { WindowFrame } from '@lv-studio/gemeinsam/window-frame';
import {
  HistorySign,
  PropertiesSign,
  say,
  ToolActions,
  ToolFrame,
  type ToolWindow,
  useToolDock,
  warn,
} from '@lv-studio/layout-frame/tool-frame';
import { useEffect, useMemo, useRef, useState } from 'react';
import { openExample } from './example.js';
import { type SaveHandle, type Saved, saveFile } from './file-way.js';
import { T } from './strings.js';

const W = TEXTS_CONVERTER;
/** The two kinds of file the Wandler saves, for the system's save dialog. */
const FILE_KIND = { description: T.dateiArt, mime: 'application/json', ending: CONVERSION_FILE_SUFFIX };
const PACKAGE_KIND = { description: T.paketArt, mime: 'application/zip', ending: CONVERSION_PACKAGE_SUFFIX };

/** A tab's automatic name: „Quelle → Ziel“ as far as it is known, the file it waits for, else „Neue Umwandlung“. */
export function automaticName(c: ConversionTab, source: SourceFile | null): string {
  if (source) return W.tab(source.name, conversionTags(source, c)?.to ?? null);
  if (c.expected) {
    const to = c.target ? (c.target === 'gaeb' && c.phase ? `X${c.phase}` : FORMAT_TAG[c.target]) : null;
    return W.tab(c.expected, to);
  }
  return W.newConversion;
}

/** The stem a saved or opened file gives the next save („Boden.umwandlung.json“ → „Boden“). */
const stemOf = (name: string): string =>
  name.replace(/\.umwandlung\.(json|zip)$/i, '').replace(/\.(json|zip)$/i, '') || T.dateiStamm;

/** What saving did, said in the status line (or as a warning); whether it was written. */
function tellSaved(r: Saved): r is Extract<Saved, { name: string }> {
  if (r.way === 'abgebrochen') return false;
  if (r.way === 'fehler') {
    warn(T.nichtGespeichert);
    return false;
  }
  say(r.way === 'datei' ? T.gespeichert(r.name) : T.heruntergeladen(r.name));
  return true;
}
/** The design's widths: the properties at the right a little wider than the frame's start. */
const SIZES = { left: 240, right: 320 } as const;
/** The id of the window „Ablage“. */
const ABLAGE = 'ablage';

/** Once a folder is linked (by ☰ too), „Ablage“ is shown with its tree. */
function ShowAblageOnLink({ folder }: { folder: LinkedFolder }) {
  const dock = useToolDock();
  const linked = useLinked(folder, (s) => s.status === 'verknuepft');
  const was = useRef(linked);
  useEffect(() => {
    if (linked && !was.current) dock.show(ABLAGE);
    was.current = linked;
  }, [linked, dock]);
  return null;
}

export function App({ search = '' }: { search?: string }) {
  const [desk] = useState(() => new ConverterDesk());
  const [folder] = useState(() => new LinkedFolder());
  const conversions = useConverter(desk, (s) => s.conversions);
  const sources = useConverter(desk, (s) => s.sources);
  const current = useConverter(desk, (s) => s.current);
  const unsaved = useConverter(desk, (s) => s.unsaved);
  /** Where „Speichern“ writes: the file of the first save (where the browser allows it) and the name's stem. */
  const saveTo = useRef<{ handle: SaveHandle | null; stem: string }>({ handle: null, stem: T.dateiStamm });
  const [renaming, setRenaming] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const labelOf = (c: ConversionTab) => c.name ?? automaticName(c, desk.sourceOf(c));

  /** Open what a conversion file or a package holds: a tab's file beside the open tabs, a file of all tabs in their place. */
  const openConversions = async (file: ConversionFile, files: readonly (PackageFile | null)[], name: string) => {
    const added = file.scope === 'tab';
    if (!added && desk.get().unsaved && !window.confirm(T.ersetzenFrage)) return;
    const ids = await desk.restore(restoredOf(file, files), { replace: !added, current: added ? 0 : file.current });
    if (!added) {
      desk.saved();
      saveTo.current = { handle: null, stem: stemOf(name) };
    }
    const waiting = desk.get().conversions.filter((c) => ids.includes(c.id) && c.expected).length;
    say(T.geoeffnet(ids.length, waiting, added));
  };

  /** Open a chosen or dropped conversion file or package; anything else is refused with the reader's sentence. */
  const openFile = async (f: File) => {
    const bytes = new Uint8Array(await f.arrayBuffer());
    if (conversionFileKind(f.name, bytes) === 'paket') {
      const r = await readConversionPackage(bytes);
      if (!r.ok) warn(T.nichtGeoeffnet(f.name, r.reason));
      else await openConversions(r.file, r.files, f.name);
      return;
    }
    const r = readConversionFile(new TextDecoder().decode(bytes));
    if (!r.ok) warn(T.nichtGeoeffnet(f.name, r.reason));
    else await openConversions(r.file, [], f.name);
  };

  /** Of dropped files, the conversion files and packages are opened; the rest is given back to become sources. */
  const claim = async (files: File[]): Promise<File[]> => {
    const rest: File[] = [];
    for (const f of files) {
      const own = /\.(json|zip)$/i.test(f.name) && conversionFileKind(f.name, new Uint8Array(await f.arrayBuffer())) !== null;
      if (own) await openFile(f);
      else rest.push(f);
    }
    return rest;
  };

  /** „Speichern“: all tabs into the conversion file; after a first save the same file again where the browser allows it. */
  const save = async () => {
    const text = writeConversionFile(conversionFileOf(desk.get()));
    const r = await saveFile(conversionFileName(saveTo.current.stem), text, FILE_KIND, saveTo.current.handle);
    if (!tellSaved(r)) return;
    desk.saved();
    if (r.way === 'datei') saveTo.current = { handle: r.handle, stem: stemOf(r.name) };
  };

  /** „Tab speichern unter …“: one tab into a conversion file of its own, named after the tab. */
  const saveTab = async (id: string) => {
    const c = desk.get().conversions.find((x) => x.id === id);
    if (!c) return;
    const text = writeConversionFile(conversionFileOf(desk.get(), id));
    tellSaved(await saveFile(conversionFileName(labelOf(c)), text, FILE_KIND));
  };

  /** „Speichern mit Dateien …“ after the one question: one ZIP with the conversion file and the chosen files. */
  const saveWithFiles = async (outputs: boolean) => {
    setAsking(false);
    const stem = saveTo.current.stem;
    const p = await writeConversionPackage(desk.get(), { name: conversionFileName(stem), outputs });
    const r = await saveFile(conversionPackageName(stem), p.bytes, PACKAGE_KIND);
    if (r.way === 'abgebrochen') return;
    if (r.way === 'fehler') {
      warn(T.nichtGespeichert);
      return;
    }
    desk.saved();
    const said = [T.paketGespeichert(r.name, p.inputs, p.outputs, outputs)];
    if (p.missing.length > 0) said.push(T.nurGenannt(p.missing));
    if (outputs && p.notWritten > 0) said.push(T.nichtGeschrieben(p.notWritten));
    say(said.join(' '));
  };

  const example = () => void openExample(desk).then((n) => say(T.beispielGeoeffnet(n)));
  const openDialog = () => fileDialog(`${CONVERSION_FILE_SUFFIX},${CONVERSION_PACKAGE_SUFFIX},.json,.zip`, (f) => void openFile(f));

  // The whole window takes dropped files (several at once); the middle takes its own drop first. A conversion file
  // or package is opened, the rest become sources.
  const claimRef = useRef(claim);
  claimRef.current = claim;
  useEffect(() => {
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length === 0) return;
      // with a linked Ablage copied into „Quelldateien“ (a file from outside cannot be moved)
      void claimRef.current(files).then((rest) => {
        if (rest.length > 0) void addFilesFrom(desk, rest, folder, W.folder, { say, warn });
      });
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, [desk, folder]);

  // Ctrl+S saves the conversion file, from anywhere in the window.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.altKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 's') return;
      e.preventDefault();
      void saveRef.current();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  // The browser asks before the window closes only while the tabs are unsaved, as the PDF tool does.
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => {
      if (!desk.get().unsaved) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, [desk]);

  const choose = () => chooseFiles((f) => void addFilesFrom(desk, f, folder, W.folder, { say, warn }));
  const tabs = conversions.map((c) => ({ id: c.id, label: labelOf(c) }));
  const shown = conversions.find((c) => c.id === current);
  const shownSource = sources.find((s) => s.id === shown?.source);
  // Typing the automatic name again gives the tab back to it: it follows its source and target once more.
  const rename = (id: string, name: string) => {
    const c = desk.get().conversions.find((x) => x.id === id);
    if (c) desk.rename(id, name.trim() === automaticName(c, desk.sourceOf(c)) ? '' : name);
  };

  const windows: ToolWindow[] = useMemo(
    () => [
      {
        id: ABLAGE,
        title: T.fenster.ablage,
        icon: <FolderSign />,
        side: 'left',
        content: <ConverterFolder desk={desk} folder={folder} />,
      },
      {
        id: 'zuletzt',
        title: T.fenster.zuletzt,
        icon: <HistorySign />,
        side: 'left',
        content: <ConverterRecent desk={desk} />,
      },
      {
        id: 'eigenschaften',
        title: T.fenster.eigenschaften,
        icon: <PropertiesSign />,
        side: 'right',
        start: 'right',
        places: ['right', 'bottom', 'float'],
        content: <ConverterProperties desk={desk} />,
      },
    ],
    [desk, folder],
  );

  return (
    <ToolFrame
      name={T.name}
      storageKey="wandler-werkzeug"
      search={search}
      sizes={SIZES}
      subject={T.ansicht}
      documents={{
        list: tabs,
        current,
        onChoose: (id) => desk.choose(id),
        onClose: (id) => desk.close(id),
        add: { label: T.neu, onAdd: () => desk.open() },
        onRename: rename,
        renaming,
        onRenaming: setRenaming,
        menu: (id) => [{ id: 'tab-speichern', label: T.tabSpeichern, onPress: () => void saveTab(id) }],
      }}
      actions={<ToolActions save={{ label: T.speichern, keys: 'Control+S', keyHint: T.tastenSpeichern, onPress: () => void save() }} />}
      windows={windows}
      menu={[
        { id: 'oeffnen', label: W.choose, onPress: choose },
        { id: 'umwandlung-oeffnen', label: T.oeffnen, onPress: openDialog },
        { id: 'speichern', label: T.speichern, onPress: () => void save() },
        { id: 'speichern-mit-dateien', label: T.speichernMitDateien, onPress: () => setAsking(true) },
        { id: 'tab-speichern', label: T.tabSpeichern, onPress: () => void saveTab(current) },
        { id: 'tab-umbenennen', label: T.tabUmbenennen, onPress: () => setRenaming(current) },
        { id: 'beispiel', label: T.beispiel, onPress: example },
        { id: 'ablage', label: W.folder.link, onPress: () => void linkFolder(folder, W.folder, { say, warn }) },
      ]}
      status={T.status(sources.length, shownSource?.name ?? shown?.expected ?? null, shown?.target ? W.format[shown.target] : null, unsaved)}
    >
      <ShowAblageOnLink folder={folder} />
      <ConverterWorkspace
        desk={desk}
        folder={folder}
        claim={claim}
        start={
          <Button onClick={example} tip={T.beispielTipp} data={{ 'data-wandler-beispiel': '' }}>
            {T.beispiel}
          </Button>
        }
      />
      {asking ? (
        <WindowFrame id="wandler-mit-dateien" title={T.mitDateien.titel} onClose={() => setAsking(false)} initial={{ x: 360, y: 140, w: 440, h: 190 }}>
          <div data-wandler-mit-dateien="">
            <Note>{T.mitDateien.frage}</Note>
            <Button kind="primary" tip={T.mitDateien.eingangTipp} onClick={() => void saveWithFiles(false)} data={{ 'data-wandler-mit-dateien-wahl': 'eingang' }}>
              {T.mitDateien.eingang}
            </Button>
            <Button tip={T.mitDateien.beideTipp} onClick={() => void saveWithFiles(true)} data={{ 'data-wandler-mit-dateien-wahl': 'beide' }}>
              {T.mitDateien.beide}
            </Button>
            <Button kind="link" onClick={() => setAsking(false)} data={{ 'data-wandler-mit-dateien-wahl': 'abbrechen' }}>
              {T.mitDateien.abbrechen}
            </Button>
          </div>
        </WindowFrame>
      ) : null}
    </ToolFrame>
  );
}
