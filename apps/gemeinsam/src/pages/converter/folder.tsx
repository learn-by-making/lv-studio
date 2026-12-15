/**
 * The Wandler's „Ablage“ (the standalone tool's window at the left): a folder of this computer, linked by
 * „Ablage verknüpfen …“ (here and in ☰, the same words), shown as its tree. The Wandler's two folders
 * inside it, „Quelldateien“ and „Umgewandelt“, stand first; one that is missing says „fehlt“ in its row,
 * and „Ordner anlegen“ creates them (never linking alone). A click on a file the Wandler reads takes it as
 * the source and moves it into „Quelldateien“ when it lies elsewhere (`takeFile`); a file chosen or dropped
 * from outside is copied there (`addFilesFrom`). „In „Umgewandelt“ speichern“ beside „Umwandeln“
 * (`SaveToFolder`) writes a conversion there.
 *
 * The model is `LinkedFolder` of `@lv-studio/drehscheibe`; only the browser's dialog is asked here
 * (`browserDirectoryPicker`, Chrome and Edge). In a browser without it the window looks the same, and the
 * notice comes when the person tries to link. A notice or warning is a note that pops up
 * (`services.reportWarning`), never a sentence on the surface. A shared part: no class, no colour, no word.
 */
import {
  type ConverterDesk,
  CONVERTER_FOLDERS,
  type FolderNode,
  fileNameOf,
  fileSize,
  formatFromFileName,
  inSourceFolder,
  type LinkDirectoryHandle,
  type LinkedFolder,
  type LinkState,
  RESULT_FOLDER,
} from '@lv-studio/drehscheibe';
import { type ReactNode, useState, useSyncExternalStore } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { Bar, Button, Note, Tree, TreeRow } from '../../controls/kit.js';
import type { TEXTS_CONVERTER } from '../texts-converter.js';
import { bytesOf, useConverterSay, useCurrent } from './session.js';

type FolderWords = (typeof TEXTS_CONVERTER)['folder'];

/** A value of the Ablage's state; the part draws again when it changes. */
export function useLinked<T>(folder: LinkedFolder, pick: (s: LinkState) => T): T {
  return useSyncExternalStore(
    folder.subscribe,
    () => pick(folder.get()),
    () => pick(folder.get()),
  );
}

/** The browser's folder dialog (File System Access API), or null in a browser without it. */
export function browserDirectoryPicker(): (() => Promise<LinkDirectoryHandle>) | null {
  const w =
    typeof window === 'undefined'
      ? undefined
      : (window as unknown as {
          showDirectoryPicker?: (o?: unknown) => Promise<LinkDirectoryHandle>;
        });
  const picker = w?.showDirectoryPicker;
  if (typeof picker !== 'function') return null;
  return () => picker.call(w, { mode: 'readwrite', id: 'lv-studio-wandler-ablage' });
}

/** Where messages go: the status line (`say`) and a note that pops up (`warn`). */
export interface FolderReport {
  say: (text: string) => void;
  warn: (text: string) => void;
}

/**
 * „Ablage verknüpfen …“, the one action of ☰ and of the window: the browser's dialog, then the outcome in
 * the status line, or a notice that pops up (no dialog in this browser, or the folder not allowed). A
 * cancelled dialog says nothing.
 */
export async function linkFolder(
  folder: LinkedFolder,
  words: FolderWords,
  report: FolderReport,
  pick: (() => Promise<LinkDirectoryHandle>) | null = browserDirectoryPicker(),
): Promise<void> {
  if (!pick) {
    report.warn(words.unsupported);
    return;
  }
  const outcome = await folder.link(pick);
  if (outcome === 'verknuepft') report.say(words.linked(folder.get().name));
  else if (outcome === 'verweigert') report.warn(words.refused);
}

/** The messages of a shared part: the status line and the layout's note (or the status line without one). */
export function folderReport(services: ReturnType<typeof useDesign>['services']): FolderReport {
  return { say: services.reportMessage, warn: services.reportWarning ?? services.reportMessage };
}

/** Where a file of the Ablage came from, as its source says it („Ablage · Quelldateien/Türliste.csv“). */
const originOf = (t: FolderWords, path: string): string => t.origin(path);

/** The paths of each Ablage being taken now: a second click on one does not move it twice. */
const taking = new WeakMap<LinkedFolder, Set<string>>();

/**
 * Take a file of the Ablage as the shown conversion's source (once listed, it is picked again, not read
 * twice). A file outside „Quelldateien“ is moved there first (13 Dec 2026), and the status line says so;
 * when the move fails it stays where it was, is the source all the same, and the note says so.
 */
