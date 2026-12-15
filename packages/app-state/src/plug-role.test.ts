import 'fake-indexeddb/auto';
import { allBlocks, INPUT_NODE_ID, readPlugs } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/** NE14: the Rolle of a plug of IN is set through the store, logged, and survives save and open. */

const engine = () => useStore.getState();
const st = () => useStack.getState();

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, loaded: null, message: null });
  engine().newProject();
});

/** The first IN inside a Workflow node of the open LV-Erstellung, with the node's id. */
function firstIn(): { node: string; inId: string } {
  const found = allBlocks(engine().workflow).find((f) => f.block.definition === INPUT_NODE_ID && f.path.length === 1);
  if (!found) throw new Error('kein IN');
  return { node: found.path[0] as string, inId: found.block.id };
}

const plugsOfIn = (inId: string) => readPlugs(allBlocks(engine().workflow).find((f) => f.block.id === inId)?.block.config ?? {});

describe('the Rolle of a plug in the store', () => {
  it('is set on the Workflow node chosen without the Baukasten, logged, and kept through save and open', () => {
    st().newProject('2d', 'Erfundenes Bürohaus', ['Bodenbelag']);
    const { node, inId } = firstIn();
    if (plugsOfIn(inId).length === 0) expect(engine().kitPlugs(inId, { op: 'add' }, [node])).toBeNull();
    expect(engine().kitPlugs(inId, { op: 'role', index: 0, role: 'angebot' }, [node])).toBeNull();
    expect(plugsOfIn(inId)[0]?.role).toBe('angebot');
    expect(engine().project?.log.at(-1)?.text).toContain('Stecker 1: Verwendung Angebot');

    const text = st().saveStack();
    engine().newProject();
    expect(st().loadStack(text).ok).toBe(true);
    expect(plugsOfIn(inId)[0]?.role).toBe('angebot');

    expect(engine().kitPlugs(inId, { op: 'role', index: 0, role: null }, [node])).toBeNull();
    expect(plugsOfIn(inId)[0]?.role).toBeUndefined();
  });
});
