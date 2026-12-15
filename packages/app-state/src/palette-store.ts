/**
 * The palette in the app: own
 * workflows and phases, kept outside any project.
 *
 * - **Where it lives:** the browser remembers it under `lv-studio:palette` (in memory for the
 *   session where there is no storage); it is never part of a project. A file
 *   (`lvstudio-palette/1`) carries it to a colleague, and loading one adds its entries.
 * - **Laying in:** the workflow on the level the Baukasten shows, or a phase of the project with its
 *   workflows for the open Gewerk. The own blocks they use go along.
 * - **Putting in:** through the paths the app has, never a second one (`@lv-studio/palette`): a
 *   workflow as one Workflow node in the open Spur, a phase as new Spuren. What did not fit is
 *   named. The project log says what was put in; it only grows.
 * - **Confirmation does not travel:** own blocks from a loaded file arrive with every factor
 *   unconfirmed, as when a block file is taken in.
 */
import { appendLog } from '@lv-studio/core';
import {
  resetConfirmation,
  blockIdOf,
  type OwnBlock,
  findInRegister,
} from '@lv-studio/eigene-bausteine';
import {
  exampleEntries,
  remove,
  add,
  brokenSentences,
  emptyPalette,
  type Palette,
  paletteFileName,
  type PaletteEntry,
  paletteFromObject,
  readPalette,
  writePalette,
  insertPhase,
  phaseEntry,
  interfaceOf,
  interfaceSentence,
  insertWorkflow,
  kindAt,
  workflowEntry,
  merge,
} from '@lv-studio/palette';
import { withLog } from '@lv-studio/stapel';
import { workflowAtPath, changeWorkflowAtPath, WORKFLOW_NODE_ID, workflowInWorkflowProblem } from '@lv-studio/workflow';
import { create } from 'zustand';
import { ownRegisterFrom } from './own-blocks/own-blocks.js';
import { graphLockProblem } from './graph-lock.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

export const PALETTE_KEY = 'lv-studio:palette';
let inTheStorage: string | null = null;

function storage(): Storage | null {
  try {
    return (globalThis as { localStorage?: Storage }).localStorage ?? null;
  } catch {
    return null;
  }
}

/** The stored palette. An unreadable one starts empty and says so; broken entries are named. */
export function paletteFromStorage(): { palette: Palette; meldung: string | null } {
  let text: string | null = inTheStorage;
  try {
    const s = storage();
    if (s) text = s.getItem(PALETTE_KEY) ?? inTheStorage;
  } catch {
    /* blocked: the session copy */
  }
  if (!text) return { palette: emptyPalette(), meldung: null };
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { palette: emptyPalette(), meldung: 'Gespeicherte Palette nicht lesbar: kein gültiges JSON.' };
  }
  const r = paletteFromObject(raw);
  if (!r.ok) return { palette: emptyPalette(), meldung: `Gespeicherte Palette nicht lesbar: ${r.fehler}` };
  // Settings bound to one LV in a palette stored before they were left out: dropped on reading, said
  // once, and the palette stored without them so the note does not come back on every start.
  if (r.weggelassen.length > 0) paletteSave(r.palette);
  const said = [...brokenSentences(r.kaputt), ...r.weggelassen];
  return { palette: r.palette, meldung: said.length > 0 ? said.join(' ') : null };
}

function paletteSave(p: Palette): void {
  const text = writePalette(p);
  inTheStorage = text;
  try {
    storage()?.setItem(PALETTE_KEY, text);
  } catch {
    /* full or blocked: the session copy stays, the file still works */
  }
}

/** For tests: forget the session copy. */
export function paletteForget(): void {
  inTheStorage = null;
  try {
    storage()?.removeItem(PALETTE_KEY);
  } catch {
    /* nothing to forget */
  }
}

export interface PaletteResult {
  ok: boolean;
  /** One sentence for the toast. */
  text: string;
  /** What was left out or is worth knowing, one sentence each. */
  messages: string[];
}

const no = (text: string): PaletteResult => ({ ok: false, text, messages: [] });

export interface PaletteState {
  palette: Palette;
  /** Why the stored palette could not be read (whole or in part); null when fine. */
  message: string | null;
  /** The examples (read only), fresh each call. */
  examples: () => PaletteEntry[];
  /** The workflow on the level the Baukasten shows into the palette. */
  workflowHineinlegen: (details: { name: string; description?: string }) => PaletteResult;
  /** A phase of the open project, with its workflows for the open Gewerk, into the palette. */
  phaseHineinlegen: (phaseId: string, details: { name?: string; description?: string }) => PaletteResult;
  /**
   * Put an entry (own or example) in: a workflow into the open Spur, a phase into the project. A phase's
   * per-Gewerk workflows go to `trade` when given (the LV a layout shows), else to the open Spur's Gewerk.
   */
  insert: (id: string, trade?: string) => PaletteResult;
  remove: (id: string) => PaletteResult;
  /** One entry, or with no id the whole palette, as a file to pass on. Null when there is nothing. */
  asFile: (id?: string) => { name: string; content: string } | null;
  /** Add the entries of a palette file. Not a palette: refused whole; broken entries named. */
  fileLoad: (text: string) => PaletteResult;
}

