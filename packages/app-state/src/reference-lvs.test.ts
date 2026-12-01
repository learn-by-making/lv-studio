import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { quantityMissing } from '@lv-studio/lv-model';
import {
  newReferenceId,
  REFERENCE_PROPOSAL,
  referencesResolve,
  referencesRead,
  referencesStart,
  referenceLvRead,
  adoptBlockFor,
} from './reference-lvs.js';
import type { LvSource } from './zweites-lv.js';

const EXAMPLES = join(__dirname, '..', '..', '..', 'beispiele');
const read = (path: string) => readFileSync(join(EXAMPLES, path), 'utf8');

describe('Referenz-LVs lesen: nur über die Leser der App', () => {
  it('X81: Name aus der Datei, Format, Positionen und der Text für „als Vorlage laden“', () => {
    const r = referenceLvRead('02_Buero-Standard-LV_Maler.X81', read('atelierhaus-glashuette/02_Buero-Standard-LV_Maler.X81'));
    if (!r.ok) throw new Error(r.grund);
    expect(r.lvs).toHaveLength(1);
    const lv = r.lvs[0];
    expect(lv?.name).toBe('02_Buero-Standard-LV_Maler');
    expect(lv?.format).toBe('X81');
    expect(lv?.inhalt.positionen.length).toBeGreaterThan(0);
    expect(lv?.inhalt.gaebText).toContain('<GAEB');
  });

  it('X82 (Referenz-LV Lindenhof): die Einheitspreise kommen mit ins Referenz-LV', () => {
    const name = '09_Referenz-LV_Bodenbelag_Lindenhof.X82';
    const r = referenceLvRead(name, read(`lindenhof/${name}`));
    if (!r.ok) throw new Error(r.grund);
    const lv = r.lvs[0];
    expect(lv?.format).toBe('X82');
    const price = (oz: string) => lv?.inhalt.positionen.find((p) => p.oz.endsWith(oz))?.unitPrice;
    // Where the price list 08 has the position, its price; the gaps of 08 have their own.
    expect(price('02.0010')).toBe(44.5);
    expect(price('02.0020')).toBe(36.8);
    expect(price('02.0030')).toBe(268);
    expect(price('03.0020')).toBe(24.8);
    expect(lv?.inhalt.positionen.every((p) => p.unitPrice !== null)).toBe(true);
  });

  it('X84 über den Adapter des Rückimports, mit dem Hinweis des Lesers; ohne Vorlagen-Text', () => {
    const r = referenceLvRead('02_Angebot.X84', read('feuerwache-nordtor/02_Angebot_Hanseklar_Trockenbau_Nordtor.X84'));
    if (!r.ok) throw new Error(r.grund);
    expect(r.lvs[0]?.format).toBe('X84');
    expect(r.lvs[0]?.hinweise[0]).toMatch(/X84 Angebot: mit dem X82-Leser gelesen\. Gelesen mit dem eigenen GAEB-Leser/);
    expect(r.lvs[0]?.inhalt.gaebText).toBeUndefined();
    expect(r.lvs[0]?.inhalt.positionen.some((p) => p.unitPrice !== null)).toBe(true);
  });

  it('eine fehlende Menge bleibt „fehlt“, nie 0', () => {
    const xml = read('feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83');
    const missing = (text: string) => {
      const r = referenceLvRead('lv.X83', text);
      if (!r.ok) throw new Error(r.grund);
      return r.lvs[0]?.inhalt.positionen.filter((p) => quantityMissing(p)).length ?? -1;
    };
    expect(missing(xml.replace(/<Qty>[^<]*<\/Qty>/, ''))).toBe(missing(xml) + 1);
  });

  it('ein .gbn ohne LV, GAEB 90, lvstudio-lv/1 und Fremdes werden mit Grund abgelehnt', () => {
    const gbn = JSON.stringify({ schemaVersion: 'gbn/16', name: 'Vorprojekt Maler', positions: [], titles: [] });
    const empty = referenceLvRead('vorprojekt.gbn', gbn);
    expect(empty.ok).toBe(false);
    const old = referenceLvRead('alt.D83', 'irgendwas');
    expect(old.ok ? '' : old.grund).toMatch(/GAEB 90/);
    const lvjson = referenceLvRead('lv.json', JSON.stringify({ format: 'lvstudio-lv/1', lvs: [] }));
    expect(lvjson.ok ? '' : lvjson.grund).toMatch(/lvstudio-lv\/1 .* liest es noch nicht/);
    const foreign = referenceLvRead('x.json', '{"a":1}');
    expect(foreign.ok ? '' : foreign.grund).toMatch(/weder GAEB noch/);
    const broken = referenceLvRead('x.X83', '<nicht gaeb');
    expect(broken.ok).toBe(false);
  });
});

