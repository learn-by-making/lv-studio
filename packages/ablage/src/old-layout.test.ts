import { describe, expect, it } from 'vitest';
import { checkFiling } from './check.js';
import { FOLDER, TRADE_PHASE_FOLDERS } from './layout.js';
import { type Manifest, MANIFEST_FORMAT, readManifest, writeManifest } from './manifest.js';
import { planFiling } from './plan.js';
import { indexHtml, readmeText } from './rendering.js';

/**
 * A manifest written in the numbered layout before the Gewerk-first one: its paths record where files lie,
 * so it is read as it is, checked against the folder as it is, and a new filing adds the new paths
 * beside the old ones without moving anything.
 */
const SHA = (c: string) => c.repeat(64);

const oldManifest: Manifest = {
  format: MANIFEST_FORMAT,
  projekt: 'Bürohaus Lindenhof',
  projektordner: 'Buerohaus_Lindenhof',
  geschrieben: '2026-10-21T10:00:00',
  gewerkOrdner: { Bodenbeläge: '12_Bodenbelaege' },
  protokollZeilen: 0,
  dateien: [
    ['01_Grundlagen/Raumlisten/2026-10-14_Raumbuch.xlsx', 'grundlage', 'Raumlisten', null, 'a'],
    ['04_LV/12_Bodenbelaege/2026-10-21_Ausschreibung/LV_Bodenbelaege.x83', 'lv', null, 'Bodenbeläge', 'b'],
    ['07_Vergabe/12_Bodenbelaege/Angebote/2026-10-30_Angebot_Muster.x84', 'vergabe', 'Angebote', 'Bodenbeläge', 'c'],
    ['11_Korrespondenz/2026-10-15_Pia_Hansen_Plan/Nachricht.eml', 'korrespondenz', '2026-10-15_Pia_Hansen_Plan', null, 'd'],
  ].map(([pfad, art, unterart, gewerk, c]) => ({
    pfad: pfad as string,
    sha256: SHA(c as string),
    bytes: 10,
    art: art as Manifest['dateien'][number]['art'],
    unterart: unterart as string | null,
    name: (pfad as string).split('/').pop() as string,
    fassung: null,
    ablagefassung: 1,
    stand: null,
    eingang: '2026-10-21T09:00:00',
    quelle: 'Import',
    gewerk: gewerk as string | null,
    phase: null,
    spur: null,
    verwendetVon: [],
    abgelegt: '2026-10-21T10:00:00',
  })),
};

describe('a manifest with the paths before Gewerk first', () => {
  it('is read unchanged: every path stays the record of where the file lies', () => {
    const r = readManifest(writeManifest(oldManifest));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.manifest).toEqual(oldManifest);
    expect(r.manifest.format).toBe('lvstudio-ablage/1');
  });

  it('is checked against the folder by its own paths', () => {
    const r = checkFiling(oldManifest, [
      ...oldManifest.dateien.slice(0, 3).map((d) => ({ pfad: d.pfad, sha256: d.sha256 })),
      { pfad: '83_Korrespondenz/2026-10-15_Pia_Hansen_Plan/Nachricht.eml', sha256: SHA('d') },
    ]);
    expect(r.unveraendert).toBe(3);
    // The mail was moved by hand to the new number: the old path is missing, the new one unknown.
    expect(r.fehlend.map((d) => d.pfad)).toEqual(['11_Korrespondenz/2026-10-15_Pia_Hansen_Plan/Nachricht.eml']);
    expect(r.unbekannt.map((d) => d.pfad)).toEqual(['83_Korrespondenz/2026-10-15_Pia_Hansen_Plan/Nachricht.eml']);
  });

  it('keeps its files where they are when new ones are filed, and the Gewerk keeps its folder name', async () => {
    const p = await planFiling(
      oldManifest,
      [
        {
          art: 'lv',
          gewerk: 'Bodenbeläge',
          losNr: '07',
          name: 'LV Bodenbeläge',
          endung: 'x83',
          fassung: 'Ausschreibung 2',
          stand: '2026-11-19',
          eingang: '2026-11-19T09:00:00',
          quelle: 'erzeugt',
          text: '<GAEB/>',
        },
      ],
      { projekt: 'Bürohaus Lindenhof', jetzt: '2026-11-19T10:00:00' },
    );
    expect(p.manifest.dateien.slice(0, 4)).toEqual(oldManifest.dateien);
    expect(p.manifest.dateien[4]?.pfad).toBe(
      '12_Bodenbelaege/1_Ausschreibung/LV/2026-11-19_Ausschreibung_2/LV_Bodenbelaege.x83',
    );
    expect(p.vorgaenge.some((v) => 'pfad' in v && v.pfad.startsWith('04_LV/') && v.art !== 'ueberspringen')).toBe(false);
  });

  it('index.html lists the old folders as they are, after the current ones', async () => {
    const p = await planFiling(
      oldManifest,
      [
        {
          art: 'vergabe',
          unterart: 'Auftrag',
          gewerk: 'Bodenbeläge',
          name: 'Auftrag',
          endung: 'x86',
          eingang: '2026-11-19T09:00:00',
          quelle: 'AVA',
          text: 'x',
        },
      ],
      { projekt: 'Bürohaus Lindenhof', jetzt: '2026-11-19T10:00:00' },
    );
    const page = indexHtml(p.manifest);
    for (const d of p.manifest.dateien) {
      expect(page).toContain(`href="../${d.pfad.split('/').map(encodeURIComponent).join('/')}"`);
    }
    const heads = [...page.matchAll(/<h2>([^<]+)<\/h2>/g)].map((m) => m[1]);
    expect(heads).toEqual([
      '00_Projekt',
      '01_Grundlagen',
      '12_Bodenbelaege',
      '80_Termine',
      '81_Offene_Punkte',
      '82_BIM-Pruefung',
      '83_Korrespondenz',
      '90_Sicherungen',
      '04_LV',
      '07_Vergabe',
      '11_Korrespondenz',
    ]);
    expect(page).toContain('Gewerk Bodenbeläge: Ausschreibung, Vergabe, Nachträge, Abrechnung.');
    expect(page).toContain('Ordner aus einer früheren Ordnung der Ablage');
  });
});

