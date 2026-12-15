/**
 * Die Sitzung eines schlanken Layouts: was ein Layout um den Motor herum
 * braucht, das nur aus Gestaltung, CSS, Navigationsbild und Tabellenraster besteht — Beispiel
 * laden, Projekt anlegen, öffnen und speichern, einen Workflow öffnen (auch einen noch nicht
 * angelegten), Rückgängig, neu rechnen, Zwischenspeichern und eine abgelegte Datei lesen.
 *
 * Stapel und Reiter haben das meiste je für sich (`lib/projekt.ts`, `lib/engine.ts`); ein schlankes
 * Layout nimmt es von hier. Speichern (`saveProject`) und Öffnen gehen für alle hier bzw. in
 * app-state durch einen Weg. Keine Wörter: was der Motor ablehnt, kommt als sein Satz zurück,
 * alles andere sagt das Layout.
 */
import {
  closeOpenProject,
  discardBackup,
  type ExampleReport,
  type ExampleId,
  exampleFilesFromBase64,
  type LvResult,
  loadExample,
  type NavTarget,
  type SaveResult,
  saveProjectFile,
  useProjectFolder,
  openProjectText,
  restoreBackup,
  runOnOpen,
  startStation,
  useStack,
  useStore,
  trackLastRun,
  followSteps,
  writeBackup,
} from '@lv-studio/app-state';
import { addTrade, addTrack, exampleStack, isOldLvKind, type PhaseKey, serialize, isLvTrack, lvTrackFor } from '@lv-studio/stapel';
import { hasBlock } from '@lv-studio/workflow';
import { useEffect } from 'react';
import { importFile, quiet, useLists } from './motor.js';
import type { SharedTexts } from './texts.js';
import { showLvGrid } from './dock/workflow-tabs.js';
import { endDemo, startGuidedDemo } from './dock/demo.js';
import { closeAllFilePreviews } from './dock/file-preview.js';
import { closeAllPageWindows } from './dock/page-window.js';
import { select } from './dock/selection.js';
import { planWorkUnsaved } from './pages/plan-page.js';

const st = () => useStore.getState();
const sp = () => useStack.getState();

/**
 * Der Workflow (Spur) einer Phase für ein Gewerk, oder projektweit (`gewerk: null`). Eine alte
 * LV-Art (Mengen & Preise, Texte, Export …) ist seit `lvprojekt/4` ein Workflow-Knoten in der
 * LV-Erstellung des Gewerks: sie antwortet mit dieser Spur (`lvTrackFor`).
 */
export function trackFor(phase: PhaseKey, trade: string | null) {
  if (phase === 'lv-erstellung' || isOldLvKind(phase)) return lvTrackFor(sp().stack, trade, phase)?.track ?? null;
  return sp().stack?.tracks.find((s) => s.phase === phase && (s.trade ?? null) === trade) ?? null;
}

/** Die offene Spur. */
export function openTrackNow() {
  const { stack: stapel, activeTrack: aktiveSpur } = sp();
  return stapel?.tracks.find((s) => s.id === aktiveSpur) ?? null;
}

/** Das LV der offenen Mengen-Spur als neue Revision weitergeben (Texte, Export zeigen „nachziehen“). */
export async function passOnLv(occasion: string): Promise<void> {
  const track = openTrackNow();
  if (!isLvTrack(track) || (st().project?.positions.length ?? 0) === 0) return;
  await sp()
    .publishCurrentTrack('lv', occasion)
    .catch(() => undefined);
}

/** Die Kette noch einmal laufen lassen, nachdem sich eine Eingabe geändert hat. */
export async function recalculate(occasion: string): Promise<void> {
  if (!st().project) return;
  await st().generateLv();
  quiet();
  await passOnLv(occasion);
}

/**
 * Das eingebaute Beispiel (Lindenhof, `?demo=1`): der Beispielstapel des Pakets, darin das
 * Motor-Beispiel in der Mengen-Spur von Bodenbelag — dasselbe, das Stapel und Reiter laden.
 */
export async function loadDemo(occasion: string): Promise<void> {
  useLists.reset();
  sp().loadStack(serialize(exampleStack(new Date().toISOString())));
  await st().startDemo();
  st().loadDemoProjectInfo();
  // The LV track's graph has both in „Texte“ already; a flat chain gets them added.
  for (const d of ['projektbeschreibung', 'vorbemerkungen']) if (!hasBlock(st().workflow, d)) st().addBlockToWorkflow(d);
  st().loadDemoNotes();
  await st().runCheckNow();
  useStore.setState({ toasts: [], dirty: false, saved: false, selectedBlock: null });
  sp().zurueckschreiben();
  // The LV-Erstellung shows its workflows: open the one with the Gewerk's LV, at the LV grid.
  showLvGrid();
  await passOnLv(occasion);
}

/**
 * „Fertiges Beispiel ansehen“: ein Beispielprojekt aus den gebündelten Dateien
 * (`beispiele-daten.gen.ts` des Layouts), gerechnet bis zum LV. Eine laufende Demo endet.
 */
