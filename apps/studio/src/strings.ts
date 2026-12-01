/** UI text of the LV-Studio host: the frame's name, the demo note, the note on an old layout's address. Impersonal (0014). */
export const T = {
  app: 'LV-Studio',
  demo: {
    title: 'Demo zum Ausprobieren',
    text: 'Gespeichertes bleibt nur in diesem Browser. Für echte Projekte die Datei laden:',
    address: 'lv-studio.de',
    close: 'Hinweis schließen',
  },
  frame: {
    name: 'Rahmen (neu, im Bau)',
    row: 'Der neue Rahmen: Fahrplan, Baukasten und Eigenschaften als Fenster, die an jeder Seite andocken oder frei schweben; oben Workflows und Stationen als Reiter.',
  },
  old: {
    title: 'Hinweis zum Layout',
    text: (name: string) => `Das Layout „${name}“ gibt es in dieser Version nicht. LV-Studio zeigt seine Standardansicht.`,
    close: 'Hinweis schließen',
    stapel: 'Stapel',
    reiter: 'Reiter',
    tabelle: 'Tabelle',
    klassisch: 'Klassisch',
    explorer: 'Explorer',
  },
  crash: {
    noProject: 'Es ist kein Projekt geladen, es gibt nichts zu sichern.',
    saved: (name: string) => `Das Projekt ist als Datei „${name}“ heruntergeladen.`,
  },
};
