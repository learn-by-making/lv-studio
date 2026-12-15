import { describe, expect, it } from 'vitest';
import { SURFACES, surfaceOf } from './index.js';
import type { BlockSurface } from './surface.js';

/** The ids of the blocks whose record has `field`, sorted. */
function withField(field: keyof BlockSurface): string[] {
  return Object.values(SURFACES)
    .filter((s) => s[field] !== undefined)
    .map((s) => s.id)
    .sort();
}

describe('the surface records', () => {
  it('every record sits under its own block id', () => {
    for (const [key, record] of Object.entries(SURFACES)) expect(record.id, key).toBe(key);
  });

  it('has no record for an own block, the Workflow node, an unknown id or an inherited name', () => {
    const none = ['eigen:daemmung@1', 'workflow', 'gibt-es-nicht', 'constructor', ''];
    for (const id of none) expect(surfaceOf(id), id).toBeUndefined();
    expect(surfaceOf('ausgang')).toBe(SURFACES.ausgang);
  });

  // Pinned, so a lost entry is noticed: the blocks with a shared page, with stations, with a file load.
  it('names the blocks whose values have a shared page', () => {
    expect(withField('page')).toEqual(
      [
        'liste',
        'ifc-ansicht',
        'modell-liste',
        'modell-lesen',
        'lv-ausgeben',
        'baustelleneinrichtung',
        'geruest',
        'stundenlohn',
        'flaechengewerke',
        'mengencheck',
        'lv',
        'vorbemerkungen',
        'projektbeschreibung',
        'mengenfaecher',
        'leistungsfaecher',
        'bauteilvorgaben',
        'bim-pruefung',
        'preisspiegel',
        'preisdatenbank-uebernehmen',
        'schaetzpreise',
        'kostenabgleich',
        'ava-austausch',
        'ava-rueckimport',
        'vergabeterminplan',
        'wandler',
        'plan-ansicht-pdf',
        'mengen-aus-pdf',
        'pdf-kommentare',
        'hinweistabelle',
        'einarbeiten',
        'vorlagenbibliothek',
        'grundlagenregister',
        'assign-quantities',
        'list2lv',
        'lv-aus-pdf',
        'uebernehmen-bewerten',
        'lv-vergleich',
        'bezugspositionen',
      ].sort(),
    );
  });

  it('names the blocks whose page a station shows', () => {
    expect(withField('stations')).toEqual(
      [
        'modell-liste',
        'flaechengewerke',
        'lv',
        'list2lv',
        'mengenfaecher',
        'mengencheck',
        'schaetzpreise',
        'kostenabgleich',
        'herstellertexte-neutralisieren',
        'vorbemerkungen',
        'baustelleneinrichtung',
        'geruest',
        'ava-rueckimport',
        'preisspiegel',
      ].sort(),
    );
    // „Liste“ (KA2) is opened at its block, through no station.
    expect(surfaceOf('liste')?.stations).toBeUndefined();
    expect(surfaceOf('liste')?.page).toBe('liste-spalten');
  });

  it('names the blocks that load a file at the node, the sources through the import', () => {
    expect(withField('fileLoad')).toEqual(
      [
        'liste',
        'ifc-ansicht',
        'modell-liste',
        'herstellertexte-neutralisieren',
        'schaetzpreise',
        'ava-rueckimport',
        'pdf-kommentare',
        'gaeb-tabelle',
        'lv-aus-pdf',
        'uebernehmen-bewerten',
        'lv-vergleich',
        'vergabeterminplan',
      ].sort(),
    );
    const sources = Object.values(SURFACES).flatMap((s) => (s.fileLoad?.source ? [[s.id, s.fileLoad.source]] : []));
    // NE8.2: „Modell → Liste“ loads its model at IN, as every block does.
    expect(Object.fromEntries(sources)).toEqual({});
  });
});