function finde(blockId: string): OwnBlock | undefined {
  return findInRegister(ownRegisterFrom(useStore.getState()), blockId);
}

/** Who and when, from the stack's clock (injectable in tests). */
function now(): string {
  return useStack.getState().now();
}

/** The carried blocks this machine does not know join the open Spur's project copy (so it carries them). */
function blocksIntoTheProject(blocks: readonly OwnBlock[]): string[] {
  const created = blocks.filter((b) => !finde(blockIdOf(b)));
  if (created.length > 0) useStore.setState((s) => ({ ownBlocksProject: [...s.ownBlocksProject, ...created] }));
  return created.map((b) => `Eigener Baustein „${b.name}“ v${b.version} kam aus der Palette mit.`);
}

/** For new Spuren: the carried blocks join the own library when it has none of that id. */
function blocksInLibrary(blocks: readonly OwnBlock[]): string[] {
  const out: string[] = [];
  for (const b of blocks) {
    if (finde(blockIdOf(b))) continue;
    const r = useStore.getState().ownBlockSave(b);
    out.push(
      r.ok
        ? `Eigener Baustein „${b.name}“ v${b.version} kam aus der Palette in die eigenen Bausteine.`
        : `Eigener Baustein „${b.name}“ v${b.version} nicht übernommen: ${r.text}`,
    );
  }
  return out;
}

function entryFrom(p: Palette, id: string): PaletteEntry | undefined {
  return p.eintraege.find((e) => e.id === id) ?? exampleEntries().find((e) => e.id === id);
}