export async function takeFile(
  desk: ConverterDesk,
  folder: LinkedFolder,
  t: FolderWords,
  report: FolderReport,
  path: string,
): Promise<void> {
  const there = desk.get().sources.find((s) => s.origin === originOf(t, path));
  if (there) {
    desk.pick(there.id);
    return;
  }
  const busy = taking.get(folder) ?? new Set<string>();
  taking.set(folder, busy);
  if (busy.has(path)) return;
  busy.add(path);
  try {
    const bytes = await folder.read(path);
    if (!bytes) {
      report.warn(t.notRead(path));
      return;
    }
    const name = fileNameOf(path);
    if (inSourceFolder(path)) {
      await desk.add([{ name, bytes, origin: originOf(t, path) }], { choose: true });
      return;
    }
    const moved = await folder.moveToSources(path);
    if (moved.outcome === 'verschoben') {
      await desk.add([{ name: fileNameOf(moved.path), bytes, origin: originOf(t, moved.path) }], {
        choose: true,
      });
      report.say(t.moved(name, moved.path, moved.createdFolder));
    } else {
      await desk.add([{ name, bytes, origin: originOf(t, path) }], { choose: true });
      report.warn(t.notMoved(path));
    }
  } finally {
    busy.delete(path);
  }
}

/**
 * Add the files of a dialog or a drop to the desk. While a folder is linked, each is copied into
 * „Quelldateien“ first (a browser cannot move a file from outside the folder) and listed as that copy; one
 * that could not be copied is listed all the same, and the note says so. Without a folder, only added.
 */
export async function addFilesFrom(
  desk: ConverterDesk,
  files: Iterable<File>,
  folder: LinkedFolder | undefined,
  t: FolderWords,
  report: FolderReport,
  /** `into`: the conversion the first file is for (a tab waiting for its source). */
  options: { into?: string } = {},
): Promise<void> {
  const read = await bytesOf(files);
  if (folder?.get().status !== 'verknuepft') {
    await desk.add(read, options);
    return;
  }
  const kept: { name: string; bytes: Uint8Array; origin?: string }[] = [];
  const copied: string[] = [];
  const failed: string[] = [];
  let createdFolder = false;
  for (const f of read) {
    const r = await folder.copyToSources(f.name, f.bytes);
    if (r?.path) {
      kept.push({ name: fileNameOf(r.path), bytes: f.bytes, origin: originOf(t, r.path) });
      if (r.outcome === 'kopiert') copied.push(f.name);
      createdFolder ||= r.createdFolder;
    } else {
      kept.push(f);
      failed.push(f.name);
    }
  }
  await desk.add(kept, options);
  if (copied.length > 0) report.say(t.copied(copied, createdFolder));
  if (failed.length > 0) report.warn(t.notCopied(failed));
}

