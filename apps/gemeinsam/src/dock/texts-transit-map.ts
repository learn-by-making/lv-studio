/** The Fahrplan: visible words German, keys English. */
export const TEXTS_TRANSIT_MAP = {
  title: 'Fahrplan',
  noProject: 'Kein Projekt geöffnet.',
  /** The row under the head: where the Fahrplan stands. */
  level: 'Ebene',
  /** The Workflow's name in that row: a click chooses it, „Eigenschaften“ shows it. */
  chooseWorkflow: (name: string) => `Workflow „${name}“ in den Eigenschaften zeigen`,
  /** The VE's name in that row while a Workflow is shown: one level up, in the Fahrplan and the Baukasten. */
  up: (ve: string) => `Eine Ebene höher: alle Workflows von ${ve} und ihre Verbindungen`,
  /** The small key over the map. */
  legend: 'Zeichen',
  /**
   * The Fahrplan of the frame (NE3): the level the Baukasten shows, reduced — a line, its stops with the
   * sign of their Art and their name, the state in a word. One level up the stops are the Workflows.
   */
  net: {
    area: (where: string) => `Fahrplan von ${where}`,
    empty: 'noch kein Baustein',
    emptyUpper: 'noch kein Workflow',
    /** A stop's kind in its accessible name: the Art of its block (the words of `ROLE_NAME`), or a Workflow. */
    kinds: {
      uebersetzer: 'Übersetzer',
      hauptbaustein: 'Hauptbaustein',
      ausgabe: 'Ausgabe',
      ansicht: 'Ansicht',
      struktur: 'Strukturbaustein',
      workflow: 'Workflow',
    } as Record<string, string>,
    /** A stop's accessible name: its name, its kind and its state. */
    stop: (label: string, kind: string, state: string) => `${label}, ${kind}: ${state}. Öffnen`,
    /** The same with its Prüfpunkt at the output („Prüfpunkt offen: …“ or „Prüfpunkt bestätigt“, the words of `texts.refresh`). */
    stopWithCheckpoint: (label: string, kind: string, state: string, checkpoint: string) => `${label}, ${kind}: ${state}. ${checkpoint}. Öffnen`,
    legend: {
      stops: 'Bausteine',
      workflow: 'Workflow (eine Ebene höher)',
      state: 'unter dem Namen: der Zustand',
    },
  },
};
