/** The Ablage tool (0016), plain German. */
export const TEXTS_FILING = {
  title: 'Ablage',
  lead: 'Projektordner auf dem Büroserver: feste Ordner je Phase und Gewerk, Projektdatei, Unterlagen mit Stand, Verzeichnis (index.html, Grundlagenregister) und Protokoll. Vorhandene Dateien werden nie überschrieben, nur neue Fassungen angelegt.',
  noProject: 'Kein Projekt offen.',
  makePlan: 'Ablage planen',
  recently: (at: string, n: number) => `zuletzt abgelegt ${at} · ${n} Dateien`,
  stillNothing: 'noch nichts abgelegt',
  processes: (n: number) => `${n} Vorgänge`,
  columns: { kind: 'Vorgang', path: 'Pfad', reason: 'Grund' },
  kind: { anlegen: 'anlegen', ersetzen: 'ersetzen', anhaengen: 'anhängen', kopieren: 'Sicherung', ueberspringen: 'überspringen' } as Record<string, string>,
  written: (n: number) => `${n} Dateien in den Ordner geschrieben.`,
  asZip: 'Als ZIP herunterladen',
  discard: 'verwerfen',
  backups: 'Sicherungen',
  rule: (source: string, hours: number, max: number, days: number, weeks: number, keep: number, removable: number) =>
    `Regel ${source}: ${hours} h alle (höchstens ${max}), dann je Tag ${days} Tage, je Woche ${weeks} Wochen. ${keep} behalten, ${removable} entfernbar (Vorschlag).`,
  remove: 'entfernbare Sicherungen als entfernt vermerken …',
  removeQuestion: (n: number) => `${n} Sicherungen als entfernt vermerken? Die Dateien selbst löscht LV-Studio nicht.`,
  removeReason: 'Sicherungsregel, vom Planer bestätigt',
  yes: 'ja, vermerken',
  no: 'nein',
  deleteNo: 'Gelöscht wird nichts. Das Entfernen einer Sicherung wird nur vermerkt; die Datei im Ordner löscht nur ein Mensch.',
  /** Writing a plan into the connected project folder (replaces the folder picked each time). */
  inProjectFolder: 'in den Projektordner schreiben',
  /** The linked project folder. */
  folder: {
    title: 'Projektordner',
    lead: 'Jede geladene Datei wird in den Projektordner kopiert und mit ihrer Version verknüpft. Exporte und was Ausgabe-Bausteine schreiben, liegen unter <Gewerk>/1_Ausschreibung/LV/<Datum>_Export, Regelsatz und Messliste unter <Gewerk>/1_Ausschreibung/Mengenermittlung, jeweils mit herkunft.json daneben; ⤓ lädt weiter herunter. Dort wird nichts überschrieben; die Projektdatei wird in 00_Projekt gespeichert.',
    /** The folder works in Chrome, Edge and the app. */
    hint: 'Der Projektordner geht in Chrome, Edge und in der App.',
    unsupported: 'Dieser Browser kann keinen Ordner verbinden. Ohne Projektordner wird als Download gespeichert.',
    connect: 'Projektordner verbinden',
    connectLabel: 'Projektordner für dieses Projekt wählen und verbinden',
    none: 'Kein Projektordner verbunden: geladene Dateien werden nicht abgelegt, gespeichert und exportiert wird als Download.',
    connected: (name: string) => `Verbunden mit dem Ordner „${name}“.`,
    again: 'Der Projektordner dieses Projekts ist bekannt. Nach dem Öffnen gibt der Browser ihn erst nach einem Klick wieder frei.',
    check: 'erneut prüfen',
    checked: (at: string) => `geprüft ${at}`,
    /** The time of the last check, to the second: a check that did not run is visible. */
    checkedTime: (iso: string) => {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return iso;
      return `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' })}, ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;
    },
    /**
     * What „erneut prüfen“ found, as a notice: the counts, then the files named (`named`, each with its
     * mark, as the line under the head names them) and the rest counted (`rest`, `more`).
     */
    checkResult: (missing: number, changed: number, unknown: number, named: readonly string[] = [], rest = '') =>
      missing + changed + unknown === 0
        ? 'Projektordner geprüft: alle verknüpften Dateien sind vorhanden.'
        : `Projektordner geprüft: ${[
            missing > 0 ? `${missing} ${missing === 1 ? 'Datei fehlt' : 'Dateien fehlen'}` : '',
            changed > 0 ? `${changed} geändert` : '',
            unknown > 0 ? `${unknown} unbekannt` : '',
          ]
            .filter(Boolean)
            .join(', ')}${named.length > 0 ? `: ${named.join('; ')}` : ''}${rest ? ` ${rest}` : ''}.`,
    /** A file named in that notice: its mark (sign and word) before it. */
    markedFile: (mark: string, file: string) => `${mark} ${file}`,
    disconnect: 'Verbindung lösen',
    disconnectQuestion: 'Verbindung zum Projektordner lösen? Im Ordner ändert sich nichts; die Verknüpfungen bleiben im Projekt.',
    notConnected: 'Projektordner nicht verbunden.',
    /** The line under the head when linked files are missing or changed: the files by name. */
    problems: (missing: number, changed: number) =>
      `Projektordner: ${[missing > 0 ? `${missing} ${missing === 1 ? 'Datei fehlt' : 'Dateien fehlen'}` : '', changed > 0 ? `${changed} ${changed === 1 ? 'Datei geändert' : 'Dateien geändert'}` : ''].filter(Boolean).join(', ')}:`,
    /** One file of that line: its path and the versions linking it. */
    problemFile: (path: string, versions: string) => (versions ? `${path} (${versions})` : path),
    /** More than three files: the rest counted. */
    more: (n: number) => `und ${n} weitere (Seite „Ablage“)`,
    /** A missing file: pick it again; the same content lies there again, other content is a new version. */
    reload: 'Datei erneut laden',
    reloadLabel: (path: string) => `${path} erneut laden`,
    /** A linked file of a source on the page „Ablage“: load a new version of that source. */
    loadNew: 'neue Version laden',
    loadNewLabel: (path: string) => `neue Version laden statt ${path}`,
    filesHead: 'Dateien im Projektordner',
    columns: { path: 'Pfad', kind: 'Art', version: 'Version', state: 'Zustand', actions: 'Aktion' },
    noFiles: 'Noch keine Dateien im Projektordner.',
    notChecked: 'nicht geprüft',
    version: (n: number, source: string) => `Version ${n} (${source})`,
    noVersion: '—',
    /** The Ablage's kind of a file (stored values) as a word. */
    kind: {
      projekt: 'Projekt',
      grundlage: 'Grundlage',
      termine: 'Termine',
      'offene-punkte': 'Offene Punkte',
      'bim-pruefung': 'BIM-Prüfung',
      korrespondenz: 'Korrespondenz',
      sicherung: 'Sicherung',
      mengenermittlung: 'Mengenermittlung',
      preisermittlung: 'Preisermittlung',
      vorlage: 'Vorlage',
      vortext: 'Vortext',
      produkt: 'Produkt',
      lv: 'LV',
      leselv: 'Lese-LV',
      vergabe: 'Vergabe',
      nachtrag: 'Nachtrag',
      abrechnung: 'Abrechnung',
    } as Record<string, string>,
    /** A sub-folder name of the Ablage (ASCII on disk) as a word. */
    subKind: (sub: string) =>
      ({ Plaene: 'Pläne', Ruecklaeufe: 'Rückläufe', Aufmass: 'Aufmaß', 'Buero-LV': 'Büro-LV', Raumlisten: 'Raumliste' })[sub] ?? sub,
    unknownKind: 'nicht abgelegt',
    /** The marks of a file and of a version: each a sign and a word, never a colour alone. */
    markSign: { vorhanden: '✓', fehlt: '!', geaendert: '≠', 'nicht-im-ordner': '○', unbekannt: '?' } as Record<string, string>,
    markWord: { vorhanden: 'vorhanden', fehlt: 'fehlt', geaendert: 'geändert', 'nicht-im-ordner': 'nicht im Ordner', unbekannt: 'unbekannt' } as Record<string, string>,
    /** „Versionen“: the linked file and its actions. */
    path: 'Im Projektordner',
    loadAsNew: 'als neue Version laden',
    loadAsNewLabel: (path: string) => `${path} als neue Version laden`,
    forgetSign: '✕',
    forgetLabel: 'Verknüpfung vergessen',
    changedNote: 'Die Datei wurde außerhalb von LV-Studio geändert. Sie wird nicht von selbst geladen.',
    missingNote: 'Die Datei ist nicht mehr im Projektordner.',
  },
  /** Where the project file went (the one save). */
  save: {
    folder: (folder: string, path: string, backup: string | null) => `Gespeichert im Projektordner „${folder}“: ${path}${backup ? ` (Sicherung ${backup})` : ''}.`,
    download: (name: string) => `${name} gespeichert (Download).`,
    failed: (reason: string) => `Nicht gespeichert: ${reason}`,
  },
};
