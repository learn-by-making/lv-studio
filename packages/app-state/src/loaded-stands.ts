/**
 * What is loaded in the project: the active Stand of every input, per LV.
 *
 * „Grundlagen“ is a project-wide Workflow; the engine holds its own content while it is open, not the
 * LVs' inputs. The Stände live in each LV's project (`Project.stands`, gbn/19): the open LV's in the
 * engine (`live`), every other LV's in its stored track content. So „what is loaded“ is read from the
 * LV tracks, never from the open track's sources. Pure: no React, no words.
 */
import type { Project, SourceStand } from '@lv-studio/lv-model';
import { lvTracks, type ProjectStack, type Track } from '@lv-studio/stapel';
import { innerWorkflow, instanceLabel, WORKFLOW_NODE_ID, type Workflow } from '@lv-studio/workflow';
import { projectFrom } from './stack-store.js';

/** One LV and the active Stand of each of its inputs, in the order the project keeps them. */
export interface LoadedOfLv {
  trade: string | null;
  /** The LV's name (the Gewerk's), else its id. */
  name: string;
  track: string;
  stands: LoadedStand[];
}

/** One active Stand; a block's file with the name of the Baustein that holds it (two blocks may read the same file). */
export interface LoadedStand {
  stand: SourceStand;
  /** The Baustein's name for a block's file (`bausteindatei`); null for a slot, or a block not in the graph. */
  block: string | null;
}

/** The name of block `id` on any level of a track's graph (block ids are unique in a Gewerk's graph). */
function blockLabelIn(workflow: Workflow, id: string): string | null {
  for (const b of workflow.blocks) {
    if (b.id === id) return instanceLabel(b);
    if (b.definition !== WORKFLOW_NODE_ID) continue;
    const inner = innerWorkflow(b);
    const found = inner ? blockLabelIn(inner, id) : null;
    if (found) return found;
  }
  return null;
}

const read = new WeakMap<object, Pick<Project, 'stands'> | null>();

/** A stored track content as a project, read once per content object; unreadable: null. */
function storedProject(track: Track): Pick<Project, 'stands'> | null {
  const content = track.content;
  if (content === undefined || content === null || typeof content !== 'object') return null;
  if (read.has(content)) return read.get(content) ?? null;
  let p: Pick<Project, 'stands'> | null = null;
  try {
    p = projectFrom(content);
  } catch {
    p = null;
  }
  read.set(content, p);
  return p;
}

/**
 * The loaded inputs of the project: per LV track (in the project's order) the active Stände; the open
 * track's from `live` (the engine's project). An LV with nothing loaded is left out, so an empty list
 * means nothing is loaded anywhere.
 */
export function loadedStandsOf(stack: Pick<ProjectStack, 'tracks' | 'trades'> | null, activeTrack: string | null, live: Pick<Project, 'stands'> | null): LoadedOfLv[] {
  if (!stack) return [];
  const out: LoadedOfLv[] = [];
  for (const track of lvTracks(stack)) {
    const project = track.id === activeTrack ? live : storedProject(track);
    const stands = (project?.stands ?? [])
      .filter((s) => s.active)
      .map((stand): LoadedStand => ({ stand, block: stand.source.kind === 'bausteindatei' ? blockLabelIn(track.workflow, stand.source.block) : null }));
    if (stands.length === 0) continue;
    const trade = track.trade ?? null;
    out.push({ trade, name: stack.trades.find((g) => g.id === trade)?.name ?? trade ?? track.name, track: track.id, stands });
  }
  return out;
}
