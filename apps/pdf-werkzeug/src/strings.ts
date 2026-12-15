/** Die Wörter des PDF-Werkzeugs für sich (die der Planansicht stehen bei den gemeinsamen Teilen). Unpersönlich, deutsche Zahlen. */
export const T = {
  name: 'PDF-Werkzeug',
  /** The second file's name (PW15, `pdf-werkzeug-texterkennung.html`): the same tool with text recognition for scans. */
  nameTexterkennung: 'PDF-Werkzeug mit Texterkennung',
  /** The middle's head: the kind of view, as LV-Studio names the tool. */
  ansicht: 'PDF-Werkzeug',
  zeile: 'Pläne und Texte ansehen, markieren, messen, kommentieren — offline, nichts verlässt den Rechner.',
  oeffnen: 'PDF öffnen …',
  beispiel: 'Beispiel öffnen',
  beispielTipp: 'Ein erfundener Grundriss 1:50 mit Detail 1:20, mit Markierungen, Maßstäben und einem Werkzeugsatz zum Ausprobieren.',
  beispielGeoeffnet: (markierungen: number, satz: string, neu: boolean) =>
    `Beispiel geöffnet: Grundriss Erdgeschoss mit ${markierungen} Markierungen. Werkzeugsatz „${satz}“ ${neu ? 'liegt jetzt im Werkzeugkasten' : 'war schon im Werkzeugkasten'}.`,
  /** The second example (PF): a set of plans with several pages, to try „Seiten“ on. */
  beispielSeiten: 'Beispiel mit Seiten',
  beispielSeitenMenue: 'Beispiel mit Seiten öffnen',
  beispielSeitenTipp: 'Ein erfundener Plansatz mit sieben verschiedenen Seiten, ohne Markierungen: zum Umsortieren, Drehen, Löschen und Herauslösen in „Seiten“.',
  beispielSeitenGeoeffnet: (seiten: number) => `Beispiel geöffnet: Plansatz mit ${seiten} Seiten. Unter „Seiten“ lassen sie sich umsortieren, drehen, löschen und herauslösen.`,
  /** The empty middle's one line; what the tool does and how a file comes in are tips (PF). */
  leer: 'Noch kein PDF geöffnet.',
  laden: 'Markierungen laden …',
  speichern: 'Markierungen speichern',
  rueckgaengig: 'Rückgängig',
  wiederholen: 'Wiederholen',
  tasten: { rueckgaengig: 'Strg+Z', wiederholen: 'Strg+Y', speichern: 'Strg+S' },
  ziehen: 'Eine PDF-Datei hierher ziehen oder öffnen; eine Markierungsdatei daneben ziehen lädt ihre Markierungen.',
  keinPdf: (name: string) => `${name} ist weder eine PDF-Datei noch eine Markierungsdatei.`,
  schliessenFrage: (name: string) => `${name} hat ungespeicherte Markierungen. Trotzdem schließen?`,
  status: (name: string, seite: string) => `${name} · ${seite}`,
  fenster: {
    seiten: 'Seiten',
    lesezeichen: 'Lesezeichen',
    ablage: 'Ablage',
    eigenschaften: 'Eigenschaften',
    gliederung: 'Gliederung',
    suche: 'Suche',
    markierungen: 'Markierungen',
    kommentare: 'Kommentare',
    werkzeugkasten: 'Werkzeugkasten',
  },
  ablageVorbereitung: 'Die Ablage (ein verknüpfter Ordner mit seinen PDFs) ist in Vorbereitung; bis dahin öffnet „PDF öffnen …“ eine Datei.',
  /** The window „Ablage“'s state in a word; the sentence above is its tip (PF). */
  ablageWort: 'in Vorbereitung',
};