describe('Liste der Referenzen', () => {
  it('ein Browser mit dem alten zweiten LV beginnt mit genau dieser einen Referenz', () => {
    expect(referencesStart('spur-7')).toEqual({ eintraege: [{ id: 'r1', art: 'spur', spur: 'spur-7', name: null }], aktiv: 'r1' });
    expect(referencesStart(null).eintraege[0]).toMatchObject({ art: 'spur', spur: REFERENCE_PROPOSAL });
  });

  it('liest Gemerktes vorsichtig: Unbrauchbares fällt weg, eine unbekannte aktive wird null', () => {
    expect(referencesRead(null)).toBeNull();
    expect(referencesRead({ eintraege: 'x' })).toBeNull();
    const r = referencesRead({
      eintraege: [{ id: 'a', art: 'spur', spur: 's1', name: 'Vergabe' }, { id: 'a', art: 'spur', spur: 's2' }, { id: 'b', art: 'datei', datei: 'm.X83', name: '' }, { art: 'datei' }],
      aktiv: 'zz',
    });
    expect(r?.eintraege.map((e) => e.id)).toEqual(['a', 'b']);
    expect(r?.eintraege[1]).toMatchObject({ name: 'm.X83', format: '', hinweise: [] });
    expect(r?.aktiv).toBeNull();
  });

  it('neue Ids wiederholen keine alte (ein Zettel einer entfernten Referenz landet nirgends)', () => {
    const a = newReferenceId({ eintraege: [], aktiv: null }, 1000);
    const b = newReferenceId({ eintraege: [{ id: a, art: 'spur', spur: 'x', name: null }], aktiv: null }, 1000);
    expect(a).not.toBe(b);
  });

  it('löst auf: Spur live, Vorschlag folgt der offenen Spur, Datei aus dem Speicher; Fehlendes sagt es', () => {
    const p = { key: 'k1', oz: '01.0010' } as never;
    const sources: LvSource[] = [
      { id: 'dieses', title: 'Dieses LV', positions: [], titleList: [], problem: null },
      { id: 's2', title: 'Maler · Vergabe', positions: [p], titleList: [], problem: null },
    ];
    const r = referencesResolve(
      {
        eintraege: [
          { id: 'a', art: 'spur', spur: REFERENCE_PROPOSAL, name: null },
          { id: 'b', art: 'spur', spur: 'weg', name: 'Alt' },
          { id: 'c', art: 'datei', name: 'Muster', datei: 'm.X83', format: 'X83', hinweise: [] },
          { id: 'd', art: 'datei', name: 'Fort', datei: 'f.X83', format: 'X83', hinweise: [] },
          { id: 'e', art: 'spur', spur: 'dieses', name: null },
        ],
        aktiv: null,
      },
      sources,
      's2',
      { c: { positionen: [p], titelListe: [] } },
    );
    expect(r[0]).toMatchObject({ name: 'Maler · Vergabe', anheftQuelle: 's2', vorgeschlagen: true, problem: null });
    expect(r[1]?.problem).toEqual({ art: 'spur-fehlt' });
    expect(r[2]).toMatchObject({ name: 'Muster', anheftQuelle: 'ref:c', problem: null });
    expect(r[3]?.problem).toEqual({ art: 'inhalt-fehlt' });
    expect(r[4]).toMatchObject({ istDieses: true, anheftQuelle: 'dieses' });
  });

  it('übernehmen nur über den Baustein „Übernehmen und bewerten“, der die Datei hält', () => {
    const s = {
      workflow: {
        blocks: [{ id: 'u1', definition: 'uebernehmen-bewerten', config: { auswahl: { eintraege: [{ vorlage: 'm.X83', key: 'k1', entscheidung: 'uebernehmen' }] } } }],
      },
      blockFiles: { u1: [{ name: 'm.X83' }] },
    };
    expect(adoptBlockFor(s, 'andere.X83')).toBeNull();
    const b = adoptBlockFor(s, 'm.X83');
    expect(b?.instanceId).toBe('u1');
    expect(b?.markiert('k1')).toBe('uebernehmen');
    expect(b?.markiert('k2')).toBeNull();
  });
});
