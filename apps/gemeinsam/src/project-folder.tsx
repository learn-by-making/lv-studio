/**
 * The linked project folder on screen, as shared parts:
 * connecting the folder with its Hinweis, the line after opening a project whose folder wants
 * one click, the folder's files on the page „Ablage“, and the mark of one version in „Versionen“.
 *
 * Everything they say comes from `@lv-studio/app-state` (`useProjectFolder`, `folderFilesNow`,
 * `linkStateIn`); the actions are its own (`connectProjectFolder`, `reconnectProjectFolder`,
 * `disconnectProjectFolder`, `checkLinked`, `loadChangedAsNewVersion`, `forgetLink`). Nothing here
 * decides a state, and nothing touches the folder itself.
 *
 * Like every shared part they write no class of their own and no colour: the layouts draw them by
 * `data-project-folder` (with the status), `data-folder-line`, `data-folder-files`, `data-folder-mark`
 * (the state: `vorhanden`, `fehlt`, `geaendert`, `nicht-im-ordner`, `unbekannt`), `data-stand-folder`,
 * `data-stand-load-new` and `data-stand-forget`. Every mark is a sign and a word.
 */
import {
  checkLinked,
  connectProjectFolder,
  disconnectProjectFolder,
  type FolderFile,
  type FolderFileVersion,
  folderFilesNow,
  folderSupported,
  forgetLink,
  linkStateIn,
  loadChangedAsNewVersion,
  loadFileForVersion,
  reconnectProjectFolder,
  useProjectFolder,
  useStack,
  useStore,
} from '@lv-studio/app-state';
import type { SourceStand } from '@lv-studio/lv-model';
import { useState } from 'react';
import { useDesign } from './controls/design.js';
import { showHint } from './controls/hint.js';
import { ConfirmButton } from './controls/parts.js';

function useWords() {
  return useDesign().texts.filing.folder;
}

type Words = ReturnType<typeof useWords>;

/** A state as sign and word („! fehlt“): the mark drawn and the mark in a notice. */
function markText(t: Words, state: string): string {
  return `${t.markSign[state] ?? ''} ${t.markWord[state] ?? state}`.trim();
}

/** A state of a file or a version: its sign and its word. */
export function FolderMark({ state }: { state: string }) {
  const { classes } = useDesign();
  const t = useWords();
  return (
    <span className={state === 'vorhanden' || state === 'nicht-im-ordner' ? undefined : classes.strong} data-folder-mark={state}>
      {markText(t, state)}
    </span>
  );
}

/** How many files the line under the head and the notice of the check name; the rest are counted. */
const NAMED = 3;

/** The files to name and how many more there are (`t.more`). */
function namedFiles(files: readonly FolderFile[]): { shown: FolderFile[]; rest: number } {
  const shown = files.slice(0, NAMED);
  return { shown, rest: files.length - shown.length };
}

/** The files of the open project's folder, re-read whenever the check, the stack or the versions change. */
function useFolderFiles(): FolderFile[] {
  useProjectFolder((s) => s.check);
  useStack((s) => s.stack);
  useStore((s) => s.project);
  return folderFilesNow();
}

/** A version as words: „Version 2 (Raumliste)“. */
function useVersionWords(): (v: FolderFileVersion) => string {
  const { texts } = useDesign();
  const t = texts.filing.folder;
  const w = texts.properties.stands;
  return (v) => t.version(v.number, w.source(v.source.kind, v.source.kind === 'bausteindatei' ? v.source.file : undefined));
}

/** A file as words: its path and the versions linking it („…/Raumliste.csv (Version 1 (Raumliste))“). */
function useFileWords(): (f: FolderFile) => string {
  const t = useWords();
  const versionWords = useVersionWords();
  return (f) => t.problemFile(f.path, f.versions.map(versionWords).join(', '));
}

