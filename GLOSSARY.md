# LV-Studio

The language of LV-Studio: a kit of blocks that a planner plugs into workflows to turn plans,
lists and models into a Leistungsverzeichnis. Terms are German, as the planner reads them.

## Language

### Blocks and the catalogue

**Baustein**:
One working step with inputs and outputs that the planner plugs into a Workflow. For the planner
there are only Bausteine and Workflows: a Workflow node inside the LV-Erstellung is a Baustein too.
_Avoid_: Modul, Station (in the interface; `station` stays a name in the code)

**Katalog**:
The list of all Bausteine that LV-Studio ships, as shown in the window „Baustein einfügen“.
_Avoid_: Baukasten (for the list)

**Baukasten**:
The place where the planner plugs Bausteine into a Workflow.
_Avoid_: Katalog (for the place)

**Datenart**:
What flows along one Kabel, for example a Liste, Positionen or an LV.
_Avoid_: Stecker, Port, Typ

**Dokument**:
The Datenart of every PDF, a plan as well as a printed LV. The Kabel does not ask which it is; the
Übersetzer that reads it says when it finds nothing that fits. Its Familie is „Pläne und Dokumente“
(PLN).
_Avoid_: Plan, PDF or Register as a Datenart of their own

**BIM-Modell**:
The Familie (BIM) of the Bausteine that give out a building model read from IFC; their Datenart is
the Modell.
_Avoid_: Modell or IFC as the name of the Familie

**Familie**:
All Bausteine that give out the same Datenart. A Baustein belongs to the Familie of what it
gives out, never of what it reads.
_Avoid_: Gruppe, Kategorie, Datenart (for the group of Bausteine)

**Art** (of a Baustein):
What a Baustein does with its data: Übersetzer, Hauptbaustein, Ausgabe or Ansicht; Eingang,
Ausgang and the Workflow as a node are Strukturbausteine. Each Art has its sign, the same in the
Baukasten, on the Fahrplan and in its legend: ◇ Übersetzer, □ Hauptbaustein, ■ Ausgabe, △ Ansicht,
○ Strukturbaustein. The sign never stands alone: „Eigenschaften“ names the Art in words.
_Avoid_: Bausteinart, Rolle, Typ, Filter, Erzeuger

**Übersetzer**:
A Baustein where the planner decides how what goes in becomes what comes out, whether the
Datenart stays the same or changes. A check is an Übersetzer that gives out Befunde.
_Avoid_: Filter, Umwandler

**Hauptbaustein**:
A Baustein that holds the planner's own work: the planner edits the data itself there, and a
new run never overwrites that work. It is what a Workflow leads up to: the LV, and the
Vorbemerkungen and the Projektbeschreibung (NE12.5), whose page is their text in the Texteditor.
_Avoid_: Arbeitsbaustein, Hauptstation

**Ausgabe**:
A Baustein that writes files and passes nothing on. The LV has one: „LV ausgeben“, whose formats
(GAEB X81/X82/X83, PDF, Excel, CSV, Word, lvstudio-lv/1) the planner ticks; each ticked format is
one result file. It takes an LV only; a table becomes GAEB in the Wandler.
_Avoid_: GAEB schreiben, PDF schreiben, Tabelle schreiben or Austausch schreiben as Bausteine of
their own

**Ansicht**:
A Baustein that shows its data and passes nothing on.

**Baustein mit Oberfläche**:
A Baustein whose page is a surface the planner works in by hand (the LV, „Listen → Positionen“,
the Mengenfächer, the Preisspiegel, the AVA-Rückimport); in the Baukasten it carries „Oberfläche
öffnen“. Not an Art: such a Baustein is an Übersetzer or a Hauptbaustein like any other.
_Avoid_: Arbeitsbaustein, Arbeit (as a group of Bausteine)

**Bausteinseite**:
The page of a Baustein in the middle, built by one rule (NE7): its steps on top; left „Was ankommt“ (what
arrived at each input in the last run, or in words that nothing did) and the planner's choice; right „Was
hinausgeht“, in the form the next Baustein gets it (a Liste as a table, Positionen with their source, an LV as
the grid, Befunde as a list), with its result files. Missing input is said as missing, never as an empty
result. Rare settings and the help stand in „Eigenschaften“.
_Avoid_: Stationsansicht, Station (in the interface)

**Umwandeln**:
Changing only the form of data, with no decision by the planner. A Werkzeug or a shared
function does it, never a Baustein.
_Avoid_: Umwandler (as an Art of Baustein)

