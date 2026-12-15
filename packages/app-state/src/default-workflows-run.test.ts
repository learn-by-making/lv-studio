// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { addDefaultWorkflow, allBlocks, blockAt, offeredDefaultWorkflows, type Workflow, workflowInputTake, workflowKindOf } from '@lv-studio/workflow';
import { adoptMark, adoptTemplatesOf } from './adopt-page.js';
import { beforeEach, describe, expect, it } from 'vitest';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

const EXAMPLES = '../../../beispiele/';
const bytes = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new NodeURL(`${EXAMPLES}${name}`, import.meta.url))));
const s = () => useStore.getState();
const sp = () => useStack.getState();

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, loaded: null, message: null });
  sp().newProject('2d', 'Testbau Am Kiesweg', ['Bodenbelag']);
  const track = sp().stack?.tracks.find((t) => t.phase === 'lv-erstellung');
  if (track) sp().openTrack(track.id);
});

/** Put the fertigen Workflow `id` into the open Vergabeeinheit; its node id. */
function add(id: string): string {
  const r = addDefaultWorkflow(s().workflow, id);
  if (!r.ok) throw new Error(r.reason);
  useStore.setState({ workflow: r.workflow });
  return r.id;
}

/** Plug `plug` of `node`'s IN takes the output `kind` of `from`, as the page chooses it. */
function take(node: string, plug: number, from: string, kind: Parameters<typeof workflowInputTake>[4]): void {
  const r = workflowInputTake(s().workflow, node, plug, from, kind);
  if (!r.ok) throw new Error(r.reason);
  useStore.setState({ workflow: r.workflow });
}

/** The report ids of the blocks inside `node`, by definition. */
function inside(root: Workflow, node: string): Map<string, string> {
  return new Map(allBlocks(root).filter((f) => f.path[0] === node).map((f) => [f.block.definition, [...f.path, f.block.id].join('/')]));
}

const skippedIn = (node: string) => (s().runReport?.skipped ?? []).filter((x) => x.id.startsWith(`${node}/`) && !x.upstream);

describe('every fertige Workflow runs on fictional example files (NE6.1)', () => {
  it('the five of NE6.1, fed by files of the Ablage and by another Workflow’s output (eight are offered since NE14.5; „Angebote vergleichen“ runs in angebote-vergleichen.test.ts)', async () => {
    expect(offeredDefaultWorkflows().map((d) => d.id)).toEqual([
      'raeume-bodenbelag',
      'tuerliste-positionen',
      'modell-positionen',
      'gedrucktes-lv',
      'preise-schaetzen',
      'angebote-vergleichen',
      'pruefen-vor-versand',
      'lese-lv-einarbeiten',
    ]);
    const rooms = add('raeume-bodenbelag');
    const doors = add('tuerliste-positionen');
    const prices = add('preise-schaetzen');
    const check = add('pruefen-vor-versand');
    const proof = add('lese-lv-einarbeiten');
    // Files loaded on a Workflow's page go on its IN, into the first Baustein that takes them.
    expect(await s().nodeFileAdd([rooms], { name: 'Raumliste_Sonnenhof.csv', inhalt: bytes('Raumliste_Sonnenhof.csv') })).toBeNull();
    expect(await s().nodeFileAdd([doors], { name: 'Tuerliste_Sonnenhof_EG.csv', inhalt: bytes('Tuerliste_Sonnenhof_EG.csv') })).toBeNull();
    expect(
      await s().nodeFileAdd([proof], { name: '05_Lese-LV_Trockenbau_Nordtor_mit_Kommentaren.pdf', inhalt: bytes('feuerwache-nordtor/05_Lese-LV_Trockenbau_Nordtor_mit_Kommentaren.pdf') }),
    ).toBeNull();
    // The LV of „Räume → Bodenbelag-LV“ is the input of the three that take an LV.
    take(prices, 0, rooms, 'lv');
    take(check, 0, rooms, 'lv');
    take(proof, 1, rooms, 'lv');
    expect(s().workflow.blocks.some((b) => workflowKindOf(b) === 'lv-assembly')).toBe(true);
    // „Schätzpreise“ holds its Preisbasis itself (a fictional price list), as its page loads it.
    const estimate = inside(s().workflow, prices).get('schaetzpreise')?.split('/').at(-1) ?? '';
    useStore.setState({
      blockFiles: { ...s().blockFiles, [estimate]: [{ name: '08_Preisliste_Bodenbelag_Lindenhof.xlsx', inhalt: bytes('lindenhof/08_Preisliste_Bodenbelag_Lindenhof.xlsx') }] },
    });

    await s().generateLv();
    const report = s().runReport;
    const ran = new Set(report?.ran ?? []);
    const at = (node: string) => inside(s().workflow, node);

    // Räume → Bodenbelag-LV: areas from the room list, positions of the Gewerk „Bodenbeläge“ in its LV.
    expect(skippedIn(rooms)).toEqual([]);
    const lv = report?.outputs.get(at(rooms).get('lv') ?? '')?.lv?.[0] as { positions?: unknown[] } | undefined;
    expect(lv?.positions?.length ?? 0).toBeGreaterThan(0);

    // Türliste → Positionen: the door list through the Positionsfächer into its LV.
    expect(skippedIn(doors)).toEqual([]);
    const doorPositions = report?.outputs.get(at(doors).get('list2lv') ?? '')?.positions ?? [];
    expect(doorPositions.length).toBeGreaterThan(0);

    // Preise schätzen, Prüfen vor dem Versand, Lese-LV einarbeiten: each Baustein ran on what came in.
    for (const node of [prices, check, proof]) {
      for (const [def, rid] of at(node)) {
        if (def === 'eingang' || def === 'ausgang') continue;
        expect(ran.has(rid), `${node}: ${def}`).toBe(true);
      }
    }
    expect(skippedIn(prices)).toEqual([]);
    expect(report?.outputs.get(at(prices).get('schaetzpreise') ?? '')?.prices?.length ?? 0).toBeGreaterThan(0);
    expect(skippedIn(check)).toEqual([]);
    expect(skippedIn(proof)).toEqual([]);
    expect(report?.outputs.get(at(proof).get('hinweistabelle') ?? '')?.notes?.length ?? 0).toBeGreaterThan(0);
  });
});