/**
 * The actions on a file of the folder:
 * „Datei erneut laden“ for a missing one and „neue Version laden“ for a linked one pick a file and send
 * it through the normal entry of the version's source (`loadFileForVersion`: the same content lies
 * there again, other content is a new version); „als neue Version laden“ reads a changed one from the
 * folder. Only for a version of the open Spur; null when the file has none.
 */
function FileActions({ file }: { file: FolderFile }) {
  const { ui, services } = useDesign();
  const t = useWords();
  const open = useStack((s) => s.activeTrack);
  const version = file.versions.find((v) => v.track === open);
  if (!version) return null;
  const report = (r: { ok: true; text: string } | { ok: false; grund: string }) => services.reportMessage(r.ok ? r.text : r.grund);
  const pick = () => {
    const dot = file.path.lastIndexOf('.');
    services.chooseFile(dot > 0 ? file.path.slice(dot) : '', (f) => {
      void f.arrayBuffer().then((b) => loadFileForVersion(version.standId, f.name, new Uint8Array(b)).then(report));
    });
  };
  if (file.state === 'geaendert') {
    return (
      <ui.Button kind="link" label={t.loadAsNewLabel(file.path)} onClick={() => void loadChangedAsNewVersion(version.standId).then(report)} data={{ 'data-folder-load-changed': file.path }}>
        {t.loadAsNew}
      </ui.Button>
    );
  }
  if (file.state === 'fehlt') {
    return (
      <ui.Button kind="link" label={t.reloadLabel(file.path)} onClick={pick} data={{ 'data-folder-reload': file.path }}>
        {t.reload}
      </ui.Button>
    );
  }
  return (
    <ui.Button kind="link" label={t.loadNewLabel(file.path)} onClick={pick} data={{ 'data-folder-load-new': file.path }}>
      {t.loadNew}
    </ui.Button>
  );
}

/**
 * „Projektordner verbinden“ with the folder's status (without a folder its sign and „…“, KB5), and
 * while connected „erneut prüfen“ and „Verbindung lösen“. Nothing without a project.
 */
export function FolderConnect() {
  const { ui, classes, services } = useDesign();
  const t = useWords();
  const stack = useStack((s) => s.stack);
  const status = useProjectFolder((s) => s.status);
  const name = useProjectFolder((s) => s.name);
  const check = useProjectFolder((s) => s.check);
  const message = useProjectFolder((s) => s.message);
  const fileWords = useFileWords();
  if (!stack) return null;
  // The surface is the same in every browser (NF8a, finding 34): a browser without a folder dialog says so in a
  // hint at the button, when the folder is to be chosen, not in a sentence that always stands there.
  const connect = async () => {
    if (!folderSupported()) {
      showHint('ablage.ordner-browser', document.querySelector('[data-folder-connect]'), t.unsupported);
      return;
    }
    if (!(await connectProjectFolder())) services.reportMessage(t.notConnected);
  };
  const reconnect = async () => {
    if (!(await reconnectProjectFolder())) services.reportMessage(t.notConnected);
  };
  // „erneut prüfen“ says what it found, so a check that ran is seen even when nothing changed, and
  // names the files as the line under the head does: three with their mark, the rest counted.
  const recheck = async () => {
    if (!(await checkLinked())) return services.reportMessage(t.notConnected);
    const files = folderFilesNow();
    const n = (state: string) => files.filter((f) => f.state === state).length;
    // `folderFiles` puts „fehlt“, „geändert“ and „unbekannt“ first.
    const { shown, rest } = namedFiles(files.filter((f) => f.state === 'fehlt' || f.state === 'geaendert' || f.state === 'unbekannt'));
    const named = shown.map((f) => t.markedFile(markText(t, f.state ?? 'fehlt'), fileWords(f)));
    services.reportMessage(t.checkResult(n('fehlt'), n('geaendert'), n('unbekannt'), named, rest > 0 ? t.more(rest) : ''));
  };
  return (
    <ui.Section title={t.title} data={{ 'data-project-folder': status }}>
      {status === 'verbunden' ? (
        <p data-folder-status="verbunden">
          {t.connected(name ?? '')}
          {check ? (
            <span className={classes.quiet} data-folder-checked={check.at}>
              {` · ${t.checked(t.checkedTime(check.at))}`}
            </span>
          ) : null}
        </p>
      ) : status === 'kein' ? (
        // No folder yet: its sign and „…“, no paragraph (KB5).
        <ui.Empty sign="folder" label={t.none} data={{ 'data-folder-status': status }} />
      ) : (
        <p className={classes.quiet} title={t.againTip} data-folder-status={status}>
          {t.again}
        </p>
      )}
      <ui.Row kind="aktionen">
        {status === 'kein' ? (
          <ui.Button kind="haupt" label={t.connectLabel} onClick={() => void connect()} data={{ 'data-folder-connect': '' }}>
            {t.connect}
          </ui.Button>
        ) : null}
        {status === 'erneut-verbinden' ? (
          <ui.Button kind="haupt" onClick={() => void reconnect()} data={{ 'data-folder-reconnect': '' }}>
            {t.connect}
          </ui.Button>
        ) : null}
        {status === 'verbunden' ? (
          <>
            <ui.Button onClick={() => void recheck()} data={{ 'data-folder-check': '' }}>
              {t.check}
            </ui.Button>
            <ConfirmButton question={t.disconnectQuestion} onYes={() => void disconnectProjectFolder()} data={{ 'data-folder-disconnect': '' }}>
              {t.disconnect}
            </ConfirmButton>
          </>
        ) : null}
      </ui.Row>
      {message ? (
        <p className={classes.warning} data-folder-message="">
          {message}
        </p>
      ) : null}
    </ui.Section>
  );
}