**Rechenweg**:
The way a quantity is worked out. Two Bausteine calculate the same when they share the
Rechenweg and differ only in their values.

**Gewerk**:
A named set of settings that an Übersetzer calculates with: rule values, offered areas and
lengths, text templates. It is a property of the Baustein, never a Baustein of its own.
_Avoid_: Gewerk (for the level of the project: that is the Vergabeeinheit)

**Vergabeeinheit**:
What is tendered as one LV; the level of the project that holds the Workflows. It can bundle
several Gewerke.
_Avoid_: Gewerk

**Strukturbaustein**:
A Baustein that orders a Workflow and carries no Datenart of its own: Eingang, Ausgang and the
Workflow as a node. Strukturbausteine belong to no Familie.

**Eingang** (IN):
Where everything enters a Workflow. Each of its plugs has exactly one source: a file of the
Ablage, or an Ausgang of another Workflow of the same Vergabeeinheit or of a project-wide
Workflow. It is the only place where files are loaded. The file decides its Datenart: a table
(xlsx, CSV) is a Liste, an IFC file a Modell, a GAEB file an LV, a PDF a Dokument; only a file with
its own identifier brings its own (`bauablauf-plan/1` Termine, `lvstudio-positionen/1` Positionen).
On a Workflow's page the planner chooses its inputs without the Baukasten; the choice is a wire.
_Avoid_: Ladebaustein, Quelle (as a Baustein); „LV lesen“, „Modell lesen“, „Termine lesen“ or
„Positionen aus Datei“ as Bausteine of their own

**Rolle** (of a plug of IN):
What the file or the cable at a plug of an Eingang is for, chosen by the planner from four words:
**Ausschreibung** (the LV that goes out to tender), **Angebot** (an offer that came back), **Vorlage** (a
template positions are taken from) and **Vergleich** (the other side of a comparison). A plug may have
none. The Rolle is never guessed, least of all from a file name: a GAEB file is an LV whatever it holds,
and only its plug's Rolle says whether it is the tendered LV or an offer. A Baustein may ask for a Rolle at
an input (the Preisspiegel takes Ausschreibung and Angebot); a wire whose Rolle does not fit is refused
with the reason and where to set it. Shown in words at the plug in the Baukasten and set in „Eigenschaften“
of IN or among a Workflow's inputs. A plug's Rolle is not a Baustein's Art.
_Avoid_: Art, Typ (for a plug); „Rolle“ for what a Baustein does (that is its Art)

**Ausgang** (OUT):
Where the results of a Workflow lie ready, as files and as sources for the Eingänge of other
Workflows.

**Ablage**:
The one store of all files of a project. An Eingang points to a file of the Ablage; a file
loaded at an Eingang goes into the Ablage. The window „Dateien“ shows it as one list.
_Avoid_: „Im Projekt“ as a second list of files

### Levels

**Projekt**, **Vergabeeinheit**, **Workflow**, **Baustein**:
The four levels, each holding the next. The graph of a Vergabeeinheit has its Workflows as
nodes; a Workflow holds Bausteine and never another Workflow.

**LV-Erstellung** (of a Vergabeeinheit):
The graph of a Vergabeeinheit that holds its Workflows (the tabs); on screen named „LV-Erstellung“ and the
Vergabeeinheit's name, never a „Workflow“ (in the code the LV track, `isLvTrack`).
_Avoid_: Workflow (for it)

**Ohne Workflow**:
Bausteine that stand in the graph of a Vergabeeinheit beside its Workflows, in none of them. The
window „Workflow“ lists them as a group of their own after the Workflows; a click opens the
Baukasten on that level with the Baustein chosen.
_Avoid_: Außerhalb der Workflows

**Fertiger Workflow**:
A Workflow LV-Studio ships ready to add, to show what the Bausteine can do („Räume → Bodenbelag-LV“,
„Türliste → Positionen“, „Modell → Positionen“, „Gedrucktes LV übernehmen“, „Preise schätzen“, „Angebote
vergleichen“, „Prüfen vor dem Versand“, „Lese-LV einarbeiten“). The plus
offers them at any time under „Fertige Workflows“, beside „Leerer Workflow …“ (a name, only IN and OUT).
One goes into the Vergabeeinheit as a Workflow of its own, only with Bausteine one can insert today and
wired to nothing outside; what comes in at its IN the planner chooses. Not one of the seven Workflows a
new Vergabeeinheit starts with.
_Avoid_: Default-Workflow, Standard-Workflow, Vorlage, Beispiel-Workflow (in the interface)