export async function loadExampleFiles(id: ExampleId, files: Record<string, string>): Promise<ExampleReport> {
  endDemo();
  useLists.reset();
  const report = await loadExample(id, exampleFilesFromBase64(files));
  // Modulergebnisse werden nicht gespeichert: die offene Spur einmal rechnen.
  if (st().project && st().workflow.blocks.length > 0) await st().generateLv();
  useStore.setState({ toasts: [], dirty: false });
  return report;
}

/**
 * „Demo starten“ (NE5.1, NE5.4): das Projekt des Beispiels mit seiner Vergabeeinheit und seinen Workflows,
 * die Dateien schon in der Ablage, nichts gerechnet (`loadExample(…, { run: false })`); dann läuft die
 * geführte Demo des Beispiels.
 */
export async function startDemoFiles(id: ExampleId, files: Record<string, string>): Promise<ExampleReport> {
  endDemo();
  useLists.reset();
  const report = await loadExample(id, exampleFilesFromBase64(files), { run: false });
  useStore.setState({ toasts: [], dirty: false });
  if (report.ok) startGuidedDemo(id);
  return report;
}

/** Ein leeres Projekt aus der 2D-Vorlage mit einem Gewerk; der Motor steht in dessen Mengen-Spur. */
export function emptyProject(name: string, trade: string): void {
  useLists.reset();
  sp().newProject('2d', name, [trade]);
  useStore.setState({ toasts: [] });
}

/** Ohne Projekt kein LV: wo eine Aktion eines braucht, wird eines angelegt. */
export function projectEnsure(name: string, trade: string): void {
  if (!sp().stack || !st().project) emptyProject(name, trade);
}

export function closeProject(): void {
  useLists.reset();
  useStack.setState({ stack: null, activeTrack: null, loaded: null });
  st().closeProject();
}

/**
 * „Zur Startseite“ (14 Dec 2026): the open project is closed and nothing of it stays — a running demo ends, the
 * session's lists, the selection, the page windows and file previews go, and the engine closes the project
 * (`closeOpenProject`: stack, store, file handle, linked folder). Asks nothing: whether there is unsaved work to ask
 * about first is `projectUnsavedNow()`, the layout's question. `discard`: the work was given up on purpose
 * („Nicht speichern“), so its backup is forgotten too and no „Wiederherstellen“ offers it after a reload.
 */
export async function backToStart(options: { discard?: boolean } = {}): Promise<void> {
  endDemo();
  useLists.reset();
  select(null);
  closeAllPageWindows();
  closeAllFilePreviews();
  closeOpenProject();
  if (options.discard) await discardBackup();
}

/** Einen angelegten Workflow im Motor öffnen. Gibt die Ablehnung zurück, sonst `null`. */
export async function openWorkflow(id: string, occasion: string): Promise<string | null> {
  if (sp().activeTrack === id) return null;
  await passOnLv(occasion);
  if (!sp().openTrack(id)) return sp().message ?? id;
  // Modulergebnisse werden neu gerechnet, nie gespeichert; ein nicht aktuelles LV bleibt, wie es ist.
  // The run is no edit; unsaved work carried over from the Spur just left stays unsaved.
  if (st().workflow.blocks.length > 0) {
    const unsaved = st().dirty;
    await runOnOpen();
    quiet();
    useStore.setState(unsaved ? { dirty: true, saved: false } : { dirty: false });
  }
  useStore.setState({ toasts: [] });
  return null;
}

export interface Opened {
  /** Die Ablehnung des Motors, oder `null`. */
  problem: string | null;
  /** Die Station, die das Layout zeigen soll. */
  station: string | null;
  /** Der Workflow wurde eben angelegt. */
  created: boolean;
}

/**
 * Ein Sprung der Navigation zu einem Workflow (`NavZiel`): der Workflow wird geöffnet — ein noch
 * nicht angelegter erst angelegt (die Abrechnung über `bauSpurFuer`) —, und die Station ist die
 * genannte oder die Startseite des Workflows (`startStation`).
 */
export async function openTarget(target: Extract<NavTarget, { kind: 'workflow' }>, occasion: string): Promise<Opened> {
  let id = target.track;
  let created = false;
  if (!id) {
    const existing = trackFor(target.phase, target.trade);
    if (existing) id = existing.id;
    else if (target.phase === 'bau' && target.trade) {
      id = sp().constructionTrackFor(target.trade);
      if (!id) return { problem: sp().message ?? target.phase, station: null, created: false };
      created = true;
    } else {
      // An old LV kind is a node of the LV-Erstellung: what is created is the LV-Erstellung.
      const phase: PhaseKey = isOldLvKind(target.phase) ? 'lv-erstellung' : target.phase;
      const reason = sp().aendere((stack, w) => addTrack(stack, { phase, trade: target.trade }, w));
      if (reason) return { problem: reason, station: null, created: false };
      id = trackFor(target.phase, target.trade)?.id ?? null;
      created = id !== null;
    }
  }
  if (!id) return { problem: target.phase, station: null, created: false };
  if (target.trade) sp().setActiveTrade(target.trade);
  const problem = await openWorkflow(id, occasion);
  if (problem) return { problem, station: null, created };
  const track = sp().stack?.tracks.find((s) => s.id === id);
  return { problem: null, station: target.station ?? startStation(target.phase, track?.steps ?? []), created };
}