/**
 * The line a layout shows under its head while a project is open: „Projektordner verbinden“ when the
 * project's folder is known and the browser wants the one click of this session,
 * and once connected a sentence when linked files are missing or changed. Nothing otherwise.
 */
export function FolderLine() {
  const { ui, services } = useDesign();
  const t = useWords();
  const stack = useStack((s) => s.stack);
  const status = useProjectFolder((s) => s.status);
  const files = useFolderFiles();
  const fileWords = useFileWords();
  if (!stack) return null;
  if (status === 'erneut-verbinden') {
    return (
      <div role="status" data-folder-line="erneut-verbinden">
        <span title={t.againTip}>{t.again}</span>{' '}
        <ui.Button
          kind="haupt"
          onClick={() => void reconnectProjectFolder().then((ok) => (ok ? undefined : services.reportMessage(t.notConnected)))}
          data={{ 'data-folder-reconnect': '' }}
        >
          {t.connect}
        </ui.Button>
      </div>
    );
  }
  if (status !== 'verbunden') return null;
  const problems = files.filter((f) => f.versions.length > 0 && (f.state === 'fehlt' || f.state === 'geaendert'));
  if (problems.length === 0) return null;
  const missing = problems.filter((f) => f.state === 'fehlt').length;
  const { shown, rest } = namedFiles(problems);
  return (
    <div role="status" data-folder-line="hinweis">
      <span>{t.problems(missing, problems.length - missing)}</span>
      {shown.map((f) => (
        <span key={f.path} data-folder-problem={f.path}>
          {' '}
          <FolderMark state={f.state ?? 'fehlt'} /> {fileWords(f)} <FileActions file={f} />
        </span>
      ))}
      {rest > 0 ? <span>{` ${t.more(rest)}`}</span> : null}
    </div>
  );
}

