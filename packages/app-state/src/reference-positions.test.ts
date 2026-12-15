// @vitest-environment jsdom
/**
 * NE11.3 · NE11.4 · „Bezugspositionen finden“ in the store, on the demo and on Lindenhof (fictional): the block
 * proposes and never changes the LV; „Übernehmen“ writes one position's long text in the planner's wording with
 * the link, as a manual value with its reason, that a new run keeps; „Zurücknehmen“ and Strg+Z take it back;
 * the wording is an own setting of this browser; a proposal from a Teil-LV is written into that Teil-LV's layer.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { lvLayerOf } from '@lv-studio/core';
import { longTextOf, type Position, type Project, resolveTextRefs, textRefKeys } from '@lv-studio/lv-model';
import type { ReferenceProposal } from '@lv-studio/lv-vergleich';
import { connect } from '@lv-studio/workflow';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadExample } from './examples.js';
import {
  adoptReference,
  defaultReferenceWording,
  REFERENCE_FIELDS,
  REFERENCE_WORDING_KEY,
  type ReferencePayload,
  referencePayloadOf,
  referenceStateOf,
  undoReference,
  useReferenceWording,
} from './reference-positions.js';
import { mainLvRid } from './source-loaded.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const s = () => useStore.getState();
const project = () => s().project as Project;
const byKey = (key: string) => project().positions.find((p) => p.key === key) as Position;

const BUCHE = 'Sockelleiste aus Buche massiv, 60 x 16 mm, geschliffen, mit Montagekleber auf die Wand geklebt (fiktiv).';
const EICHE = 'Sockelleiste aus Eiche massiv, 60 x 16 mm, geschliffen, mit Montagekleber auf die Wand geklebt (fiktiv).';

function typeLongText(key: string, text: string): void {
  s().requestUnlock({ positionKey: key, field: 'longText' });
  s().applyManualValue(text, 'Text von Hand (fiktiv)');
}

describe('on the demo', () => {
  let base: Position;
  let other: Position;
  const rid = 'bz';
  const payload = () => referencePayloadOf(s().runReport, rid) as ReferencePayload;

  beforeAll(async () => {
    localStorage.removeItem(REFERENCE_WORDING_KEY);
    useReferenceWording.getState().resetWording();
    useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
    await s().startDemo();
    await s().generateLv();
    const live = project().positions.filter((p) => !p.flags.isRemoved && p.kind === undefined);
    base = live[0] as Position;
    other = live.find((p) => p !== base && p.unit === base.unit && p.oz > base.oz) as Position;
    expect(other).toBeTruthy();
    typeLongText(base.key, BUCHE);
    typeLongText(other.key, EICHE);
    // The block behind the main LV, comparing in the whole LV.
    const lv = s().workflow.blocks.find((b) => b.definition === 'lv')?.id as string;
    let w = s().workflow;
    w = { ...w, blocks: [...w.blocks, { id: rid, definition: 'bezugspositionen', config: { scope: 'lv' } }] };
    useStore.setState({ workflow: connect(w, lv, rid) });
    await s().generateLv();
  }, 60_000);

  it('proposes; the LV is not changed by the run', () => {
    const p = payload().proposals.find((x) => x.key === other.key) as ReferenceProposal;
    expect(p).toMatchObject({ targetKey: base.key, targetOz: byKey(base.key).oz, difference: 'Eiche statt Buche' });
    expect(p.lvBlock).toBe(mainLvRid(s().workflow));
    expect(payload().findings.some((f) => f.at.positionKey === other.key && f.severity === 'hinweis')).toBe(true);
    expect(longTextOf(byKey(other.key))).toBe(EICHE);
    expect(referenceStateOf(project(), s().workflow, p)).toBe('offen');
  });

  it('„Übernehmen“ writes the wording with the link as a manual value with its reason, one undo step', () => {
    const p = payload().proposals.find((x) => x.key === other.key) as ReferenceProposal;
    const undo = project().history.undo.length;
    const r = adoptReference(rid, p.id);
    expect(r.ok, r.ok ? '' : r.grund).toBe(true);
    const now = byKey(other.key);
    expect(textRefKeys(longTextOf(now))).toEqual([base.key]);
    expect(resolveTextRefs(longTextOf(now), project().positions)).toBe(`Ausführung wie Pos. ${byKey(base.key).oz}, jedoch Eiche statt Buche.`);
    expect(now.overrides.longText?.reason).toBe(`Bezugsposition übernommen aus „Bezugspositionen finden“ (${rid}): wie ${byKey(base.key).oz}`);
    expect(project().history.undo.length).toBe(undo + 1);
    expect(project().log.some((l) => l.text.includes(`Ausführung wie Pos. ${byKey(base.key).oz}`) && !l.text.includes('{{Pos:'))).toBe(true);
    expect(referenceStateOf(project(), s().workflow, p)).toBe('uebernommen');
    // Twice is refused with its reason.
    const again = adoptReference(rid, p.id);
    expect(again.ok).toBe(false);
  });

  it('„Zurücknehmen“ gives the text back; adopting again works', () => {
    const p = payload().proposals.find((x) => x.key === other.key) as ReferenceProposal;
    const r = undoReference(rid, p.id);
    expect(r.ok, r.ok ? '' : r.grund).toBe(true);
    expect(longTextOf(byKey(other.key))).toBe(EICHE);
    expect(adoptReference(rid, p.id).ok).toBe(true);
  });

  it('a new run keeps the adopted text (carryManual) and proposes it no more', async () => {
    await s().generateLv();
    expect(textRefKeys(longTextOf(byKey(other.key)))).toEqual([base.key]);
    expect(payload().proposals.some((x) => x.key === other.key)).toBe(false);
  });

  it('Strg+Z takes the adoption back', () => {
    expect(s().undoLv().ok).toBe(true);
    expect(textRefKeys(longTextOf(byKey(other.key)))).toEqual([]);
  });

  it('the wording is an own setting of this browser, with the OZ as a field', () => {
    expect(useReferenceWording.getState().wording).toEqual(defaultReferenceWording());
    const without = useReferenceWording.getState().setWording(['Wie oben, jedoch ', { field: REFERENCE_FIELDS.difference }]);
    expect(without).toMatch(/OZ der Bezugsposition/);
    const wording = ['Wie Position ', { field: REFERENCE_FIELDS.oz }, '; abweichend: ', { field: REFERENCE_FIELDS.difference }];
    expect(useReferenceWording.getState().setWording(wording)).toBeNull();
    expect(JSON.parse(localStorage.getItem(REFERENCE_WORDING_KEY) ?? '{}').parts).toEqual(wording);
    // A text with the field never holds the OZ as typed.
    expect(localStorage.getItem(REFERENCE_WORDING_KEY)).not.toMatch(/\d\.\d/);
    useReferenceWording.getState().resetWording();
    expect(localStorage.getItem(REFERENCE_WORDING_KEY)).toBeNull();
  });
});

describe('on Lindenhof: a proposal from a Teil-LV is written into that Teil-LV', () => {
  const LINDENHOF = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
  const FILES: Record<string, Uint8Array> = {};
  for (const name of readdirSync(LINDENHOF)) {
    if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(LINDENHOF, name)));
  }

  it('the Teil-LV’s layer gets the manual value, the main LV does not', async () => {
    useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
    await loadExample('lindenhof', FILES);
    const main = mainLvRid(s().workflow);
    const teil = [...(s().runReport?.outputs.entries() ?? [])]
      .flatMap(([, bundle]) => (bundle.lv ?? []) as { teilLv?: { block: string } }[])
      .map((lv) => lv.teilLv?.block)
      .find((b): b is string => !!b && b !== main);
    expect(teil).toBeTruthy();
    const layer = lvLayerOf(project(), teil as string, main);
    const live = (layer?.positions ?? []).filter((p) => !p.flags.isRemoved);
    const [a, b] = live;
    expect(a && b).toBeTruthy();
    const proposal: ReferenceProposal = {
      id: `${(b as Position).key}→${(a as Position).key}`,
      lvBlock: teil as string,
      key: (b as Position).key,
      oz: (b as Position).oz,
      shortText: 'fiktiv',
      longText: longTextOf(b as Position),
      targetKey: (a as Position).key,
      targetOz: (a as Position).oz,
      targetShortText: 'fiktiv',
      similarity: 90,
      unit: (b as Position).unit,
      difference: 'fiktiv anders',
      diff: [],
    };
    const payload: ReferencePayload = { kind: 'bezugspositionen', proposals: [proposal], findings: [], settings: { scope: 'lv', minSimilarity: 70, minLength: 60 } };
    const report = s().runReport;
    if (!report) throw new Error('no run');
    useStore.setState({ runReport: { ...report, outputs: new Map([...report.outputs, ['x/bz', { findings: [payload] }]]) } });
    const mainBefore = longTextOf(byKey((b as Position).key));
    const r = adoptReference('x/bz', proposal.id);
    expect(r.ok, r.ok ? '' : r.grund).toBe(true);
    // Back where the planner stood: the main LV in the project's fields, untouched.
    expect(project().lvHeld).toBeUndefined();
    expect(longTextOf(byKey((b as Position).key))).toBe(mainBefore);
    const after = lvLayerOf(project(), teil as string, main)?.positions.find((p) => p.key === (b as Position).key) as Position;
    expect(textRefKeys(longTextOf(after))).toEqual([(a as Position).key]);
  }, 120_000);
});
