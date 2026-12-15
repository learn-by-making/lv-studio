import { describe, expect, it } from 'vitest';
import { pageCount, planView } from '../view/content.js';
import { EXAMPLE_PAGES_PLANS, examplePagesPdf } from './pages-example.js';

describe('Beispiel mit mehreren Seiten (PF)', () => {
  it('sieben Seiten: Deckblatt und Türliste hoch, fünf Pläne quer, jede mit ihrer Nummer groß und ihrem Inhalt', async () => {
    const bytes = examplePagesPdf();
    const n = await pageCount(bytes);
    expect(n).toMatchObject({ ok: true, ergebnis: 7 });
    const pages = [];
    for (let i = 1; i <= 7; i += 1) {
      const r = await planView(bytes, i);
      if (!r.ok) throw new Error(r.fehler);
      pages.push(r.ergebnis);
    }
    const portrait = pages.map((p) => p.hoehe > p.breite);
    expect(portrait).toEqual([true, false, false, false, false, false, true]);
    const words = pages.map((p) => p.texte.map((t) => t.text).join(' '));
    words.forEach((w, i) => {
      expect(w).toContain(`Seite ${i + 1} von 7`);
      expect(w).toContain('erfunden');
    });
    // each page its own content: the cover's title, each plan's Planinhalt and Plannummer, the door list
    expect(words[0]).toContain('Plansatz Entwurf');
    EXAMPLE_PAGES_PLANS.forEach((p, k) => {
      expect(words[k + 1]).toContain(p.titel);
      expect(words[k + 1]).toContain(p.nummer);
    });
    expect(words[6]).toContain('Türliste');
    // visibly different: no two pages draw the same lines
    expect(new Set(pages.map((p) => JSON.stringify(p.pfade))).size).toBe(7);
  });

  it('bleibt klein, damit die Einzeldatei unter ihrer Grenze bleibt', () => {
    expect(examplePagesPdf().length).toBeLessThan(40_000);
  });

  it('ist bei jedem Aufruf gleich (kein Datum, kein Zufall)', () => {
    expect(examplePagesPdf()).toEqual(examplePagesPdf());
  });
});