/** The page „Ablage“: every file of the connected folder with its kind, the versions linking it and its state. */
export function FolderFiles() {
  const { ui, classes } = useDesign();
  const t = useWords();
  const versionWords = useVersionWords();
  const status = useProjectFolder((s) => s.status);
  const files = useFolderFiles();
  if (status !== 'verbunden') return null;
  const kind = (f: FolderFile) => (f.kind === null ? t.unknownKind : f.subKind ? t.subKind(f.subKind) : (t.kind[f.kind] ?? f.kind));
  return (
    <section data-folder-files="" aria-label={t.filesHead}>
      <ui.Subheading>{t.filesHead}</ui.Subheading>
      {files.length === 0 ? (
        <p className={classes.quiet}>{t.noFiles}</p>
      ) : (
        <ui.Table
          data={{ 'data-folder-table': '' }}
          columns={[
            { key: 'path', label: t.columns.path },
            { key: 'kind', label: t.columns.kind },
            { key: 'version', label: t.columns.version },
            { key: 'state', label: t.columns.state },
            { key: 'actions', label: t.columns.actions },
          ]}
          rows={files.map((f) => ({
            key: f.path,
            cells: {
              path: <span data-folder-path={f.path}>{f.path}</span>,
              kind: kind(f),
              version: f.versions.length === 0 ? t.noVersion : f.versions.map(versionWords).join(', '),
              state: f.state ? <FolderMark state={f.state} /> : <span className={classes.quiet}>{t.notChecked}</span>,
              actions: <FileActions file={f} />,
            },
          }))}
        />
      )}
    </section>
  );
}

/**
 * In „Versionen“: where a version's file lies in the project folder and its state — „vorhanden“,
 * „fehlt“ (with the cross „Verknüpfung vergessen“), „geändert“ (with „als neue Version laden“), or
 * „nicht im Ordner“. Shown while a folder is connected, and for a version with a link also without.
 */
export function StandFolderMark({ stand }: { stand: SourceStand }) {
  const { ui, classes, services } = useDesign();
  const t = useWords();
  const status = useProjectFolder((s) => s.status);
  const check = useProjectFolder((s) => s.check);
  const [refused, setRefused] = useState<string | null>(null);
  if (status !== 'verbunden' && !stand.file) return null;
  const state = status === 'verbunden' ? linkStateIn(stand, check) : null;
  const path = stand.file?.path;
  const loadNew = async () => {
    setRefused(null);
    const r = await loadChangedAsNewVersion(stand.id);
    if (r.ok) services.reportMessage(r.text);
    else setRefused(r.grund);
  };
  const forget = async () => {
    setRefused(null);
    const r = await forgetLink(stand.id);
    if (r.ok) services.reportMessage(r.text);
    else setRefused(r.grund);
  };
  return (
    <div data-stand-folder={state ?? 'ungeprueft'}>
      {state ? (
        // The rest of „geändert“ and „fehlt“ is the mark's tooltip, no sentence beside it (NF8b).
        <span title={state === 'geaendert' ? t.changedTip : state === 'fehlt' ? t.missingTip : undefined}>
          <FolderMark state={state} />
        </span>
      ) : (
        <span className={classes.quiet}>{t.notChecked}</span>
      )}
      {path ? (
        <span className={classes.quiet} data-stand-path={path}>
          {` · ${t.path}: ${path}`}
        </span>
      ) : null}
      {state === 'geaendert' ? (
        <ui.Row kind="aktionen" data={{ 'data-stand-folder-actions': stand.id }}>
          <ui.Button kind="link" label={t.loadAsNewLabel(path ?? '')} onClick={() => void loadNew()} data={{ 'data-stand-load-new': stand.id }}>
            {t.loadAsNew}
          </ui.Button>
        </ui.Row>
      ) : null}
      {state === 'fehlt' ? (
        <ui.Row kind="aktionen" data={{ 'data-stand-folder-actions': stand.id }}>
          <ui.Button kind="link" label={t.forgetLabel} onClick={() => void forget()} data={{ 'data-stand-forget': stand.id }}>
            {t.forgetSign}
          </ui.Button>
        </ui.Row>
      ) : null}
      {refused ? (
        <p className={classes.warning} data-stand-folder-refused="">
          {refused}
        </p>
      ) : null}
    </div>
  );
}
