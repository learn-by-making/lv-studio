// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import type { GenerationResult } from '@lv-studio/core';
import { addBlock, mainLvBlock, reportId, valuesOf } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { demoBlocksIn, demoConditionMet, demoExamples, demoProgress, demoSteps, demoTarget, type DemoBlock, type DemoWindowKey } from './demo.js';
import { type DemoHands, demoStateNow, performDemoAction } from './demo-now.js';
import { adoptEstimatedPrices, confirmEstimatedPrices, estimatedPricesOf } from './estimates.js';
import { EXAMPLES_WITHOUT_RUN, type ExampleId, loadExample } from './examples.js';
import { confirmBlockCheckpoint, refreshMainLv, refreshNode, setBlockCheckpoint } from './refresh.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/**
 * NE5.1 and NE5.2: „Demo starten“ builds the example without a run, and the steps of its guided demo
 * follow the state alone. The walk does what each step asks, through the store, and sees exactly that
 * step become done — and no later one before its time.
 */

const read = (folder: string) => {
  const dir = fileURLToPath(new NodeURL(`../../../beispiele/${folder}/`, import.meta.url));
  const out: Record<string, Uint8Array> = {};
  for (const name of readdirSync(dir)) out[`${folder}/${name}`] = new Uint8Array(readFileSync(join(dir, name)));
  return out;
};
const FOLDERS: Record<'lerchenbuehl' | 'kiebitzhang', string> = { lerchenbuehl: 'kita-lerchenbuehl', kiebitzhang: 'realschule-kiebitzhang' };
const s = () => useStore.getState();

async function startDemo(id: 'lerchenbuehl' | 'kiebitzhang') {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  return loadExample(id, read(FOLDERS[id]), { run: false });
}

const rid = (which: DemoBlock): string => {
  const f = demoBlocksIn(s().workflow, which)[0];
  if (!f) throw new Error(`kein Baustein ${which.definition}`);
  return reportId(f.path, f.block.id);
};
const mainRid = () => {
  const m = mainLvBlock(s().workflow);
  if (!m) throw new Error('kein Haupt-LV');
  return reportId(m.path, m.block.id);
};
/** NF4: the windows a step opens; the frame's dock says which are open, here all of them once opened. */
const OPENED: readonly DemoWindowKey[] = ['projekt', 'workflow', 'dateien', 'eigenschaften'];
const stateWith = (windows: readonly DemoWindowKey[] = OPENED) => ({ ...demoStateNow(), windows });
const doneNow = (id: ExampleId, windows?: readonly DemoWindowKey[]) => demoProgress(demoSteps(id), stateWith(windows)).done;

/** Exactly the first `n` steps are done (the windows of the first steps open). */
function expectDone(id: ExampleId, n: number, windows?: readonly DemoWindowKey[]) {
  const steps = demoSteps(id);
  expect(doneNow(id, windows), steps[n]?.id ?? 'alle').toEqual(steps.map((_, i) => i < n));
}

/** A quantity changed by hand on a position that has one. */
function byHand(): string {
  const p = (s().project?.positions ?? []).find((x) => !x.flags.isRemoved && x.source.quantity > 0);
  if (!p) throw new Error('keine Position mit Menge');
  s().requestUnlock({ positionKey: p.key, field: 'quantity' });
  s().applyManualValue(12.5, 'Aufmaß auf der Baustelle');
  return p.key;
}

/** A second run that really runs the LV again keeps the value by hand (`carryManual`), and the step stays done. */
async function secondRunKeeps(id: ExampleId, key: string, n: number) {
  const rid = mainRid();
  // The LV runs again (as after a source was loaded anew), nothing behind it.
  await s().generateLv({ target: rid, force: true });
  expect(s().runReport?.reused ?? []).not.toContain(rid);
  const lv = valuesOf<GenerationResult>(s().runReport?.outputs.get(rid), 'lv')[0];
  expect(lv?.positions.find((p) => p.key === key)?.overrides.quantity?.value).toBe(12.5);
  expectDone(id, n);
}

