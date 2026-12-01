import { describe, expect, it } from 'vitest';
import { MANIFEST_PATH } from './layout.js';
import { planFiling } from './plan.js';
import { checkFiling } from './check.js';

async function filing() {
  const p = await planFiling(
    null,
    ['A', 'B', 'C'].map((t, i) => ({
      art: 'grundlage' as const,
      unterart: 'Raumlisten',
      name: `Raumliste ${i + 1}`,
      endung: 'csv',
      stand: '2026-10-14',
      eingang: '2026-10-15T09:30:00',
      quelle: 'Import',
      text: t,
    })),
    { projekt: 'Bürohaus Lindenhof', jetzt: '2026-10-21T10:00:00' },
  );
  return p.manifest;
}

describe('pruefeAblage', () => {
  it('findet eine vollständige Ablage unverändert', async () => {
    const m = await filing();
    const r = checkFiling(
      m,
      m.dateien.map((d) => ({ pfad: d.pfad, sha256: d.sha256 })),
    );
    expect(r.unveraendert).toBe(3);
    expect(r.fehlend).toHaveLength(0);
    expect(r.unbekannt).toHaveLength(0);
  });

  it('meldet fehlende, veränderte und unbekannte Dateien, ohne etwas zu löschen', async () => {
    const m = await filing();
    const [a, b] = m.dateien;
    const existing = [
      { pfad: a!.pfad, sha256: a!.sha256 },
      { pfad: b!.pfad, sha256: 'f'.repeat(64) },
      { pfad: '01_Grundlagen/Raumlisten/Kopie von Raumliste.xlsx', sha256: '0'.repeat(64) },
      { pfad: MANIFEST_PATH, sha256: '1'.repeat(64) },
    ];
    const r = checkFiling(m, existing);
    expect(r.fehlend.map((d) => d.name)).toEqual(['Raumliste 3']);
    expect(r.veraendert[0]?.datei.name).toBe('Raumliste 2');
    expect(r.unbekannt.map((d) => d.pfad)).toEqual([
      '01_Grundlagen/Raumlisten/Kopie von Raumliste.xlsx',
    ]);
    expect(r.zusammenfassung).toContain('nicht gelöscht');
  });

  it('versteht Listen mit Projektordner, Backslashes und anderer Schreibweise', async () => {
    const m = await filing();
    const r = checkFiling(
      m,
      m.dateien.map((d) => ({
        pfad: `Buerohaus_Lindenhof\\${d.pfad.replace(/\//g, '\\').toUpperCase()}`,
        sha256: d.sha256.toUpperCase(),
      })),
    );
    expect(r.unveraendert).toBe(3);
    expect(r.unbekannt).toHaveLength(0);
  });
});
