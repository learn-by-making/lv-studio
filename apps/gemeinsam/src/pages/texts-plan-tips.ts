/**
 * Die Tipps des PDF-Werkzeugs (Plan- und Kommentaransicht), im Werkzeug für sich und in LV-Studio gleich. Kurz:
 * ein Titel aus höchstens vier Wörtern, ein bis drei Sätze, die Wörter der Oberfläche (`texts-planviewer.ts`).
 * `when` ist ein Schlüssel von `planTipContext` (`plan/plan-tips.ts`), `anchor` einer von `PLAN_TIP_ANCHORS`.
 * Die ids beginnen mit `pdf.`: Ein Browser merkt sich die Tipps aller Apps in einem Zustand.
 */
import type { Tip } from '../controls/tips-model.js';

export const TEXTS_PLAN_TIPS: readonly Tip[] = [
  /* nothing open */
  {
    id: 'pdf.leer',
    when: 'leer',
    anchor: 'pdf-oeffnen',
    title: 'Eine PDF öffnen',
    text: 'Mit „PDF öffnen …“ eine Datei wählen oder sie hierher ziehen. Nichts verlässt den Rechner: Die PDF wird nur in diesem Browser gelesen.',
  },
  {
    id: 'pdf.beispiel',
    when: 'leer:beispiel',
    anchor: 'beispiel',
    title: 'Erst ausprobieren',
    text: '„Beispiel öffnen“ zeigt einen erfundenen Plan. Daran lassen sich Modi und Werkzeuge gefahrlos ausprobieren.',
  },
  /* the four modes */
  {
    id: 'pdf.modus.ansehen',
    when: 'modus:ansehen',
    anchor: 'modi',
    title: 'Ansehen',
    text: 'Blättern, zoomen und verschieben, ohne etwas zu ändern. Zum Zeichnen „Markieren“ oder „Messen“ wählen, für Anmerkungen im Text „Kommentieren“.',
  },
  {
    id: 'pdf.modus.markieren',
    when: 'modus:markieren',
    anchor: 'modi',
    title: 'Markieren',
    text: 'Text, Wolke, Legende mit Pfeil und Stempel auf den Plan setzen. Markierungen messen nichts; sie stehen mit Betreff und Ebene in der Liste „Markierungen“.',
  },
  {
    id: 'pdf.modus.messen',
    when: 'modus:messen',
    anchor: 'modi',
    title: 'Messen',
    text: 'Länge, Fläche, Zählen und die anderen Messungen. Ohne bestätigten Maßstab gibt es keine Menge, deshalb zuerst „Maßstab kalibrieren“. Jeder Wert nennt seinen Rechenweg.',
  },
  {
    id: 'pdf.modus.kommentieren',
    when: 'modus:kommentieren',
    anchor: 'modi',
    title: 'Kommentieren',
    text: 'Über Text ziehen zum Hervorheben, Unterstreichen oder Durchstreichen; für Notiz und Text in die Seite klicken. Die Kommentare stehen im Fenster „Kommentare“, offen oder erledigt.',
  },
  /* the scale */
  {
    id: 'pdf.massstab.fehlt',
    when: 'massstab:fehlt',
    anchor: 'werkzeug:kalibrieren',
    side: 'rechts',
    title: 'Erst den Maßstab',
    text: 'Diese Seite hat keinen bestätigten Maßstab, deshalb bleiben die Mengen leer. Mit „Maßstab kalibrieren“ zwei Punkte mit bekannter Strecke anklicken oder 1:n eingeben.',
  },
  {
    id: 'pdf.werkzeug.kalibrieren',
    when: 'werkzeug:kalibrieren',
    anchor: 'massstab',
    title: 'Maßstab kalibrieren',
    text: 'Zwei Punkte mit bekanntem Abstand anklicken und die Strecke in Metern eingeben, oder den Maßstab 1:n setzen. Ein Maßstab aus dem Plankopf ist nur ein Vorschlag, bis er bestätigt ist. Ist ein Ausschnitt gewählt, gilt der Maßstab für ihn.',
  },
  /* the measuring tools */
  {
    id: 'pdf.werkzeug.strecke',
    when: 'werkzeug:strecke',
    anchor: 'werkzeug:strecke',
    side: 'rechts',
    title: 'Länge messen',
    text: 'Anfang und Ende anklicken. Mit „Höhe (Z)“ in „Eigenschaften“ wird aus der Länge eine Wandfläche, Länge × Höhe.',
  },
  {
    id: 'pdf.werkzeug.polylinie',
    when: 'werkzeug:polylinie',
    anchor: 'werkzeug:polylinie',
    side: 'rechts',
    title: 'Polylinie messen',
    text: 'Punkte anklicken; Doppelklick oder Enter beendet, die Rücktaste nimmt den letzten Punkt zurück. Mit „Höhe (Z)“ in „Eigenschaften“ ergibt die Länge eine Wandfläche.',
  },
  {
    id: 'pdf.werkzeug.flaeche',
    when: 'werkzeug:flaeche',
    anchor: 'werkzeug:flaeche',
    side: 'rechts',
    title: 'Fläche messen',
    text: 'Eckpunkte anklicken, Doppelklick oder Enter schließt; als Rechteck zwei gegenüberliegende Ecken. Mit „Höhe (Z)“ in „Eigenschaften“ ergibt die Fläche ein Volumen, etwa für eine Schichtdicke.',
  },
  {
    id: 'pdf.werkzeug.abzug',
    when: 'werkzeug:abzug',
    anchor: 'werkzeug:abzug',
    side: 'rechts',
    title: 'Abzug zeichnen',
    text: 'Den Abzug in der gewählten Fläche zeichnen; ob er abgezogen oder übermessen wird, steht je Abzug in „Eigenschaften“. Das Werkzeug schlägt nichts vor. Ragt ein Abzug über den Rand oder überschneidet er einen anderen, bleibt die Fläche ohne Wert.',
  },
  {
    id: 'pdf.werkzeug.umfang',
    when: 'werkzeug:umfang',
    anchor: 'werkzeug:umfang',
    side: 'rechts',
    title: 'Umfang messen',
    text: 'Eckpunkte anklicken wie bei einer Fläche; gemessen wird der geschlossene Umriss in m. Mit „Höhe (Z)“ ergibt der Umfang eine Wandfläche.',
  },
  {
    id: 'pdf.werkzeug.radius',
    when: 'werkzeug:radius',
    anchor: 'werkzeug:radius',
    side: 'rechts',
    title: 'Radius messen',
    text: 'Den Mittelpunkt und einen Punkt auf dem Kreis anklicken, oder in der Leiste „drei Punkte“ wählen. Ein Radius ist ein Maß, keine Menge, und wird nicht summiert.',
  },
  {
    id: 'pdf.werkzeug.durchmesser',
    when: 'werkzeug:durchmesser',
    anchor: 'werkzeug:durchmesser',
    side: 'rechts',
    title: 'Durchmesser messen',
    text: 'Zwei gegenüberliegende Punkte auf dem Kreis anklicken, oder in der Leiste „drei Punkte“ wählen. Ein Durchmesser ist ein Maß, keine Menge, und wird nicht summiert.',
  },
  {
    id: 'pdf.werkzeug.zaehlen',
    when: 'werkzeug:zaehlen',
    anchor: 'werkzeug:zaehlen',
    side: 'rechts',
    title: 'Zählen',
    text: 'Jedes Vorkommen anklicken; das Symbol hängt an der Maus. Enter beendet die Zählung, die Anzahl steht in der Liste. „Gleiche finden“ in der Leiste schlägt die gleichen Symbole vor.',
  },
  {
    id: 'pdf.werkzeug.winkel',
    when: 'werkzeug:winkel',
    anchor: 'werkzeug:winkel',
    side: 'rechts',
    title: 'Winkel messen',
    text: 'Schenkel, Scheitelpunkt, Schenkel anklicken. Ein Winkel ist ein Maß und wird nicht summiert.',
  },
  {
    id: 'pdf.werkzeug.ausschnitt',
    when: 'werkzeug:ausschnitt',
    anchor: 'werkzeug:ausschnitt',
    side: 'rechts',
    title: 'Ausschnitt mit eigenem Maßstab',
    text: 'Zwei Ecken anklicken: ein Rechteck mit eigenem Maßstab, etwa ein Detail 1:20 auf einem Blatt 1:100. Liegen alle Punkte einer Messung darin, gilt sein Maßstab, sonst der der Seite. Über die Grenze hinweg gibt es keinen Wert.',
  },
  /* a marking tool */
  {
    id: 'pdf.werkzeug.legende',
    when: 'werkzeug:legende',
    anchor: 'werkzeug:legende',
    side: 'rechts',
    title: 'Legende mit Pfeil',
    text: 'Erst die Stelle anklicken, auf die der Pfeil zeigt, dann den Platz des Kastens. In „Eigenschaften“ unter „Inhalt“ „aus Werkzeugen“ wählen: Dann nennt die Legende die Werkzeuge der Seite mit ihren Summen.',
  },
  /* a chosen marking */
  {
    id: 'pdf.markierung.zaehlt-als',
    when: 'markierung:hoehe',
    anchor: 'zaehlt-als',
    title: 'Was zählt',
    text: 'Mit „Höhe (Z)“ ergibt eine Länge eine Wandfläche, eine Fläche ein Volumen; in der Liste unter „Ergebnis“. Die Höhe auch in der Zeile oder am Werkzeug einstellen. „Zählt als“ wählt, was Summen und Ausgabe zählen.',
  },
  {
    id: 'pdf.markierung.eigenschaften',
    when: 'markierung:gewaehlt',
    title: 'Markierung einstellen',
    text: 'Betreff, Ebene, Raum und Notiz der gewählten Markierung stehen in „Eigenschaften“. Fertig eingestellt, legt „Als Werkzeug speichern“ sie im Werkzeugkasten ab.',
  },
  /* the Werkzeugkasten */
  {
    id: 'pdf.werkzeugkasten',
    when: 'werkzeugkasten',
    anchor: 'werkzeugkasten',
    title: 'Werkzeugkasten',
    text: 'Eine eingestellte Markierung wählen und „Als Werkzeug speichern“: Ein Klick auf das Werkzeug zeichnet die nächste Markierung mit allen Vorgaben. Die Sätze bleiben in diesem Browser; „Als Datei speichern“ gibt einen Satz als *.werkzeuge.json weiter.',
  },
  /* the views of „Markierungen“ */
  {
    id: 'pdf.ansicht.liste',
    when: 'ansicht:liste',
    anchor: 'markierungen-ansicht',
    title: 'Liste',
    text: 'Jede Markierung eine Zeile mit Betreff, Ebene, Messung, Höhe und Ergebnis; der Filter grenzt ein. „+ Text“ und „+ Zahl“ legen eine eigene Spalte an: Name im Kopf, Werte in die Zeilen. Die Liste lässt sich als Excel oder CSV herunterladen.',
  },
  {
    id: 'pdf.ansicht.summen',
    when: 'ansicht:summen',
    anchor: 'markierungen-ansicht',
    title: 'Summen',
    text: 'Gruppiert nach Betreff, Raum, Ebene oder Seite; summiert wird nur über gleiche Einheiten, gemischte ergeben keine Summe.',
  },
  {
    id: 'pdf.ansicht.spalten',
    when: 'ansicht:spalten',
    anchor: 'markierungen-ansicht',
    title: 'Eigene Spalten',
    text: 'Text, Zahl, Auswahl und Formel anlegen; die Werte stehen in der Zeile der Liste und in „Eigenschaften“. Formeln rechnen mit Dezimalkomma und + − × ÷, etwa Wert × 1,05. Ein Name mit Leerzeichen steht in eckigen Klammern: [Fläche Belag].',
  },
  /* „Vergleichen“: two plan states over each other */
  {
    id: 'pdf.vergleich.ausrichten',
    when: 'vergleich:ausrichten',
    anchor: 'vergleichen',
    title: 'Von Hand ausrichten',
    text: 'Je Punktpaar erst den Punkt im alten, dann im neuen Plan anklicken, etwa ein Achskreuz oder eine Gebäudeecke. Zwei Paare genügen; ein drittes nennt, wie weit die Punkte auf dem Blatt auseinanderliegen.',
  },
  {
    id: 'pdf.vergleich',
    when: 'vergleich',
    anchor: 'vergleichen',
    title: 'Planstände vergleichen',
    text: 'Jeder Stand steht in seiner Farbe, Deckungsgleiches dunkel; „nur alt“ und „nur neu“ zeigen jeden allein. Unterschiede werden nicht von selbst zu Markierungen: Wolken um Änderungen setzt man unter „Markieren“.',
  },
  /* the PDF as the way to others (PW8) */
  {
    id: 'pdf.aus-der-pdf',
    when: 'aus-der-pdf',
    anchor: 'aus-der-pdf',
    title: 'Anmerkungen aus der PDF',
    text: 'Die Kommentare und Zeichnungen anderer stehen unter den Listen, nur zum Lesen. „Übernehmen“ macht daraus eine eigene Markierung oder einen eigenen Kommentar; eine Messung misst dann mit dem Maßstab dieser Seite, ihr fremder Wert bleibt als Notiz.',
  },
  {
    id: 'pdf.in-pdf',
    when: 'in-pdf',
    anchor: 'pdf-mit-markierungen',
    title: 'Als PDF weitergeben',
    text: '„Als PDF mit Markierungen speichern“ schreibt eine neue PDF mit den Markierungen als Anmerkungen; Messwerte stehen in ihrem Text. „fest eingebrannt“ zeichnet sie in die Seiten. Die geöffnete PDF bleibt unverändert.',
  },
  /* the pages (PW10) */
  {
    id: 'pdf.seiten',
    when: 'seiten:arbeitskopie',
    anchor: 'seiten-bearbeiten',
    title: 'Seiten bearbeiten',
    text: 'Drehen, Löschen und Verschieben ändern nur die Arbeitskopie; Rückgängig gilt auch hier. „Speichern als …“ schreibt die neue PDF mit ihrer Markierungsdatei, die Markierungen auf den neuen Seitennummern. Die geöffnete PDF bleibt unverändert.',
  },
  /* the page names from the title block (PW11) */
  {
    id: 'pdf.seiten.benennen.feld',
    when: 'seiten:benennen:feld',
    anchor: 'seiten-benennen',
    title: 'Feld im Plankopf',
    text: 'Zwei gegenüberliegende Ecken um den Text anklicken, ohne die Beschriftung des Feldes. Gelesen wird auf allen Seiten derselben Größe; Esc nimmt die erste Ecke zurück.',
  },
  {
    id: 'pdf.seiten.benennen',
    when: 'seiten:benennen',
    anchor: 'seiten-benennen',
    title: 'Seitennamen prüfen',
    text: 'Jede Zelle lässt sich ändern; eine Seite ohne Text im Feld bleibt ohne Namen. „Übernehmen“ setzt die Namen, „Speichern als …“ schreibt sie als Lesezeichen in die neue PDF.',
  },
  /* blackening (PW12) */
  {
    id: 'pdf.werkzeug.schwaerzen',
    when: 'werkzeug:schwaerzen',
    anchor: 'werkzeug:schwaerzen',
    side: 'rechts',
    title: 'Bereich schwärzen',
    text: 'Zwei gegenüberliegende Ecken anklicken: Der Bereich wird zum Schwärzen vorgemerkt. Einen Suchbegriff überall schwärzen geht in der Suche mit „Alle Treffer schwärzen“.',
  },
  {
    id: 'pdf.schwaerzen.vorgemerkt',
    when: 'schwaerzen:vorgemerkt',
    anchor: 'schwaerzen',
    title: 'Vorgemerkt, nicht geschwärzt',
    text: 'Die schraffierten Stellen sind nur vorgemerkt; die geöffnete PDF bleibt, wie sie ist. „Vorschau“ zeigt die Balken, „Schwärzen und speichern als …“ schreibt eine neue PDF.',
  },
  {
    id: 'pdf.schwaerzen.pruefen',
    when: 'schwaerzen:pruefen',
    anchor: 'schwaerzen',
    title: 'Vor dem Speichern lesen',
    text: 'Jede betroffene Seite wird ein Bild: nicht mehr durchsuchbar, Messen dort nur ohne Fang. Die Liste zeigt, was mit Lesezeichen und Seitennamen geschieht.',
  },
  /* „Gleiche finden“ (PW13) */
  {
    id: 'pdf.symbolsuche.rahmen',
    when: 'symbolsuche:rahmen',
    anchor: 'gleiche-finden',
    title: 'Ein Symbol umfassen',
    text: 'Zwei gegenüberliegende Ecken um ein Symbol anklicken, möglichst eng. Linien, die darüber hinausragen, wie eine Wand, gehören nicht dazu.',
  },
  {
    id: 'pdf.symbolsuche.vorschlaege',
    when: 'symbolsuche:vorschlaege',
    anchor: 'gleiche-finden',
    title: 'Vorschläge, keine Zählung',
    text: 'Jeder Vorschlag sagt, was ihn von der Vorlage unterscheidet: gedreht, Maßstab, gespiegelt. Gezählt wird erst, was übernommen wird, je Marke mit dem Vermerk „aus Symbolsuche“.',
  },
  /* „Text erkennen“ (PW15): the first only where the host can recognise (`planTipContext` gives its key only then) */
  {
    id: 'pdf.texterkennung',
    when: 'texterkennung:bereit',
    anchor: 'texterkennung',
    title: 'Scan lesbar machen',
    text: 'Diese Seite hat keinen eigenen Text. „Text erkennen“ liest ihn aus dem Bild; danach lässt er sich suchen, markieren und kommentieren. Eine Seite braucht einige Sekunden.',
  },
  {
    id: 'pdf.texterkennung.erkannt',
    when: 'texterkennung:erkannt',
    anchor: 'texterkennung',
    title: 'Erkannt, nicht geprüft',
    text: 'Erkannter Text kann Fehler haben; unsichere Wörter sind gepunktet unterstrichen und lassen sich korrigieren. Eine Zahl daraus wird nie von selbst ein Maßstab oder eine Menge.',
  },
  /* „Raum per Klick“ (PW14) */
  {
    id: 'pdf.raum.klick',
    when: 'raum:klick',
    anchor: 'raum-per-klick',
    title: 'In den Raum klicken',
    text: 'Das Werkzeug sucht die geschlossene Grenze aus den Linien des Plans, als Vorgabe aus „dicken Linien“, also den geschnittenen Wänden. Türöffnungen bis zur eingestellten Breite werden entlang der Wand geschlossen.',
  },
  {
    id: 'pdf.raum.vorschlag',
    when: 'raum:vorschlag',
    anchor: 'raum-per-klick',
    title: 'Ein Vorschlag, keine Fläche',
    text: 'Die gestrichelte Grenze ist nur vorgeschlagen; die geschlossenen Öffnungen stehen mit ihrer Breite daneben. Erst „Übernehmen“ macht die Fläche, mit dem Vermerk „aus Raumerkennung“.',
  },
  /* the report (PW9) */
  {
    id: 'pdf.bericht',
    when: 'bericht',
    anchor: 'bericht',
    title: 'Bericht als PDF',
    text: '„Bericht (PDF)“ schreibt, was die Liste zeigt, in eine neue PDF: je Eintrag ein Bildausschnitt der Stelle mit Wert, Rechenweg und Höhe, am Ende die Summen je Betreff. Der Filter gilt auch hier.',
  },
  /* the marking file */
  {
    id: 'pdf.markierungsdatei',
    when: 'ungespeichert',
    anchor: 'markierungen-speichern',
    title: 'Markierungen speichern',
    text: 'Markierungen und Kommentare bleiben nur für diese Sitzung. „Markierungen speichern“ schreibt sie in eine eigene Datei *.markierungen.json, die neben der PDF liegen kann; „Markierungen laden …“ liest sie wieder. Die PDF selbst wird nie verändert.',
  },
];
