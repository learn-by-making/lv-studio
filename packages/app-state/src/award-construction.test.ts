// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import type { BidComparison } from '@lv-studio/rueckimport';
import { addTrack, catchUp, trackById } from '@lv-studio/stapel';
import { beforeEach, describe, expect, it } from 'vitest';
import { stepsForTrack } from './fahrplan.js';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';
import { costTracking } from '@lv-studio/abrechnung';
import { constructionAwards, awardWithoutContract } from './construction/construction.js';

let clock = 0;
beforeEach(() => {
  clock = 0;
  useStack.setState({
    stack: null,
    activeTrack: null,
    loaded: null,
    message: null,
    now: () => `2026-11-01T10:00:${String(clock++).padStart(2, '0')}.000Z`,
  });
  useStore.getState().newProject();
});

const engine = () => useStore.getState();
const st = () => useStack.getState();

/** A Preisspiegel of two bidders over one position, as the block's run would leave it. */
function mirror(): BidComparison {
  return {
    bieter: ['Hanseklar Trockenbau', 'Nordwand GmbH'],
    zeilen: [{ oz: '01.0010', kurztext: 'Wandanstrich', einheit: 'm2', menge: 120, eps: [4.5, 5.1] }],
  } as unknown as BidComparison;
}

/** A Gewerk Maler with one hand position in its LV-Erstellung, handed on as `lv`. */
async function withLv(): Promise<void> {
  st().newProject('2d', 'Lindenhof', ['Maler']);
  engine().addManualPosition();
  await st().publishCurrentTrack('lv', '1 Position');
}

describe('Vergabe and Bau workflows (0058)', () => {
  it('a Vergabe Spur starts with the Preisspiegel and reads the Gewerk’s LV through its Zufluss', async () => {
    await withLv();
    expect(st().aendere((s, w) => addTrack(s, { phase: 'vergabe', trade: 'maler' }, w))).toBeNull();
    const award = trackById(st().stack!, 'maler/vergabe');
    expect(award.workflow.blocks.map((b) => b.definition)).toEqual(['preisspiegel']);
    expect(st().stack!.inflows).toContainEqual({ from: { track: 'maler/lv-erstellung', output: 'lv' }, to: { track: 'maler/vergabe' } });

    expect(st().openTrack('maler/vergabe')).toBe(true);
    const open = catchUp(st().stack!, 'maler/vergabe');
    expect(open.map((n) => n.output)).toEqual(['lv']);
    const r = st().inflowAdopt(open[0]!);
    expect(r).toMatchObject({ ok: true });
    expect(engine().project?.positions).toHaveLength(1);
    expect(engine().project?.log.at(-1)?.text).toMatch(/LV aus „Maler · LV-Erstellung“ übernommen, Fassung 1/);
    expect(catchUp(st().stack!, 'maler/vergabe')).toEqual([]);
  });

  it('the Auftrag chosen in the Vergabe reaches the Abrechnung only when it is taken over', async () => {
    await withLv();
    st().aendere((s, w) => addTrack(s, { phase: 'vergabe', trade: 'maler' }, w));
    st().openTrack('maler/vergabe');
    useStore.setState({ moduleResults: { ...engine().moduleResults, preisspiegel: [mirror()] } });
    const r = await engine().contractFromBidComparison(1, '2026-11-01');
    expect(r).toMatchObject({ ok: true });
    expect(engine().contract?.auftragnehmer).toBe('Nordwand GmbH');
    expect(st().stack!.outputs.filter((a) => a.name === 'auftrag').map((a) => a.revision)).toEqual([1]);
    expect(stepsForTrack(engine(), st().stack!, 'maler/vergabe').find((x) => x.id === 'auftrag')).toMatchObject({ state: 'erledigt', count: 'Nordwand GmbH' });

    const construction = st().constructionTrackFor('maler');
    expect(construction).toBe('maler/bau');
    expect(st().stack!.inflows).toContainEqual({ from: { track: 'maler/vergabe', output: 'auftrag' }, to: { track: 'maler/bau' } });
    st().openTrack('maler/bau');
    // Nothing is applied by opening: the contract waits for the planner.
    expect(engine().construction.vertrag).toBeNull();
    const n = catchUp(st().stack!, 'maler/bau');
    expect(n.map((x) => x.output)).toEqual(['auftrag']);
    expect(st().inflowAdopt(n[0]!)).toMatchObject({ ok: true });
    expect(engine().construction.vertrag).toMatchObject({ auftragnehmer: 'Nordwand GmbH', datum: '2026-11-01' });
    expect(engine().construction.vertrag?.quelle).toMatch(/aus der Vergabe Maler · Vergabe/);
    expect(engine().project?.log.at(-1)?.text).toMatch(/^Abrechnung: Auftrags-LV aus der Vergabe/);
    expect(stepsForTrack(engine(), st().stack!, 'maler/bau').map((x) => [x.id, x.state])).toEqual([
      ['auftrag', 'erledigt'],
      ['aufmass', 'offen'],
      ['nachtraege', 'offen'],
      ['rechnungen', 'offen'],
    ]);
  });

  it('an Abrechnung kept in another Spur moves into the Bau Spur on its first opening, logged', () => {
    st().newProject('2d', 'Lindenhof', ['Maler']);
    engine().constructionMeasurementNew('EG', null);
    const construction = st().constructionTrackFor('maler') as string;
    st().openTrack(construction);
    expect(engine().construction.aufmasse.map((a) => a.name)).toEqual(['EG']);
    expect(engine().constructionHint).toMatch(/aus „Maler · LV-Erstellung“ in den Workflow Abrechnung umgezogen/);
    const s = st().stack!;
    expect((trackById(s, 'maler/lv-erstellung').content as { workState: { billing?: unknown } }).workState.billing).toBeUndefined();
    expect(s.log.some((l) => /umgezogen/.test(l.what) && l.track === construction)).toBe(true);
    // Written back: the moved state is the Bau Spur's own now.
    st().openTrack('maler/lv-erstellung');
    expect(engine().construction.aufmasse).toEqual([]);
    st().openTrack(construction);
    expect(engine().construction.aufmasse.map((a) => a.name)).toEqual(['EG']);
    expect(engine().constructionHint).toBeNull();
  });

  it('two Spuren with an Abrechnung: nothing moves, both are named', () => {
    st().newProject('2d', 'Lindenhof', ['Maler']);
    engine().constructionMeasurementNew('EG', null);
    st().aendere((s, w) => addTrack(s, { phase: 'vergabe', trade: 'maler' }, w));
    st().openTrack('maler/vergabe');
    engine().constructionMeasurementNew('OG', null);
    st().openTrack(st().constructionTrackFor('maler') as string);
    expect(engine().construction.aufmasse).toEqual([]);
    expect(engine().constructionHint).toMatch(/„Maler · LV-Erstellung“, „Maler · Vergabe“ haben je einen Abrechnungsstand/);
  });
});

