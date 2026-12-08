# LV-Studio

The language of LV-Studio: a kit of blocks that a planner plugs into workflows to turn plans,
lists and models into a Leistungsverzeichnis. Terms are German, as the planner reads them.

## Language

### Blocks and the catalogue

**Baustein**:
One working step with inputs and outputs that the planner plugs into a Workflow.
_Avoid_: Modul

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
Ausgang and the Workflow as a node are Strukturbausteine.
_Avoid_: Bausteinart, Rolle, Typ, Filter, Erzeuger

**Übersetzer**:
A Baustein where the planner decides how what goes in becomes what comes out, whether the
Datenart stays the same or changes. A check is an Übersetzer that gives out Befunde.
_Avoid_: Filter, Umwandler

**Hauptbaustein**:
A Baustein that holds the planner's own work: the planner edits the data itself there, and a
new run never overwrites that work. It is what a Workflow leads up to; today the LV.
_Avoid_: Arbeitsbaustein, Hauptstation

**Ausgabe**:
A Baustein that writes files and passes nothing on. The LV has one: „LV ausgeben“, whose formats
(GAEB X81/X82/X83, PDF, Excel, CSV, Word, lvstudio-lv/1) the planner ticks; each ticked format is
one result file. It takes an LV only; a table becomes GAEB in the Wandler.
_Avoid_: GAEB schreiben, PDF schreiben, Tabelle schreiben or Austausch schreiben as Bausteine of
their own

**Ansicht**:
A Baustein that shows its data and passes nothing on.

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

**Werkzeug**:
A program of its own inside LV-Studio (Wandler, PDF-Werkzeug) that works on files without a
Workflow. A Baustein may open a Werkzeug as its surface; a Werkzeug is never in the Katalog.
Both stand in the right rail. The Wandler also turns a table into GAEB. The old Baustein
„Wandler“ (WDL) is retired („wird nicht mehr angeboten“): an older project keeps it and it
still runs, but it is offered nowhere.
_Avoid_: Baustein (for the Wandler or the PDF-Werkzeug)

**Eigene Einstellungen**:
What holds for every project of the office, not for one: the Vorlagenbibliothek, the eigene
Regelsatz, the Bauteilvorgaben and the Preisdatenbank. They are kept outside the project and are
never in the Katalog; Bausteine read them (Übernehmen chooses templates from the Vorlagenbibliothek,
„In Preisdatenbank übernehmen“ writes into the Preisdatenbank).
_Avoid_: Baustein (for the Vorlagenbibliothek, the Regelsatz or the Bauteilvorgaben)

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

**Platzhalter**:
A place in a text that takes a value from elsewhere: a named column of a Liste or the OZ of
another position. The planner sees it as a named field and never types a notation for it.

**Messliste**:
An empty Liste that says which values must be found for a set of positions. It never takes
values in; it is filled by hand or by Übersetzer and comes back as a Liste.
_Avoid_: Aufmaßvorlage

### Positions

**Vorschlag**:
A position as a Baustein delivers it, with its source and calculation path, before the LV takes it.
_Avoid_: Positionsvorschlag (as a Familie name)

**Position**:
A position as it stands in the LV.

**Zulage**:
A position for a differing execution of a base position, with its own count and a reference to
that base position.

**Positionsvorlage**:
The text of a position with Platzhalter, units and line breaks, kept in the Vorlagenbibliothek
of the own settings and reused in every project.

**Bezugsposition**:
A position that another position refers to instead of repeating its text. Bezugspositionen are
proposed at the end, on an LV that is fully written out; an Übersetzer never forms them.

**Neutralisieren**:
Taking Fabrikat- and Markennamen out of a text so that it tenders product-neutrally; a name the
planner ticks stays, with the office's Gleichwertigkeitsformulierung. The Baustein „Herstellertexte
neutralisieren“ holds the manufacturer texts, takes text on its input and a Liste of Produkte
(Leitfabrikate), and gives the texts as read and as neutralised.
_Avoid_: Herstellertexte importieren or Neutralisieren as Bausteine of their own
