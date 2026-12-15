import { describe, expect, it } from 'vitest';
import { inBeta, inPreparation, isBuilt } from './block-status.js';
import { BLOCKS, blockById } from './catalogue.js';
import { candidates } from './families.js';
import { kitOverview } from './overview.js';

describe('the Beta, from the block status', () => {
  it('a block not built is always in Vorbereitung; the preset leaves out the blocks without a surface yet and the AVA-Datenaustausch', () => {
    for (const b of BLOCKS) if (!isBuilt(b)) expect(inBeta(b)).toBe(false);
    const out = BLOCKS.filter((b) => isBuilt(b) && !inBeta(b)).map((b) => b.id).sort();
    expect(out).toEqual(
      // KA3: Modell lesen, Termine lesen and Positionen aus Datei went (IN reads their files).
      ['aufmassvorlage', 'ava-austausch', 'bim-pruefung', 'kostengruppen-din276', 'lv-morph', 'modellvergleich', 'normverweise'].sort(),
    );
    // NE14.3: „Preise lesen“ is in the Beta (the offers by their Rolle at IN).
    expect(blockById('preise-lesen')?.status).toBe('ready');
    // NE8.1: the IFC-Ansicht is in the Beta (floor plan and axonometry).
    expect(blockById('ifc-ansicht')?.status).toBe('ready');
    // NE8.2: „Modell → Liste“ too (rows and columns on its page).
    expect(blockById('modell-liste')?.status).toBe('ready');
    // NE8.3: „Übernehmen“ too (its templates marked on its page).
    expect(blockById('uebernehmen-bewerten')?.status).toBe('ready');
    // NE8.4: „LV-Vergleich“ too (links, rechts and its Befunde on its page).
    expect(blockById('lv-vergleich')?.status).toBe('ready');
    // NE8.5: „In Preisdatenbank übernehmen“ too (the prices of an LV with their origin).
    expect(blockById('preisdatenbank-uebernehmen')?.status).toBe('ready');
    // NE8.6: „Vergabeterminplan“ too (the dates per Los on its page).
    expect(blockById('vergabeterminplan')?.status).toBe('ready');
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