describe('„Demo starten“: where the demo begins', () => {
  for (const id of ['lerchenbuehl', 'kiebitzhang'] as const) {
    it(`${id}: nothing is done at the start; opening the three left windows does the first three steps (NF4)`, async () => {
      expect((await startDemo(id)).ok).toBe(true);
      expectDone(id, 0, []);
      expect(demoProgress(demoSteps(id), stateWith([])).next).toBe(0);
      expectDone(id, 1, ['projekt']);
      expectDone(id, 2, ['projekt', 'workflow']);
      expectDone(id, 3);
      expect(demoSteps(id).slice(0, 3).map((x) => x.place)).toEqual([
        { kind: 'schalter', window: 'projekt' },
        { kind: 'schalter', window: 'workflow' },
        { kind: 'schalter', window: 'dateien' },
      ]);
    }, 60_000);
  }

  it('the examples with a guided demo are those that open without a run', () => {
    expect([...EXAMPLES_WITHOUT_RUN].sort()).toEqual(demoExamples().sort());
  });
});

describe('the steps are data (NE5.2, NE5.3)', () => {
  it('each step has two short sentences at most, a place in the example and a condition; never „Station“', async () => {
    for (const id of demoExamples()) {
      await startDemo(id as 'lerchenbuehl' | 'kiebitzhang');
      const steps = demoSteps(id);
      expect(steps.length).toBeGreaterThan(8);
      expect(new Set(steps.map((x) => x.id)).size).toBe(steps.length);
      for (const step of steps) {
        expect(step.text.length, step.id).toBeGreaterThan(40);
        // NF4: the box at the marked place holds the explanation, two short sentences at most.
        expect(step.text.match(/[.!?][“]?(\s|$)/g)?.length ?? 0, step.id).toBeLessThanOrEqual(2);
        expect(step.text.length, step.id).toBeLessThanOrEqual(170);
        expect(`${step.title} ${step.text}`, step.id).not.toMatch(/Station|Bausteinart/);
        // „Zeig mir, wo“ finds its place in the project as it starts (a Baustein not yet there has another place).
        expect(demoTarget(step.place, s().workflow), step.id).not.toBeNull();
      }
    }
  }, 60_000);

  it('Kita Lerchenbühl: the steps of NC5 in their order, the left windows first (NF4)', () => {
    expect(demoSteps('lerchenbuehl').map((x) => x.id)).toEqual([
      'projekt',
      'workflow',
      'ablage',
      'raumliste',
      'liste',
      'flaechen',
      'positionsfaecher',
      'lv',
      'von-hand',
      'pruefpunkt',
      'schaetzpreise',
      'schaetzpreis',
      'ausgeben',
    ]);
  });

  it('Realschule Am Kiebitzhang: no step of the Leistungsfächer since it is postponed (B5.24)', () => {
    const ids = demoSteps('kiebitzhang').map((x) => x.id);
    expect(ids).not.toContain('leistungsfaecher');
    expect(ids.indexOf('von-hand')).toBe(ids.indexOf('lv') + 1);
  });

  it('docs/demo-pruefliste.md (NE5.5) names every step of both examples, in their order', () => {
    const page = readFileSync(fileURLToPath(new NodeURL('../../../docs/demo-pruefliste.md', import.meta.url)), 'utf-8');
    const sections = { lerchenbuehl: page.split('## Kita Lerchenbühl')[1]?.split('## ')[0] ?? '', kiebitzhang: page.split('## Realschule Am Kiebitzhang')[1]?.split('## ')[0] ?? '' };
    for (const id of ['lerchenbuehl', 'kiebitzhang'] as const) {
      const at = demoSteps(id).map((step, i) => sections[id].indexOf(`${i + 1}. **${step.title}.**`));
      expect(at, id).not.toContain(-1);
      expect([...at].sort((a, b) => a - b), id).toEqual(at);
    }
  });

  it('a condition is not met by another project, nor by an Ablage that lacks a file', async () => {
    await startDemo('kiebitzhang');
    const state = demoStateNow();
    expect(demoConditionMet({ kind: 'projekt', name: 'Kita Lerchenbühl', unit: 'Bodenbelag' }, state)).toBe(false);
    expect(demoConditionMet({ kind: 'fenster', window: 'dateien' }, state)).toBe(false);
    expect(demoConditionMet({ kind: 'fenster', window: 'dateien' }, { ...state, windows: ['dateien'] })).toBe(true);
    expect(demoConditionMet({ kind: 'eingefuegt', block: { definition: 'schaetzpreise' } }, state)).toBe(false);
    expect(demoConditionMet({ kind: 'eingefuegt', block: { definition: 'flaechengewerke' } }, state)).toBe(true);
    expect(demoConditionMet({ kind: 'ablage', files: [...state.ablage, 'fehlt.csv'] }, state)).toBe(false);
    expect(demoProgress([], state)).toEqual({ done: [], count: 0, next: 0, finished: false });
  });
});