export const usePalette = create<PaletteState>((set, get) => {
  const start = paletteFromStorage();
  const setStored = (palette: Palette) => {
    paletteSave(palette);
    set({ palette });
  };

  return {
    palette: start.palette,
    message: start.meldung,
    examples: exampleEntries,

    workflowHineinlegen: ({ name, description }) => {
      const s = useStore.getState();
      const workflow = workflowAtPath(s.workflow, s.kitPath);
      // The node's kind travels with its inside, so it comes back as a node of that kind.
      const r = workflowEntry(
        get().palette,
        workflow,
        { name, ...(description ? { beschreibung: description } : {}), datum: now(), ...kindAt(s.workflow, s.kitPath) },
        finde,
      );
      if (!r.ok) return no(r.grund);
      setStored(add(get().palette, r.eintrag));
      const merged = r.eintrag.bausteine.length;
      return {
        ok: true,
        text: `„${r.eintrag.name}“ liegt in der Palette (${workflow.blocks.length} ${workflow.blocks.length === 1 ? 'Baustein' : 'Bausteine'}${merged > 0 ? `, ${merged} eigene mitgenommen` : ''}).`,
        messages: [...(r.eintrag.art === 'workflow' ? [interfaceSentence(interfaceOf(r.eintrag.inhalt.workflow))] : []), ...r.hinweise],
      };
    },

    phaseHineinlegen: (phaseId, { name, description }) => {
      const { stack, activeTrack, activeTrade } = useStack.getState();
      if (!stack) return no('Kein Projekt geöffnet.');
      const trade = stack.tracks.find((x) => x.id === activeTrack)?.trade ?? activeTrade;
      const open = useStore.getState().workflow;
      const r = phaseEntry(
        get().palette,
        stack,
        phaseId,
        trade,
        { name: name ?? '', ...(description ? { beschreibung: description } : {}), datum: now() },
        finde,
        // The open Spur's workflow lives in the engine, the stack holds it as last written back.
        (trackId) => (trackId === activeTrack ? open : undefined),
      );
      if (!r.ok) return no(r.grund);
      setStored(add(get().palette, r.eintrag));
      const n = r.eintrag.art === 'phase' ? r.eintrag.inhalt.workflows.length : 0;
      return { ok: true, text: `Phase „${r.eintrag.name}“ liegt in der Palette (${n} Workflow${n === 1 ? '' : 's'}).`, messages: r.hinweise };
    },

    insert: (id, chosenTrade) => {
      const locked = graphLockProblem();
      if (locked) return no(locked);
      const e = entryFrom(get().palette, id);
      if (!e) return no('Dieser Eintrag ist nicht in der Palette.');
      if (e.art === 'workflow') {
        const s = useStore.getState();
        // Q40: the palette's workflow becomes a Workflow node: never inside a Workflow (NE16.7).
        // An entry of only Workflows (a whole level of Workflows) puts them beside the others (`insertWorkflow`).
        const inside = e.inhalt.workflow.blocks;
        const onlyWorkflows = inside.length > 0 && inside.every((b) => b.definition === WORKFLOW_NODE_ID);
        const nested = workflowInWorkflowProblem(s.kitPath, onlyWorkflows ? [] : inside);
        if (nested) return no(nested);
        const messages = blocksIntoTheProject(e.bausteine);
        // Ids free in the whole graph of the track, not only on the open level.
        const r = insertWorkflow(workflowAtPath(s.workflow, s.kitPath), e, undefined, undefined, s.workflow);
        messages.push(...r.meldungen);
        const text = `Aus der Palette eingesetzt: Workflow „${e.name}“ als Workflow${messages.length > 0 ? ` (${messages.length} Hinweis${messages.length === 1 ? '' : 'e'})` : ''}`;
        const project = s.project;
        useStore.setState({
          workflow: changeWorkflowAtPath(s.workflow, s.kitPath, () => r.workflow),
          selectedBlock: r.knotenId,
          selectedConnection: null,
          ...(project ? { project: { ...project, log: appendLog(project.log, 'edit', text, now()) } } : {}),
          dirty: true,
          saved: false,
        });
        const st = useStack.getState();
        if (st.stack && st.activeTrack) {
          const track = st.activeTrack;
          st.aendere((stack, when) => withLog(stack, when, text, track));
        }
        return { ok: true, text: `„${e.name}“ eingesetzt. ${interfaceSentence(r.schnittstelle)}`, messages };
      }
      const st = useStack.getState();
      if (!st.stack) return no('Kein Projekt geöffnet: eine Phase wird in ein Projekt eingesetzt.');
      const trade = chosenTrade ?? st.stack.tracks.find((x) => x.id === st.activeTrack)?.trade ?? st.activeTrade;
      const messages = blocksInLibrary(e.bausteine);
      let result: ReturnType<typeof insertPhase> | null = null;
      const reason = st.aendere((stack, when) => {
        result = insertPhase(stack, e, trade, when);
        return result;
      });
      const r = result as ReturnType<typeof insertPhase> | null;
      if (reason || !r || !r.ok) return no(reason ?? 'Die Phase ließ sich nicht einsetzen.');
      messages.push(...r.meldungen);
      return {
        ok: true,
        text: `Phase „${e.name}“ eingesetzt: ${r.spuren.length} neue${r.spuren.length === 1 ? 'r' : ''} Workflow${r.spuren.length === 1 ? '' : 's'}.`,
        messages,
      };
    },

    remove: (id) => {
      const e = get().palette.eintraege.find((x) => x.id === id);
      if (!e) return no(id.startsWith('beispiel:') ? 'Ein Beispiel lässt sich nicht entfernen.' : 'Dieser Eintrag ist nicht in der Palette.');
      setStored(remove(get().palette, id));
      return { ok: true, text: `„${e.name}“ aus der Palette entfernt.`, messages: [] };
    },

    asFile: (id) => {
      const p = get().palette;
      if (id === undefined) return p.eintraege.length > 0 ? { name: paletteFileName(), content: writePalette(p) } : null;
      const e = entryFrom(p, id);
      return e ? { name: paletteFileName(e.name), content: writePalette({ eintraege: [e] }) } : null;
    },

    fileLoad: (text) => {
      const r = readPalette(text);
      if (!r.ok) return no(r.fehler);
      // Confirmation does not travel: every factor of a carried block arrives unconfirmed.
      const entries = r.palette.eintraege.map((e) => ({
        ...e,
        bausteine: e.bausteine.map((b) => resetConfirmation(b).block),
      }));
      const z = merge(get().palette, entries);
      if (z.dazu.length > 0) setStored(z.palette);
      const messages = [
        ...brokenSentences(r.kaputt),
        ...r.hinweise,
        ...(z.schonDa.length > 0 ? [`Schon in der Palette: ${z.schonDa.map((n) => `„${n}“`).join(', ')}.`] : []),
      ];
      return {
        ok: z.dazu.length > 0 || r.kaputt.length === 0,
        text:
          z.dazu.length > 0
            ? `${z.dazu.length} Eintr${z.dazu.length === 1 ? 'ag' : 'äge'} in die Palette geladen${r.kaputt.length > 0 ? `, ${r.kaputt.length} nicht gelesen` : ''}.`
            : r.kaputt.length > 0
              ? `Nichts geladen: ${r.kaputt.length} Eintr${r.kaputt.length === 1 ? 'ag' : 'äge'} nicht lesbar.`
              : 'Nichts Neues: alles schon in der Palette.',
        messages,
      };
    },
  };
});
