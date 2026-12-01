import { describe, expect, it } from 'vitest';
import { EMPTY_FACTS, stepsFromWorkflow } from './steps.js';
import { addTrack, createStack } from './stack.js';
import { startWorkflow } from './templates.js';

const when = { now: '2026-11-01T10:00:00.000Z' };
const stateList = (s: { id: string; state: string; count?: string }[]) => s.map((x) => [x.id, x.state, x.count ?? '']);

describe('Vergabe and Bau (0058)', () => {
  it('every template starts a Vergabe with the Preisspiegel and a Bau workflow empty', () => {
    for (const v of ['bim', '2d', 'vorlagen', 'ava-rueckimport', 'leer'] as const) {
      expect(startWorkflow(v, 'vergabe', 'Vergabe').blocks.map((b) => b.definition)).toEqual(['preisspiegel']);
      expect(startWorkflow(v, 'bau', 'Abrechnung').blocks).toEqual([]);
    }
  });

  it('a new project has neither; added, they are wired LV → Vergabe → Auftrag → Bau and hand their hints on', () => {
    let s = createStack({ name: 'Lindenhof', template: '2d', trades: ['Maler'], now: when.now });
    expect(s.tracks.some((x) => x.phase === 'vergabe' || x.phase === 'bau')).toBe(false);
    for (const phase of ['bau', 'vergabe'] as const) {
      const r = addTrack(s, { phase, trade: 'maler' }, when);
      if (!r.ok) throw new Error(r.reason);
      s = r.stack;
    }
    const z = s.inflows.map((x) => `${x.from.track}:${x.from.output}→${x.to.track}`);
    expect(z).toContain('maler/lv-erstellung:lv→maler/vergabe');
    expect(z).toContain('maler/vergabe:auftrag→maler/bau');
    expect(z).toContain('maler/vergabe:hinweise→offen');
    expect(z).toContain('maler/bau:hinweise→offen');
  });

  it('the Vergabe Fahrplan: offers counted, the Preisspiegel by its bidders, the Auftrag by its contractor', () => {
    const wf = startWorkflow('2d', 'vergabe', 'Vergabe');
    expect(stateList(stepsFromWorkflow(wf, { ...EMPTY_FACTS, award: { bids: 0, bidders: null, contract: null } }, 'vergabe'))).toEqual([
      ['angebote', 'offen', 'keine'],
      ['preisspiegel', 'wartet', ''],
      ['auftrag', 'wartet', ''],
    ]);
    expect(stateList(stepsFromWorkflow(wf, { ...EMPTY_FACTS, award: { bids: 3, bidders: 3, contract: 'Nordwand GmbH' } }, 'vergabe'))).toEqual([
      ['angebote', 'erledigt', '3 Angebote'],
      ['preisspiegel', 'erledigt', '3 Bieter'],
      ['auftrag', 'erledigt', 'Nordwand GmbH'],
    ]);
  });

  it('the Abrechnung Fahrplan: no Nachtrag is „keine“, never done; open ones are counted', () => {
    const wf = startWorkflow('2d', 'bau', 'Abrechnung');
    const f = (construction: NonNullable<typeof EMPTY_FACTS.construction>) => stateList(stepsFromWorkflow(wf, { ...EMPTY_FACTS, construction: construction }, 'bau'));
    expect(f({ contract: null, measurements: 0, changeOrders: 0, changeOrdersOpen: 0, invoices: 0, invoicesOpen: 0 })).toEqual([
      ['auftrag', 'offen', 'keiner'],
      ['aufmass', 'wartet', 'keine'],
      ['nachtraege', 'wartet', 'keine'],
      ['rechnungen', 'wartet', 'keine'],
    ]);
    expect(f({ contract: 'Nordwand GmbH', measurements: 2, changeOrders: 3, changeOrdersOpen: 1, invoices: 1, invoicesOpen: 0 })).toEqual([
      ['auftrag', 'erledigt', 'Nordwand GmbH'],
      ['aufmass', 'erledigt', '2 Aufmaße'],
      ['nachtraege', 'offen', '1 von 3 offen'],
      ['rechnungen', 'erledigt', '1 Rechnung'],
    ]);
  });
});