describe('the walk through Kita Lerchenbühl: each step done by doing what it asks (NE5.2)', () => {
  it('follows the state step by step to „LV ausgeben“', async () => {
    const id = 'lerchenbuehl';
    await startDemo(id);
    expectDone(id, 3);
    // ③ IN reads the room list: ↻ at its „Liste“.
    await refreshNode(rid({ definition: 'liste', listType: 'raeume' }));
    expectDone(id, 4);
    // ④ the door list too.
    await refreshNode(rid({ definition: 'liste', listType: 'tueren' }));
    expectDone(id, 5);
    // ⑤ „Flächengewerke“.
    await refreshNode(rid({ definition: 'flaechengewerke' }));
    expectDone(id, 6);
    // ⑥ „Listen → Positionen“.
    await refreshNode(rid({ definition: 'list2lv' }));
    expectDone(id, 7);
    // ⑦ „LV erzeugen“.
    await refreshMainLv();
    expectDone(id, 8);
    // ⑧ a value by hand, kept by the next run.
    const key = byHand();
    expectDone(id, 9);
    await secondRunKeeps(id, key, 9);
    // ⑨ a Prüfpunkt at „Listen → Positionen“: set (what follows is „ungeprüft“), then confirmed. It holds
    // for what is before it, so the later steps do not open it again.
    const fan = rid({ definition: 'list2lv' });
    setBlockCheckpoint(fan, true);
    expect(demoStateNow().checkpoints.get(fan)).toBe('open');
    expectDone(id, 9);
    confirmBlockCheckpoint(fan);
    expectDone(id, 10);
    // ⑩ a Schätzpreis from the example prices, confirmed and taken over.
    expect((await s().priceDatabaseExampleShow(true, read('preisdatenbank'))).ok).toBe(true);
    // „Schätzpreise“ behind the LV in „LV zusammenstellen“, where the planner inserts it.
    const main = mainLvBlock(s().workflow);
    s().kitJump(main?.path ?? []);
    expect(s().addBlockToWorkflow('schaetzpreise', { level: true })).toBeNull();
    expect(demoBlocksIn(s().workflow, { definition: 'schaetzpreise' })[0]?.path).toEqual(main?.path);
    expectDone(id, 11);
    await refreshNode(rid({ definition: 'schaetzpreise' }));
    expectDone(id, 11);
    const at = rid({ definition: 'schaetzpreise' });
    const proposal = estimatedPricesOf(s(), at)?.vorschlaege.find((v) => v.vorschlag !== null);
    if (!proposal) throw new Error('kein Vorschlag');
    expect(confirmEstimatedPrices(at, [proposal.positionKey])).toBe(1);
    expect(adoptEstimatedPrices(at).ok).toBe(true);
    expectDone(id, 12);
    // ⑪ „LV ausgeben“: a GAEB file and a PDF.
    await refreshNode(rid({ definition: 'lv-ausgeben' }));
    expectDone(id, 13);
    expect(demoStateNow().checkpoints.get(fan)).toBe('confirmed');
    expect(demoProgress(demoSteps(id), stateWith()).finished).toBe(true);
  }, 180_000);
});

