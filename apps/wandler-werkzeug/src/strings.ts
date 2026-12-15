/** Die Wörter des eigenständigen Wandlers (die der Umwandlung stehen bei den gemeinsamen Teilen). Unpersönlich. */
export const T = {
  name: 'Wandler',
  /** The middle's head: the kind of view, as LV-Studio names the tool. */
  ansicht: 'Wandler',
  neu: 'Neue Umwandlung',
  fenster: {
    ablage: 'Ablage',
    zuletzt: 'Zuletzt',
    eigenschaften: 'Eigenschaften',
  },
  /**
   * The status line: how many files the list „Quelle“ holds, then the conversion shown — its source and its
   * target („13 Dateien · LV_Bodenbelag.x83 → Excel“).
   */
  status: (files: number, source: string | null, target: string | null, unsaved = false) =>
    [
      files === 0 ? 'Keine Datei' : files === 1 ? '1 Datei' : `${files.toLocaleString('de-DE')} Dateien`,
      source === null ? 'keine Quelle gewählt' : `${source} → ${target ?? 'Ziel nicht gewählt'}`,
      ...(unsaved ? ['ungespeichert'] : []),
    ].join(' · '),

  /* the conversion file: its words in ☰, the top bar, a tab's menu and the messages */
  oeffnen: 'Öffnen …',
  speichern: 'Speichern',
  tastenSpeichern: 'Strg+S',
  speichernMitDateien: 'Speichern mit Dateien …',
  tabSpeichern: 'Tab speichern unter …',
  tabUmbenennen: 'Tab umbenennen',
  /** The stem of the conversion file's name before it was saved once. */
  dateiStamm: 'Umwandlungen',
  dateiArt: 'Umwandlungsdatei des Wandlers',
  paketArt: 'Umwandlung mit Dateien (ZIP)',
  gespeichert: (name: string) => `${name} gespeichert.`,
  heruntergeladen: (name: string) => `${name} heruntergeladen.`,
  nichtGespeichert: 'Nicht gespeichert: der Browser hat die Datei nicht geschrieben.',
  /** A package written: what went in, and what is only named. */
  paketGespeichert: (name: string, inputs: number, outputs: number, withOutputs: boolean) =>
    `${name}: ${inputs === 1 ? '1 Eingangsdatei' : `${inputs} Eingangsdateien`}${withOutputs ? ` und ${outputs === 1 ? '1 Ausgangsdatei' : `${outputs} Ausgangsdateien`}` : ''}.`,
  nurGenannt: (names: readonly string[]) =>
    `Nicht geladen, darum nur genannt: ${names.map((n) => `„${n}“`).join(', ')}.`,
  nichtGeschrieben: (count: number) =>
    count === 1 ? 'Ein Ziel ist nicht geschrieben und fehlt im ZIP.' : `${count} Ziele sind nicht geschrieben und fehlen im ZIP.`,
  /** „Speichern mit Dateien …“: the one question. */
  mitDateien: {
    titel: 'Speichern mit Dateien',
    frage: 'Welche Dateien kommen mit ins ZIP?',
    eingang: 'nur Eingangsdateien',
    eingangTipp: 'Die Umwandlungsdatei und die Quelldateien (Ordner „Eingang“).',
    beide: 'Eingangs- und Ausgangsdateien',
    beideTipp: 'Dazu die geschriebenen Ziele (Ordner „Ausgang“).',
    abbrechen: 'Abbrechen',
  },
  /** Opening a conversion file or a package. */
  geoeffnet: (tabs: number, waiting: number, added: boolean) =>
    `${added ? (tabs === 1 ? '1 Tab hinzugefügt' : `${tabs} Tabs hinzugefügt`) : tabs === 1 ? '1 Umwandlung geöffnet' : `${tabs} Umwandlungen geöffnet`}${
      waiting === 0 ? '.' : waiting === 1 ? '; eine Quelldatei ist nicht geladen und muss wieder hinzugefügt werden.' : `; ${waiting} Quelldateien sind nicht geladen und müssen wieder hinzugefügt werden.`
    }`,
  nichtGeoeffnet: (name: string, reason: string) => `${name} nicht geöffnet. ${reason}`,
  ersetzenFrage: 'Die offenen Umwandlungen haben ungespeicherte Änderungen. Trotzdem durch die Datei ersetzen?',
  /** „Beispiel öffnen“: on the empty list and in ☰. */
  beispiel: 'Beispiel öffnen',
  beispielTipp:
    'Drei erfundene Dateien aus den Beispielen von LV-Studio, je ein Tab: eine Raumliste (CSV) nach Excel, eine Türliste (CSV) nach PDF und ein GAEB-LV (X83) nach Excel.',
  beispielGeoeffnet: (tabs: number) => `Beispiel geöffnet: ${tabs} Umwandlungen.`,
};
