/**
 * A renamed Vergabeeinheit takes its folder along: `renamedTrades` finds the renames the manifest has
 * not followed, `planFiling` moves the files that lie there into the folder of the new name, never
 * over a file, and plans nothing without a listing of the folder.
 */
import { describe, expect, it } from 'vitest';
import type { FilingEntry } from './layout.js';
import type { Manifest } from './manifest.js';
import { type FilingOptions, type FilingPlan, planFiling } from './plan.js';
import { renamedTrades } from './trade-rename.js';
import { filingAsZip } from './zip.js';

const OPT: FilingOptions = { projekt: 'Haus am See', jetzt: '2026-12-13T10:00:00' };

const lv = (text: string, gewerk: string, extra: Partial<FilingEntry> = {}): FilingEntry => ({
  art: 'lv',
  gewerk,
  name: `LV ${gewerk}`,
  endung: 'x83',
  fassung: 'A',
  eingang: '2026-12-01T09:00:00',
  quelle: 'erzeugt',
  spur: 'w1',
  text,
  ...extra,
});

/** A manifest with one LV of „Maler“ (Spur w1) in `Los-offen_Maler`. */
async function filed(): Promise<{ manifest: Manifest; path: string }> {
  const p = await planFiling(null, [lv('eins', 'Maler')], OPT);
  const path = p.manifest.dateien.find((d) => d.art === 'lv')?.pfad as string;
  return { manifest: p.manifest, path };
}

const ops = (p: FilingPlan, art: string) => p.vorgaenge.filter((v) => v.art === art);
const current = (m: Manifest) => m.dateien.filter((d) => !d.entfernt).map((d) => d.pfad);

describe('renamedTrades: the renames the manifest has not followed', () => {
  it('a folder name no VE has any more, whose files belong to one VE’s Spuren, is that VE’s old name', async () => {
    const { manifest } = await filed();
    expect(renamedTrades(manifest, [{ spur: 'w1', gewerk: 'Malerarbeiten', losNr: '07' }])).toEqual([{ alt: 'Maler', neu: 'Malerarbeiten', losNr: '07' }]);
  });

  it('nothing while the name is still a VE’s, without a Spur, or with Spuren of two VEs', async () => {
    const { manifest } = await filed();
    expect(renamedTrades(manifest, [{ spur: 'w1', gewerk: 'Maler' }])).toEqual([]);
    expect(renamedTrades(manifest, [{ spur: 'w9', gewerk: 'Malerarbeiten' }])).toEqual([]);
    expect(renamedTrades(null, [])).toEqual([]);
    const second = await planFiling(manifest, [lv('zwei', 'Maler', { spur: 'w2', name: 'LV Maler 2' })], OPT);
    expect(
      renamedTrades(second.manifest, [
        { spur: 'w1', gewerk: 'Malerarbeiten' },
        { spur: 'w2', gewerk: 'Anstrich' },
      ]),
    ).toEqual([]);
  });
});