**Ablauf** (sorting of the window „Workflow“):
The Bausteine of the open Workflow in the order the run takes them, from IN to OUT. The other
sorting of that window is by Art; each Baustein carries the sign of its Art in both.
_Avoid_: Reihenfolge, Datenart (as a sorting of that window); Eingang, übersetzt, Arbeit, Ausgabe
as groups of Bausteine (the old station groups: what a Baustein is, is its Art)

**Werkzeug**:
A program of its own inside LV-Studio (Wandler, PDF-Werkzeug) that works on files without a
Workflow. A Baustein may open a Werkzeug as its surface; a Werkzeug is never in the Katalog.
Both stand in the right rail, and each also ships as a file of its own (`pdf-werkzeug.html`,
`wandler.html`) with the same surface. The Wandler also turns a table into GAEB. The old Baustein
„Wandler“ (WDL) is retired („wird nicht mehr angeboten“): an older project keeps it and it
still runs, but it is offered nowhere.
_Avoid_: Baustein (for the Wandler or the PDF-Werkzeug)

**Markierung**:
What the planner draws on a PDF in the PDF-Werkzeug: a length, polyline, area, count or angle (with a quantity once
the page is calibrated; uncalibrated the quantity is missing, never 0), or a text, cloud, callout or stamp. It has a
Betreff, an Ebene, a status (offen, geprüft, Frage) and may name an OZ. It is not a Position and never writes the LV.
_Avoid_: Markup (in German texts)

**Kommentar**:
A remark on a text PDF in the PDF-Werkzeug: a highlighted, underlined or struck passage, a note or free text, with a
running number, the person's Kürzel, a day, a status (offen, erledigt) and replies.

**Markierungsdatei**:
The file `<PDF-Name>.markierungen.json` (`lvstudio-markierungen`) that keeps a PDF's Markierungen, calibrations
and Kommentare beside the PDF. It is not the project file; LV-Studio keeps them for the session only.

**Umwandlung**:
One conversion in the Wandler: a source file, a target format and what writing gave (the file, the report).
Each Umwandlung is a tab; „Zuletzt“ lists those handed out in this session.

**Eigene Einstellungen**:
What holds for every project of the office, not for one: the Vorlagenbibliothek, the eigene
Regelsatz, the Bauteilvorgaben and the Preisdatenbank. They are kept outside the project and are
never in the Katalog; Bausteine read them (Übernehmen chooses templates from the Vorlagenbibliothek,
„In Preisdatenbank übernehmen“ writes into the Preisdatenbank). What belongs to the planner rather
than to the program's standard or to one project is „eigen“ on the surface: eigene Vorlage, eigener
Standard, eigene Bausteine, „Eigenes Logo“ (Einstellungen → Benutzerdefiniert, the logo and text at
the foot of the left rail, the same in LV-Studio, Wandler and PDF-Werkzeug; maintainer, 14.12.2026).
_Avoid_: Baustein (for the Vorlagenbibliothek, the Regelsatz or the Bauteilvorgaben); Büro, Büro-Ebene,
Bürovorlage, Bürostandard, Büro-Logo (for this level or the planner's own things; „Büro“ stays where it
is a real thing: a room, a building, a fictional firm; the firm that draws up the LV is the „Ersteller“,
not „Aufstellendes Büro“)

**nicht gespeichert**:
The project has work that is not in its file yet: a change of an LV or of the project level (a
Gewerk, a phase, an Offener Punkt, a date, the Ablage). The browser then asks before the page is
reloaded or closed, and the Sicherung is written.
_Avoid_: ungesichert, dirty

**Sicherung (in diesem Browser)**:
The whole project as its file would be written, kept in this browser while it is nicht gespeichert
and forgotten when it is saved. After a reload the start page offers it once: „Wiederherstellen“
opens it, nicht gespeichert; „Verwerfen“ forgets it. Not a backup in `90_Sicherungen` of the
project folder, which a save writes.
_Avoid_: Autosave, Zwischenspeicher

### Lists

