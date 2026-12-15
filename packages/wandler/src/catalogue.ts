/**
 * The helper tools („Werkzeuge") as a list the apps can show.
 *
 * `funktion` names the export of this package that does the work, so an app
 * (or the command layer) can wire an entry without a second
 * table of its own.
 */

export type ConverterFormat =
  | 'xlsx'
  | 'csv'
  | 'tabelle'
  | 'gaeb'
  | 'ifc'
  | 'pdf'
  | 'docx'
  | 'json'
  | 'txt';

export interface ConverterEntry {
  id: string;
  name: string;
  von: ConverterFormat;
  nach: ConverterFormat;
  beschreibung: string;
  /** Exported function that implements it. */
  funktion: string;
  /** Whether the function returns a Promise. */
  asynchron: boolean;
  /**
   * The package that exports `funktion`: absent = `@lv-studio/wandler`,
   * `drehscheibe` = `@lv-studio/drehscheibe` (the converters
   * that need the PDF reader, the Word/Excel LV writers or the project file
   * live there, because those packages depend on this one).
   */
  modul?: 'drehscheibe';
}

export const CONVERTERS: readonly ConverterEntry[] = [
  {
    id: 'excel-zu-tabelle',
    name: 'Excel → Tabelle',
    von: 'xlsx',
    nach: 'tabelle',
    beschreibung:
      'Liest ein Blatt einer Excel-Datei. Kopfzeile wird erkannt, Einheiten aus der Überschrift übernommen; verbundene Zellen, leere Spalten und Zeilen über der Kopfzeile werden gemeldet.',
    funktion: 'excelToTable',
    asynchron: true,
  },
  {
    id: 'csv-zu-tabelle',
    name: 'CSV → Tabelle',
    von: 'csv',
    nach: 'tabelle',
    beschreibung:
      'Liest eine CSV-Datei; Zeichensatz und Trennzeichen werden erkannt und im Bericht genannt.',
    funktion: 'csvToTable',
    asynchron: false,
  },
  {
    id: 'tabelle-zu-xlsx',
    name: 'Tabelle → Excel',
    von: 'tabelle',
    nach: 'xlsx',
    beschreibung:
      'Schreibt eine oder mehrere Tabellen als Excel-Datei: fette, fixierte Kopfzeile, Spaltenbreiten, Preise mit zwei Nachkommastellen. Leere Zellen bleiben leer.',
    funktion: 'tableToXlsx',
    asynchron: false,
  },
  {
    id: 'tabelle-zu-csv',
    name: 'Tabelle → CSV',
    von: 'tabelle',
    nach: 'csv',
    beschreibung:
      'Schreibt eine Tabelle als CSV für ein deutsches Excel: Semikolon, Dezimalkomma, UTF-8 mit BOM.',
    funktion: 'tableToCsv',
    asynchron: false,
  },
  {
    id: 'gaeb-zu-tabelle',
    name: 'GAEB → Tabelle',
    von: 'gaeb',
    nach: 'tabelle',
    beschreibung:
      'Liest ein LV aus GAEB DA XML (X82, X83) in eine Tabelle mit OZ, Titelpfad, Kurztext, Langtext, Menge, Einheit, EP und GP. Ein fehlender Preis bleibt leer.',
    funktion: 'gaebToTable',
    asynchron: false,
  },
  {
    id: 'tabelle-zu-gaeb',
    name: 'Tabelle → GAEB',
    von: 'tabelle',
    nach: 'gaeb',
    beschreibung:
      'Macht aus einer Tabelle mit OZ, Kurztext, Menge und Einheit ein LV im GAEB-Format (X83, mit Preisen X82). Zeilen ohne diese Angaben werden gemeldet, nicht ergänzt. Der GAEB-Export ist gegen das Schema (XSD 3.3 und 3.2) geprüft und in einem AVA-Programm ohne Fehler eingelesen; andere AVA-Programme sind nicht geprüft.',
    funktion: 'tableToGaeb',
    asynchron: false,
  },
  {
    id: 'lv-vorlage',
    name: 'LV-Vorlage',
    von: 'tabelle',
    nach: 'tabelle',
    beschreibung:
      'Leere LV-Tabelle mit Kennzeile zum Ausfüllen. Beim Zurücklesen werden die Spalten ohne Raten zugeordnet.',
    funktion: 'lvTemplate',
    asynchron: false,
  },
  {
    id: 'ifc-zu-tabelle',
    name: 'IFC → Tabellen',
    von: 'ifc',
    nach: 'tabelle',
    beschreibung:
      'Liest Räume (Nummer, Name, Geschoss, Fläche, Höhe, Umfang mit Herkunft) und je IFC-Klasse eine Liste. Vollständig gelesen (so im Wandler): jeder Wert des Modells mit ungerundeten Zahlen, dazu Projekt, Grundstück, Gebäude, Geschosse, Typobjekte und die Tabelle „Alle Werte“ mit einem Wert je Zeile; was nicht übertragen wird, nennt der Bericht mit Anzahl. Was das Modell nicht hat, bleibt leer.',
    funktion: 'ifcToTable',
    asynchron: false,
  },
  {
    id: 'pdf-zu-tabelle',
    name: 'PDF → Tabelle (LV)',
    von: 'pdf',
    nach: 'tabelle',
    beschreibung:
      'Liest ein als PDF gedrucktes LV (Text, kein Scan): OZ, Kurz- und Langtext, Menge, Einheit, EP, GP und Titel aus dem Seitentext. Kopf- und Fußzeilen werden entfernt, alles Unklare mit Zeilennummer gemeldet. Eigene Tabellen-PDFs werden über ihre Kennung gelesen.',
    funktion: 'pdfToTable',
    asynchron: true,
    modul: 'drehscheibe',
  },
  {
    id: 'tabelle-zu-pdf',
    name: 'Tabelle → PDF',
    von: 'tabelle',
    nach: 'pdf',
    beschreibung:
      'Jede Tabelle als A4-PDF (hoch oder quer), Kopfzeile auf jeder Seite, Seitenzahlen, Spaltenbreiten gemessen; nichts wird gekürzt. Trägt eine Kennung, damit die Datei ohne Raten zurückgelesen wird.',
    funktion: 'tableToPdf',
    asynchron: false,
  },
  {
    id: 'word-zu-tabelle',
    name: 'Word → Tabelle',
    von: 'docx',
    nach: 'tabelle',
    beschreibung:
      'Liest die Tabellen einer Word-Datei; Tabellen mit gleicher Kopfzeile werden zusammengefügt, verbundene Zellen gemeldet, Fließtext gezählt und nicht übernommen.',
    funktion: 'wordToTable',
    asynchron: true,
  },
  {
    id: 'tabelle-zu-text',
    name: 'Tabelle → Text',
    von: 'tabelle',
    nach: 'txt',
    beschreibung: 'Eine Tabelle als tabulatorgetrennter Text (UTF-8).',
    funktion: 'tableToText',
    asynchron: false,
  },
  {
    id: 'projekt-zu-tabelle',
    name: 'LV-Studio-Projekt → Tabelle',
    von: 'json',
    nach: 'tabelle',
    beschreibung:
      'Das LV eines LV-Studio-Projekts (.gbn, JSON) als LV-Tabelle mit den wirksamen Werten; fehlende Mengen und Preise bleiben leer.',
    funktion: 'projectToTable',
    asynchron: false,
    modul: 'drehscheibe',
  },
  {
    id: 'tabelle-zu-projekt',
    name: 'Tabelle → LV-Studio-Projekt',
    von: 'tabelle',
    nach: 'json',
    beschreibung:
      'Eine LV-Tabelle als LV-Studio-Projekt (.gbn): Handpositionen mit Herkunft „aus Tabelle …, Zeile n“. Zeilen ohne OZ, Kurztext, Menge oder Einheit werden gemeldet, nicht ergänzt.',
    funktion: 'tableToProject',
    asynchron: false,
    modul: 'drehscheibe',
  },
  {
    id: 'konvertiere',
    name: 'Wandler (von → nach)',
    von: 'tabelle',
    nach: 'tabelle',
    beschreibung:
      'Eine Datei von einem Format ins andere, als Kette über Tabelle oder LV; die Berichte aller Schritte stehen hintereinander. Welche Paare gehen, sagt die Übersicht.',
    funktion: 'convertFile',
    asynchron: true,
    modul: 'drehscheibe',
  },
];
