import { describe, expect, it } from 'vitest';
import { BETA, inBeta, inPreparation } from './beta.js';
import { BLOCKS } from './catalogue.js';
import { candidates } from './families.js';
import { kitOverview } from './overview.js';

describe('the Beta field', () => {
  it('every catalogue block has its entry, and no entry is extra', () => {
    expect(Object.keys(BETA).sort()).toEqual(BLOCKS.map((b) => b.id).sort());
  });

  it('a block not built is always in Vorbereitung; the preset leaves out the 14 without a surface, the IFC blocks, the AVA-Datenaustausch, PDU and VTP (their pages are out)', () => {
    for (const b of BLOCKS) if (!b.available) expect(inBeta(b)).toBe(false);
    const out = BLOCKS.filter((b) => b.available && !BETA[b.id]).map((b) => b.id).sort();
    expect(out).toEqual(
      ['aufmassvorlage', 'ava-austausch', 'bim', 'bim-pruefung', 'modell-lesen', 'ifc-ansicht', 'ifc-tabelle', 'informationsauswertung', 'kostengruppen-din276', 'lv-morph', 'lv-vergleich', 'modellvergleich', 'neutralisieren', 'normverweise', 'positionen-aus-datei', 'preisdatenbank-uebernehmen', 'preise-lesen', 'termine-lesen', 'uebernehmen-bewerten', 'vergabeterminplan'].sort(),
    );
    // The six whose surface comes in rounds 1 and 2 are in.
    for (const id of ['excel-tabelle', 'gaeb-tabelle', 'vorlagenbibliothek', 'grundlagenregister', 'assign-quantities', 'list2lv']) expect(BETA[id]).toBe(true);
  });

  it('the create dialog and the Übersicht mark them, never offer them, and never hide them', () => {
    const c = candidates(BLOCKS, {}).find((k) => k.id === 'lv-morph');
    expect(c).toMatchObject({ fits: false, preparing: true });
    expect(candidates(BLOCKS, {}).find((k) => k.id === 'raumliste')).toMatchObject({ fits: true, preparing: false });
    const tile = kitOverview({}).flatMap((f) => f.blocks).find((b) => b.id === 'lv-morph');
    expect(tile?.preparing).toBe(true);
    expect(inPreparation({ id: 'ein-eigener', available: true })).toBe(false);
  });
});
