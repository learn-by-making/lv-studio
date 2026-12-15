# Entscheidungen 0001–0072

Kommentare im Code verweisen auf Entscheidungen mit ihrer Nummer, etwa „(0049)" oder „decision
0029". Diese Datei sagt zu jeder Nummer, **was entschieden wurde und warum**. Die ausführlichen
Entscheidungsprotokolle (Kontext, Varianten, Folgen im Detail) bleiben bei der Maintainerin; was
hier steht, ist die öffentliche Kurzfassung. Neue Entscheidungen werden hier ergänzt.

**Nummern im Code.** Eine vierstellige Nummer wie (0049) in einem Kommentar verweist auf die
Entscheidung mit dieser Nummer hier.

## Die Hauptentscheidungen

Wer nur wenig lesen will: diese Entscheidungen prägen LV-Studio. Sie sind unten mit ★ markiert und
haben einen ausführlicheren Absatz.

| Nr | Entscheidung | in einem Satz |
|---|---|---|
| [0001](#-0001--browser-zuerst-nichts-verlässt-die-seite) | Browser zuerst, nichts verlässt die Seite | Die App ist eine Datei und stellt zur Laufzeit keine einzige Netzwerkanfrage. |
| [0005](#-0005--der-baukasten-bausteine-und-abläufe-statt-module) | Der Baukasten | Arbeitsschritte sind Bausteine mit Ein- und Ausgängen, die zu Abläufen verbunden werden. |
| [0006](#-0006--zahlen-reisen-wortlaut-nicht) | Zahlen reisen, Wortlaut nicht | Ein Regelsatz trägt Werte und Fundstellen, nie den Text einer Norm. |
| [0007](#-0007--produktneutral-als-voreinstellung) | Produktneutral als Voreinstellung | Ein Fabrikat kommt nur in den Text, wenn jemand es bewusst ankreuzt. |
| [0008](#-0008--berichten-und-ändern-sind-getrennte-bausteine) | Berichten und Ändern sind getrennt | Eine Prüfung meldet nur; was Zahlen ändert, ist ein eigener Baustein. |
| [0010](#-0010--deterministisch-mit-einer-naht-für-ki) | Deterministisch, mit einer Naht für KI | Dieselbe Liste ergibt immer dasselbe LV; KI liefert nur Vorschläge. |
| [0023](#-0023--lücken-der-engine-aus-den-demodaten-fehlendes-bleibt-fehlend) | Fehlendes bleibt fehlend | Eine fehlende Menge, ein fehlender Preis oder Regelwert wird nie zu 0. |
| [0043](#-0043--bausteine-aus-fertigen-teilen-ohne-programmieren) | Bausteine aus fertigen Teilen | Bausteine aus fertigen Teilen, ohne Programmieren. Eigene Bausteine mit Code nur, wenn du sie selbst baust oder bewusst installierst. |
| [0047](#-0047--positionsarten-wie-in-der-ava) | Positionsarten wie in der AVA | Grund-, Bedarfs-, Wahl- und Zulagepositionen verhalten sich wie in einer AVA. |
| [0048](#-0048--lv-aus-der-ava-zurückholen-drei-wege-abgleich) | LV aus der AVA zurückholen | Ein zurückgekommenes LV wird dreifach verglichen; nichts wird still überschrieben. |
| [0065](#-0065--frei-und-offen-agpl-30-or-later-eine-fassung) | Frei und offen | AGPL-3.0-or-later, eine Fassung für alle, nichts gesperrt. |
| [0067](#-0067--ein-graph-je-gewerk-workflows-als-knoten) | Ein Graph je Gewerk | Die Workflows einer LV-Erstellung sind Knoten in einem Graph. |
| [0068](#-0068--laden-rechnet-nicht-von-selbst) | Laden rechnet nicht von selbst | Nach dem Laden ist alles Abhängige „nicht aktuell“, bis man aktualisiert. |
| [0069](#-0069--der-zuschnitt-der-beta-in-vorbereitung-statt-halb-fertig) | Der Zuschnitt der Beta | Nichts ist erreichbar, ohne zu funktionieren; der Rest ist „in Vorbereitung“. |

Wohin es weitergeht, steht in der [Roadmap](../ROADMAP.md).

---

## Grundlagen (0001–0013)

### ★ 0001 — Browser zuerst, nichts verlässt die Seite
Die App ist ein statisches Bündel, das ganz im Browser läuft, und stellt zur Laufzeit **keine
einzige Netzwerkanfrage**: keine API, keine CDN, keine Webfonts, keine Statistik, keine
Fehlerberichte. Schriften sind eingebettet, Exporte entstehen in der Seite und werden als Download
übergeben. *Warum:* Raumbücher, Preise und Ausschreibungsunterlagen sind genau das Material, das
ein Büro nicht auf fremde Server laden darf. So ist „Dateien werden nicht hochgeladen" eine
prüfbare Eigenschaft des Builds statt eines Versprechens — der Build wird nach externen Adressen
durchsucht. Folge: keine Konten, keine Synchronisation, keine Nutzungsstatistik.

### 0002 — npm-Workspaces statt pnpm
Ein Repository, Pakete unter `packages/*`, `modules/*`, `apps/*`, verwaltet mit npm-Workspaces.
*Warum:* funktioniert ohne zusätzliche Werkzeuge; ein späterer Wechsel ist eine Zeile plus Lockfile.

### 0003 — CSS-Variablen und schlichtes CSS statt Tailwind
Gestaltung über eine Token-Schicht aus CSS-Variablen und komponentennahes CSS. *Warum:* die Themen
ändern Struktur (Radien, Abstände, Linien), nicht nur Farben — die Kaskade erledigt das ohne
zweite Utility-Welt.

### 0004 — IFC lesen ohne Geometrie-Engine
IFC-Dateien werden direkt als STEP-Text gelesen (`modules/bim`), ohne WebAssembly und ohne neue
Abhängigkeit. *Warum:* für Mengen werden Attribute, Basismengen und Property-Sets gebraucht, nicht
Geometrie; ein Modell ohne Basismengen wird gemeldet statt geschätzt.

### ★ 0005 — Der Baukasten: Bausteine und Abläufe statt Module
Die App ist kein Satz Module in einer Seitenleiste, sondern ein **Baukasten**: Bausteine mit
Ein- und Ausgängen (`rooms`, `list`, `positions`, `lv`, `text`, `findings`), die der Planer zu
einem Ablauf verbindet. `connectionProblem()` in `packages/workflow` ist die einzige Stelle, die
entscheidet, was verbunden werden darf, und nennt den Grund auf Deutsch; die Oberfläche zeigt ihn
nur an. Der Ablauf wird **ausgeführt, nicht nur gezeichnet** (`runWorkflow()`), und es gibt genau
einen Weg von Räumen zu einem LV. *Warum:* „was du nicht brauchst, bleibt weg" — und eine
Verbindungsregel an einer Stelle kann nicht an zwei Stellen verschieden ausfallen. Ein Baustein
ohne fertigen Code steht sichtbar im Katalog und sagt, dass er nicht läuft.

### ★ 0006 — Zahlen reisen, Wortlaut nicht
Regelsätze tragen **Zahlen und Fundstellen (Abschnitt und Ausgabe), nie den Wortlaut** einer Norm;
es gibt im Datenmodell kein Feld für Normtext. Auch Themenlisten aus Normen werden nicht
mitgeliefert. *Warum:* Erstens ist der Wortlaut einer Norm ein geschütztes Werk. Zweitens — und
wichtiger — wird eine aus dem Gedächtnis zusammengestellte Liste „nach DIN …" für vollständig
gehalten und ist dann schlechter als gar keine, weil niemand mehr nachsieht. Mitgelieferte Werte
sind `vorbelegt` und vom Planer zu bestätigen.

### ★ 0007 — Produktneutral als Voreinstellung
Ein Produktname erreicht **keine Position**, solange ihn niemand angehakt hat; in den Text gehen die
neutralen Kriterien. Wird ein Fabrikat bewusst ausgeschrieben, hängt die Gleichwertigkeitsformel
des Büros automatisch an, nie doppelt. Ein unterdrückter Name ohne Kriterien wird gezählt und
gemeldet. *Warum:* eine Leistungsbeschreibung sagt, *was* gewollt ist, nicht *wessen*; eine Spalte
„Fabrikat" in einer Liste ist eine interne Notiz, keine Entscheidung, einen Hersteller
vorzuschreiben.

### ★ 0008 — Berichten und Ändern sind getrennte Bausteine
Ein Baustein, der prüft, liefert nur Befunde (`findings`) und **ändert nie** eine Zahl; ein
Baustein, der Mengen ableitet, ist ein eigener Baustein. Durchgesetzt wird das über die Ausgänge,
nicht über eine Konvention. *Warum:* gäbe es zwei Stellen, an denen sich eine Zahl bewegen kann,
wäre „die Prüfung ist gelaufen und die Menge ist anders" ein Satz, den niemand mehr auflösen kann.

### 0009 — Eine Entscheidung je Bezeichnung, nicht je Zeile
Faktoren (z. B. Wanddicke aus „STB-Wand 25") werden je vorkommender Bezeichnung vorgeschlagen, mit
dem, was verstanden wurde. *Warum:* vier Entscheidungen, die ein Mensch wirklich prüft, sind
besser als dreihundert, denen er vertrauen muss.

### ★ 0010 — Deterministisch, mit einer Naht für KI
Der Kern bleibt deterministisch: dieselbe Liste ergibt immer dasselbe LV. KI kann an einer
definierten Naht **Vorschläge** liefern, die wie jeder andere Wert bestätigt werden müssen.
*Warum:* ein Wert muss ohnehin vom Planer bestätigt werden; zwei Durchläufe mit zwei Ergebnissen
sind bei einem Ausschreibungsdokument nicht hinnehmbar; und ein Modell im Browser würde die
Ein-Datei- oder die Kein-Netz-Regel brechen.

### ★ 0011 — Auslieferung: eine Offline-Datei, Windows-App später
Das Hauptziel ist **eine HTML-Datei**, die aus `file://` läuft, ohne Installation und ohne Netz;
sie ist auch der Abnahmetest — eine Funktion, die in der Datei nicht geht, ist nicht fertig. Eine
Online-Demo aus demselben Code kann nichts, was die Datei nicht kann. Eine Windows-App folgt als
Hülle um denselben Code, sobald Dateibeobachtung oder Netzlaufwerke gebraucht werden. *Warum:*
Büros können eine Datei ohne IT-Freigabe ausprobieren; die Projektdatei auf der Platte ist die
sichere Kopie.

### 0012 — Zwei Ebenen und die Prozesszeile
Oben das LV für alle, darunter der Baukasten; die Schritte zeigen ihren Stand als Wörter.
*Warum:* die meisten im Büro wollen ein LV und nie einen Graphen sehen.

### ★ 0013 — Jede Funktion ist ein Befehl
Jede Funktion der App ist ein benannter Befehl mit Beschreibung, Eingaben und Regeln. Menü,
Tastatur, ein lokales Modell und Claude über MCP rufen **dieselben** Befehle auf. Leitplanke:
Vorschläge ja, Mengen nein — ein Befehl darf lesen, vorschlagen und Befunde anlegen, aber keine
Menge schreiben, nichts bestätigen und nichts exportieren. *Warum:* Hätte jeder Zugang eigene
Funktionen und Regeln, würden sie mit der Zeit voneinander abweichen. So gelten für Menü, Tastatur
und KI dieselben Befehle und dieselben Grenzen, an einer Stelle prüfbar.

## Projekt, Workflows und Oberfläche (0014–0025)

### 0014 — Das Workflow-Modell liegt in einem Paket
Das Modell aus Workflows, Phasen und Zuflüssen liegt in einem Paket (`packages/stapel`), nicht in
einer Oberfläche. *Warum:* der Kern soll nicht je Oberfläche doppelt entstehen.

### ★ 0015 — Workflows je Gewerk, „nachziehen“ statt Automatik
Ein Projekt besteht aus **Workflows je Gewerk** in fester Reihenfolge der Phasen; Grundlagen und
Offene Punkte sind projektweit, die übrigen je Gewerk. Workflows speisen einander über Zuflüsse;
ändert sich vorne etwas, zeigt der Workflow dahinter **„nachziehen"** — als Bericht, nie als
automatische Übernahme; eine gleiche Prüfsumme ist keine neue Fassung. Der Zustand steht in fester
Rangfolge (fehlt > nachziehen > zu tun > wartet > fertig); ein Workflow ohne Schritte ist „wartet",
nie „fertig". Kennungen sind abgeleitet (`<gewerk>/<phase>`), nicht zufällig, damit Dateien und Tests
stabil bleiben. *Warum:* so arbeitet ein Büro tatsächlich — mehrere Gewerke, mehrere Stände, und es
muss jederzeit sichtbar sein, wo etwas veraltet ist.

### 0016 — Die Ablage auf dem Büroserver
`packages/ablage` plant eine nachvollziehbare Ordnerstruktur je Projekt, die App schreibt sie. Es
gibt **keine Löschoperation**; eine neue Fassung bekommt einen eigenen Namen. Sicherungsregeln sind
vorbelegt. *Warum:* Unterlagen müssen auch ohne das Werkzeug auf dem Server auffindbar sein.

### 0017 — Dateien ohne Bibliotheken (`datei`) und die Wandler
ZIP, XLSX und CSV werden ohne Bibliothek gelesen und geschrieben; Wandler setzen Excel, GAEB und
IFC in Tabellen um und zurück. Leere Zellen bleiben leer. *Warum:* eine Tabellenbibliothek würde
die Datei verdoppeln, und jeder Wandler muss dieselbe Falle meiden: eine Zelle, die still 0 wird.

### 0018 — Vergabeterminplan
Vom Bauzeitenplan zu den LV-Terminen: Verfahren, Terminschienen, 80/20-Kontingent, Fristen. Alle
Rechtswerte tragen Zahl und Fundstelle, sind vorbelegt und zu bestätigen; ein Los ohne
Kostenschätzung entscheidet nichts. *Warum:* Fristen sind Rechtsfragen; das Werkzeug rechnet, die
Fachperson bestätigt.

### 0019 — BIM-Prüfung
Regelvorlagen und Regelsätze, IDS 1.0 und BCF 2.1 auf offenen Standards (`modules/bim-pruefung`);
prüft und berichtet, ändert nie das Modell. Ein fehlender Wert ist „unklar", nicht „nicht
erfüllt". Kollisionsprüfung wird nicht gebaut, solange es keinen exakten Geometriekern gibt.

### 0020 — Demoprojekte, eines je Projektvorlage
Sechs erfundene Projekte; jeder eingebaute Fehler ist benannt, ein Generator erzeugt sie
reproduzierbar. *Warum:* jedes Werkzeug braucht eine Datei, an der es sich zeigen und testen lässt;
ein unbenannter Fehler in Demodaten ist ein Fehler.

### 0021 — (frühere Oberfläche)
Abgelöst durch 0066: es gibt eine Oberfläche.

### 0022 — (frühere Oberfläche)
Abgelöst durch 0066: es gibt eine Oberfläche.

### ★ 0023 — Lücken der Engine aus den Demodaten: Fehlendes bleibt fehlend
Eine in der GAEB-Datei fehlende Menge bleibt **fehlend**, wird gemeldet und nie als 0 gelesen; eine
fehlende Einheit bleibt leer statt „psch"; Strukturprüfungen (doppelte OZ, Lücken, leere Titel)
gehören dazu. *Warum:* „Fehlendes wird nie zu 0" ist eine Grundregel — eine 0 sieht aus wie eine
Aussage, ein leeres Feld mit Grund ist eine. Dasselbe gilt für Preise (`null`), Regelwerte (`null`
= nicht angewendet) und Prüfungen („nicht geprüft" ist nicht „nichts gefunden").

### 0024 — BIM-Leser und neue Bausteine
Genaue Werte mit Messart neben den gerundeten, Klassifikationen, räumliche Zugehörigkeit; neue
Bausteine halten ihr Modell als Datei statt einer neuen Anschlussart. *Warum:* additive Änderungen,
nichts Bestehendes bricht.

### 0025 — Gemeinsame LV-Aktionen in der Engine
Löschen mit Rückgängig, Verschieben, Einfügen, Neu-Nummerieren, Zwischenablage, Positionsart,
Quellwerte bestätigen — in Paketen statt in der Oberfläche. Die Reihenfolge eines LV ist seine
OZ-Reihenfolge. *Warum:* was eine Oberfläche allein baut, macht die nächste Neuerzeugung rückgängig.

## Module (0026–0042)

### 0026 — AVA-Rückimport und Lese-LV
Rückläufe (X82/X84/X86) werden gegen das eigene LV gelesen; was übernommen wird (Preise, Mengen,
Texte), wird **je Datei beim Import** gewählt. Lese-LV: PDF-Kommentare, Hinweistabelle, Einarbeiten.
Ergebnisse sagen, womit sie gelesen wurden und was zu prüfen ist.

### 0027 — Produkte und LV-Vergleich
Herstellertexte lesen, Neutralisieren, Leitfabrikat-Liste, Produktcheck; LV-Vergleich und
Übernehmen aus Vorlagen. Ohne Gleichwertigkeitsformel des Büros wird keine erfunden.

### 0028 — Kosten
Kostenberechnung lesen, Zuordnung, Kostenabgleich, Schätzpreise. Von DIN 276 werden nur die
Nummern genutzt, nie die Namen; ein Schätzpreis ist ein Vorschlag und kein Preis.

### 0029 — Module im Baukasten
Die Module laufen als Bausteine. Der Einheitspreis bekommt eine eigene Handwert-Schicht (Wert,
Original, Grund, Datum); eine fehlende Menge ist ein Kennzeichen `mengeFehlt`, nicht 0.

### 0030 — Eine App, eine Engine
Es wird **eine** App ausgeliefert, `apps/studio`. Jede Oberfläche liest dieselben Stores und
importiert die gemeinsamen Teile, nie Kopien; ihr CSS ist auf sie begrenzt. *Warum:* eine Engine,
kein Fork — weitere Ansichten unterscheiden sich nur an der Oberfläche.

### 0031 — Pläne und Grundlagenregister
Grundlagenregister (nichts wird gelöscht, „überholt" ist ein Status), Plan-Ansicht PDF, Mengen aus
PDF-Plan mit Kalibrierung. Plannummer und Index nur über Regeln, sonst leer mit Hinweis.

### 0032 — IFC-Ansicht
Ein reines Szenenmodell der exakt lesbaren Geometrie, gezeichnet mit SVG; kein three.js, kein
WebGL. Was nicht exakt lesbar ist, fehlt sichtbar.

### 0033 — Vorlagen, STLB-Bau, LV-Morph
Vorlagenbibliothek (in den Default-Einstellungen leer, jede Vorlage mit Quelle und Prüfsumme,
Fassungen statt Überschreiben), STLB-Bau-Verweise ohne Inhalt, LV-Morph zum Umgliedern. Vorlagen
tragen keine Mengen und Preise.

### 0034 — Übergeordnete Positionen und Kostengruppen
Kostengruppen je Position. Die Bausteine für übergeordnete Positionen (Baustelleneinrichtung, Gerüst,
Stundenlohn) sind abgelöst: sie werden nicht mehr angeboten; ein Projekt, das sie hat, rechnet sie weiter.

### 0035 — Qualitätsprüfung, Normverweise, weitere Formate
Ein zusammengesetzter Prüfbericht (Struktur, Produkt, Text, Norm), nur berichtend; „nicht geprüft"
bleibt getrennt von „nichts gefunden". Formate werden nur gegen öffentliche Spezifikationen gebaut.

### 0036 — Post
E-Mails (.eml/.msg) aus einem Ordner werden zu **Vorschlägen** für Offene Punkte, Hinweise und
Grundlagen; nichts wird ohne Übernahme angewendet. Datenschutzfragen sind offen.

### 0037 — Produktmatrix und Recherche ohne Netz
Die Matrix ist eine Entscheidungsgrundlage, keine Entscheidung; jeder Wert mit Quelle; fehlend ist
„unklar". Die App recherchiert nicht selbst im Netz — Recherche kommt als Datei herein.

### ★ 0038 — Befehlsschicht und KI-Bausteine: KI schlägt nur vor
Eine Befehlsliste (`packages/befehle`) mit einer Tür für Menü, Tastatur, lokale Modelle und MCP.
Jeder Befehl ist eingestuft (lesen · vorschlagen · ändern) und hat eine KI-Regel (erlaubt · nur
Vorschlag · verboten). Was eine KI vorschlägt, kommt als **unbestätigter „KI-Vorschlag"** mit
Herkunft (Weg, Modell, Zeit) in eine Prüfliste; übernommen wird es nur durch einen Menschen, mit
einem Befehl, den keine KI aufrufen darf. Der Chat ist nur aktiv, wenn ein KI-Baustein im Ablauf
steht. Eine Auswertung misst, wie gut ein Modell die Befehle trifft. *Warum:* die Verantwortung für
eine Menge oder einen Text bleibt beim Planer; eine KI darf Arbeit abnehmen, aber keine
Entscheidung.

### 0039 — Der MCP-Helfer
Ein kleines lokales Node-Programm, über das Claude das Projekt liest und Vorschläge in eine
**getrennte Vorschlagsdatei** schreibt. *Warum:* ein fremder Prozess kann so die Projektdatei nie
beschädigen. Nicht Teil der Offline-Datei.

### 0040 — Weitere Module im Baukasten
Pläne, IFC-Ansicht, Vorlagen, Übergeordnet, Qualität, Produktmatrix, Post als lauffähige Bausteine,
nach einem festen Muster je Bereich (`packages/app-state/src/m3/`).

### 0041 — Terminplan als Excel-Mappe
Verknüpfte Mappe mit To-do-Liste und Gantt **ohne Makros** (Formeln und bedingte Formatierung);
VBA nur als optionale Beigabe zum Importieren. *Warum:* Makrodateien von außen sperrt die IT meist.

### 0042 — Der Wandler als Drehscheibe
Ein Baustein „Wandler" setzt zwischen Excel, CSV, PDF, GAEB, Word, IFC und JSON um.

## Bausteine, Austausch, Lizenz (0043–0050)

### ★ 0043 — Bausteine aus fertigen Teilen, ohne Programmieren
Bausteine entstehen **aus fertigen Teilen** (Filter, Regeln, Faktoren, Prüfungen) als Datei
`lvstudio-baustein/1`, ohne Programmieren. Eigene Bausteine mit Code nur, wenn du sie selbst baust
oder bewusst installierst. Das Format wird streng gelesen: ein unbekanntes Feld wird abgelehnt,
damit nichts mitreisen kann, was die Prüfseite nicht zeigt; `lv` als Ausgang ist verboten (ein
Baustein schreibt nie das LV). Wer eine Datei erhält, sieht vor dem Übernehmen eine Prüfseite.
*Warum:* Code, der mit den Rechten des Nutzers läuft, kann ein Büro nicht prüfen; aus Teilen gebaute
Bausteine schon.

### 0044 — Tipps
Ein Tippkatalog (`packages/tipps`): Hover-Tipps, Erstbesuch-Fenster, Hilfe. Jeder Tipp sagt, was
etwas tut **und was es nie tut**. Ein Test verlangt einen Tipp für jeden Baustein, jeden Workflow
und jeden Schritt.

### 0045 — (nicht vergeben)
Die Nummer wurde übersprungen; es gibt keine Entscheidung 0045.

### ★ 0046 — AVA-Datenaustausch
Ein eigenes Modul (`packages/ava-austausch`) für den Austausch mit dem AVA-Programm: ein
**Austauschprotokoll**, an das nur angehängt wird (jede Datei mit Richtung, Phase, Prüfsumme,
Empfänger, Anlass), Änderungen seit dem Versand, ein **Synchronstatus je Position**, eine
Prüfliste vor dem Versand, AVA-Profile mit einem Erfahrungsbuch und ein Austausch-Paket. Dieselbe
Datei zweimal in dieselbe Richtung wird mit Verweis auf den früheren Vorgang abgelehnt. *Warum:*
Export, Rückimport und Ablage allein sagen nicht, was an welche AVA ging, was zurückkam und wo jede
Position zwischen beiden steht.

### ★ 0047 — Positionsarten wie in der AVA
Positionsarten in drei Familien: mit Menge und Preis (Grundposition, Bedarf mit/ohne GP, Wahl
als Grund oder Alternative, Zulage zu einer Position), ohne Menge und Preis mit OZ
(Ausführungsbeschreibung — angezeigt als „—" mit Wort, nie als 0) und der Text (eine Art; in einer
GAEB-Datei ein Hinweistext). Eine Stelle beantwortet, welche Familie eine Art hat. Bedarf ohne GP und
Alternativen zählen nie zur Summe. Bedarf mit GP bildet seinen GP, zählt aber in der
Voreinstellung **nicht** zur Summe; Zulagen zählen — beides ist eine Projekteinstellung. Stundenlohn
ist keine eigene Art: der Planer macht Stundenlohnarbeiten zur Grund- oder Bedarfsposition. Die
Summe sagt in der Fußzeile, was enthalten ist und was nicht. *Warum:* AVA-Programme kennen diese
Arten; ein LV, das sie nicht abbilden kann, verliert auf der Rundreise Information. Die Arten werden
noch nicht in GAEB geschrieben — der Bericht nennt jede nicht geschriebene Art.

### ★ 0048 — LV aus der AVA zurückholen (Drei-Wege-Abgleich)
Wird ein LV in der AVA weiterbearbeitet und kommt zurück, wird es nicht als neues LV gelesen,
sondern **dreifach verglichen**: der versandte Stand (Basis, mit vollem Inhalt gespeichert), das
aktuelle LV in LV-Studio und das zurückgekommene LV. Je Position und Feld (OZ, Kurztext, Langtext,
Menge, Einheit, EP, Positionsart) entsteht ein Ergebnis: unverändert, nur in der AVA geändert
(→ Vorschlag), nur in LV-Studio geändert (bleibt), gleich geändert, Konflikt. Neue Positionen werden
als Vorschlag eingefügt, gelöschte **nie vorausgewählt**; ein Feld, das die Datei gar nicht trägt,
ist keine Änderung („Schweigen heißt nicht löschen"). Der Planer bestätigt Feld für Feld. *Warum:*
zwei Dokumente, die sich widersprechen, werden gemeldet, nie still zusammengeführt — sonst gingen
Handwerte, Mengenherkunft und Konflikte verloren. Welches System bei einem Konflikt vorausgewählt
wird, stellt das Büro ein; Voreinstellung: LV-Studio bis zum ersten Versand, danach die AVA —
LV-Studio ergänzt zunächst die AVA, statt sie zu ersetzen.

### 0049 — (abgelöst durch 0065)
Siehe 0065.

### 0050 — (abgelöst durch 0065)
Siehe 0065.

### 0051 — Preisdatenbank: die eigenen Preise, ohne Zusatzarbeit gesammelt (Entwurf)
Angebote aus dem Preisspiegel gehen nach jedem Lauf in eine **lokale Preisdatenbank** des Büros;
alte Vergaben lassen sich einmalig nachladen (X84/X86 oder der Preisspiegel einer anderen AVA als
Tabelle, mit einem LV daneben für die Texte). Jeder Preis behält seine Herkunft: Datei mit Prüfsumme,
Projekt, Gewerk, Bieter, Preisstand, Angebot oder Zuschlag. Gesucht wird **über Logik**: jedes Wort
muss vorkommen, eine Kennung wie T30 genau; Statistik je Einheit, nie über Einheiten hinweg;
Ausreißer als vorbelegtes Plausibilitätsband („auffällig", nie „überhöht"). Synonyme und Preisindex
liefert LV-Studio **leer** mit. Der Preisspiegel bekommt Mittelwert, Ausreißer und einen Druck
„wie aus der AVA gewohnt" oder in eigener Gestaltung.
*Warum:* Ein Preis ohne Herkunft ist eine Zahl, die niemand gewichten kann; eine Suche, die T90 für
T30 hält, ist schlimmer als keine. Eine KI soll nur die Suchfelder vorschlagen, die der Planer
sieht — nie selbst Preise auswählen. Beispielpreise landen nie in der eigenen Datenbank.

### 0053 — Formblätter: eine Datenliste speist die Formblätter einer Vergabe
Die Angaben einer Vergabe stehen **einmal** in der Datenliste: die Projektangaben je Gewerk, was
LV-Studio aus dem LV ableitet (Kostenschätzung nach der Summenregel, Positionen, Titel — leer mit
Grund, nie 0) und eigene Felder des Büros. Jedes Formblatt nennt je Feld seine Quelle; ausfüllbare
PDFs des Büros werden gelesen (Zuordnungen nur **vorgeschlagen**, bis jemand sie bestätigt) und lokal
ausgefüllt, ohne die Originaldatei zu verändern (angehängtes PDF-Update). Eine Prüfliste je Vergabe
schlägt vollständige Formblätter zum Abhaken vor; abgehakt wird von Hand, und ein später geänderter
Wert wird gemeldet. LV-Studio liefert **keine amtlichen Formblätter** mit, die Beispiele sind fiktiv.
*Warum:* Dieselbe Vergabenummer zehnmal zu tippen ist die Fehlerquelle; ein Formular aus dem
Gedächtnis, das wie ein amtliches aussieht, würde für vollständig gehalten.

### 0054 — Anschluss an bauablauf-4d: Bauteil → Position → Vorgang
Eine Mengenzeile kann ihr Modellbauteil nennen (IFC-GlobalId), dazu Bauabschnitt und Merkmale. Ein
anderes Werkzeug übergibt Positionen samt Mengenzeilen als Datei `lvstudio-positionen/1`; der
Baustein „Positionen aus Datei" führt sie durch den normalen Abgleich, Handwerte und Sperren
bleiben. Zurück liest es das LV als `lvstudio-lv/1` (Kommandozeile `lv-export`): Los, OZ, Menge
(leer statt 0), Auftragspreis aus X86 oder gewähltem X84, die vom Planer **entschiedene**
Kostengruppe. Der GAEB-Import behält das Los. Property Sets `LVS_Bauteil`, `LVS_Zuordnung`,
`LVS_Raum`. Die Kostengruppen-Tabelle kennt Bedingungen je Bauteil (Bauteiltyp, außen/innen,
tragend); eine fehlende Angabe ergibt „unklar“, nie „nein“. Die Regeldatei `lvstudio-kg-regeln/1`
trägt Prüffälle, die beide Projekte rechnen; ein Beispiel bleibt gekennzeichnet, bis der Planer es
übernimmt. *Warum:* Für 4D braucht es eine Kette vom Bauteil bis zur Woche, und über GAEB geht die
Aufschlüsselung je Bauteil verloren; ein Vorschlag darf dabei nie wie eine Entscheidung aussehen.

### 0055 — Gemeinsame Teile der Oberfläche
Ein Bildschirm wird einmal gebaut (`apps/gemeinsam`) und von jeder Ansicht in deren eigener
Gestaltung gezeigt: Bedienelemente, Texte und Klassen kommen von der Ansicht, die Ansicht ordnet die
Teile an. Neue Bildschirme entstehen nur dort. *Warum:* eine Funktion soll die Oberfläche nur
einmal kosten; weitere Ansichten brauchen nur ihre Gestaltung.

### 0056 — Bauphase
Nach der Vergabe in LV-Studio selbst: Auftrags-LV, Aufmaß nach REB-VB 23.003 (DA11, freie Schreibweise
FN 91), Aufmaßprüfung, Nachträge mit Prüfung, Rechnungsprüfung und Kostenverfolgung über alle
Vergaben (`packages/abrechnung`; der Workflow „Abrechnung“ je Gewerk in der Phase Bau). Das LV wird
nie geschrieben; Prüfungen melden, Entscheidungen trägt der Planer mit Grund ein. *Warum:* Kleinere
Büros sollen ohne AVA auskommen können, und die Mengen mit Herkunft reichen bis in die Abrechnung.

### 0057 — Anschluss an Bauablauf-Studio: Preise hin, Termine zurück, Soll-Ist
Ausgetauscht wird nur über Dateien mit Version, nie über die Projektdatei des anderen. `lvstudio-lv/1`
trägt optionale Felder (Auftrag, Auftragspreis aus dem Auftrags-LV, Anteil je Mengenzeile);
`bauablauf-plan/1` wird wie ein Bauzeitenplan gelesen. *Warum:* Bauablauf-Studio beantwortet „wann
wird was gebaut", LV-Studio „was ist vergeben, zu welchem Preis, was wird abgerechnet".

### 0058 — Knotenmodell: Baustein, Workflow, Phase
Ein Projekt hat Phasen (LV-Erstellung, Vergabe, Bau, projektweit), je Gewerk Workflows aus
Bausteinen; Bausteine gehören zu Familien nach ihrer Datenstruktur, und jeder gibt aus, was seine
Familie ist. Ein Teil eines Workflows lässt sich zu einem Workflow-Knoten zusammenklappen und von
innen bearbeiten; Knotenpositionen gehören zum Workflow. PDF-, GAEB- und IFC-Dateien gehen per
Kabel; der Ausgang ist das „Out“ eines Workflows auf jeder Ebene. Die Vergabe beginnt mit dem
Preisspiegel und gibt den Auftrag als Ausgang an die Abrechnung des Gewerks weiter; übernommen wird
auf Klick, ein geänderter Auftrag wird gemeldet. Dazu gehören die **Palette** für Workflows und
Phasen (Datei `lvstudio-palette/1`), Phasen anlegen, umbenennen, umsortieren und leere entfernen,
die **Baukasten-Übersicht** je Familie, der **Zustand am Knoten** (⊗ Fehler, ! zu prüfen, immer mit
Wort) aus einer reinen Funktion und **Ein- und Ausgabe-Bausteine** je Datenart, die erst auf Klick
schreiben. *Warum:* Modul, Baustein, Werkzeug und Phase gingen sonst durcheinander, und Vergabe und
Bau brauchen einen Platz.

### 0061 — Anschluss an Bauablauf-Studio übernommen
Lose, Soll- und Ist-Termine, Leistungsstand und „Frühester Beginn" aus Bauablauf-Studio, nur über
Dateien. Ein abweichender Kalender wird gemeldet, nie übernommen; der Leistungsstand steht neben dem
Auftrags-LV und wird nie zur LV-Menge. *Warum:* Was der andere geschrieben hat, ist eine Meldung,
keine Anweisung.

### 0062 — Vorlauf je Gewerk
Eine Tabelle in den eigenen Einstellungen, außerhalb der Projekte, optional aufgeschlüsselt; LV-Studio
liefert keinen Wert mit. Das Projekt hält den übernommenen Stand fest, eine spätere Änderung der
Tabelle wird angezeigt, nicht still übernommen. *Warum:* Der Vorlauf wiederholt sich von Projekt zu
Projekt, ist aber die Erfahrung des Büros.

### 0063 — Preise prüfen, indexieren, nachvollziehen
Ein fehlender Preis ist eine Warnung und wird nicht gereiht; ein Ersatzpreis nur auf Nachfrage und nur
zur Prüfung der Reihenfolge. Baupreisindex nur aus der Datei, die der Planer selbst lädt. Der
Lebenslauf der Preisermittlung bleibt im Projekt und wird nie exportiert. Die Preisdatenbank hält
mehrere Indexreihen (`lvstudio-preisdatenbank/2`); welche gilt, entscheidet eine Kette (Projekt ·
Gewerk → eigene Einstellung · Gewerk → Projekt → eigener Standard), und jeder indexierte Preis nennt
seine Reihe. Der Baustein „In Preisdatenbank übernehmen" legt Preise unindexiert ab; indexiert wird
beim Lesen. *Warum:* Ein erfundener Preis würde die Wertung entscheiden, ohne dass es jemand merkt.

### 0064 — Lebenslauf über Export und Reimport
Rückimport, Preisspiegel und Rücklauf finden umnummerierte Positionen über den Kurztext wieder, als
Vorschlag zum Bestätigen; Gleichstände werden gemeldet, nicht geraten. *Warum:* Eine AVA nummeriert
um, und der Lebenslauf einer Position darf daran nicht abreißen.

### ★ 0065 — Frei und offen: AGPL-3.0-or-later, eine Fassung
LV-Studio steht unter der **GNU Affero General Public License, Version 3 oder später**
(AGPL-3.0-or-later) — das ganze Repository: App, Wandler, PDF-Werkzeug und alle Pakete. `LICENSE`
ist der unveränderte Text der GNU AGPL v3. Dazu kommen **zusätzliche Bedingungen nach § 7** (in
`NOTICE`): Der Hinweis „Beruht auf LV-Studio von learnbymaking (learnbymaking.com)“ bleibt in den
„Appropriate Legal Notices“ jeder abgeleiteten Fassung erhalten (§ 7 Abs. 2 lit. b), und Name und
Zeichen sind nicht mitlizenziert (lit. e). Copyright: „© 2026 die Mitwirkenden von
learnbymaking.com“, ohne Personennamen. Es gibt **eine Fassung** für alle (`lv-studio.html`), nichts
ist gesperrt. Jede App zeigt eine Info-Ansicht („Über“, gemeinsamer Teil
`apps/gemeinsam/src/about.tsx`) mit Name, Version, Copyright, dem Hinweis nach § 7, der Lizenz ohne
Gewährleistung und dem Ort des Quellcodes (§ 13). *Warum:* Die AGPL sorgt dafür, dass
Verbesserungen offen bleiben, auch wenn jemand LV-Studio als Dienst anbietet; der Hinweis nach § 7
hält die Herkunft sichtbar. Apache-2.0, MIT, BSD und ISC der mitgelieferten Pakete sind mit
(A)GPL-3.0 verträglich (`node scripts/lizenzen.mjs` prüft das).

## Oberfläche und Beta (0066–0069)

### 0066 — Eine Oberfläche
Es gibt eine Oberfläche (`apps/frame`): oben eine Leiste mit einer Karteikarte je Workflow, links und
rechts Leisten mit den Fenstern (Workflow, Dateien, Offene Punkte, Eigenschaften …); Fenster für den
Workflow, Fahrplan, Baukasten und Eigenschaften, die an einer Seite andocken oder frei schweben; in der
Mitte das LV-Raster. Weitere Ansichten folgen; die gemeinsame Engine und die gemeinsamen Teile (0055) bleiben.
*Warum:* Ein Kern, eine Oberfläche; eine Gestaltung ist nur Aussehen.

### ★ 0067 — Ein Graph je Gewerk, Workflows als Knoten
Die LV-Erstellung eines Gewerks ist **ein** Graph. Ihre Workflows (Planung auswerten, Positionen,
Mengen, Texte, LV zusammenstellen, Preise, Ausgabe …) sind Workflow-Knoten darin, jeder mit einem
eigenen Graph innen und neutralen Anschlüssen IN und OUT, deren Stecker die Datenart vom ersten
Kabel übernehmen. Ein Gewerk kann mehrere LVs zusammenstellen (Teil-LVs und Haupt-LV); seit 0072
führt jeder LV-Baustein seine eigenen Eingaben von Hand. Fahrplan und Projektebene lesen dasselbe Modell. *Warum:*
Getrennte Workflows für Mengen, Texte und Preise desselben Gewerks ohne gemeinsamen Graph verbergen,
was zwischen ihnen fließt. In einem Graph steht der Datenfluss an einer Stelle, und jede Ansicht
zeigt denselben.

### ★ 0068 — Laden rechnet nicht von selbst
Wird eine Eingabe geladen (Raumliste, Türliste, eine Datei an einem Baustein), laufen nur die
Bausteine, die sie lesen. Alles dahinter steht auf „nicht aktuell“ (Zeichen ↻), bis der Planer
aktualisiert, einzeln oder mit „alle aktualisieren“. Das LV, seine Eingaben von Hand und das Protokoll
bleiben bis dahin, wie sie sind. Beim Öffnen eines Projekts wird nichts neu gerechnet, was nicht
geladen wurde. Wer ein LV exportiert, das nicht aktuell ist, wird einmal gefragt. Änderungen am LV
selbst, an Einstellungen, Regelwerten und Einheiten rechnen weiter sofort. *Warum:* Ganze Workflows
werden von Hand aktualisiert. Ein LV, das nach dem Laden still neu rechnet, zeigt nicht, was sich
geändert hat.

### ★ 0069 — Der Zuschnitt der Beta: „in Vorbereitung“ statt halb fertig
In der Beta ist nichts erreichbar, ohne zu funktionieren. Eine Tabelle neben dem Katalog
(`packages/workflow/src/beta.ts`) sagt für jeden Baustein, ob er in der Beta ist. Was nicht drin ist,
steht im Baukasten grau mit „in Vorbereitung“ und wird nicht angeboten: in der Beta 0.1.0 IFC-Modelle
und die BIM-Prüfung, Vergabe und Abrechnung, der AVA-Datenaustausch, die KI-Bausteine, die Palette,
das Erstellen eigener Bausteine in der App und die Bausteine, die noch keine eigene Seite haben. Ein
Projekt, das einen solchen Baustein schon enthält, behält ihn, und er rechnet wie bisher. Es gibt eine
Oberfläche (0066). Als Beispiele liegen die Kita Lerchenbühl und die Realschule Am Kiebitzhang
bei; die übrigen Beispiele bleiben im Repository für die Tests. *Warum:* Ein Knopf, der nichts tut
oder ein halbes Ergebnis liefert, kostet mehr Vertrauen als einer, der ehrlich sagt, dass er noch
kommt.

## Gliederung (0070)

### ★ 0070 — Gliederung in bis zu vier Ebenen; Dateien der Beta 0.2 werden nicht migriert
Ein LV hat bis zu vier Gliederungsebenen, ohne Namen je Ebene. Ein Gliederungspunkt hält entweder
Gliederungspunkte oder Positionen, dazu Texte; ein Text neben Gliederungspunkten hat keine OZ. Das Los
ist keine Sache für sich, sondern die oberste Ebene; eine OZ ohne Los bekommt keins dazu. Die feste OZ
entfällt (0025). Das Projektformat steigt auf `gbn/23` und `lvstudio/8`; Dateien der Beta 0.2
(`lvstudio/7`, `gbn/22`) werden auf Entscheidung der Maintainerin (9. Dezember 2026) **nicht
migriert**, sondern mit einem deutschen Satz abgelehnt, mit Test. Für diesen Schnitt tritt die
Ablehnung an die Stelle der Migration, die die Invariante „Projektformat ist versioniert“ sonst
verlangt. *Warum:* Es gibt keine
Projekte der Beta 0.2, die weiterleben müssen, und eine Migration hätte raten müssen, wohin ein Los
und eine feste Nummer gehören.

## Stände (0071)

### 0071 — Stände des LV; Dateien vor `gbn/24` werden nicht migriert
Der Hauptbaustein führt Stände: das LV eines LV-Bausteins, wie es zu einem Zeitpunkt war, bei jedem
„LV ausgeben“ und von Hand („Stand sichern“, mit Namen). Ein Stand wird nie geändert; man kann ihn
ansehen und zwei vergleichen. Das LV zeigt, was sich seit dem letzten Stand geändert hat, gepaart über
den Schlüssel der Position mit dem einen Vergleich zweier LVs (`compareLv`). Stände gehören zum
LV-Baustein (Report-Id), nicht zur Art. Ein Stand hält nur, was das Haus verlässt (Gliederung, Texte,
je Position Schlüssel, OZ, Texte, Menge, Einheit, EP), nicht die Herleitung. Das Format steigt auf
`gbn/24` und `lvstudio/9`; `lvstudio/8` und `gbn/23` werden mit einem deutschen Satz abgelehnt, nicht
migriert (Maintainerin, 9. Dezember 2026).
*Warum:* Ohne Stände sieht niemand, was sich seit dem Versand geändert hat.

## Teil-LVs (0072)

### 0072 — Teil-LVs: jeder LV-Baustein ist ein Hauptbaustein
Jeder LV-Baustein führt seine eigene Handarbeit, auch ein Teil-LV (im Projekt nach Report-Id,
`Project.lvLayers`); welches das Haupt-LV ist, sagt `mainLvBlock`. Bekommt ein LV-Baustein die LVs von
zwei oder mehr anderen, steht jedes Teil-LV unter einem eigenen Gliederungspunkt der obersten Ebene, nach
ihm benannt; eines mit vier Ebenen wird gemeldet und nicht übernommen, nie abgeschnitten. Was im Teil-LV
von Hand geändert wurde, kommt als Quellwert an; dieselbe Stelle im Gesamt-LV von Hand anders ist ein
Konflikt, den die Planerin je Position entscheidet (Maintainerin, 9. Dezember 2026).
*Warum:* Handarbeit geht in keiner Richtung
stillschweigend verloren.

---

## Begriffe

- **Workflow** — ein Arbeitsstrang einer Vergabeeinheit (z. B. Mengen); er hält Bausteine, nie einen
  anderen Workflow.
- **Baustein** — ein Arbeitsschritt mit Ein- und Ausgängen im Baukasten.
- **Art** — was ein Baustein mit seinen Daten tut: Übersetzer, Hauptbaustein, Ausgabe oder Ansicht;
  Eingang, Ausgang und der Workflow als Knoten sind Strukturbausteine.
- **Vorschlag** (`PositionProposal`) — was ein Modul liefert; ins LV kommt er erst über `packages/core`.
- **vorbelegt** — ein mitgelieferter Platzhalterwert, kein Normwert, vom Planer zu bestätigen.
- **default · eigene · projekt** — die drei Ebenen der Einstellungen, im Satz
  „Default-Einstellungen“, „eigene Einstellungen“, „Projekteinstellungen“. Das Etikett an einem Wert
  sagt, aus welcher Ebene er kommt (Kennungen `vorbelegt`, `eigene`, `planer`).
- **Palette** — Workflows und Phasen außerhalb eines Projekts, zum Wiedereinsetzen und Weitergeben.
- **Referenz-LV** — ein anderes LV, daneben oder im eigenen Fenster, nur zum Lesen.
