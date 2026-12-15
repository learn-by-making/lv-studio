/** The page of „Vergabeterminplan“ (NE8.6). Visible words German, keys English. */
export const TEXTS_AWARD_SCHEDULE = {
  /** The tooltip of the step „Termine“. */
  lead: 'Je Los rückwärts vom Ausführungsbeginn: bis wann das LV fertig, versandt und vergeben sein muss.',
  none: 'Kein Bauzeitenplan',
  noneTip:
    'An IN einen Bauzeitenplan (Tabelle oder Plan aus Bauablauf-Studio) laden und verbinden, oder im Projekt einen Terminplan anlegen.',
  source: (name: string) => `Bauzeitenplan: ${name}`,
  today: 'Stichtag',
  /** The tooltip of the Stichtag. */
  todayTip: 'Ohne Stichtag rechnet der Baustein ab heute.',
  report: 'Bericht',
  head: 'Termine je Los',
  lot: (nr: string | undefined, trade: string) => (nr ? `Los ${nr} · ${trade}` : trade),
  lotLine: (procedure: string, provisional: boolean, start: string, buffer: number | null) =>
    `${procedure}${provisional ? ' (vorläufig)' : ''} · Ausführungsbeginn ${start}${buffer === null ? '' : ` · Puffer ${buffer} AT`}`,
  /** The tooltip of a provisional procedure. */
  provisionalTip: 'Vorläufig: ohne Kostenschätzung mit den längeren Fristen',
  notComputed: (why: string) => `Nicht berechnet: ${why}`,
  columns: {
    step: 'Schritt',
    latest: 'spätestens bis',
    earliest: 'frühestens bis',
    buffer: 'Puffer AT',
    state: 'Stand',
  },
  late: 'zu spät',
  states: {
    geplant: 'geplant',
    laufend: 'laufend',
    erledigt: 'erledigt',
    verschoben: 'verschoben',
  } as Record<string, string>,
  findings: 'Befunde',
  severity: { fehler: 'Fehler', warnung: 'Warnung', hinweis: 'Hinweis' } as Record<string, string>,
  notChecked: (what: string, why: string) => `Nicht geprüft: ${what} — ${why}`,
  missing: 'fehlt',
  missingSign: '–',
};