**Liste**:
Rows with named columns, of any content: rooms, doors, components, products, costs or anything
else, with its Listenart. Every table on a Kabel is one; a Baustein behind it reads the
standard columns it needs and names a column that is missing or of the wrong Spaltenart. Also the
Baustein „Liste“ that reads a spreadsheet into one; „Modell → Liste“ reads one from an IFC model,
its rows Räume, Türen or the Bauteile of one IFC class, as the planner chooses. „Kostengruppen
DIN 276“ hands on a Liste of Kosten too, one row per position with its KG; it is an assignment,
never read as a Kostenberechnung.
_Avoid_: Elementliste, Tabelle, Raumliste or Türliste as a Datenart of their own; IFC → Tabelle,
Informationsauswertung or IFC-Raumdaten as Bausteine of their own

**Listenart**:
What the rows of a Liste are (Räume, Türen, Bauteile, Produkte, Kosten, Termine, andere). It only
chooses which standard columns are suggested; it is not a Datenart.

**Spaltenart**:
What the values of a column of a Liste are: Text, Zahl (with its Einheit, read from the heading,
never from the values) or ja/nein. The program proposes it, the planner confirms it.
_Avoid_: Typ, Format (for a column)

**Positionsfächer**:
The view in which the planner decides, column by column, how the rows of a Liste become
positions, and sees at once how many positions result.

**Legende**:
What the abbreviations in one column of a Liste mean („KAU“ = Kautschuk): filled by the planner in the
Baustein „Liste“, beside the column's values with their count, kept with that Liste and reusable from the
Vorlagenbibliothek of the own settings. It never changes a value; only a Positionsvorlage's field
„ausgeschrieben“ writes the full word, and a value it does not know is written as it stands and reported.
Upper and lower case count as one. In the interface always with its column („Legende einer Spalte“,
„Legende der Spalte „Belag““), so it is never mistaken for the Legende des Fahrplans, which explains the
signs of the Arten.
_Avoid_: Abkürzungsverzeichnis, Schlüssel, Mapping, Übersetzungstabelle

**Platzhalter**:
A place in a text that takes a value from elsewhere: a named column of a Liste or the OZ of
another position. The planner sees it as a named field and never types a notation for it.

**Feld**:
A named value of the project in a text (Projektname, Auftraggeber, Termine, the one-line
Projektangaben): set in the Texteditor by marking words and choosing it in „Feld einsetzen“, shown
as a chip with the value it has now, and written with that value whenever the text is shown or
written. A Feld without a value reads „… fehlt“, never as empty text. In a Positionsvorlage a Feld
names a column of the Liste (a Platzhalter).
_Avoid_: Variable, Serienbrieffeld, `{Platzhalter}` typed by hand

**Texteditor**:
The one editor of every text that opens as a page (a Text in the LV, the Vorbemerkungen, the
Projektbeschreibung): paragraphs, fett, Aufzählung and nummerierte Liste in three levels, Felder and
in the LV the Bezug auf eine Position, as far as GAEB carries them. Our own small editor, no library.
_Avoid_: Word, Rich-Text-Editor

**Messliste**:
An empty Liste that says which values must be found for a set of positions. It never takes
values in; it is filled by hand or by Übersetzer and comes back as a Liste.
_Avoid_: Aufmaßvorlage

### Positions

**Gliederungspunkt**:
A heading of the LV on one of up to four levels. It holds either Gliederungspunkte or positions,
and texts beside them. Its OZ is its key (`1.02`); a Los is simply a Gliederungspunkt of the top
level.
_Avoid_: Titel, Untertitel, Los, Bereich, Abschnitt (as names of a level)

**Gliederung**:
All Gliederungspunkte of an LV and the texts beside them, in their order. All positions of an LV
should stand on the same level (10.12.2026); where they do not, the app says so in one sentence
(„Die Gliederung ist nicht überall gleich tief …“, `unevenOutline`) and changes nothing.

**Text**:
The one kind of text in an LV (10.12.2026): words only, no quantity, no price. It stands beside
Gliederungspunkte or at the start of the LV (`Project.outlineTexts`, without OZ), or between positions
(a position of the kind `text`, with an OZ in LV-Studio; its first line is its Kurztext, the rest its
Langtext). For the planner both are „Text“, on screen, in messages, in the report of „LV ausgeben“ and
in the printed PDF. Every text opens as a page in the middle and is written there (plain text,
paragraphs separated by an empty line). Dragged among positions it becomes a text between positions; one
of the planner's own, without Prüfmarke, goes back beside Gliederungspunkte. In a GAEB file every text is
a Hinweistext (`Remark`), without OZ; read back between positions, it gets the number an insert between
its neighbours would get.
_Avoid_: Hinweistext, Vortext, Dokument, Vorbemerkung, Titeltext (in the interface, as the name of a
text); Hinweistext stays the GAEB term for `Remark`