describe('the fertigen Workflows of NE8.7 run on fictional example files', () => {
  it('Modell → Positionen: the model at IN into „Modell → Liste“ and the IFC-Ansicht, the doors as positions', async () => {
    const model = add('modell-positionen');
    expect(await s().nodeFileAdd([model], { name: '04_Lindenhof_Stand-2026-10-01.ifc', inhalt: bytes('lindenhof/04_Lindenhof_Stand-2026-10-01.ifc') })).toBeNull();
    await s().generateLv();
    const at = inside(s().workflow, model);
    expect(skippedIn(model)).toEqual([]);
    const report = s().runReport;
    const proposals = (report?.outputs.get(at.get('list2lv') ?? '')?.positions ?? []) as { proposals: unknown[] }[];
    expect(proposals.flatMap((p) => p.proposals).length).toBeGreaterThan(0);
    // The view got the model from IN as well, and the Liste's rows light up in it.
    const [view] = (report?.outputs.get(at.get('ifc-ansicht') ?? '')?.list ?? []) as { datei: string; hervorhebungen: { drawn: string[] }[] }[];
    expect(view?.datei).toBe('04_Lindenhof_Stand-2026-10-01.ifc');
    expect(view?.hervorhebungen.length).toBe(1);
  });

  it('Gedrucktes LV übernehmen: the printed LV read from its PDF, two positions marked, into its LV without quantity', async () => {
    const printed = add('gedrucktes-lv');
    expect(await s().nodeFileAdd([printed], { name: 'LV_Kita_Lerchenbuehl_gedruckt.pdf', inhalt: bytes('LV_Kita_Lerchenbuehl_gedruckt.pdf') })).toBeNull();
    await s().generateLv();
    const at = inside(s().workflow, printed);
    const ueb = at.get('uebernehmen-bewerten') ?? '';
    // Nothing marked yet: „Übernehmen“ says so; the LV read from the PDF arrived at it.
    expect(s().runReport?.skipped.find((x) => x.id === ueb)?.reason).toMatch(/Noch keine Position markiert/);
    const [template] = adoptTemplatesOf(s(), ueb);
    if (!template || !('lv' in template)) throw new Error('no template on the wire');
    expect(template.from).toBe('kabel');
    const [a, b] = template.lv.positions;
    if (!a || !b) throw new Error('no positions read');
    const config = blockAt(s().workflow, ueb)?.config ?? {};
    const both = adoptMark({ ...config, ...adoptMark(config, template.lv, a.key, 'uebernehmen') }, template.lv, b.key, 'uebernehmen');
    s().setBlockConfig(ueb.split('/').at(-1) as string, both);
    await s().generateLv();
    expect(skippedIn(printed)).toEqual([]);
    const lv = s().runReport?.outputs.get(at.get('lv') ?? '')?.lv?.[0] as { positions: unknown[] } | undefined;
    expect(lv?.positions).toHaveLength(2);
  });
});