/** Ein neues Gewerk; gibt die Ablehnung zurück, sonst `null`. Das neue Gewerk wird das aktive. */
export function createTrade(name: string): string | null {
  const reason = sp().aendere((stack, w) => addTrade(stack, { name }, w));
  if (reason) return reason;
  sp().setActiveTrade(sp().stack?.trades.at(-1)?.id ?? null);
  return null;
}

/**
 * Das Projekt speichern — die eine Speicherfunktion aller Layouts: mit
 * verbundenem Projektordner nach `00_Projekt/projekt.lvstudio` (mit Sicherung in
 * `90_Sicherungen`), sonst als Download. Gibt zurück, wohin (`saveSentence` sagt es), ohne Projekt `null`.
 */
export function saveProject(): Promise<SaveResult | null> {
  return saveProjectFile();
}

/** Der Satz, wohin gespeichert wurde, in den Worten des Layouts (`texts.filing.save`). */
export function saveSentence(r: SaveResult, words: SharedTexts['filing']['save']): string {
  if (r.where === 'ordner') return words.folder(useProjectFolder.getState().name ?? '', r.path, r.backup);
  if (r.where === 'download') return words.download(r.name);
  return words.failed(r.reason);
}

/** Eine `.lvstudio` (auch die ältere `.lvprojekt`) oder klassische `.gbn` lesen; das Paket entscheidet, welche es ist. */
export async function readProjectFile(file: File): Promise<{ ok: true } | { ok: false; reason: string }> {
  const text = await file.text();
  useLists.reset();
  // The one open path: read, then run as on a switch of the Spur.
  const r = await openProjectText(text, file.name);
  if (r.ok) quiet();
  return r;
}

/**
 * „Wiederherstellen“ (NB2): das ganze Projekt aus der Sicherung, geöffnet wie eine gespeicherte Datei,
 * als nicht gespeichert markiert. `false`: nichts geladen.
 */
export async function restoreFromBackup(): Promise<boolean> {
  useLists.reset();
  const ok = await restoreBackup();
  if (ok) quiet();
  return ok;
}

/** Rückgängig im LV (der Verlauf des Projekts); `null`, wenn es nichts gibt. */
export function undo(): LvResult | null {
  return st().canUndoLv() ? st().undoLv() : null;
}

export function repeat(): LvResult | null {
  return st().canRedoLv() ? st().redoLv() : null;
}

/**
 * Was jede Sitzung nebenher tut: der Fahrplan der offenen Spur folgt dem Motor, ungesicherte
 * Änderungen gehen nach zwei Sekunden in den Zwischenspeicher (Wiederherstellen), mit ungesicherten
 * Änderungen fragt der Browser vor dem Neuladen oder Schließen, und eine auf das Fenster gezogene
 * Datei wird gelesen wie über „Datei lesen“.
 */
export function useSession(): void {
  useEffect(() => followSteps(), []);
  useEffect(() => trackLastRun(), []);
  useEffect(() => {
    // The backup of the whole project (NB2): two seconds after the last change of the LV or of the
    // project, while there is unsaved work; a save in between forgets it, so nothing is written then.
    let t: ReturnType<typeof setTimeout> | null = null;
    const later = () => {
      if (!useStore.getState().dirty) return;
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        t = null;
        if (useStore.getState().dirty) void writeBackup();
      }, 2000);
    };
    const stops = [useStore.subscribe(later), useStack.subscribe(later)];
    return () => {
      for (const stop of stops) stop();
      if (t) clearTimeout(t);
    };
  }, []);
  useEffect(() => {
    // Unsaved work: the browser asks before the tab reloads or closes (it words the question itself). The PDF
    // tool's markings are not in the project: unsaved ones are asked for as well.
    const ask = (e: BeforeUnloadEvent) => {
      if (!useStore.getState().dirty && !planWorkUnsaved()) return;
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', ask);
    return () => window.removeEventListener('beforeunload', ask);
  }, []);
  useEffect(() => {
    const withFile = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes('Files');
    const about = (e: DragEvent) => {
      if (withFile(e)) e.preventDefault();
    };
    const from = (e: DragEvent) => {
      if (!withFile(e)) return;
      e.preventDefault();
      const f = e.dataTransfer?.files?.[0];
      if (f) void importFile(f);
    };
    window.addEventListener('dragover', about);
    window.addEventListener('drop', from);
    return () => {
      window.removeEventListener('dragover', about);
      window.removeEventListener('drop', from);
    };
  }, []);
}