describe('Auftragsdatum and a withdrawn Auftrag', () => {
  /** Vergabe → Auftrag (optionally dated) → Abrechnung took it over; the Vergabe open again. */
  async function adopted(date: string | null): Promise<void> {
    await withLv();
    st().aendere((s, w) => addTrack(s, { phase: 'vergabe', trade: 'maler' }, w));
    st().openTrack('maler/vergabe');
    useStore.setState({ moduleResults: { ...engine().moduleResults, preisspiegel: [mirror()] } });
    await engine().contractFromBidComparison(0, date);
    st().openTrack(st().constructionTrackFor('maler') as string);
    const n = catchUp(st().stack!, 'maler/bau');
    expect(st().inflowAdopt(n[0]!)).toMatchObject({ ok: true });
  }

  it('a missing date stays missing all the way into the Abrechnung; a date set later is handed on', async () => {
    await adopted(null);
    expect(engine().construction.vertrag).toMatchObject({ datum: null, vergabe: 'maler/vergabe' });
    st().openTrack('maler/vergabe');
    expect(await engine().contractDateSet('2026-11-04')).toMatchObject({ ok: true, text: 'Auftragsdatum 2026-11-04' });
    expect(await engine().contractDateSet('kein Datum')).toMatchObject({ ok: true, text: 'Auftragsdatum entfernt' });
    expect(engine().contract?.datum).toBeNull();
    await engine().contractDateSet('2026-11-04');
    st().openTrack('maler/bau');
    const n = catchUp(st().stack!, 'maler/bau');
    expect(n.map((x) => x.occasion)).toEqual(['Auftragsdatum 2026-11-04, Auftrag an Hanseklar Trockenbau']);
    st().inflowAdopt(n[0]!);
    expect(engine().construction.vertrag?.datum).toBe('2026-11-04');
  });

  it('a withdrawn Auftrag reaches the Abrechnung as news; the contract stays and is flagged until it goes', async () => {
    await adopted('2026-11-02');
    expect(awardWithoutContract(engine().construction.vertrag, st().stack!.tracks, { track: 'maler/bau', contract: null })).toBeNull();
    st().openTrack('maler/vergabe');
    expect(engine().contractRemove()).toMatchObject({ ok: true });
    // While the Vergabe is open, it answers from the engine.
    expect(costTracking(constructionAwards(engine())).zeilen.some((z) => z.auftragZurueckgenommen)).toBe(true);
    st().openTrack('maler/bau');
    expect(awardWithoutContract(engine().construction.vertrag, st().stack!.tracks, { track: 'maler/bau', contract: null })).toBe('maler/vergabe');
    expect(costTracking(constructionAwards(engine())).zeilen[0]).toMatchObject({ auftrag: 540, auftragZurueckgenommen: true });
    const n = catchUp(st().stack!, 'maler/bau');
    expect(n.map((x) => x.occasion)).toEqual(['Auftrag an Hanseklar Trockenbau zurückgenommen']);
    const r = st().inflowAdopt(n[0]!);
    expect(r).toMatchObject({ ok: true, text: expect.stringMatching(/hat den Auftrag zurückgenommen\. Das Auftrags-LV an Hanseklar Trockenbau bleibt/) });
    expect(engine().construction.vertrag?.auftragnehmer).toBe('Hanseklar Trockenbau');
    expect(engine().project?.log.some((l) => /^Abrechnung: Die Vergabe .* hat den Auftrag zurückgenommen/.test(l.text))).toBe(true);
    expect(catchUp(st().stack!, 'maler/bau')).toEqual([]);
    // Heard, but still flagged until the planner removes the contract.
    expect(costTracking(constructionAwards(engine())).zeilen[0]?.auftragZurueckgenommen).toBe(true);
    engine().constructionContractRemove();
    expect(costTracking(constructionAwards(engine())).zeilen[0]?.auftragZurueckgenommen).toBe(false);
  });
});