/** The Ablage window: „Ablage verknüpfen …“ while none is linked; then the tools, the tree, what is left out. */
export function ConverterFolder({
  desk,
  folder,
  pick,
}: {
  desk: ConverterDesk;
  folder: LinkedFolder;
  /** The folder dialog (a test hands in its own); by default the browser's, or none. */
  pick?: (() => Promise<LinkDirectoryHandle>) | null;
}) {
  const { texts, services } = useDesign();
  const t = texts.converter.folder;
  const report = folderReport(services);
  const state = useLinked(folder, (s) => s);
  const { source } = useCurrent(desk);
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const link = () =>
    void linkFolder(folder, t, report, pick === undefined ? browserDirectoryPicker() : pick);

  if (state.status === 'kein') {
    return (
      <div data-converter-folder="kein">
        <Note data={{ 'data-converter-folder-none': '' }}>{t.none}</Note>
        <Button onClick={link} label={t.linkTip} data={{ 'data-converter-folder-link': '' }}>
          {t.link}
        </Button>
      </div>
    );
  }

  const missing = folder.missing();
  const create = async () => {
    const made = await folder.createFolders();
    if (made === null) report.warn(t.notCreated);
    else if (made.length > 0) report.say(t.created(made));
  };
  const isOpen = (path: string) => open[path] ?? CONVERTER_FOLDERS.includes(path);
  const rows = (nodes: readonly FolderNode[], depth: number): ReactNode[] =>
    nodes.flatMap((n) => {
      if (n.kind === 'folder') {
        const o = isOpen(n.path);
        return [
          <TreeRow
            key={n.path}
            depth={depth}
            open={o}
            onToggle={() => setOpen({ ...open, [n.path]: !o })}
            toggleLabel={t.fold(n.name, o)}
            meta={n.children.length === 0 ? t.empty : undefined}
            data={{ 'data-converter-folder-dir': n.path }}
          >
            {n.name}
          </TreeRow>,
          ...(o ? rows(n.children, depth + 1) : []),
        ];
      }
      const readable = formatFromFileName(n.name) !== null;
      const current = source?.origin === originOf(t, n.path);
      return [
        <TreeRow
          key={n.path}
          depth={depth}
          current={current}
          hint={
            readable
              ? inSourceFolder(n.path) || current
                ? t.pickTip(n.path)
                : t.pickMoveTip(n.path)
              : t.unknownTip(n.name)
          }
          meta={fileSize(n.size)}
          data={{ 'data-converter-folder-file': n.path }}
          {...(readable ? { onOpen: () => void takeFile(desk, folder, t, report, n.path) } : {})}
        >
          {n.name}
        </TreeRow>,
      ];
    });

  return (
    <div data-converter-folder="verknuepft">
      <Bar data={{ 'data-converter-folder-bar': '' }}>
        <Button
          small
          kind="link"
          label={t.refresh}
          onClick={() => void folder.refresh()}
          data={{ 'data-converter-folder-refresh': '' }}
        >
          ↻
        </Button>
        {missing.length > 0 ? (
          <Button
            small
            onClick={() => void create()}
            label={t.createTip(missing)}
            data={{ 'data-converter-folder-create': '' }}
          >
            {t.create}
          </Button>
        ) : null}
        <Button
          small
          kind="link"
          label={t.unlinkTip}
          onClick={() => {
            folder.unlink();
            report.say(t.unlinked);
          }}
          data={{ 'data-converter-folder-unlink': '' }}
        >
          {t.unlink}
        </Button>
      </Bar>
      {state.failed ? (
        <Note data={{ 'data-converter-folder-failed': '' }} hint={t.failedTip}>
          {t.failed}
        </Note>
      ) : null}
      {state.tree === null && !state.failed ? <Note>{t.reading}</Note> : null}
      {state.tree ? (
        <Tree label={t.tree} data={{ 'data-converter-folder-tree': '' }}>
          <TreeRow head depth={1} hint={state.name}>
            {state.name}
          </TreeRow>
          {CONVERTER_FOLDERS.flatMap((name): ReactNode[] => {
            const there = state.tree?.children.find((n) => n.kind === 'folder' && n.name === name);
            return there
              ? rows([there], 2)
              : [
                  <TreeRow
                    key={`fehlt:${name}`}
                    depth={2}
                    meta={t.missing}
                    data={{ 'data-converter-folder-missing': name }}
                  >
                    {name}
                  </TreeRow>,
                ];
          })}
          {rows(
            state.tree.children.filter(
              (n) => !(n.kind === 'folder' && CONVERTER_FOLDERS.includes(n.name)),
            ),
            2,
          )}
        </Tree>
      ) : null}
      {state.tree && state.tree.cut > 0 ? <Note>{t.more(state.tree.cut)}</Note> : null}
    </div>
  );
}

/**
 * „In „Umgewandelt“ speichern“ beside „Umwandeln“, while a folder is linked: the conversion is written
 * anew (as „Umwandeln“ does, and kept under „Zuletzt“) and saved into „Umgewandelt“, which the first save
 * creates (and says so); a name that is taken there gets the next free one. The download stays „Umwandeln“.
 */
export function SaveToFolder({
  desk,
  folder,
  disabled,
}: {
  desk: ConverterDesk;
  folder: LinkedFolder;
  disabled: boolean;
}) {
  const { texts, services } = useDesign();
  const t = texts.converter.folder;
  const tell = useConverterSay(desk);
  const linked = useLinked(folder, (s) => s.status === 'verknuepft');
  const { conversion } = useCurrent(desk);
  const [busy, setBusy] = useState(false);
  if (!linked) return null;
  const written = conversion.written.state === 'written' ? conversion.written.result.datei : null;
  const save = async () => {
    setBusy(true);
    const done = await desk.convert();
    if (!done) {
      setBusy(false);
      return;
    }
    const saved = await folder.saveResult(done.file.name, done.file.inhalt);
    setBusy(false);
    if (saved) tell(t.saved(saved.path, saved.createdFolder));
    else (services.reportWarning ?? services.reportMessage)(t.notSaved(done.file.name));
  };
  return (
    <Button
      onClick={() => void save()}
      disabled={disabled || busy}
      {...(written ? { label: t.saveTip(written.name) } : {})}
      data={{ 'data-converter-save': RESULT_FOLDER }}
    >
      {t.save}
    </Button>
  );
}
