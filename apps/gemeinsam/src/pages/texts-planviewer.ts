/** Die Wörter des PDF-Werkzeugs (Plan- und Kommentaransicht): Leiste, Werkzeuge, Markierungen, Kommentare, Eigenschaften, Ebenen, Suche. */
import type { PagePlanReport } from '@lv-studio/pdf-aendern';
import type { CircleInput, ColumnKind, CommentFilter, CommentStatus, CompareRole, CompareShow, DeductionMode, GroupBy, LeftOut, NameFieldKind, QuantityChoice } from '@lv-studio/plaene';

const n = (count: number, one: string, many: string) => (count === 1 ? `1 ${one}` : `${count} ${many}`);
/** „3 Markierungen und 2 Kommentare“, leaving out a part that is none. */
const both = (markings: number, comments: number) =>
  [markings > 0 || comments === 0 ? n(markings, 'Markierung', 'Markierungen') : '', comments > 0 ? n(comments, 'Kommentar', 'Kommentare') : ''].filter((x) => x !== '').join(' und ');

export const TEXTS_PLANVIEWER = {
  /** The accessible name of the plan tool around one document. */
  title: 'Plan',
  /** The name of the sign ⓘ beside what it explains (`Explain`); its sentence is its description and its tooltip. */
  explainSign: 'Erklärung',
  open: 'PDF öffnen …',
  noPlan: 'Noch kein PDF geöffnet.',
  dropOrOpen: 'Eine PDF-Datei öffnen; die Markierungen bleiben für diese Sitzung.',
  /** „Beispiel öffnen“ on LV-Studio's empty plan page (the tool alone has its own words for it). */
  example: 'Beispiel öffnen',
  exampleTip: 'Ein erfundener Grundriss 1:50 mit Detail 1:20, mit Markierungen, Maßstäben und einem Werkzeugsatz zum Ausprobieren. Er kommt nicht ins Projekt.',
  exampleOpened: (markings: number, set: string, added: boolean) =>
    `Beispiel geöffnet: Grundriss Erdgeschoss mit ${markings} Markierungen, nicht im Projekt. Werkzeugsatz „${set}“ ${added ? 'liegt jetzt im Werkzeugkasten' : 'war schon im Werkzeugkasten'}.`,
  /** The second example (PF): a set of plans with several pages, to try „Seiten“ on. */
  examplePages: 'Beispiel mit Seiten',
  examplePagesTip: 'Ein erfundener Plansatz mit sieben verschiedenen Seiten, ohne Markierungen: zum Umsortieren, Drehen, Löschen und Herauslösen in „Seiten“.',
  examplePagesOpened: (pages: number) => `Beispiel geöffnet: Plansatz mit ${pages} Seiten. Unter „Seiten“ lassen sie sich umsortieren, drehen, löschen und herauslösen.`,
  sessionOnly: 'Markierungen und Kommentare bleiben für diese Sitzung.',
  /** LV-Studio's pane under the plan: which list it shows. */
  lowerSwitch: 'Liste unter dem Plan',
  page: (at: number, of: number) => `Seite ${at} / ${of}`,
  pageWord: 'Seite',
  pageOf: (at: number, of: number) => `Seite ${at} von ${of}`,
  /** The scale beside the page in the bar: „1:100“, or that there is none. */
  scale: (n: string) => `1:${n}`,
  notCalibrated: 'nicht kalibriert',
  scaleProposed: (n: string) => `1:${n}, nicht bestätigt`,
  previous: 'Vorige Seite',
  next: 'Nächste Seite',
  smaller: 'Verkleinern',
  larger: 'Vergrößern',
  fit: 'Einpassen',
  zoom: (p: number) => `${p} %`,
  loads: 'Lädt …',
  error: (reason: string) => `Das PDF ließ sich nicht öffnen: ${reason}`,
  timeout: (seconds: number) => `nach ${seconds} Sekunden keine Antwort`,
  retry: 'Erneut versuchen',
  modelMissing: (reason: string) => `Zeichnung gezeigt, aber das Vektormodell fehlt (${reason}): Fangen und Messen sind aus.`,
  /** The bar's word for it; the sentence is its tip. */
  modelMissingWord: 'ohne Vektormodell',
  /* the bar */
  modes: 'Ansicht',
  mode: { ansehen: 'Ansehen', markieren: 'Markieren', messen: 'Messen', kommentieren: 'Kommentieren' } as Record<string, string>,
  search: 'Im Text suchen',
  undo: 'Rückgängig',
  redo: 'Wiederholen',
  undoTip: 'Rückgängig (Strg+Z)',
  redoTip: 'Wiederholen (Strg+Y)',
  save: 'Markierungen speichern',
  load: 'Markierungen laden …',
  documents: 'Geöffnetes PDF',
  pagesColumnTip: 'Seiten als Miniaturen links neben dem Plan zeigen oder verbergen',
  snap: 'Fangen',
  snapTip: (on: boolean) => (on ? 'Fangen ist an: Punkte rasten an Ecken, Mitten und Linien ein' : 'Fangen ist aus: Punkte werden frei gesetzt'),
  /* the tool strip */
  tools: 'Werkzeuge',
  tool: {
    auswahl: 'Auswählen',
    verschieben: 'Verschieben',
    zoom: 'Zoom',
    text: 'Text',
    wolke: 'Wolke',
    legende: 'Legende mit Pfeil',
    stempel: 'Stempel',
    strecke: 'Länge',
    polylinie: 'Polylinie',
    flaeche: 'Fläche',
    abzug: 'Abzug',
    umfang: 'Umfang',
    zaehlen: 'Zählen',
    winkel: 'Winkel',
    radius: 'Radius',
    durchmesser: 'Durchmesser',
    kalibrieren: 'Maßstab kalibrieren',
    ausschnitt: 'Ausschnitt mit eigenem Maßstab',
    schwaerzen: 'Schwärzen',
    hervorheben: 'Hervorheben',
    unterstreichen: 'Unterstreichen',
    durchstreichen: 'Durchstreichen',
    notiz: 'Notiz',
    freitext: 'Text',
  } as Record<string, string>,
  toolTip: {
    auswahl: 'Markierung anklicken, um sie zu wählen; Eckpunkte ziehen; Entf löscht',
    verschieben: 'Plan mit der Maus ziehen; auch mit gedrückter Mitteltaste in jedem Werkzeug; Strg + Mausrad zoomt',
    zoom: 'Klick vergrößert an der Stelle, Umschalt + Klick verkleinert',
    text: 'Stelle anklicken; den Text in „Eigenschaften“ als Betreff eintragen',
    wolke: 'Bereich umranden: zwei Ecken oder Eckpunkte, Doppelklick oder Enter schließt',
    legende: 'Erst die Stelle, auf die der Pfeil zeigt, dann den Platz des Kastens anklicken',
    stempel: 'Stelle anklicken; Wort in der Leiste wählen, Kürzel aus Einstellungen',
    strecke: 'Anfang und Ende anklicken',
    polylinie: 'Punkte anklicken; Doppelklick oder Enter beendet, Esc bricht ab, Rücktaste nimmt den letzten Punkt zurück',
    flaeche: 'Eckpunkte anklicken, Doppelklick oder Enter schließt; als Rechteck zwei gegenüberliegende Ecken; mit „Raum per Klick“ in einen Raum klicken',
    abzug:
      'Erst eine Fläche wählen, dann in ihr den Abzug zeichnen wie eine Fläche. Ob er abgezogen oder übermessen wird, steht in „Eigenschaften“ (Vorgabe: abziehen)',
    zaehlen: 'Jedes Vorkommen anklicken, das Symbol hängt an der Maus; Enter beendet die Zählung. „Gleiche finden“ in der Leiste schlägt die gleichen Symbole vor',
    umfang: 'Eckpunkte anklicken wie bei einer Fläche, Doppelklick oder Enter schließt; gemessen wird der geschlossene Umriss in m',
    winkel: 'Schenkel, Scheitelpunkt, Schenkel anklicken',
    radius: 'Erst den Mittelpunkt, dann einen Punkt auf dem Kreis anklicken; oder in der Leiste „drei Punkte“ wählen und drei Punkte auf dem Kreis anklicken',
    durchmesser: 'Zwei gegenüberliegende Punkte auf dem Kreis anklicken; oder in der Leiste „drei Punkte“ wählen und drei Punkte auf dem Kreis anklicken',
    kalibrieren:
      'Zwei Punkte mit bekanntem Abstand anklicken und die Strecke in Metern eingeben, oder den Maßstab angeben; ist ein Ausschnitt gewählt, gilt der Maßstab für ihn',
    ausschnitt:
      'Zwei gegenüberliegende Ecken anklicken: ein Rechteck mit eigenem Maßstab, z. B. ein Detail 1:20 auf einem Blatt 1:100. Eine Messung, deren Punkte alle darin liegen, nimmt seinen Maßstab',
    schwaerzen:
      'Zwei gegenüberliegende Ecken anklicken: der Bereich wird zum Schwärzen vorgemerkt. Geschwärzt wird erst mit „Schwärzen und speichern als …“, in eine neue PDF',
    hervorheben: 'Mit gedrückter Maustaste über den Text ziehen; beim Loslassen entsteht der Kommentar',
    unterstreichen: 'Mit gedrückter Maustaste über den Text ziehen; beim Loslassen entsteht der Kommentar',
    durchstreichen: 'Mit gedrückter Maustaste über den Text ziehen; beim Loslassen entsteht der Kommentar',
    notiz: 'Stelle anklicken: dort wird eine Notiz angeheftet; ihr Text steht im Fenster „Kommentare“',
    freitext: 'Stelle anklicken: dort steht der Text auf der Seite; ihn im Fenster „Kommentare“ schreiben',
  } as Record<string, string>,
  shape: 'Form',
  shapes: { polygon: 'Polygon', rechteck: 'Rechteck', raum: 'Raum per Klick' } as Record<string, string>,
  /** How a radius or diameter is drawn (the bar's choice), per tool. */
  circleBy: 'Kreis aus',
  circleInputs: {
    radius: { 'zwei-punkte': 'Mittelpunkt und Punkt', 'drei-punkte': 'drei Punkte' },
    durchmesser: { 'zwei-punkte': 'zwei Punkte gegenüber', 'drei-punkte': 'drei Punkte' },
  } as Record<string, Record<CircleInput, string>>,
  /** A radius and a diameter written on the plan: „r = 1,25 m“, „Ø 2,50 m“. */
  radiusLabel: (value: string) => `r = ${value}`,
  diameterLabel: (value: string) => `Ø ${value}`,
  stampWord: 'Wort',
  symbolTitle: 'Symbol',
  symbolLabel: (s: string) => `Symbol ${s}`,
  snapKind: { endpunkt: 'Endpunkt', mitte: 'Mitte', schnitt: 'Schnittpunkt', lot: 'Lot', linie: 'auf Linie' } as Record<string, string>,
  done: 'Fertig',
  cancel: 'Abbrechen',
  items: (count: number) => n(count, 'Punkt', 'Punkte'),
  counted: (count: number) => `Gezählt: ${count}`,
  stretch: 'Bekannte Strecke in m',
  adopt: 'Übernehmen',
  scaleInput: 'Maßstab 1:',
  setScale: 'Maßstab setzen',
  noCount: 'Keine Zahl größer 0.',
  /* regions (Ausschnitte) with a scale of their own */
  /** What „Maßstab kalibrieren“ calibrates now, in the bar. */
  calibrateFor: (region: string | null, page: number) => (region === null ? `für Seite ${page}` : `für Ausschnitt „${region}“`),
  /** The scale under the pointer in a region, in the bar: „Ausschnitt „Detail A“ 1:20“. */
  regionScale: (name: string, scale: string) => `Ausschnitt „${name}“ ${scale}`,
  /** A region's name and scale on the plan: „Detail A · 1:20“, „Ausschnitt 1 · nicht kalibriert“. */
  regionLabel: (name: string, scale: string) => `${name} · ${scale}`,
  region: 'Ausschnitt',
  regions: 'Ausschnitte',
  noRegions: 'keine',
  noRegionsTip: 'Keine Ausschnitte auf dieser Seite. Unter „Messen“ zieht das Werkzeug „Ausschnitt mit eigenem Maßstab“ einen auf.',
  regionRule:
    'Eine Messung nimmt den Maßstab des Ausschnitts, wenn alle ihre Punkte darin liegen (auch auf seinem Rand), sonst den der Seite. Liegen ihre Punkte teils darin und teils außerhalb, hat sie keinen Wert.',
  chooseRegion: (name: string) => `Ausschnitt „${name}“ wählen`,
  regionName: 'Name',
  regionScaleInput: 'Maßstab des Ausschnitts 1:',
  regionOnPoints: 'An zwei Punkten kalibrieren',
  regionOnPointsTip: 'Werkzeug „Maßstab kalibrieren“: zwei Punkte mit bekanntem Abstand im Ausschnitt anklicken; der Maßstab gilt für den Ausschnitt',
  removeRegion: 'Ausschnitt löschen',
  removeRegionTip: 'Den Ausschnitt löschen; die Markierungen darin nehmen wieder den Maßstab der Seite. Rückgängig holt ihn zurück',
  /* the comment view: the text on the page */
  readingText: 'Der Text der Seite wird gelesen …',
  noTextOnPage: 'Diese Seite hat keinen Text zum Markieren (vielleicht ein Scan). Notiz und Text gehen trotzdem.',
  /** The bar's word for it; the sentence is its tip. */
  noTextWord: 'kein Text auf der Seite',
  nothingSelected: 'Hier steht kein Text: über die Wörter ziehen, die markiert werden sollen.',
  /** Beside a deduction on the plan that reaches over the edge or overlaps another (its problem in a sign as well as a colour). */
  deductionProblemSign: '!',
  /** The badge of a comment done: its number and a check (the status in a sign as well as a colour). */
  doneSign: '✓',
  /* the window „Kommentare“ */
  comments: 'Kommentare',
  commentFilter: 'Kommentare zeigen',
  filterWord: { alle: 'Alle', offen: 'Offen', erledigt: 'Erledigt' } as Record<CommentFilter, string>,
  filterCount: (word: string, count: number) => `${word} (${count})`,
  commentStatusWord: { offen: 'offen', erledigt: 'erledigt' } as Record<CommentStatus, string>,
  noComments: 'Noch keine Kommentare.',
  noCommentsTip: 'Unter „Kommentieren“ ein Werkzeug wählen: über Text ziehen zum Hervorheben, Unterstreichen oder Durchstreichen; für Notiz und Text in die Seite klicken.',
  noneFilteredComments: 'Kein Kommentar passt zum Filter.',
  commentMeta: (initials: string, page: number, date: string) => [initials, `S. ${page}`, date].filter((x) => x !== '').join(' · '),
  commentList: 'Kommentare der PDF',
  commentTitle: 'Titel',
  commentText: 'Kommentar',
  commentTextHint: 'Kommentar schreiben …',
  freeTextHint: 'Text, der auf der Seite steht …',
  commentQuote: 'Zitat',
  commentStatus: 'Status',
  deleteComment: 'Löschen',
  replyField: 'Antworten …',
  replyLabel: (nr: number) => `Antwort auf Kommentar ${nr}`,
  reply: 'Antworten',
  replyTip: 'Antwort hinzufügen (Strg+Enter)',
  chooseToReply: 'Einen Kommentar wählen, um zu antworten.',
  replies: 'Antworten',
  noInitials: 'Ohne Kürzel tragen neue Kommentare und Antworten keine Initialen. Das Kürzel steht unter Einstellungen → Benutzerdefiniert.',
  noInitialsWord: 'ohne Kürzel',
  commentsExportTip: 'Die Kommentare als Liste (CSV) herunterladen',
  /** „alle als erledigt markieren“ at the top of „Kommentare“ (14 Dec 2026): its word, its tooltip, why it cannot act. */
  resolveAll: 'alle als erledigt markieren',
  resolveAllTip: (n: number) =>
    `${n === 1 ? 'Den offenen Kommentar, den die Liste zeigt,' : `Die ${n} offenen Kommentare, die die Liste zeigt,`} auf „erledigt“ setzen, ohne Rückfrage; Rückgängig (Strg+Z) nimmt es in einem Schritt zurück.`,
  resolveAllNone: 'Die Liste zeigt keinen offenen Kommentar.',
  resolvedAll: (n: number) => (n === 1 ? '1 Kommentar als erledigt markiert.' : `${n} Kommentare als erledigt markiert.`),
  commentsCsv: 'CSV',
  /* „Als PDF mit Markierungen speichern“ (PW8): the way to others */
  pdfOut: {
    button: 'Als PDF mit Markierungen speichern',
    tip: 'Eine neue PDF mit den Markierungen und Kommentaren als Anmerkungen, sichtbar und bearbeitbar in anderen PDF-Programmen; Messwerte stehen im Text der Anmerkung. Die geöffnete PDF bleibt unverändert.',
    burnIn: 'fest eingebrannt',
    /** The ⓘ at „fest eingebrannt“ (14 Dec 2026): what it does, read from pdf-aendern's `writeAnnotations` with `flatten`. */
    burnInTip:
      'Fest eingebrannt: Die Markierungen und Kommentare werden als Zeichnung in die Seiten geschrieben. Sie sind dann Teil der Seite und keine Anmerkungen mehr: Ein PDF-Programm listet sie nicht als Kommentare und kann sie nicht als solche bearbeiten. Ein PDF-Editor kann sie trotzdem entfernen; ein Schutz ist das nicht.',
    writing: 'Die PDF wird geschrieben …',
    nothing: 'Es gibt noch keine Markierungen und keine Kommentare, die in die PDF könnten.',
    written: (name: string, markings: number, comments: number, burnt: boolean) =>
      `${name} gespeichert: ${markings === 1 ? '1 Markierung' : `${markings} Markierungen`} und ${comments === 1 ? '1 Kommentar' : `${comments} Kommentare`} ${burnt ? 'fest eingebrannt' : 'als Anmerkungen'}. Die geöffnete PDF bleibt unverändert.`,
    skipped: (n: number, reasons: string) => `${n === 1 ? 'Eine Anmerkung fehlt' : `${n} Anmerkungen fehlen`}: ${reasons}`,
    failed: (reason: string) => `Die PDF mit Markierungen ließ sich nicht schreiben: ${reason}`,
  },
  /* „Bericht (PDF)“ (PW9): what the list shows, as a report */
  report: {
    button: 'Bericht (PDF)',
    tip: 'Was die Liste zeigt als Bericht in einer neuen PDF: je Eintrag ein Bildausschnitt der Stelle und alle Angaben, bei Markierungen am Ende die Summen je Betreff. Die geöffnete PDF bleibt unverändert.',
    progress: (done: number, total: number) => `Bericht wird geschrieben: ${done} von ${total}`,
    cancel: 'Abbrechen',
    cancelTip: 'Den Bericht nicht fertig schreiben; es wird nichts gespeichert.',
    cancelled: 'Bericht abgebrochen, nichts gespeichert.',
    nothing: 'Die Liste zeigt keinen Eintrag; der Bericht hätte nichts zu zeigen.',
    written: (name: string, entries: number, pages: number) => `${name} gespeichert: ${entries === 1 ? '1 Eintrag' : `${entries} Einträge`} auf ${pages === 1 ? '1 Seite' : `${pages} Seiten`}.`,
    failed: (reason: string) => `Der Bericht ließ sich nicht schreiben: ${reason}`,
    noPictures: (reason: string) => `Ohne Bildausschnitte: ${reason}`,
    somePictures: (n: number) => `${n === 1 ? 'Ein Eintrag hat' : `${n} Einträge haben`} keinen Bildausschnitt: Die Seite ließ sich dort nicht zeichnen.`,
    unmarked: (reason: string) => `Die Bildausschnitte zeigen die Seite ohne die Markierungen (${reason}); der gepunktete Rahmen zeigt die Stelle.`,
    noCanvas: 'Der Browser gibt keine Zeichenfläche.',
    noPage: 'Die Seiten ließen sich nicht zeichnen.',
    notOpened: (reason: string) => `Die PDF ließ sich nicht öffnen (${reason}).`,
  },
  /* „Seiten bearbeiten“ (PW10): the working copy of the pages in the window „Seiten“ */
  pagesEdit: {
    list: 'Seiten der Arbeitskopie',
    listTip: 'Klick wählt eine Seite und zeigt sie; Umschalt+Klick einen Bereich, Strg+Klick einzelne dazu. Tasten: Pfeile, Umschalt+Pfeile, Leertaste, Alt+Pfeil verschiebt, Entf löscht.',
    actions: 'Seiten bearbeiten',
    turnLeft: 'links drehen',
    turnLeftTip: 'Die gewählten Seiten um 90° gegen den Uhrzeigersinn drehen',
    turnRight: 'rechts drehen',
    turnRightTip: 'Die gewählten Seiten um 90° im Uhrzeigersinn drehen',
    delete: 'löschen',
    deleteTip: 'Die gewählten Seiten aus der Arbeitskopie nehmen (Entf); Rückgängig holt sie zurück',
    deleteAsk: (pages: number, items: string) =>
      `${pages === 1 ? 'Auf der gewählten Seite stehen' : `Auf den ${pages} gewählten Seiten stehen`} ${items}. Sie kommen nicht in die neue PDF; Rückgängig holt die Seiten mit ihnen zurück. Löschen?`,
    extract: 'herausnehmen …',
    extractTip: 'Die gewählten Seiten als neue PDF speichern, mit ihren Markierungen; die Arbeitskopie bleibt, wie sie ist',
    insert: 'PDF einfügen …',
    insertTip: 'Die Seiten einer anderen PDF nach der gewählten Seite einfügen (ohne Wahl am Ende)',
    merge: 'zusammenführen …',
    mergeTip: 'Die Seiten anderer geöffneter PDFs hinten anfügen',
    split: 'teilen …',
    splitTip: 'Die Arbeitskopie in mehrere neue PDFs teilen: alle n Seiten oder an den Lesezeichen',
    saveAs: 'Speichern als …',
    saveAsTip: 'Die Arbeitskopie als neue PDF speichern, mit ihrer Markierungsdatei und den Seitennamen als Lesezeichen und Seitenbeschriftungen; die geöffnete PDF bleibt unverändert',
    name: 'Seiten benennen …',
    nameTip: 'Seitennamen aus dem Plankopf lesen: Felder für Plannummer, Titel und Index aufziehen, Vorschlag prüfen und übernehmen',
    reset: 'verwerfen',
    resetTip: 'Die Arbeitskopie auf die Seiten der Datei zurücksetzen; Rückgängig holt sie zurück',
    writing: 'Wird geschrieben …',
    close: 'Schließen',
    /** The panel of „PDF einfügen …“. */
    insertWhere: (after: number | null) => (after === null ? 'Einfügen am Ende' : `Einfügen nach Seite ${after}`),
    insertOpen: (name: string, pages: number) => `„${name}“ (${pages === 1 ? '1 Seite' : `${pages} Seiten`})`,
    insertFile: 'Datei wählen …',
    insertFileTip: 'Eine PDF-Datei wählen; sie wird als weitere PDF geöffnet und ihre Seiten eingefügt',
    insertNoHost: 'Hier lässt sich keine weitere PDF öffnen.',
    notPdf: (name: string) => `„${name}“ ist keine PDF-Datei.`,
    inserted: (name: string, pages: number) => `${pages === 1 ? '1 Seite' : `${pages} Seiten`} aus „${name}“ eingefügt; noch nicht gespeichert.`,
    notOpenYet: (name: string) => `„${name}“ wird noch geöffnet; gleich noch einmal versuchen.`,
    /** The panel of „zusammenführen …“. */
    mergeHead: 'Hinten anfügen',
    mergeNone: 'Keine andere PDF geöffnet: zuerst eine zweite PDF öffnen.',
    mergeNow: 'Anfügen',
    merged: (names: readonly string[]) => `Angefügt: ${names.map((x) => `„${x}“`).join(', ')}; noch nicht gespeichert.`,
    /** The panel of „teilen …“. */
    splitEvery: 'alle',
    splitEveryUnit: 'Seiten',
    splitEveryNow: 'Teilen',
    splitEveryTip: (n: number, parts: number) => `In ${parts === 1 ? 'eine Datei' : `${parts} Dateien`} zu höchstens ${n === 1 ? '1 Seite' : `${n} Seiten`}`,
    splitBookmarks: 'An den Lesezeichen teilen',
    splitBookmarksTip: 'Jedes Lesezeichen der obersten Ebene beginnt eine neue Datei mit seinem Titel im Namen',
    splitNoBookmarks: 'Die PDF hat keine Lesezeichen, deren Seite in der Arbeitskopie steht.',
    splitDownloads: 'Jede Datei kommt als eigener Download, nacheinander; der Browser fragt dabei womöglich, ob er mehrere Dateien laden darf.',
    /** After „Speichern als …“. */
    openResult: 'Ergebnis öffnen',
    openResultTip: 'Die neue PDF mit ihren Markierungen als weitere PDF öffnen',
    /** The line under the pages. */
    changes: (c: { turned: number; deleted: number; inserted: number; reordered: boolean }, saved: string | null) => {
      const parts = [
        c.turned > 0 ? `${c.turned === 1 ? '1 Seite' : `${c.turned} Seiten`} gedreht` : '',
        c.deleted > 0 ? `${c.deleted} gelöscht` : '',
        c.inserted > 0 ? `${c.inserted} eingefügt` : '',
        c.reordered ? 'Reihenfolge geändert' : '',
      ].filter((x) => x !== '');
      const what = parts.length > 0 ? parts.join(', ') : 'Seiten wie in der Datei';
      return `${what}; ${saved ? `gespeichert als ${saved}` : 'noch nicht gespeichert'}.`;
    },
    unchanged: 'Seiten wie in der Datei.',
    chosen: (n: number) => (n === 1 ? '1 Seite gewählt' : `${n} Seiten gewählt`),
    pageOption: (at: number, source: string | null, turn: number, chosen: boolean, name: string | null = null) =>
      `Seite ${at}${name ? ` „${name}“` : ''}${source ? `, ${source}` : ''}${turn ? `, um ${turn}° gedreht` : ''}${chosen ? ', gewählt' : ''}`,
    fromOther: (name: string, page: number) => `aus „${name}“, S. ${page}`,
    turned: (deg: number) => `↻ ${deg}°`,
    chosenSign: '✓',
    /** The notice over the plan while the working copy differs from the file. */
    notice: (line: string) => `Arbeitskopie der Seiten: ${line}`,
    noticeTip: 'Der Plan hier zeigt die Datei, wie sie geöffnet wurde; die neue Seitenfolge entsteht mit „Speichern als …“ im Fenster „Seiten“.',
    /** What writing did, in words. */
    written: (names: readonly string[], pages: number, markingFile: boolean) =>
      `${names.length === 1 ? `${names[0]} gespeichert` : `${names.length} Dateien gespeichert (${names.join(', ')})`}: ${pages === 1 ? '1 Seite' : `${pages} Seiten`}${markingFile ? ', mit Markierungsdatei' : ''}. Die geöffnete PDF bleibt unverändert.`,
    noPages: 'Keine Seite gewählt.',
    failed: (reason: string) => `Die neue PDF ließ sich nicht schreiben: ${reason}`,
    report: (r: PagePlanReport) => {
      const out: string[] = [];
      const o = r.outline;
      if (o.fromNames > 0) out.push(`Lesezeichen aus den Seitennamen: ${o.fromNames}${o.inSources > 0 ? '; die Lesezeichen der Datei wurden dafür nicht übernommen' : ''}.`);
      else if (o.inSources > 0) {
        const lost = [o.pageGone > 0 ? `${o.pageGone} entfallen mit ihrer Seite` : '', o.noPage > 0 ? `${o.noPage} ohne Seitenziel nicht übernommen` : ''].filter((x) => x !== '');
        out.push(`Lesezeichen: ${o.kept} übernommen${lost.length > 0 ? `, ${lost.join(', ')}` : ''}.`);
      }
      if (r.labels.written && r.labels.sourcesWithLabels > 0) out.push('Seitenbeschriftungen mit ihren Seiten übernommen.');
      const l = r.links;
      if (l.kept + l.pageGone + l.notFollowed > 0) {
        const parts = [l.kept > 0 ? `${l.kept} zeigen auf die neue Stelle ihrer Seite` : '', l.pageGone > 0 ? `${l.pageGone} entfernt, ihre Seite ist nicht in der Datei` : '', l.notFollowed > 0 ? `${l.notFollowed} unverändert, ihr Ziel war nicht zu finden` : ''].filter((x) => x !== '');
        out.push(`Verweise auf Seiten: ${parts.join(', ')}.`);
      }
      if (r.formWidgets > 0) out.push(`${r.formWidgets === 1 ? 'Ein Formularfeld ist' : `${r.formWidgets} Formularfelder sind`} in der neuen PDF nicht mehr ausfüllbar.`);
      return out.join(' ');
    },
    leftOut: (l: LeftOut) => {
      const items = [
        l.markups > 0 ? n(l.markups, 'Markierung', 'Markierungen') : '',
        l.calibrations > 0 ? n(l.calibrations, 'Kalibrierung', 'Kalibrierungen') : '',
        l.regions > 0 ? n(l.regions, 'Ausschnitt', 'Ausschnitte') : '',
        l.comments > 0 ? n(l.comments, 'Kommentar', 'Kommentare') : '',
      ].filter((x) => x !== '');
      const out: string[] = [];
      if (items.length > 0) out.push(`Nicht in der neuen Markierungsdatei, weil ihre Seite fehlt: ${items.join(', ')}.`);
      if (l.comparisons.length > 0) out.push(`Entfallen: ${l.comparisons.join('; ')}.`);
      if (l.columnValues > 0) out.push(`${n(l.columnValues, 'Wert einer eigenen Spalte', 'Werte eigener Spalten')} nicht übernommen: eine andere PDF hat eine andere Spalte mit derselben Kennung.`);
      return out.join(' ');
    },
    withoutMarkings: (names: readonly string[]) => `Von ${names.map((x) => `„${x}“`).join(', ')} kamen nur die Seiten: die Markierungen waren nicht geöffnet.`,
    /** What stands on pages about to be deleted, in words. */
    items: (o: { markups: number; calibrations: number; regions: number; comments: number; comparisons: number }) =>
      [
        o.markups > 0 ? n(o.markups, 'Markierung', 'Markierungen') : '',
        o.calibrations > 0 ? n(o.calibrations, 'Kalibrierung', 'Kalibrierungen') : '',
        o.regions > 0 ? n(o.regions, 'Ausschnitt', 'Ausschnitte') : '',
        o.comments > 0 ? n(o.comments, 'Kommentar', 'Kommentare') : '',
        o.comparisons > 0 ? n(o.comparisons, 'Vergleich', 'Vergleiche') : '',
      ]
        .filter((x) => x !== '')
        .join(', '),
  },
  /* „Seiten benennen“ (PW11): names and bookmarks from the title block, in the window „Seiten“ */
  pageNames: {
    head: 'Seiten benennen',
    /** A field in words, on the plan and in the steps. */
    fieldWord: { plannummer: 'Plannummer', titel: 'Titel', index: 'Index' } as Record<NameFieldKind, string>,
    /** The step asked for now. */
    ask: {
      plannummer: 'Feld für die Plannummer aufziehen',
      titel: 'Feld für den Titel aufziehen',
      index: 'Feld für den Index aufziehen (kann leer bleiben)',
    } as Record<NameFieldKind, string>,
    corner: (second: boolean) => (second ? 'Jetzt die gegenüberliegende Ecke anklicken.' : 'Auf dem Plan zwei gegenüberliegende Ecken um den Text des Feldes anklicken, ohne seine Beschriftung.'),
    /** One field's state in the steps, in words. */
    fieldState: (word: string, page: number | null, optional: boolean) => `${word}: ${page !== null ? `aufgezogen (Seite ${page})` : optional ? 'kein Feld (kann leer bleiben)' : 'noch kein Feld'}`,
    current: 'jetzt',
    steps: 'Felder im Plankopf',
    skipIndex: 'Ohne Index weiter',
    skipIndexTip: 'Kein Feld für den Index: die Namen bestehen aus Plannummer und Titel',
    cancel: 'Abbrechen',
    close: 'Schließen',
    closeTip: 'Seiten benennen schließen; übernommene Namen bleiben',
    reading: 'Die Seiten werden gelesen …',
    noFields: 'Erst die Felder für Plannummer und Titel aufziehen.',
    drawFields: 'Felder aufziehen',
    redrawFields: 'Felder neu aufziehen',
    redrawFieldsTip: 'Die drei Felder noch einmal aufziehen, etwa auf einer Seite anderer Größe; Rückgängig holt die alten zurück',
    rule: 'Gelesen wird auf allen Seiten derselben Größe wie die Seite mit den Feldern. Eine Seite ohne Text in Plannummer oder Titel bleibt ohne Namen. Jede Zelle lässt sich ändern.',
    table: 'Vorgeschlagene Seitennamen',
    column: { seite: 'Seite', plannummer: 'Plannummer', titel: 'Titel', index: 'Index', name: 'Name' } as Record<string, string>,
    cell: (column: string, page: number) => `${column} von Seite ${page}`,
    noName: 'ohne Namen',
    problem: (page: number, why: string) => `Seite ${page}: ${why}`,
    summary: (named: number, pages: number) => `${named} von ${pages === 1 ? '1 Seite' : `${pages} Seiten`} mit Namen${pages - named > 0 ? `, ${pages - named} ohne` : ''}.`,
    apply: 'Übernehmen',
    applyTip: 'Die Namen der Liste übernehmen: im Fenster „Seiten“, in der Markierungsdatei und mit „Speichern als …“ als Lesezeichen und Seitenbeschriftungen der neuen PDF. Rückgängig gilt',
    applied: (named: number, pages: number) => `Seitennamen übernommen: ${named} von ${pages === 1 ? '1 Seite' : `${pages} Seiten`}. In die PDF kommen sie mit „Speichern als …“.`,
    reread: 'Erneut lesen',
    rereadTip: 'Die Felder auf allen Seiten neu lesen (etwa nach eingefügten Seiten); von Hand Geändertes in der Liste geht dabei verloren',
    remove: 'Namen entfernen',
    removeTip: 'Alle Seitennamen entfernen; Rückgängig holt sie zurück',
    removed: 'Seitennamen entfernt.',
    planList: 'Planliste (Excel)',
    planListTip: 'Die übernommenen Namen als Planliste: Plannummer, Index, Titel, Seite, Name und Datei, wie das Planregister eine Planliste liest',
    planListNone: 'Erst Namen übernehmen; die Planliste enthält die übernommenen Namen.',
    planListSaved: (name: string, rows: number) => `${name} gespeichert: ${rows === 1 ? '1 Seite' : `${rows} Seiten`}.`,
    fieldOnPlan: (word: string) => `Feld ${word}`,
  },
  /* „Schwärzen“ (PW12): marks, preview, the summary before saving, the self-check */
  redact: {
    title: 'Schwärzen',
    /** The marks in words: „2 Bereiche und 1 Begriff auf 3 Seiten“. */
    count: (areas: number, terms: number, pages: number) =>
      [areas > 0 || terms === 0 ? n(areas, 'Bereich', 'Bereiche') : '', terms > 0 ? n(terms, 'Begriff', 'Begriffe') : ''].filter((x) => x !== '').join(' und ') + (pages > 0 ? ` auf ${n(pages, 'Seite', 'Seiten')}` : ''),
    empty: 'Noch nichts vorgemerkt. Auf dem Plan zwei Ecken eines Bereichs anklicken, oder in der Suche „Alle Treffer schwärzen“ wählen.',
    list: 'Zum Schwärzen vorgemerkt',
    area: (page: number) => `Bereich auf Seite ${page}`,
    term: (term: string, hits: number, pages: readonly number[]) => `Begriff „${term}“: ${n(hits, 'Treffer', 'Treffer')} auf ${pages.length === 1 ? 'Seite' : 'Seiten'} ${pages.join(', ')}, überall`,
    /** Where a term's hits are, when not in the page's text: „Treffer in einer Anmerkung auf Seite 2“. */
    termPlaces: (annotationPages: readonly number[], hiddenPages: readonly number[]) =>
      [
        annotationPages.length > 0 ? `Treffer in einer Anmerkung auf ${annotationPages.length === 1 ? 'Seite' : 'den Seiten'} ${annotationPages.join(', ')}` : '',
        hiddenPages.length > 0
          ? `Treffer an einer Stelle, die das Werkzeug nicht zeigen kann (sie kann sichtbar sein), auf ${hiddenPages.length === 1 ? 'Seite' : 'den Seiten'} ${hiddenPages.join(', ')}: ${hiddenPages.length === 1 ? 'sie wird' : 'sie werden'} ganz geschwärzt`
          : '',
      ]
        .filter((x) => x !== '')
        .join('; '),
    showTip: 'Diese Seite zeigen',
    remove: 'entfernen',
    removeTip: 'Nicht mehr schwärzen; Rückgängig holt es zurück',
    removeTermTip: 'Diesen Begriff nicht mehr schwärzen, an keiner Stelle; Rückgängig holt ihn zurück',
    markWord: 'Schwärzen',
    preview: 'Vorschau',
    previewTip: 'Die Balken so zeigen, wie sie geschrieben werden: jeder reicht 2 pt über die vorgemerkte Stelle hinaus',
    clearInfo: 'Dokumentinformationen leeren',
    clearInfoTip: 'Titel, Verfasser, Thema, Stichwörter, Programm und Daten der PDF kommen nicht in die neue Datei',
    save: 'Schwärzen und speichern als …',
    saveTip: 'Erst zeigt das Werkzeug, was geschieht und was wegfällt; geschrieben wird nach „Jetzt schwärzen und speichern“',
    reading: 'Die PDF wird gelesen …',
    limits:
      'Geschwärzt wird in eine neue PDF; die geöffnete bleibt unverändert. Nicht garantiert: Text, der als Linien gezeichnet oder Teil eines Bildes ist (das Werkzeug erkennt ihn nicht als Text, auch nicht in den Ergebnisbildern); eine Schrift, deren Buchstaben falsch zugeordnet sind (die Suche liest andere Buchstaben, als Sie sehen); ein Begriff aus mehreren Wörtern, der so getrennt steht, dass das Werkzeug ihn nicht zusammensetzen kann — suchen Sie auch die einzelnen Wörter; Text eines Bereichs, den Sie auf einer anderen Seite bewusst behalten. Bitte vor dem Speichern jedes Ergebnisbild ansehen.',
    hitsAll: 'Alle Treffer schwärzen',
    hitsAllTip: 'Den Begriff auf jeder Seite zum Schwärzen vormerken; die neue PDF wird darauf geprüft, dass er in keinem Text, keiner Anmerkung und keinen Daten mehr vorkommt',
    /** How a hit of the search stands, when not in the page's text. */
    hitWhere: { anmerkung: 'in einer Anmerkung', 'ohne-ort': 'an einer Stelle, die das Werkzeug nicht zeigen kann (sie kann sichtbar sein)' } as Record<string, string>,
    hitOne: 'Schwärzen',
    hitOneTip: 'Nur diese Stelle als Bereich vormerken; der Begriff an anderen Stellen bleibt',
    hitsMarked: (term: string, marks: number) => (marks === 0 ? `Das Werkzeug findet „${term}“ in keinem lesbaren Text dieser PDF; nichts vorgemerkt.` : `„${term}“: ${n(marks, 'Stelle', 'Stellen')} zum Schwärzen vorgemerkt.`),
    hitsTooShort: (term: string) => `„${term}“ ist zu kurz, um überall geschwärzt zu werden: ein Begriff braucht mindestens 3 Buchstaben oder Ziffern. Eine kürzere Stelle bitte als Bereich schwärzen.`,
    /* a term of several words whose words stand singly on a page */
    /** A page on which the words of a term stand singly; with one word counted (the others under three letters): that word. */
    splitHead: (page: number, term?: string, words?: readonly string[]) =>
      words?.length === 1 && term ? `Das Wort „${words[0]}“ aus „${term}“ steht auf Seite ${page}` : `Die Wörter des Begriffs stehen einzeln auf Seite ${page}`,
    splitWords: (words: readonly string[]) => words.map((w) => `„${w}“`).join(', '),
    splitMark: 'Wörter einzeln schwärzen',
    splitMarkTip: 'Auf dieser Seite jedes Textstück mit einem der Wörter als Bereich vormerken; die Wörter auf anderen Seiten bleiben',
    splitMarked: (page: number, k: number) => (k === 0 ? `Auf Seite ${page} ließ sich kein Textstück vormerken.` : `Seite ${page}: ${n(k, 'Textstück', 'Textstücke')} mit den Wörtern zum Schwärzen vorgemerkt.`),
    splitNotMeant: 'diese Seite ist nicht gemeint',
    splitNotMeantTip: 'Die Wörter stehen dort, aber nicht als dieser Begriff; die Seite bleibt, und die Meldung nach dem Speichern sagt es',
    splitTitle: 'Wörter eines Begriffs einzeln',
    splitRule:
      'Auf diesen Seiten fand das Werkzeug den Begriff nicht als Ganzes, aber jedes seiner Wörter. Vielleicht steht er dort getrennt, wie das Werkzeug ihn nicht zusammensetzen kann. Wörter unter drei Buchstaben („Al“, „Dr.“) zählen dabei nicht: Bei „Al Sayed“ genügt „Sayed“. Bitte je Seite entscheiden: die Wörter einzeln schwärzen (in der Suche) oder „diese Seite ist nicht gemeint“. Bis dahin wird nicht gespeichert.',
    splitState: { geschwaerzt: 'die Wörter sind dort vorgemerkt', 'nicht-gemeint': 'als nicht gemeint bestätigt', offen: 'noch offen' } as Record<string, string>,
    splitOpen: (pages: readonly { term: string; page: number }[]) =>
      `Auf ${pages.length === 1 ? 'Seite' : 'den Seiten'} ${[...new Set(pages.map((p) => p.page))].join(', ')} stehen die Wörter eines Begriffs einzeln; bitte dort die Wörter schwärzen oder „diese Seite ist nicht gemeint“ wählen. So wird noch nicht gespeichert.`,
    splitNotAsked: (term: string, page: number) => `Nicht ausgegeben: In der neuen Datei stehen die Wörter von „${term}“ einzeln auf Seite ${page}, und danach wurde nicht gefragt. Bitte dort die Wörter schwärzen.`,
    /* the summary before saving */
    checkTitle: 'Vor dem Speichern',
    asImage: (pages: number) =>
      `${pages === 1 ? '1 Seite wird' : `${pages} Seiten werden`} als Bild neu geschrieben. ${pages === 1 ? 'Sie ist' : 'Sie sind'} danach nicht mehr durchsuchbar und nicht mehr vektoriell; Messen mit Fang geht dort nicht mehr. Die anderen Seiten behalten ihr Aussehen.`,
    pagesWord: (pages: readonly number[]) => `${pages.length === 1 ? 'Seite' : 'Seiten'} ${pages.join(', ')}`,
    resolution: (dpi: number) => `Auflösung des Bildes: ${Math.round(dpi)} dpi, als JPEG mit Qualität 90 %. Jeder Balken reicht 2 pt (0,7 mm) über seinen Rahmen hinaus.`,
    /** What the pixel proof holds, page by page (`proofPages`): proven, blackened whole, her own areas looked at. */
    pixelProof: (p: { proven: readonly number[]; whole: readonly number[]; looked: readonly number[]; lookedChecked: readonly number[] }) => {
      const list = (pages: readonly number[]) => (pages.length === 1 ? `Seite ${pages[0]}` : `Seiten ${pages.slice(0, -1).join(', ')} und ${pages[pages.length - 1]}`);
      const parts = [
        p.proven.length > 0
          ? `Das Werkzeug zeichnet jede geschwärzte Seite, auf der gefundener Text unter einem Balken steht, ein zweites Mal ohne diesen Text und prüft, dass jeder Bildpunkt davon unter einem Balken liegt. Für ${p.proven.length === 1 ? 'Seite' : 'die Seiten'} ${list(p.proven).replace(/^Seiten? /, '')} in Bildpunkten geprüft.`
          : p.lookedChecked.length > 0
            ? ''
            : 'In Bildpunkten geprüft wurde keine Seite.',
        p.whole.length > 0 ? `${list(p.whole)}: ganz geschwärzt.` : '',
        ...p.looked.map((page) => (p.lookedChecked.includes(page) ? `Seite ${page}: Ihre Bereiche, von Ihnen angesehen; in Bildpunkten geprüft ist dort nur der gefundene Text.` : `Seite ${page}: Ihre Bereiche, von Ihnen angesehen; hier hat das Werkzeug keine Bildpunkte geprüft.`)),
      ];
      return parts.filter((x) => x !== '').join(' ');
    },
    grown: (pages: readonly number[]) => `${pages.length === 1 ? 'Seite' : 'Seiten'} ${pages.join(', ')}: Text ragt dort über sein Textstück hinaus; die Balken sind so vergrößert, dass sie ihn ganz abdecken.`,
    capped: (pages: readonly number[], dpi: number) => `${pages.length === 1 ? 'Seite' : 'Seiten'} ${pages.join(', ')} ${pages.length === 1 ? 'ist' : 'sind'} groß: höchstens 32 Millionen Bildpunkte je Seite, dort also nur ${Math.round(dpi)} dpi.`,
    annotations: (k: number) => `${k === 1 ? '1 Anmerkung auf den geschwärzten Seiten wird' : `${k} Anmerkungen auf den geschwärzten Seiten werden`} entfernt.`,
    /** `scanned`: the document has scanned pages (or pages with characters the search cannot read): then only its readable text is meant. */
    termsEverywhere: (terms: readonly string[], scanned = false) =>
      scanned
        ? `${terms.length === 1 ? 'Der Begriff' : 'Die Begriffe'} ${terms.map((t) => `„${t}“`).join(', ')} ${terms.length === 1 ? 'wird' : 'werden'} in jedem lesbaren Text geschwärzt; die neue Datei wird geprüft, dass ${terms.length === 1 ? 'er' : 'sie'} in keinem lesbaren Text mehr vorkommt. Text in Bildern und Scans liest das Werkzeug nicht.`
        : `${terms.length === 1 ? 'Der Begriff' : 'Die Begriffe'} ${terms.map((t) => `„${t}“`).join(', ')} ${terms.length === 1 ? 'wird' : 'werden'} auf jeder Seite geschwärzt; die neue Datei wird geprüft, dass ${terms.length === 1 ? 'er' : 'sie'} nirgends mehr vorkommt.`,
    /* scanned pages and characters the search cannot read (fifth review) */
    /** The one line where „Schwärzen“ would be while it is not released (tool tip, search panel). */
    inPreparation: 'Schwärzen ist in Vorbereitung.',
    /** A term found only in the invisible text layer of a scan: the page goes whole by default. */
    scanLayerWhole: (page: number) => `Seite ${page} ist ein Scan mit unsichtbarer Textschicht: Das Werkzeug liest dort nur diese Textschicht, nicht das Bild. Die Seite wird ganz geschwärzt.`,
    uncheckedTitle: 'Seiten, die Sie selbst ansehen',
    /** The scanned pages on which the term (`area`: the text of the area) was not found. */
    uncheckedScans: (pages: readonly number[], area: boolean) =>
      `Gescannte Seiten, auf denen ${area ? 'der Text des Bereichs' : 'der Begriff'} nicht gefunden wurde: ${pages.join(', ')}. Das Werkzeug liest dort nur die Textschicht des Scanners (sie kann falsch gelesen sein) oder gar keinen Text. Bitte diese Seiten ansehen.`,
    /** Pages whose text holds characters the search cannot read (also the search panel's note). */
    uncheckedChars: (pages: readonly number[]) =>
      `Auf ${pages.length === 1 ? 'Seite' : 'den Seiten'} ${pages.join(', ')} stehen Zeichen, die das Werkzeug nicht lesen kann (die Schrift ordnet sie keinem Buchstaben zu). Ein Begriff kann dort stehen, ohne gefunden zu werden.`,
    uncheckedRule: 'Bitte jede dieser Seiten ansehen und entscheiden: angesehen, ganz schwärzen, oder einen eigenen Bereich setzen. Bis jede entschieden ist, wird nicht gespeichert.',
    uncheckedWhy: { textschicht: 'Scan mit unsichtbarer Textschicht', 'ohne-text': 'Scan ohne Text', zeichen: 'Zeichen, die das Werkzeug nicht lesen kann' } as Record<string, string>,
    uncheckedLooked: (area: boolean) => (area ? 'angesehen: der Text steht dort nicht' : 'angesehen: der Begriff steht dort nicht'),
    uncheckedWhole: 'diese Seite ganz schwärzen',
    uncheckedArea: 'Bereich setzen',
    uncheckedAreaTip: 'Diese Seite zeigen und „Schwärzen“ wählen: zwei Ecken des Bereichs anklicken, dann „Schwärzen und speichern als …“ neu wählen',
    uncheckedState: { offen: 'noch offen', angesehen: 'von Ihnen angesehen', ganz: 'wird ganz geschwärzt', bereich: 'Ihr Bereich ist dort vorgemerkt' } as Record<string, string>,
    /** With the host's text recognition: what it read in the image of the page. */
    uncheckedRead: 'vom Werkzeug gelesen, Begriff nicht gefunden',
    uncheckedReadFound: (terms: readonly string[]) => `von der Texterkennung im Bild gelesen: ${terms.map((t) => `„${t}“`).join(', ')}; die Seite wird ganz geschwärzt`,
    allLooked: 'alle angesehen',
    allLookedTip: 'Alle noch offenen Seiten dieser Liste als „angesehen“ bestätigen; Sie werden einmal gefragt',
    allLookedQuestion: (pages: number) =>
      `Haben Sie alle ${pages} Seiten selbst angesehen, und steht der Begriff auf keiner davon? Das ist Ihre Prüfung, nicht die des Werkzeugs: Es liest auf diesen Seiten nur die Textschicht des Scanners oder gar keinen Text.`,
    uncheckedOpen: (pages: readonly number[]) => `${pages.length === 1 ? 'Seite' : 'Seiten'} ${pages.join(', ')}: bitte ansehen und entscheiden (angesehen, ganz schwärzen oder Bereich setzen). So wird noch nicht gespeichert.`,
    /** After saving: what the tool read of the scans, and what was decided for each scanned page or page with unreadable characters. */
    scansSaid: (p: { looked: readonly number[]; whole: readonly number[]; areas: readonly number[]; read: readonly number[] | null }) => {
      const list = (pages: readonly number[]) => (pages.length === 1 ? `Seite ${pages[0]}` : `Seiten ${pages.slice(0, -1).join(', ')} und ${pages[pages.length - 1]}`);
      return [
        p.read && p.read.length > 0 ? `Die Bilder der Scans (${list(p.read)}) hat das Werkzeug mit der Texterkennung gelesen; diese kann Text übersehen.` : 'Text in Bildern und Scans liest das Werkzeug nicht.',
        p.looked.length > 0 ? `${list(p.looked)}: von Ihnen angesehen.` : '',
        p.areas.length > 0 ? `${list(p.areas)}: Ihre Bereiche.` : '',
        p.whole.length > 0 ? `${list(p.whole)}: ganz geschwärzt.` : '',
      ]
        .filter((x) => x !== '')
        .join(' ');
    },
    shortAreaTexts: (k: number) => `${k === 1 ? '1 Textstück' : `${k} Textstücke`} unter den Balken ${k === 1 ? 'ist' : 'sind'} kürzer als 4 Zeichen; ${k === 1 ? 'es wird' : 'sie werden'} nur auf den geschwärzten Seiten geprüft, nicht auf den anderen (solche Stücke wie „EG“ stehen auf jedem Blatt).`,
    /* pages not marked on which a redacted text still stands */
    extraTitle: 'Weitere Seiten mit geschwärztem Text',
    extraRule: 'Diese Seiten werden ebenfalls als Bild geschrieben. Steht dort nur Text aus einem Bereich, können Sie die Seite bewusst behalten: Der Text bleibt dann dort in der Datei.',
    /** What stands on a page, and how: „„Mustermann“ in einer Anmerkung“. */
    foundOn: (found: readonly { text: string; how: string; where?: string }[]) =>
      found
        .map((f) =>
          f.text === ''
            ? `etwas, das sich nicht prüfen lässt (${f.where ?? ''}): es kann sichtbar sein`
            : f.how === 'text'
              ? `„${f.text}“ im Text`
              : f.how === 'anmerkung'
                ? `„${f.text}“ in einer Anmerkung`
                : f.how === 'daten'
                  ? `„${f.text}“ ${f.where ?? 'in den Daten der Seite'} (nicht gezeichnet; fällt mit der Seite weg)`
                  : `„${f.text}“ ${f.where ?? ''}, an einer Stelle, die das Werkzeug nicht zeigen kann (sie kann sichtbar sein)`,
        )
        .join('; '),
    areaElsewhere: (page: number) => `Der Text aus dem geschwärzten Bereich steht auch auf Seite ${page}.`,
    termElsewhere: (page: number) => `Seite ${page} wird zusätzlich geschwärzt.`,
    keepPage: 'behalten',
    keepPageTip: 'Die Seite unverändert lassen; der Text aus dem Bereich bleibt dort in der neuen Datei',
    /* pages with a hit the tool cannot show: blackened as a whole, unless the planner takes them over */
    wholeTitle: 'Ganz geschwärzte Seiten',
    wholeRule:
      'Auf diesen Seiten steht geschwärzter Text an einer Stelle, die das Werkzeug nicht zeigen kann (sie kann sichtbar sein), etwa in einem Muster oder einer gezeichneten Glyphe, oder er ragt so weit über seinen Balken hinaus, dass ein größerer Balken den größten Teil der Seite deckte. Kein Balken lässt sich dort sicher hinlegen; die Seite wird deshalb ganz schwarz geschrieben. Wer das nicht will, zeichnet auf der Seite eigene Bereiche, wählt sie hier und bestätigt nach Ansehen des Ergebnisbildes, dass nichts Geschwärztes lesbar ist.',
    unplaced: (page: number) => `Seite ${page} wird ganz geschwärzt.`,
    /** Why a page whose pixel proof failed is blackened as a whole. */
    overhang: (page: number, why: string) =>
      why === 'erkannt'
        ? `Auf dem Ergebnisbild von Seite ${page} liest die Texterkennung geschwärzten Text außerhalb der Balken; die Seite wird ganz geschwärzt.`
        : why === 'zu-gross'
        ? `Auf Seite ${page} ragt Text über seinen Balken hinaus; die Seite wird ganz geschwärzt.`
        : `Auf Seite ${page} lässt sich nicht nachweisen, dass jeder Bildpunkt des gefundenen Textes unter einem Balken liegt; die Seite wird ganz geschwärzt.`,
    takeOver: 'stattdessen nur meine Bereiche',
    takeOverTip: 'Die Seite nicht ganz schwärzen, sondern mit Ihren eigenen Bereichen auf dieser Seite und den Balken über dem gefundenen Text; gespeichert wird erst, wenn Sie das Ergebnisbild angesehen und bestätigt haben',
    takeOverNeedsArea: (page: number) => `Um Seite ${page} nicht ganz zu schwärzen: dort eigene Bereiche einzeichnen und „Schwärzen und speichern als …“ neu wählen.`,
    looked: 'Ich habe das Ergebnisbild dieser Seite angesehen; nichts Geschwärztes ist darin lesbar.',
    lookFirst: (pages: readonly number[]) => `${pages.length === 1 ? 'Seite' : 'Seiten'} ${pages.join(', ')}: bitte das Ergebnisbild ansehen und bestätigen, oder die Seite ganz schwärzen lassen. So wird noch nicht gespeichert.`,
    /* the result pictures, before saving */
    resultsTitle: 'Ergebnisbilder (so werden sie gespeichert)',
    resultsRule:
      'Die Bilder hier sind genau die Bilder, die gespeichert werden. Die Ergebnisbilder der geschwärzten Seiten bitte ansehen: Text, den das Werkzeug nicht als Text erkennt (als Linien gezeichnet, in Mustern), kann dort noch lesbar sein.',
    resultPage: (page: number) => `Ergebnisbild Seite ${page}`,
    resultWhole: (page: number) => `Seite ${page}: ganz geschwärzt (eine schwarze Fläche, nichts von der Seite)`,
    resultsDrawing: (done: number, of: number) => `Ergebnisbild ${done} von ${of} wird gezeichnet und geprüft …`,
    removedFromKept: (attachments: readonly string[], media: number, actions: number, pageData = 0) => {
      const parts = [
        attachments.length > 0 ? `${n(attachments.length, 'Dateianhang', 'Dateianhänge')} (${attachments.map((a) => `„${a}“`).join(', ')})` : '',
        media > 0 ? n(media, 'Medium (Ton, Film, 3D)', 'Medien (Ton, Film, 3D)') : '',
        actions > 0 ? n(actions, 'Aktion oder Skript', 'Aktionen und Skripte') : '',
        pageData > 0 ? `Daten anderer Programme an ${n(pageData, 'Seite', 'Seiten')} (Metadaten, Vorschaubilder)` : '',
      ].filter((x) => x !== '');
      return parts.length > 0 ? `Von den nicht geschwärzten Seiten werden entfernt: ${parts.join(', ')}.` : '';
    },
    outName: (name: string, text: string) => `Der Dateiname der geöffneten PDF enthält „${text}“; die neue Datei heißt deshalb ${name}.`,
    withoutText: (pages: readonly number[]) => `${pages.length === 1 ? 'Seite' : 'Seiten'} ${pages.join(', ')} ${pages.length === 1 ? 'hat' : 'haben'} keinen Text (Scan): dort wird nur der Bereich geschwärzt.`,
    infoClear: 'Die Dokumentinformationen werden geleert.',
    infoKeep: 'Die Dokumentinformationen (Titel, Verfasser …) werden übernommen.',
    infoNone: 'Die PDF hat keine Dokumentinformationen.',
    xmp: 'Die XMP-Metadaten der PDF werden nie übernommen.',
    infoRefused: (key: string, text: string) => `Die Dokumentinformationen (${key}) enthalten „${text}“. So wird nicht gespeichert: bitte „Dokumentinformationen leeren“ wählen.`,
    /** The document-level parts not carried, in words. */
    partWord: {
      AcroForm: 'das Formular mit seinen Werten',
      StructTreeRoot: 'die Struktur (Tags) mit Ersatz- und Alternativtexten',
      Metadata: 'die XMP-Metadaten',
      OCProperties: 'die Ebenensteuerung',
      Threads: 'die Artikel',
      OpenAction: 'die Aktion beim Öffnen',
      AA: 'die Aktionen des Dokuments',
      PieceInfo: 'Daten anderer Programme',
      Collection: 'die PDF-Mappe',
      EmbeddedFiles: 'die Anhänge',
      JavaScript: 'die Skripte',
      Dests: 'die benannten Sprungziele',
      Names: 'die Namensverzeichnisse',
    } as Record<string, string>,
    parts: (words: readonly string[]) => `Nicht in die neue Datei kommen: ${words.join(', ')}.`,
    kept: (markups: number, calibrations: number) =>
      `Auf den geschwärzten Seiten bleiben ${[markups > 0 ? n(markups, 'Markierung', 'Markierungen') : '', calibrations > 0 ? (calibrations === 1 ? 'der Maßstab' : `${calibrations} Maßstäbe`) : ''].filter((x) => x !== '').join(' und ')} erhalten; messen geht dort danach nur noch ohne Fang.`,
    choicesTitle: 'Lesezeichen, Seitennamen und Markierungsdatei',
    choicesRule: 'Angehakt bleibt es in der neuen PDF oder ihrer Markierungsdatei. Was einen geschwärzten Text enthält, wird immer entfernt; was ein Wort daraus enthält, ist zum Entfernen vorgeschlagen.',
    choiceKind: { lesezeichen: 'Lesezeichen', seitenname: 'Seitenname der PDF', name: 'Seitenname (Markierungsdatei)', eintrag: 'Eintrag der Markierungsdatei' } as Record<string, string>,
    keep: 'behalten',
    holds: (text: string) => `enthält „${text}“: wird entfernt`,
    sharesWord: (word: string) => `enthält das Wort „${word}“ aus einem geschwärzten Bereich`,
    fromField: 'aus einem geschwärzten Plankopf gelesen',
    run: 'Jetzt schwärzen und speichern',
    runTip: 'Die betroffenen Seiten als Bilder schreiben, die neue PDF prüfen und erst dann ausgeben',
    cancel: 'Abbrechen',
    progress: (done: number, of: number) => `Seite ${done} von ${of} wird als Bild geschrieben …`,
    /* after saving */
    stale: 'Die vorgemerkten Stellen haben sich geändert; bitte noch einmal „Schwärzen und speichern als …“ wählen.',
    noCanvas: 'Dieser Browser zeichnet hier keine Seite als Bild; so lässt sich nicht schwärzen.',
    noPage: (page: number) => `Seite ${page} ließ sich nicht als Bild zeichnen; es wurde nichts gespeichert.`,
    failed: (reason: string) => `Nicht geschwärzt: ${reason}`,
    refused: (findings: readonly string[]) => `Nicht ausgegeben: Die Prüfung der neuen PDF fand noch etwas. ${findings.join(' ')}`,
    written: (name: string, file: boolean) => `${name} gespeichert${file ? ', dazu ihre Markierungsdatei' : ''}.`,
    checked: (terms: number, singly: readonly { term: string; pages: readonly number[] }[] = []) =>
      `Geprüft: Auf den geschwärzten Seiten steht kein Text mehr.${terms > 0 ? ` ${terms === 1 ? 'Der gesuchte Begriff steht' : 'Die gesuchten Begriffe stehen'} ${singly.length > 0 ? 'als Ganzes ' : ''}in keinem Text, keiner Anmerkung und keinen Daten der neuen Datei mehr, soweit das Werkzeug ${terms === 1 ? 'ihn' : 'sie'} als Buchstaben lesen kann.` : ' Die Texte unter den Balken stehen in keinem Text, keiner Anmerkung und keinen Daten der neuen Datei mehr, soweit das Werkzeug sie als Buchstaben lesen kann.'}${singly
        .map((s) => ` Die Wörter von „${s.term}“ stehen einzeln weiter auf ${s.pages.length === 1 ? 'Seite' : 'den Seiten'} ${s.pages.join(', ')}; dort haben Sie bestätigt, dass der Begriff nicht gemeint ist.`)
        .join('')} Die Ergebnisbilder der geschwärzten Seiten bitte ansehen: Text, den das Werkzeug nicht als Text erkennt (als Linien gezeichnet, in Mustern), kann dort noch lesbar sein.`,
    unproven: (pages: readonly number[]) => `Für ${pages.length === 1 ? 'Seite' : 'die Seiten'} ${pages.join(', ')} ist noch nicht geprüft, dass jeder Bildpunkt des gefundenen Textes unter einem Balken liegt. So wird nicht gespeichert.`,
    /** Pages blackened as a whole. */
    wholeWritten: (pages: readonly number[]) => (pages.length === 0 ? '' : `${pages.length === 1 ? 'Seite' : 'Seiten'} ${pages.join(', ')} ${pages.length === 1 ? 'ist' : 'sind'} ganz geschwärzt.`),
    /** PW15, only in the file with text recognition: the result pictures are read before saving. */
    recognitionReading: 'Die Ergebnisbilder werden noch von der Texterkennung gelesen. So wird noch nicht gespeichert.',
    recognitionRead: (pictures: number, scans: boolean, failed: string | null) =>
      failed
        ? `Die Texterkennung konnte die Bilder nicht lesen (${failed}); geprüft ist nur, was oben steht.`
        : `Die Ergebnisbilder (${pictures}) ${scans ? 'und die nicht geschwärzten Scans ' : ''}hat zusätzlich die Texterkennung gelesen und dort keinen geschwärzten Text außerhalb der Balken gefunden; dieses Lesen kann Text übersehen.`,
    dropped: (d: { comments: number; markups: number; pageNames: number; regions: number; columns: number; comparisons: number; calibrations: number }) => {
      const parts = [
        d.comments > 0 ? n(d.comments, 'Kommentar', 'Kommentare') : '',
        d.markups > 0 ? n(d.markups, 'Markierung', 'Markierungen') : '',
        d.pageNames > 0 ? n(d.pageNames, 'Seitenname', 'Seitennamen') : '',
        d.columns > 0 ? n(d.columns, 'Spalte', 'Spalten') : '',
        d.regions > 0 ? n(d.regions, 'Ausschnitt', 'Ausschnitte') : '',
        d.comparisons > 0 ? n(d.comparisons, 'Vergleich', 'Vergleiche') : '',
        d.calibrations > 0 ? n(d.calibrations, 'Maßstab', 'Maßstäbe') : '',
      ].filter((x) => x !== '');
      return parts.length > 0 ? `Nicht in der neuen Markierungsdatei, weil sie geschwärzten Text zitieren, darauf stehen oder einen geschwärzten Text oder ein Wort daraus nennen: ${parts.join(', ')}.` : '';
    },
    keptElsewhere: (kept: readonly { text: string; page: number }[]) =>
      kept.length > 0 ? `Bewusst behalten: ${kept.map((k) => `„${k.text}“ steht weiterhin auf Seite ${k.page} in der Datei`).join('; ')}.` : '',
    neutralName: (name: string) => `Der Name ${name} ist neutral, weil der Name der geöffneten PDF geschwärzten Text enthielt.`,
    links: (kept: number) => (kept > 0 ? `${n(kept, 'Verweis', 'Verweise')} auf andere Seiten ${kept === 1 ? 'bleibt' : 'bleiben'} als Sprung zur Seite.` : ''),
  },
  /* the PDF's own annotations (PW8) */
  foreign: {
    head: (n: number) => `Aus der PDF (${n})`,
    mark: 'aus der PDF · nur lesen',
    noText: '(ohne Text)',
    meta: (who: string, page: number, day: string) => [who, `S. ${page}`, day].filter((x) => x !== '').join(' · '),
    showTip: 'Die Seite dieser Anmerkung zeigen',
    takeOver: 'Übernehmen',
    takeOverComment: 'Als eigenen Kommentar übernehmen: bearbeitbar und in der Markierungsdatei gespeichert',
    takeOverMarking: 'Als eigene Markierung übernehmen: Eine Messung misst dann mit dem Maßstab dieser Seite, nie mit dem Wert der Anmerkung; ihr Text bleibt als Notiz.',
  },
  /* the window „Markierungen“ */
  markings: 'Markierungen',
  markingsCount: (shown: number, all: number) => (shown === all ? `${all}` : `${shown} von ${all}`),
  noMarkings: 'Noch keine Markierungen.',
  noMarkingsTip: 'Unter „Markieren“ oder „Messen“ ein Werkzeug wählen und in den Plan klicken.',
  noneFiltered: 'Keine Markierung passt zum Filter.',
  filter: 'Filter',
  filterTip: (open: boolean) => (open ? 'Filter schließen' : 'Nach Ebene filtern'),
  allLayers: 'alle Ebenen',
  noLayer: 'ohne Ebene',
  /** The list's columns (PF: no Status, no LV-Position for now; the height and what it makes of the measurement). */
  columns: { kind: 'Typ', subject: 'Betreff', layer: 'Ebene', measure: 'Messung', height: 'Höhe', result: 'Ergebnis' },
  resultTip: 'Mit Höhe: aus einer Länge, Polylinie oder einem Umfang die Wandfläche in m², aus einer Fläche das Volumen in m³. Ohne Höhe kein Ergebnis.',
  /** The field of a row's height, for a screen reader. */
  heightOf: (subject: string) => `Höhe von ${subject} in m`,
  /** The field of an own column's cell in a row, for a screen reader. */
  cellOf: (column: string, subject: string) => `${column} von ${subject}`,
  /** The field of an own column's name in the list's head. */
  columnNameOf: (name: string) => `Name der Spalte ${name}`,
  /** The line between two columns of the list (14 Dec 2026): its name and tooltip; the arrows move it, a double-click resets. */
  columnWidthOf: (name: string) => `Breite der Spalte „${name}“: ziehen oder Pfeiltasten, Doppelklick setzt zurück`,
  removeSign: '×',
  pageShort: (p: number) => `S. ${p}`,
  noValue: '–',
  withoutQuantity: 'ohne Menge',
  sum: (s: string) => `Summe: ${s}`,
  sums: 'Summen',
  excel: 'Excel',
  csv: 'CSV',
  exportTip: 'Die Liste als Datei herunterladen',
  removed: (subject: string) => `„${subject}“ entfernt; Rückgängig holt die Markierung zurück.`,
  /* the window „Markierungen“: its three views */
  markingsView: 'Ansicht der Markierungen',
  markingsViews: { liste: 'Liste', summen: 'Summen', spalten: 'Spalten' } as Record<string, string>,
  withoutValue: 'ohne Wert',
  /* „Summen“ */
  groupBy: 'Gruppieren nach',
  groupWord: { oz: 'LV-Position', raum: 'Raum', ebene: 'Ebene', betreff: 'Betreff', seite: 'Seite' } as Record<GroupBy, string>,
  sumOf: 'Summe aus',
  sumOfQuantity: 'Menge',
  sumColumns: { quantity: 'Menge', unit: 'Einheit', measurements: 'Messungen', withoutValue: 'ohne Wert', note: 'Hinweis' },
  sumsTable: 'Summen je Gruppe',
  noSum: 'keine Summe',
  noSums: 'Nichts zu summieren.',
  noSumsTip: 'Summiert werden Messungen mit Menge: Länge, Polylinie, Fläche, Umfang, Zählen.',
  sumsExportTip: 'Die Summen als Datei herunterladen',
  sumsNote: 'Summiert wird, was der Filter zeigt; nur gleiche Einheiten, eine Messung ohne Wert zählt nie als 0.',
  /* „Spalten“: the planner's own columns */
  noColumns: 'Noch keine eigenen Spalten.',
  noColumnsTip: 'Text und Zahl legt man auch in der Liste an und trägt die Werte dort in die Zeilen ein. Eine Auswahl hat ihre Optionen, eine Formel rechnet aus Wert, Anzahl, Höhe und den Zahlenspalten.',
  addColumn: (kind: string) => `+ ${kind}`,
  addColumnTip: (kind: string) => `Eine Spalte der Art „${kind}“ anlegen; den Namen im Kopf der Spalte ändern, die Werte in die Zeilen tippen`,
  columnKind: { text: 'Text', zahl: 'Zahl', auswahl: 'Auswahl', formel: 'Formel' } as Record<ColumnKind, string>,
  columnField: { name: 'Name', kind: 'Art', options: 'Optionen', formula: 'Formel', unit: 'Einheit' },
  columnLabel: (name: string) => `Spalte ${name}`,
  optionsHint: 'mit Semikolon getrennt, z. B. Linoleum; Parkett',
  unitHint: 'z. B. m²; die Einheit sagt die Planerin',
  formulaHint: (names: string) =>
    `Erlaubt sind Zahlen mit Komma (1,05), + − × ÷ (auch - * /) und Klammern. Namen: ${names}. Ein Name mit Leerzeichen steht in eckigen Klammern, z. B. [Fläche Belag]. Fehlt ein Eingang, hat die Zeile keinen Wert.`,
  leftSign: '←',
  rightSign: '→',
  moveColumnLeft: (name: string) => `Spalte ${name} nach vorn`,
  moveColumnRight: (name: string) => `Spalte ${name} nach hinten`,
  removeColumn: 'Entfernen',
  removeColumnTip: (name: string) => `Spalte ${name} mit ihren Werten entfernen; Rückgängig holt sie zurück`,
  ownColumns: 'Eigene Spalten',
  noChoice: 'keine Angabe',
  notInOptions: (value: string) => `„${value}“ steht nicht mehr in der Auswahl dieser Spalte.`,
  /* the window „Eigenschaften“ */
  properties: 'Eigenschaften der Markierung',
  marking: 'Markierung',
  document: 'Dokument',
  noDocument: 'Kein PDF geöffnet.',
  tabs: { markierung: 'Markierung', messung: 'Messung', massstab: 'Maßstab' } as Record<string, string>,
  field: {
    kind: 'Typ',
    subject: 'Betreff',
    layer: 'Ebene',
    page: 'Seite',
    room: 'Raum',
    note: 'Notiz',
    word: 'Wort',
    initials: 'Kürzel',
    date: 'Datum',
    area: 'Fläche',
    gross: 'Brutto',
    perimeter: 'Umfang',
    deductions: 'Abzüge',
    corners: 'Eckpunkte',
    length: 'Länge',
    points: 'Punkte',
    count: 'Anzahl',
    angle: 'Winkel',
    radius: 'Radius',
    diameter: 'Durchmesser',
    scale: 'Maßstab',
    region: 'Ausschnitt',
    calibrated: 'Kalibriert',
    file: 'Datei',
    pages: 'Seiten',
    pageScale: 'Maßstab der Seite',
    /** The one name of the height of a line or an area: rename it here and nowhere else. */
    height: 'Höhe (Z) in m',
    /** A count's marks: set by hand, or from „Gleiche finden“; an area from „Raum per Klick“. */
    origin: 'Herkunft',
    counts: 'Zählt als',
    wallArea: 'Wandfläche',
    volume: 'Volumen',
  },
  groups: { measure: 'Messung', scale: 'Maßstab' },
  /** A count's marks in „Eigenschaften“: „12 Zählmarken, davon 9 aus Symbolsuche“. */
  countOrigin: (marks: number, found: number) => (found === 0 ? `${n(marks, 'Zählmarke', 'Zählmarken')}, von Hand gesetzt` : `${n(marks, 'Zählmarke', 'Zählmarken')}, davon ${found} aus Symbolsuche`),
  /* an area's deductions in „Eigenschaften“ */
  deduction: (nr: number) => `Abzug ${nr}`,
  deductionMode: (nr: number) => `Abzug ${nr}: abziehen oder übermessen`,
  deductionModes: { abziehen: 'abziehen', übermessen: 'übermessen' } as Record<DeductionMode, string>,
  noDeductions: 'keine',
  drawDeduction: 'Abzug zeichnen',
  drawDeductionTip: 'Einen Abzug in diese Fläche zeichnen (Werkzeug „Abzug“)',
  removeDeduction: 'Entfernen',
  removeDeductionTip: (nr: number) => `Abzug ${nr} entfernen; Rückgängig holt ihn zurück`,
  /* the height (Z) in „Eigenschaften“, in the list and at the tool (PF) */
  heightHint: 'Maß senkrecht zum Plan: Wandhöhe, Raumhöhe oder Schichtdicke.',
  toolHeight: 'Höhe',
  toolHeightLabel: 'Höhe für die nächsten Markierungen in m',
  toolHeightTip: 'Jede folgende Länge, Polylinie, Fläche und jeder Umfang bekommt diese Höhe, bis sie geändert wird: eine Linie ergibt so eine Wandfläche, eine Fläche ein Volumen. Leer: ohne Höhe.',
  metresUnit: 'm',
  /* the colour at the tool and in the list (PF, finding 9) */
  toolColourLabel: 'Farbe für die nächsten Markierungen',
  toolColourTip: 'Jede folgende Markierung bekommt diese Farbe, bis sie geändert wird. „Standard“ ist die Farbe der Markierungen. Ein Werkzeug des Werkzeugkastens mit eigener Farbe geht vor.',
  colourOf: (subject: string) => `Farbe von ${subject}`,
  quantityWord: { laenge: 'Länge', wandflaeche: 'Wandfläche', flaeche: 'Fläche', volumen: 'Volumen' } as Record<QuantityChoice, string>,
  countsLabel: 'Welche Menge in Liste, Summen und Ausgabe zählt',
  noMeasureValue: 'keine',
  notANumber: (text: string) => `„${text}“ ist keine Zahl (Komma für Dezimalstellen, z. B. 2,75); bis dahin fehlt der Wert.`,
  noOpenings: 'Öffnungen werden von einer Wandfläche aus einer Länge nicht abgezogen.',
  missing: (reason: string) => `fehlt: ${reason}`,
  noMeasure: 'Diese Markierung misst nichts.',
  calibrate: 'Maßstab kalibrieren',
  /* the window „Gliederung“: Ebenen */
  layers: 'Ebenen',
  pdfLayers: 'Ebenen der PDF',
  markingLayers: 'Markierungen',
  noPdfLayers: 'Diese PDF hat keine Ebenen.',
  readingLayers: 'Die Ebenen werden gelesen …',
  layerHidden: 'ausgeblendet',
  hideLayer: (name: string) => `${name} ausblenden`,
  showLayer: (name: string) => `${name} einblenden`,
  layerCount: (count: number) => `${count}`,
  /* „Seiten“, „Lesezeichen“ */
  pages: 'Seiten',
  pageLabel: (p: number) => `Seite ${p}`,
  bookmarks: 'Lesezeichen',
  noBookmarks: 'Diese PDF hat keine Lesezeichen.',
  readingBookmarks: 'Die Lesezeichen werden gelesen …',
  bookmarkNoPage: (title: string) => `„${title}“ zeigt auf keine Seite dieser PDF.`,
  open_: (title: string) => `${title} aufklappen`,
  close_: (title: string) => `${title} zuklappen`,
  /* „Suche“ */
  searchField: 'In der PDF suchen',
  searchHits: (count: number) => n(count, 'Treffer', 'Treffer'),
  searchNone: (query: string) => `Das Werkzeug findet „${query}“ in keinem lesbaren Text dieser PDF.`,
  searchNoneLimit:
    'Text, der als Linien gezeichnet oder Teil eines Bildes ist, findet keine Suche; in CAD-Plänen ist das häufig. Ebenso wenig Text in einer Schrift, deren Buchstaben falsch zugeordnet sind (die Suche liest dann andere Buchstaben, als Sie sehen), und einen Begriff aus mehreren Wörtern, der so getrennt steht, dass das Werkzeug ihn nicht zusammensetzen kann: suchen Sie auch die einzelnen Wörter.',
  searchReading: 'Der Text wird gelesen …',
  searchReadingPages: (done: number, of: number) => `Die Seiten werden gelesen (Text, Anmerkungen, Gezeichnetes): ${done} von ${of} …`,
  searchNoText: 'Diese PDF hat keinen lesbaren Text (vielleicht nur Zeichnung oder Scan).',
  searchStart: 'Ein Wort eingeben; die Treffer stehen hier nach Seiten.',
  /* a marking's look, and a Legende from tools, in „Eigenschaften“ */
  colourWord: { standard: 'Standard', tinte: 'Tinte', blau: 'Blau', rot: 'Rot', grau: 'Grau' } as Record<string, string>,
  lineWord: { durchgezogen: 'durchgezogen', gestrichelt: 'gestrichelt', gepunktet: 'gepunktet' } as Record<string, string>,
  lookField: { colour: 'Farbe', line: 'Linie', tool: 'Werkzeug', legendFill: 'Inhalt' },
  legendFillWord: { eigen: 'Betreff und Notiz', werkzeuge: 'aus Werkzeugen' } as Record<string, string>,
  legendFillLabel: 'Woraus die Legende ihren Inhalt nimmt',
  legendLive: 'Die Legende nennt die Werkzeuge, mit denen auf dieser Seite gezeichnet ist: Zeichen, Name und Summe. Sie folgt jeder Änderung.',
  legendNoTools: 'Auf dieser Seite ist noch nichts mit einem Werkzeug gezeichnet.',
  /* the window „Werkzeugkasten“ */
  toolbox: 'Werkzeugkasten',
  toolSets: 'Satz',
  toolSetName: 'Name des Satzes',
  newToolSet: '+ Satz',
  newToolSetTip: 'Einen neuen, leeren Satz von Werkzeugen anlegen',
  newToolSetName: 'Werkzeuge',
  removeToolSet: 'Satz löschen',
  removeToolSetAsk: (name: string, count: number) => `Den Satz „${name}“ mit ${n(count, 'Werkzeug', 'Werkzeugen')} löschen? Das lässt sich nicht rückgängig machen.`,
  saveToolSet: 'Als Datei speichern',
  saveToolSetTip: 'Den Satz als Werkzeugdatei (*.werkzeuge.json) herunterladen, um ihn weiterzugeben',
  loadToolSet: 'Satz laden …',
  loadToolSetTip: 'Einen Satz aus einer Werkzeugdatei (*.werkzeuge.json) hinzufügen',
  saveAsTool: 'Als Werkzeug speichern',
  saveAsToolTip: 'Die gewählte Markierung mit Art, Betreff, Ebene, Höhe, Symbol, Farbe, Linie und den Werten der eigenen Spalten als Werkzeug in diesen Satz legen',
  chooseMarkingFirst: 'Erst eine Markierung wählen, dann „Als Werkzeug speichern“.',
  noToolSets: 'Noch kein Werkzeug.',
  noToolSetsTip: 'Eine Markierung einstellen, wählen und „Als Werkzeug speichern“: Ein Klick auf das Werkzeug zeichnet die nächste Markierung mit allen Vorgaben.',
  noTools: 'Dieser Satz hat noch kein Werkzeug.',
  toolList: 'Werkzeuge des Satzes',
  chooseToolTip: (name: string) => `Werkzeug „${name}“ wählen: die nächste Markierung bekommt seine Vorgaben`,
  toolChosen: 'gewählt',
  toolName: (name: string) => `Name von ${name}`,
  moveToolUp: (name: string) => `${name} nach oben`,
  moveToolDown: (name: string) => `${name} nach unten`,
  upSign: '↑',
  downSign: '↓',
  removeTool: 'Entfernen',
  removeToolTip: (name: string) => `Werkzeug ${name} aus dem Satz entfernen; Markierungen, die damit gezeichnet sind, bleiben`,
  toolSaved: (name: string, set: string) => `„${name}“ liegt jetzt als Werkzeug im Satz „${set}“.`,
  toolSetSaved: (file: string) => `Satz gespeichert als ${file}.`,
  toolSetLoaded: (name: string, count: number) => `Satz „${name}“ mit ${n(count, 'Werkzeug', 'Werkzeugen')} geladen.`,
  toolSetLoadedRenamed: (from: string, name: string, count: number) => `Einen Satz „${from}“ gibt es schon; der geladene steht daneben als „${name}“ (${n(count, 'Werkzeug', 'Werkzeugen')}).`,
  toolSetRefused: (reason: string) => `Der Satz wurde nicht geladen: ${reason}`,
  chestProblem: (reason: string) => `Der gemerkte Werkzeugkasten ließ sich nicht lesen (${reason}); er beginnt leer, die nächste Änderung ersetzt ihn.`,
  chestKept: 'Der Werkzeugkasten bleibt in diesem Browser; ein Satz geht als Datei weiter.',
  activeTool: (name: string) => `Werkzeug: ${name}`,
  dropTool: 'Werkzeug ablegen',
  dropToolTip: 'Weiter ohne die Vorgaben des Werkzeugs zeichnen',
  toolNoSession: 'Erst ein PDF öffnen: Werkzeuge zeichnen auf einem Plan.',
  /* the marking file */
  saved: (name: string) => `Markierungen gespeichert als ${name}.`,
  loaded: (markings: number, comments: number) => `${both(markings, comments)} geladen.`,
  loadRefused: (reason: string) => `Die Markierungen wurden nicht geladen: ${reason}`,
  loadOther: (lines: string) => `${lines}\n\nTrotzdem laden? Die Markierungen und Kommentare dieser PDF werden ersetzt (Rückgängig holt sie zurück).`,
  loadReplace: (markings: number, comments: number) => `${both(markings, comments)} dieser PDF werden ersetzt (Rückgängig holt sie zurück). Laden?`,
  noFileOpen: 'Erst ein PDF öffnen, dann seine Markierungen laden.',
  /* „Vergleichen“: two plan states over each other (PW7) */
  compare: {
    button: 'Vergleichen',
    buttonTip: 'Eine zweite Seite über diese legen, aus dieser oder einer anderen offenen PDF: jede in ihrer Farbe, Deckungsgleiches dunkel',
    bar: 'Planstände vergleichen',
    second: 'Zweite Seite',
    choose: 'Seite wählen …',
    option: (name: string, page: number) => `${name} · Seite ${page}`,
    noOther: 'Keine zweite Seite offen: eine zweite PDF öffnen oder eine PDF mit mehreren Seiten.',
    role: { alt: 'alt', neu: 'neu' } as Record<CompareRole, string>,
    key: (role: string, name: string, page: number) => `${role}: ${name}, Seite ${page}`,
    keyLabel: 'Legende des Vergleichs',
    swap: 'alt ⇄ neu',
    swapTip: 'Tauschen, welche Seite der alte und welche der neue Stand ist',
    missing: (name: string, page: number) => `„${name}“ ist nicht geöffnet: zum Vergleichen diese PDF öffnen (Seite ${page}). Der Vergleich bleibt gemerkt.`,
    sameSize: 'ausgerichtet über die gleiche Seitengröße',
    notAligned: 'nicht ausgerichtet: die Seiten sind verschieden groß',
    byPoints: (pairs: number) => `ausgerichtet an ${pairs} Punktpaaren`,
    alignByHand: 'Von Hand ausrichten',
    alignByHandTip: 'Zwei oder drei Punkte, die in beiden Plänen dasselbe zeigen (Achskreuz, Gebäudeecke), erst im alten, dann im neuen Plan anklicken',
    pickStep: (n: number, role: CompareRole) => `Punkt ${n} im ${role === 'alt' ? 'alten' : 'neuen'} Plan anklicken`,
    pairsSoFar: (n: number) => (n === 1 ? '1 Punktpaar' : `${n} Punktpaare`),
    alignNow: 'Ausrichten',
    alignNowTip: 'Mit den Punktpaaren bis jetzt ausrichten: zwei genügen, ein drittes zeigt, wie gut sie zusammenpassen',
    undoPoint: 'Punkt zurücknehmen',
    undoPointTip: 'Den letzten Punkt zurücknehmen (Rücktaste)',
    cancelAlign: 'Abbrechen',
    aligned: (pairs: number, mean: string, max: string) =>
      pairs === 2 ? 'An zwei Punktpaaren ausgerichtet (aus zwei Paaren genau, ohne Probe).' : `An drei Punktpaaren ausgerichtet: Abweichung im Mittel ${mean} mm, höchstens ${max} mm auf dem Blatt.`,
    show: 'Zeigen',
    shows: { beide: 'beide', alt: 'nur alt', neu: 'nur neu' } as Record<CompareShow, string>,
    opacity: 'Deckkraft der zweiten Seite',
    opacityValue: (p: number) => `${p} %`,
    exportPdf: 'Als PDF ausgeben',
    exportTip: 'Den Vergleich als neue PDF-Seite herunterladen: ein Bild mit Legende; die beiden PDFs bleiben, wie sie sind',
    exporting: 'Der Vergleich wird gezeichnet …',
    exported: (name: string) => `Vergleich gespeichert als ${name} (ein Bild, nicht messbar).`,
    exportFailed: (why: string) => `Der Vergleich ließ sich nicht ausgeben: ${why}.`,
    why: {
      ja: '',
      'nicht-offen': 'die zweite PDF ist nicht geöffnet',
      'ohne-leinwand': 'dieser Browser zeichnet hier nicht',
      'ohne-farben': 'das Layout gibt die Farben des Vergleichs nicht',
      'ohne-ansicht': 'pdf.js gibt die Lage der Seite nicht',
      abgebrochen: 'die Zeichnung wurde abgebrochen',
    } as Record<string, string>,
    onlyThisPage: (why: string) => `Gezeigt wird nur diese Seite: ${why}.`,
    exportTitle: 'Zwei Planstände übereinander',
    exportNote: 'Bild, nicht messbar. Deckungsgleiches erscheint dunkel, was nur ein Stand zeigt, in seiner Farbe.',
    exportAlignment: (how: string) => `Ausrichtung: ${how}.`,
    remove: 'Vergleich entfernen',
    removeTip: 'Den gemerkten Vergleich dieser Seite vergessen; Rückgängig holt ihn zurück',
    end: 'Vergleich beenden',
    endTip: 'Den Vergleich schließen; er bleibt für diese Seite gemerkt, auch in der Markierungsdatei',
    /** A point set while aligning, on the plan: its number and the state's word („1 alt“). */
    pointLabel: (n: number, role: string) => `${n} ${role}`,
    clouds: 'Unterschiede werden nicht von selbst zu Markierungen: Wolken setzt die Planerin unter „Markieren“.',
  },
  /* „Gleiche finden“ (PW13): proposals, confirmed into count marks */
  symbolSearch: {
    button: 'Gleiche finden',
    buttonTip: 'Ein Symbol einrahmen: Die gleichen auf dieser Seite oder auf allen Seiten werden vorgeschlagen, auch gedreht, skaliert und gespiegelt. Gezählt wird erst, was übernommen wird.',
    title: 'Gleiche finden',
    frameFirst: 'Zwei gegenüberliegende Ecken um ein Symbol anklicken.',
    frameFirstTip: 'Zum Symbol gehören nur Linien, die ganz im Rahmen liegen.',
    frameSecond: 'Jetzt die gegenüberliegende Ecke anklicken; Esc nimmt die erste zurück.',
    scope: 'Suchen auf',
    scopes: { seite: 'dieser Seite', alle: 'allen Seiten' } as Record<string, string>,
    scopeFrame: (page: number) => `Seite ${page}`,
    strictness: 'Genauigkeit',
    strictnessWord: { streng: 'streng', normal: 'normal', locker: 'locker' } as Record<string, string>,
    target: 'Zählen in',
    targetTip: 'Die Zählung, in die die übernommenen Zählmarken kommen; auf anderen Seiten eine Zählung gleichen Betreffs',
    newCount: 'neue Zählung',
    targetOption: (name: string, page: number, marks: number) => `${name} · S. ${page} · ${n(marks, 'Zählmarke', 'Zählmarken')}`,
    searching: (done: number, of: number) => (of === 1 ? 'Die Seite wird durchsucht …' : `${done} von ${of} Seiten durchsucht …`),
    stop: 'Abbrechen',
    stopTip: 'Die Suche anhalten; die Vorschläge der Seiten bis hier bleiben',
    stopped: (done: number, of: number) => `Angehalten nach ${done} von ${of} Seiten: Die Vorschläge stammen nur von diesen.`,
    reframe: 'Neu einrahmen',
    reframeTip: 'Einen anderen Rahmen ziehen; die Vorschläge gehen',
    discard: 'Verwerfen',
    discardTip: 'Die Vorschläge verwerfen und schließen; nichts wird gezählt',
    template: (segments: number, cut: number) =>
      `Vorlage aus ${n(segments, 'Linie', 'Linien')}${cut > 0 ? `; ${cut === 1 ? '1 Linie ragt' : `${cut} Linien ragen`} über den Rahmen und ${cut === 1 ? 'gehört' : 'gehören'} nicht dazu` : ''}.`,
    found: (all: number, mirrored: number, counted: number) =>
      `${n(all, 'Vorschlag', 'Vorschläge')}${mirrored > 0 ? `, davon ${mirrored} gespiegelt` : ''}${counted > 0 ? `; ${counted} schon gezählt` : ''}. Vorschläge sind keine Zählung.`,
    onlyTemplate: 'Außer der Vorlage selbst keine gleiche Stelle gefunden.',
    nothing: 'Keine gleiche Stelle gefunden.',
    tooMany: (max: number) => `Mehr als ${max} gleiche Stellen: Die Vorlage ist zu allgemein, etwa eine einzelne Linie oder ein Rechteck. Nichts wird vorgeschlagen; ein eindeutigeres Symbol einrahmen.`,
    refused: (reason: string) => (reason === '' ? 'Die Seite ließ sich nicht lesen.' : reason),
    skippedScan: (pages: readonly number[]) =>
      `${pages.length === 1 ? `Seite ${pages[0]} hat` : `Die Seiten ${pages.join(', ')} haben`} keine Vektorgeometrie (Scan?): Dort wurde nicht gesucht.`,
    skippedRead: (page: number, reason: string) => `Seite ${page} ließ sich nicht lesen (${reason}): Dort wurde nicht gesucht.`,
    list: 'Vorschläge',
    choose: (nr: number) => `Vorschlag ${nr} übernehmen`,
    showTip: (nr: number, page: number) => `Vorschlag ${nr} auf Seite ${page} zeigen`,
    /** A proposal in the list: its number and page („3 · S. 1“), and what sets it apart („gespiegelt · schon gezählt“). */
    proposalHead: (nr: number, page: number) => `${nr} · S. ${page}`,
    words: (words: readonly string[]) => words.join(' · '),
    counted: 'schon gezählt',
    same: 'gleich',
    takeAll: (count: number) => `Alle übernehmen (${count})`,
    takeUnmirrored: (count: number) => `Nur ungespiegelte übernehmen (${count})`,
    takeChosen: (count: number) => `Gewählte übernehmen (${count})`,
    takeTip: 'Erst jetzt entstehen Zählmarken, je Marke mit dem Vermerk „aus Symbolsuche“. Rückgängig nimmt die Übernahme als Ganzes zurück.',
    confirmed: (added: number, names: readonly string[]) => `${n(added, 'Zählmarke', 'Zählmarken')} aus der Symbolsuche übernommen in ${names.map((x) => `„${x}“`).join(', ')}.`,
    /** A proposal's frame on the plan: its number and, in words, what sets it apart. */
    onPlan: (nr: number, words: readonly string[]) => [String(nr), ...words].join(' · '),
    chosenSign: '✓',
    limits:
      'Gefunden wird nach Linien, nicht nach Bedeutung: Text gehört nicht zum Symbol, ein Scan hat keine Linien. Die längste Linie des Symbols muss an jeder Stelle eine Linie sein; fremde Linien im Umriss (Möbel, Bemaßung) senken die Güte. Gesucht wird im Maßstab 0,5 bis 2,0.',
  },
  /* „Raum per Klick“ (PW14): a proposal, taken over into an area */
  room: {
    title: 'Raum per Klick',
    lines: 'Grenze aus',
    linesWord: { dick: 'dicken Linien', mittel: 'mittleren und dicken', alle: 'allen Linien' } as Record<string, string>,
    linesTip: {
      dick: 'Nur durchgezogene Linien ab 0,35 mm auf dem Papier begrenzen einen Raum: die geschnittenen Wände eines Ausführungsplans',
      mittel: 'Durchgezogene Linien ab 0,25 mm begrenzen: auch Türblätter, Fenster, Einbauten',
      alle: 'Jede durchgezogene Linie und jede gefüllte Fläche begrenzt: auch Möbel, Maßlinien, Schraffuren',
    } as Record<string, string>,
    gap: 'Öffnungen schließen bis',
    gapTip: 'Eine Tür- oder Fensteröffnung bis zu dieser Breite wird entlang der Wand geschlossen; eine breitere nicht',
    unitMetres: 'm',
    unitPaper: 'mm auf dem Papier',
    paperNote: 'Ohne bestätigten Maßstab an der Stelle gilt die Lücke in mm auf dem Papier; die Fläche hat dann keine Menge.',
    stepClick: 'In einen Raum klicken.',
    stepClickTip: 'Das Werkzeug sucht die geschlossene Grenze aus den Linien des Plans und schlägt sie vor.',
    searching: 'Die Grenze wird gesucht …',
    /** What was found: area and perimeter (or without a scale none), the corners. */
    found: (area: string | null, perimeter: string | null, corners: number) =>
      area !== null && perimeter !== null ? `Vorschlag: ${area}, Umfang ${perimeter}, ${n(corners, 'Ecke', 'Ecken')}.` : `Vorschlag: ${n(corners, 'Ecke', 'Ecken')}; ohne Maßstab keine Menge.`,
    notArea: 'Ein Vorschlag ist keine Menge.',
    arcs: (tolerance: string) => `Bögen als Vieleck angenähert (höchstens ${tolerance} mm auf dem Papier daneben).`,
    retry: (gap: string) => `Mit ${gap} erneut suchen`,
    retryTip: 'Die Lücke auf diesen Wert setzen und an derselben Stelle erneut suchen',
    holes: 'Innenumrisse',
    holeItem: (nr: number, area: string | null) => (area === null ? `Abzug ${nr}` : `Abzug ${nr}: ${area}`),
    holeTip: (nr: number) => `Abzug ${nr} mit der Fläche übernehmen`,
    holesSentence:
      'Ein geschlossener Umriss im Raum (Stütze, frei stehender Schacht) wird als Abzug vorgeschlagen und, angekreuzt, mit „abziehen“ übernommen. Ob abgezogen oder übermessen wird, entscheidet die Planerin in „Eigenschaften“; das Werkzeug schlägt dazu nichts vor.',
    take: 'Übernehmen',
    takeTip: 'Erst jetzt entsteht die Fläche, mit dem Vermerk „aus Raumerkennung“. Rückgängig nimmt sie als Ganzes zurück.',
    edit: 'Ecken bearbeiten',
    editTip: 'Übernehmen und gleich auswählen: Die Ecken lassen sich ziehen; die Fläche sagt dann „Ecken von Hand geändert“.',
    discard: 'Verwerfen',
    discardTip: 'Den Vorschlag verwerfen; nichts entsteht. Ein neuer Klick sucht neu.',
    close: 'Schließen',
    closeTip: 'Raum per Klick beenden und Flächen wieder Ecke für Ecke zeichnen',
    taken: (name: string) => `„${name}“ aus der Raumerkennung übernommen.`,
    /** The proposal on the plan: the word and its area. */
    onPlan: (area: string | null) => (area === null ? 'Vorschlag' : `Vorschlag · ${area}`),
    /** A proposed deduction on the plan: its number, size and whether it is taken. */
    hole: (nr: number, area: string | null, taken: boolean) => `Abzug ${nr}${area === null ? '' : ` · ${area}`}${taken ? '' : ' · nicht übernommen'}`,
    limits:
      'Gefunden wird nach Linien, nicht nach Bedeutung: gestrichelte Linien und Text begrenzen nie. Eine Öffnung wird nur geschlossen, wo eine Wandlinie nach der Lücke in gleicher Richtung weitergeht und die andere Seite der Wand dieselbe Lücke hat. Auf einem Scan gibt es keine Linien.',
  },
  /** „Text erkennen“ (PW15): text recognition for scanned pages, only in the files „PDF-Werkzeug mit Texterkennung“ and „LV-Studio mit Texterkennung“. */
  recognition: {
    title: 'Texterkennung',
    /** The one line where the host has no recognition (the normal files of the PDF tool and of LV-Studio). */
    elsewhere:
      'Gescannte Seiten lesen die Dateien „PDF-Werkzeug mit Texterkennung“ und „LV-Studio mit Texterkennung“; erkannter Text aus ihrer Markierungsdatei wird hier genutzt.',
    /** Why the recognition cannot run in this browser (`../texterkennung.ts`). */
    noSimd: 'Dieser Browser kann die Texterkennung nicht ausführen: Ihm fehlt WebAssembly mit SIMD (Chrome, Edge und Firefox haben es seit 2021).',
    page: 'Text erkennen',
    pageTip: 'Den Text dieser Seite (ein Scan ohne eigenen Text) erkennen: Danach lässt er sich suchen, markieren und kommentieren',
    all: 'Alle Seiten ohne Text',
    allTip: 'Den Text aller Seiten ohne eigenen Text erkennen, eine nach der anderen',
    cancel: 'Abbrechen',
    cancelTip: 'Das Lesen anhalten; die Seiten, die schon gelesen sind, bleiben erkannt',
    /** How many pages have no text of their own. */
    textless: (pages: readonly number[]) =>
      pages.length === 0 ? 'Jede Seite hat eigenen Text; erkannt wird nur eine Seite ohne Text.' : `${pages.length === 1 ? `Seite ${pages[0]} hat` : `${pages.length} Seiten haben`} keinen eigenen Text (Scan).`,
    /** The reading under way, in words: „Seite 3 von 12 wird gelesen …“. */
    reading: (page: number, at: number, of: number, step: string | null) => `${of === 1 ? `Seite ${page} wird gelesen` : `Seite ${page} (${at} von ${of}) wird gelesen`}${step ? ` · ${step}` : ''} …`,
    steps: {
      vorbereiten: 'Erkennung startet',
      drehung: 'Ausrichtung wird geprüft',
      lesen: 'Text wird gelesen',
    } as Record<string, string>,
    pieces: (done: number, of: number) => `Teil ${Math.min(done + 1, of)} von ${of}`,
    /** What a reading did: „412 Wörter erkannt, 9 unsicher; Drehung 90°“. */
    result: (words: number, unsure: number, turns: readonly { page: number; turn: number }[], pages: number) =>
      `${n(words, 'Wort', 'Wörter')} erkannt${pages > 1 ? ` auf ${pages} Seiten` : ''}, ${unsure} unsicher${turns.length === 0 ? '' : `; ${turns.map((t) => (pages > 1 ? `Seite ${t.page} Drehung ${t.turn}°` : `Drehung ${t.turn}°`)).join(', ')}`}.`,
    stopped: (pages: readonly number[]) => (pages.length === 0 ? 'Abgebrochen; keine Seite erkannt.' : `Abgebrochen; erkannt ${pages.length === 1 ? `ist Seite ${pages[0]}` : `sind die Seiten ${pages.join(', ')}`}.`),
    skipped: (pages: readonly number[]) => `${pages.length === 1 ? 'Seite' : 'Seiten'} ${pages.join(', ')} ließ${pages.length === 1 ? '' : 'en'} sich nicht zeichnen und ${pages.length === 1 ? 'ist' : 'sind'} nicht erkannt.`,
    /** Why it did not read, by the session's reason (else the engine's sentence). */
    refused: (reason: string, page: number | null) =>
      reason === 'hat-text'
        ? `Seite ${page} hat eigenen Text; erkannt wird nur eine Seite ohne Text.`
        : reason === 'keine-ohne-text'
          ? 'Jede Seite hat eigenen Text; es gibt nichts zu erkennen.'
          : reason === 'alle-erkannt'
            ? 'Alle Seiten ohne Text sind schon erkannt.'
            : reason === 'ohne-leinwand'
              ? 'Dieser Browser kann die Seite nicht als Bild zeichnen; ohne Bild keine Erkennung.'
              : `Die Erkennung${page === null ? '' : ` von Seite ${page}`} ging nicht: ${reason}`,
    /** Where it stopped, with what was read before. */
    readBefore: (pages: readonly number[]) => (pages.length === 0 ? '' : ` Erkannt ${pages.length === 1 ? `ist Seite ${pages[0]}` : `sind die Seiten ${pages.join(', ')}`}.`),
    /** The page shown: its recognised text in words. */
    onPage: (words: number, unsure: number, checked: number, turn: number, dpi: number, date: string) =>
      `Diese Seite: ${n(words, 'Wort', 'Wörter')} erkannt, ${unsure} unsicher${checked > 0 ? `, ${checked} geprüft` : ''}${turn ? `; Drehung ${turn}°` : ''}; gelesen mit ${dpi} dpi am ${date.split('-').reverse().join('.')}.`,
    /** The mark of recognised text, wherever it appears. */
    mark: 'erkannt, nicht geprüft',
    unsure: 'unsicher',
    checked: 'geprüft',
    show: 'Erkannten Text zeigen',
    showTip: 'Die erkannten Wörter dünn über dem Scan zeigen; ein unsicheres Wort ist gepunktet unterstrichen',
    keepInFile: 'In der Markierungsdatei speichern',
    keepInFileTip: (size: string) => `Den erkannten Text mit den Markierungen speichern, damit er nicht neu gelesen werden muss (etwa ${size}). Aus: Die Datei bleibt klein, die Seiten sind nach dem Laden wieder Scans ohne Text.`,
    discardPage: 'Diese Seite verwerfen',
    discardAll: 'Erkannten Text verwerfen',
    discardTip: 'Den erkannten Text verwerfen; Rückgängig holt ihn zurück',
    words: 'Erkannte Wörter dieser Seite',
    wordsTip: 'Ein Wort korrigieren: Danach gilt es als geprüft. Ein leeres Feld nimmt das Wort weg.',
    onlyUnsure: 'Nur unsichere',
    correct: (word: string) => `„${word}“ korrigieren`,
    wordTitle: (word: string, confidence: number, unsure: boolean, checked: boolean) => `${word} · ${checked ? 'geprüft' : `erkannt, nicht geprüft, Sicherheit ${confidence} %${unsure ? ', unsicher' : ''}`}`,
    /** What the recognition cannot do, always beside recognised text. */
    limits:
      'Erkannter Text ist erkannt, nicht geprüft: Eine Zahl daraus geht nie von selbst in einen Maßstab oder eine Menge. Die Texterkennung kennt die Zeichen ×, ² und · nicht. Um 90° gedrehter Text wird gelesen, weil die Seite dafür gedreht probiert wird; das dauert länger. Eine Seite braucht einige Sekunden und rund 200 MB Speicher.',
    /** The search's and the bar's mark of a scan's text. */
    pageMark: 'Text dieser Seite: erkannt, nicht geprüft.',
  },
};
