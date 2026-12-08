import { describe, expect, it } from 'vitest';
import { inBeta, inPreparation, isBuilt } from './block-status.js';
import { BLOCKS, blockById } from './catalogue.js';
import { candidates } from './families.js';
import { kitOverview } from './overview.js';

describe('the Beta, from the block status', () => {
  it('a block not built is always in Vorbereitung; the preset leaves out the 14 without a surface, the IFC blocks, the AVA-Datenaustausch, PDU and VTP (their pages are out)', () => {
    for (const b of BLOCKS) if (!isBuilt(b)) expect(inBeta(b)).toBe(false);
    const out = BLOCKS.filter((b) => isBuilt(b) && !inBeta(b)).map((b) => b.id).sort();
    expect(out).toEqual(
      // KA3: Modell lesen, Termine lesen and Positionen aus Datei went (IN reads their files).
      ['aufmassvorlage', 'ava-austausch', 'bim-pruefung', 'modell-liste', 'ifc-ansicht', 'kostengruppen-din276', 'lv-morph', 'lv-vergleich', 'modellvergleich', 'normverweise', 'preisdatenbank-uebernehmen', 'preise-lesen', 'uebernehmen-bewerten', 'vergabeterminplan'].sort(),
    );
    // These five are in the Beta; the Vorlagenbibliothek left the catalogue for the Eigene Einstellungen (KA2.7).
    for (const id of ['liste', 'grundlagenregister', 'assign-quantities', 'list2lv']) expect(blockById(id)?.status, id).toBe('ready');
    // KA3: „LV lesen“ went; IN reads a GAEB file as an LV.
    expect(blockById('gaeb-tabelle')?.status).toBe('retired');
    expect(blockById('vorlagenbibliothek')?.status).toBe('retired');
  });

  it('the create dialog and the Übersicht mark them, never offer them, and never hide them', () => {
    const c = candidates(BLOCKS, {}).find((k) => k.id === 'lv-morph');
    expect(c).toMatchObject({ fits: false, preparing: true });
    expect(candidates(BLOCKS, {}).find((k) => k.id === 'liste')).toMatchObject({ fits: true, preparing: false });
    const tile = kitOverview({}).flatMap((f) => f.blocks).find((b) => b.id === 'lv-morph');
    expect(tile?.preparing).toBe(true);
    expect(inPreparation({ status: 'ready' })).toBe(false);
  });
});