describe('planFiling with a renamed VE', () => {
  const RENAME = [{ alt: 'Maler', neu: 'Malerarbeiten' }];

  it('moves every file that lies there into the new folder, the old lines kept as moved, the old folder removed when empty', async () => {
    const { manifest, path } = await filed();
    const p = await planFiling(manifest, [], { ...OPT, vorhandenePfade: [path], umbenannt: RENAME });
    const target = path.replace('Los-offen_Maler/', 'Los-offen_Malerarbeiten/');
    expect(ops(p, 'verschieben')).toEqual([
      { art: 'verschieben', von: path, nach: target, sha256: manifest.dateien[0]?.sha256, grund: 'Vergabeeinheit „Maler“ heißt jetzt „Malerarbeiten“.' },
    ]);
    expect(ops(p, 'ordner-entfernen')).toMatchObject([{ pfad: 'Los-offen_Maler' }]);
    expect(p.manifest.gewerkOrdner).toEqual({ Malerarbeiten: 'Los-offen_Malerarbeiten' });
    expect(current(p.manifest)).toEqual([target]);
    const old = p.manifest.dateien.find((d) => d.pfad === path);
    expect(old?.entfernt?.grund).toBe(`Verschoben nach ${target}. Vergabeeinheit „Maler“ heißt jetzt „Malerarbeiten“.`);
    expect(p.manifest.dateien.find((d) => d.pfad === target)).toMatchObject({ gewerk: 'Malerarbeiten', sha256: old?.sha256, ablagefassung: 1 });
    // The directory files are written again, the manifest last.
    expect(p.vorgaenge.at(-1)).toMatchObject({ art: 'ersetzen', pfad: '00_Projekt/manifest.json' });
  });

  it('a new file of the VE goes into the new folder after the moves, and the same content is found where it moved', async () => {
    const { manifest, path } = await filed();
    const p = await planFiling(manifest, [lv('eins', 'Malerarbeiten', { name: 'LV Maler' }), lv('drei', 'Malerarbeiten', { name: 'LV neu' })], { ...OPT, vorhandenePfade: [path], umbenannt: RENAME });
    const target = path.replace('Los-offen_Maler/', 'Los-offen_Malerarbeiten/');
    // A caller reads its own entry's operation first.
    expect(p.vorgaenge[0]).toMatchObject({ art: 'ueberspringen', pfad: target });
    expect(p.vorgaenge[1]).toMatchObject({ art: 'anlegen' });
    expect((p.vorgaenge[1] as { pfad: string }).pfad).toMatch(/^Los-offen_Malerarbeiten\//);
    expect(ops(p, 'verschieben')).toHaveLength(1);
  });

  it('a name taken at the target is never replaced: the next free Fassung', async () => {
    const { manifest, path } = await filed();
    const target = path.replace('Los-offen_Maler/', 'Los-offen_Malerarbeiten/');
    const p = await planFiling(manifest, [], { ...OPT, vorhandenePfade: [path, target], umbenannt: RENAME });
    const nach = target.replace(/\.x83$/, '_F2.x83');
    expect(ops(p, 'verschieben')).toMatchObject([{ von: path, nach }]);
    expect((ops(p, 'verschieben')[0] as { grund: string }).grund).toContain('neue Fassung F2');
    expect(p.manifest.dateien.find((d) => d.pfad === nach)?.ablagefassung).toBe(2);
  });

  it('a file missing in the folder is not moved and says so; its line stays', async () => {
    const { manifest, path } = await filed();
    const p = await planFiling(manifest, [], { ...OPT, vorhandenePfade: [], umbenannt: RENAME });
    expect(ops(p, 'verschieben')).toEqual([]);
    expect(ops(p, 'ordner-entfernen')).toEqual([]);
    expect(p.hinweise).toContain(`${path} fehlt im Ordner und wurde nicht verschoben.`);
    expect(current(p.manifest)).toEqual([path]);
  });

  it('without a listing nothing moves and the manifest keeps the old folder; a new file takes the new name (a ZIP)', async () => {
    const { manifest, path } = await filed();
    const p = await planFiling(manifest, [lv('zwei', 'Malerarbeiten', { name: 'LV neu' })], { ...OPT, umbenannt: RENAME });
    expect(ops(p, 'verschieben')).toEqual([]);
    expect(p.manifest.gewerkOrdner).toEqual({ Maler: 'Los-offen_Maler', Malerarbeiten: 'Los-offen_Malerarbeiten' });
    expect(current(p.manifest)).toContain(path);
    // The next connection finds the old name and moves into the folder the new name has by then.
    const later = await planFiling(p.manifest, [], {
      ...OPT,
      vorhandenePfade: current(p.manifest),
      umbenannt: renamedTrades(p.manifest, [{ spur: 'w1', gewerk: 'Malerarbeiten' }]),
    });
    expect(ops(later, 'verschieben')).toMatchObject([{ von: path, nach: path.replace('Los-offen_Maler/', 'Los-offen_Malerarbeiten/') }]);
    expect(later.manifest.gewerkOrdner).toEqual({ Malerarbeiten: 'Los-offen_Malerarbeiten' });
  });

  it('the new name’s folder is another VE’s: nothing moves and the VE keeps writing into its folder', async () => {
    const { manifest, path } = await filed();
    const withOther: Manifest = { ...manifest, gewerkOrdner: { ...manifest.gewerkOrdner, Anstrich: 'Los-offen_Malerarbeiten' } };
    const p = await planFiling(withOther, [lv('zwei', 'Malerarbeiten', { name: 'LV neu' })], { ...OPT, vorhandenePfade: [path], umbenannt: RENAME });
    expect(ops(p, 'verschieben')).toEqual([]);
    expect(p.manifest.gewerkOrdner).toEqual({ Malerarbeiten: 'Los-offen_Maler', Anstrich: 'Los-offen_Malerarbeiten' });
    expect((p.vorgaenge[0] as { pfad: string }).pfad).toMatch(/^Los-offen_Maler\//);
    expect(p.hinweise.join(' ')).toContain('gehört einer anderen Vergabeeinheit');
  });

  it('the ZIP cannot move and says what to move', async () => {
    const { manifest, path } = await filed();
    const p = await planFiling(manifest, [], { ...OPT, vorhandenePfade: [path], umbenannt: RENAME });
    expect(filingAsZip(p).hinweise).toContain(`${path} nach ${path.replace('Los-offen_Maler/', 'Los-offen_Malerarbeiten/')} verschieben (im ZIP nicht enthalten).`);
  });
});