/**
 * The sub-folder `Vorlagen/Buero-LV` before it was named `Eigene-LV` (14.12.2026): a project folder
 * made before keeps it. Its files are read, checked and listed by their own paths; nothing is moved.
 */
describe('a manifest with the old sub-folder Buero-LV', () => {
  const OLD_PATH = '12_Bodenbelaege/1_Ausschreibung/Vorlagen/Buero-LV/2026-10-14_Muster.x83';
  const withOldFolder: Manifest = {
    ...oldManifest,
    dateien: [
      {
        ...oldManifest.dateien[0]!,
        pfad: OLD_PATH,
        sha256: SHA('e'),
        art: 'vorlage',
        unterart: 'Buero-LV',
        name: 'Muster',
        gewerk: 'Bodenbeläge',
      },
    ],
  };

  it('is read unchanged, the old path and sub-kind kept', () => {
    const r = readManifest(writeManifest(withOldFolder));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.manifest).toEqual(withOldFolder);
    expect(r.manifest.dateien[0]).toMatchObject({ pfad: OLD_PATH, unterart: 'Buero-LV' });
  });

  it('is checked by its own path: the file in Buero-LV is found', () => {
    const r = checkFiling(withOldFolder, [{ pfad: OLD_PATH, sha256: SHA('e') }]);
    expect(r.unveraendert).toBe(1);
    expect(r.fehlend).toEqual([]);
    expect(r.unbekannt).toEqual([]);
  });

  it('keeps the old file where it is; a new own LV goes to Eigene-LV beside it', async () => {
    const p = await planFiling(
      withOldFolder,
      [
        {
          art: 'vorlage',
          unterart: 'Eigene-LV',
          gewerk: 'Bodenbeläge',
          name: 'Muster',
          endung: 'x83',
          eingang: '2026-12-14T09:00:00',
          quelle: 'Import',
          text: '<GAEB/>',
        },
      ],
      { projekt: 'Bürohaus Lindenhof', jetzt: '2026-12-14T10:00:00', vorhandenePfade: [OLD_PATH] },
    );
    expect(p.manifest.dateien[0]).toEqual(withOldFolder.dateien[0]);
    expect(p.manifest.dateien[1]?.pfad).toBe('12_Bodenbelaege/1_Ausschreibung/Vorlagen/Eigene-LV/2026-12-14_Muster.x83');
    expect(p.vorgaenge.some((v) => v.art === 'verschieben' || v.art === 'ordner-entfernen')).toBe(false);
    expect(p.vorgaenge.some((v) => 'pfad' in v && v.pfad === OLD_PATH)).toBe(false);
    expect(indexHtml(p.manifest)).toContain(`href="../${OLD_PATH.split('/').map(encodeURIComponent).join('/')}"`);
  });
});

describe('LIESMICH for Gewerk first', () => {
  it('explains the top folders in their order and the four phases of a Gewerk folder', () => {
    const text = readmeText('Bürohaus Lindenhof', '2026-11-19');
    const at = (s: string) => text.indexOf(s);
    expect(at('01_Grundlagen')).toBeLessThan(at('<Los>_<Gewerk>'));
    for (const phase of TRADE_PHASE_FOLDERS) expect(at(phase.ordner)).toBeGreaterThan(at('<Los>_<Gewerk>'));
    expect(at('4_Abrechnung')).toBeLessThan(at(FOLDER.termine.ordner));
    expect(text).toContain('Projektweit');
    expect(text).toContain('Namensregel');
  });
});
