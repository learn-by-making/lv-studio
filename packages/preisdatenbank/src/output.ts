import type { ConvertedTable, CellValue } from '@lv-studio/wandler';
import type { SearchResult } from './search.js';
import { SOURCE_WORD } from './types.js';

const G = (n: number) => new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

/** A search result as a table (xlsx/csv/PDF): one row per hit, each with its origin. */
export function searchResultTable(r: SearchResult, name = 'Preisrecherche'): ConvertedTable {
  const lines: Record<string, CellValue>[] = [];
  for (const g of r.gruppen) {
    for (const t of g.treffer) {
      lines.push({
        kurztext: t.eintrag.kurztext,
        einheit: t.eintrag.einheit,
        ep: t.eintrag.ep,
        preis: t.indexWeg && g.indexiert ? t.preis : null,
        bieter: t.eintrag.bieter,
        beauftragt: t.beauftragt ? 'beauftragt' : 'Angebot',
        projekt: t.quelle.projekt,
        gewerk: t.quelle.gewerk,
        preisstand: t.quelle.preisstand,
        quelle: `${SOURCE_WORD[t.quelle.art]} · ${t.quelle.datei}`,
        auffaellig: t.ausreisser?.text ?? null,
      });
    }
    if (g.statistik) {
      const s = g.statistik;
      lines.push({
        kurztext: `Statistik ${g.einheit}: ${s.anzahl} Preise · Min ${G(s.min)} · Median ${G(s.median)} · Mittel ${G(s.mittelwert)} · Max ${G(s.max)} €${g.indexiert ? ' (indexiert)' : ''}`,
        einheit: g.einheit,
        ep: null,
        preis: null,
        bieter: null,
        beauftragt: null,
        projekt: null,
        gewerk: null,
        preisstand: null,
        quelle: null,
        auffaellig: g.bandHinweis,
      });
    }
  }
  return {
    name,
    spalten: [
      { key: 'kurztext', label: 'Kurztext' },
      { key: 'einheit', label: 'Einheit' },
      { key: 'ep', label: 'EP', einheit: '€' },
      { key: 'preis', label: 'EP indexiert', einheit: '€' },
      { key: 'bieter', label: 'Bieter' },
      { key: 'beauftragt', label: 'Stand' },
      { key: 'projekt', label: 'Projekt' },
      { key: 'gewerk', label: 'Gewerk' },
      { key: 'preisstand', label: 'Preisstand' },
      { key: 'quelle', label: 'Quelle' },
      { key: 'auffaellig', label: 'Auffällig' },
    ],
    zeilen: lines,
    hinweise: [`Suche: ${r.anfrage.text}${r.anfrage.einheit ? ` · ${r.anfrage.einheit}` : ''}`, ...r.hinweise],
  };
}