describe('the walk through Realschule Am Kiebitzhang', () => {
  it('follows the state step by step to „LV ausgeben“', async () => {
    const id = 'kiebitzhang';
    await startDemo(id);
    expectDone(id, 3);
    await refreshNode(rid({ definition: 'liste', listType: 'raeume' }));
    expectDone(id, 4);
    await refreshNode(rid({ definition: 'liste', listType: 'tueren' }));
    // One of the two lists is not enough.
    expectDone(id, 4);
    await refreshNode(rid({ definition: 'liste', listType: 'andere' }));
    expectDone(id, 5);
    await refreshNode(rid({ definition: 'flaechengewerke' }));
    expectDone(id, 6);
    const fans = demoBlocksIn(s().workflow, { definition: 'list2lv' });
    expect(fans).toHaveLength(6);
    for (const [i, f] of fans.entries()) {
      // Each of the six must have run.
      expectDone(id, 6);
      await refreshNode(reportId(f.path, f.block.id));
      if (i < fans.length - 1) expectDone(id, 6);
    }
    expectDone(id, 7);
    await refreshMainLv();
    expectDone(id, 8);
    const key = byHand();
    expectDone(id, 9);
    await secondRunKeeps(id, key, 9);
    await refreshNode(rid({ definition: 'lv-ausgeben' }));
    expectDone(id, 10);
  }, 180_000);
});

describe('„weiter“ does the step (NF4b): each step’s action, through the store', () => {
  /** The layout's part, here: windows kept as opened, a Baustein added as the Baukasten does. */
  function hands(opened: DemoWindowKey[]): DemoHands {
    return {
      openWindow: (w) => void opened.push(w),
      addBlock: async (definition) => s().addBlockToWorkflow(definition, { level: true }),
      recalculate: async () => undefined,
      exampleFiles: () => read('preisdatenbank'),
    };
  }

  for (const id of ['lerchenbuehl', 'kiebitzhang'] as const) {
    it(`${id}: every action in order does its step, and the LV exists at the end`, async () => {
      await startDemo(id);
      // The example prices are shown only by the step that needs them.
      if (s().priceDatabaseExample) await s().priceDatabaseExampleShow(false);
      const opened: DemoWindowKey[] = [];
      const steps = demoSteps(id);
      for (const [i, step] of steps.entries()) {
        const acted = await performDemoAction(step.action, hands(opened));
        expect(acted, step.id).toEqual({ ok: true });
        expect(doneNow(id, opened)[i], step.id).toBe(true);
      }
      expect(demoProgress(steps, stateWith(opened)).finished).toBe(true);
      expect((s().project?.positions ?? []).length).toBeGreaterThan(0);
    }, 180_000);
  }

  it('an action that cannot run says why and changes nothing: ↻ of a block whose input has no wire', async () => {
    await startDemo('kiebitzhang');
    // A Mengenfächer set on the plane without a wire (the Leistungsfächer was this case until B5.24).
    useStore.setState({ workflow: addBlock(s().workflow, 'mengenfaecher').workflow });
    const acted = await performDemoAction({ kind: 'aktualisieren', blocks: [{ definition: 'mengenfaecher' }] }, hands([]));
    expect(acted.ok).toBe(false);
    expect(!acted.ok && acted.why.kind === 'kannNicht' ? acted.why.state.error?.kind : null).toBe('eingangFehlt');
    expect(s().runReport).toBeNull();
    // Nothing loaded: „LV erzeugen“ refuses as its button does; nothing throws.
    expect((await performDemoAction({ kind: 'vonHand', value: 1, reason: 'x' }, hands([]))).ok).toBe(false);
  }, 60_000);
});