**Hinweistext**:
The GAEB term for `Remark` (XSD `tgRemark`): how every Text goes into a GAEB file. Not a word of the
interface: there it is a Text.

**Vorschlag**:
A position as a Baustein delivers it, with its source and calculation path, before the LV takes it.
_Avoid_: Positionsvorschlag (as a Familie name)

**Position**:
A position as it stands in the LV.

**Stand** (of an LV):
The LV of one LV Baustein as it was at a moment, kept in the project: taken at every „LV ausgeben“
(the state that leaves the house) and by hand with a name („Stand sichern“). A Stand is never changed;
the planner looks at one or compares two. The LV shows what changed since its last Stand, per
position by its key: „neu“ (not in the Stand, „nicht im Stand“), „geändert“ with the values, or no
longer in the LV. It holds what leaves the house (outline, texts, per position OZ, texts, quantity,
unit, EP), not how it came about (decision 0071). The loaded versions of an input are the Stände of a
source, a different thing.
_Avoid_: Version, Snapshot, Revision (for a Stand of the LV)

**Haupt-LV**:
The LV of the LV Baustein that a Vergabeeinheit's LV-Erstellung leads up to (`mainLvBlock()` answers
which); the one that goes out.

**Teil-LV**:
The LV of any other LV Baustein. Every LV Baustein is a Hauptbaustein: a Teil-LV keeps its own work by
hand and its own Stände. When an LV Baustein takes the LVs of two or more Teil-LVs, each stands there
under a Gliederungspunkt of its own on the top level, named after it, with its outline below; what was
changed by hand in the Teil-LV arrives there as the source value, and where the receiving LV holds its own
value by hand, the planner decides the conflict per position. A Teil-LV with four levels is reported and
not joined (an LV has at most four).
_Avoid_: Los, LV-Teil, Unter-LV

**Zulage**:
A position for a differing execution of a base position, with its own count and a reference to
that base position.

**Bezugsposition**:
The position another one refers to in its Langtext: „Ausführung wie Pos. 1.01.0010, jedoch Eiche statt Buche“.
The text keeps the link by the position's key, never its OZ; the OZ is shown and written as it is at that
moment, and a Bezugsposition that is gone is said in words and reported. The Baustein „Bezugspositionen
finden“ proposes them; the planner adopts each one herself, in a wording of her own settings. In GAEB terms
(FD 4.4.4) the referring position is a Wiederholungsbeschreibung, the one referred to a Bezugsbeschreibung.
_Avoid_: Wiederholungsposition (for the one referred to), Verweis-OZ

**Positionsvorlage**:
The text of a position with Platzhalter, units and line breaks, kept in the Vorlagenbibliothek
of the own settings and reused in every project.

**Schätzpreis**:
A unit price the Baustein „Schätzpreise“ proposes for a position from its Preisbasis (the office's
own Vergaben, price lists, the Preisdatenbank). It is a proposal, not a price: it is marked
„geschätzt, unbestätigt“ until the planner confirms it; „Schätzpreise übernehmen“ puts the
confirmed ones into the LV as an EP set by hand, their source as the reason. Without a proposal the
price stays empty, never 0.
_Avoid_: Preis (for an unconfirmed proposal), Richtpreis

**Demo** (geführte Demo):
An example opened by „Demo starten“: its project with the Vergabeeinheit and Workflows, its files
already in the Ablage, nothing run. The window „Demo“ leads through it in steps; a step is done when
the project's state says so (a list read, a Baustein run, a Prüfpunkt confirmed, a file there), never
by „weiter“. „Fertiges Beispiel ansehen“ opens the same example finished.
_Avoid_: Tour, Tutorial, Assistent

**Bezugsposition**:
A position that another position refers to instead of repeating its text. Bezugspositionen are
proposed at the end, on an LV that is fully written out; an Übersetzer never forms them.

**Neutralisieren**:
Taking Fabrikat- and Markennamen out of a text so that it tenders product-neutrally; a name the
planner ticks stays, with the office's Gleichwertigkeitsformulierung. The Baustein „Herstellertexte
neutralisieren“ holds the manufacturer texts, takes text on its input and a Liste of Produkte
(Leitfabrikate), and gives the texts as read and as neutralised.
_Avoid_: Herstellertexte importieren or Neutralisieren as Bausteine of their own
