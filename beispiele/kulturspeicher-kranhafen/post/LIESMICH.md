# Posteingang Kulturspeicher Kranhafen (fiktiv)

Zehn erfundene E-Mails für das Modul **Post** (`packages/post`, Entscheidung 0036).
Alle Namen, Firmen und Adressen sind frei erfunden; alle Domains enden auf
`example.org`. Das planende Büro ist „Büro Muster Architekten", Bearbeiterin Lena Albers.
Die Anhänge sind Platzhalter: das PDF ist eine einzeilige Seite, die XLSX-Anhänge sind
Kopien von `03_Raumbuch_Kranhafen.xlsx` und `06_Bauzeitenplan_Kranhafen.xlsx`.

Vorausgesetzt (im Test `packages/post/src/demo.test.ts`): offene Punkte 1–7 als
„Zwischenstand 2" vom 14.10.2026, verschickt mit der Message-ID
`zs2-20261014.4711@muster-architekten.example.org`; Grundlagenregister mit KH-A-201 und
KH-A-202 (je Index c), Raumbuch (Stand 05.10.), Kostenberechnung, Bauzeitenplan (Stand 05.10.), Modell.

| Datei | Was drin ist | Was das Modul vorschlägt |
|---|---|---|
| `01_AW_Zwischenstand-2_Bauherrin.eml` | Antwort der Bauherrin im Verlauf des Zwischenstands, nummeriert „2." und „5.", eine neue Frage, Zitat mit allen Punkten | Antworten zu Punkt 2 und 5, eine neue Frage; das Zitat wird nicht ausgewertet |
| `02_AW_Zwischenstand-2_Tragwerk_mehrdeutig.eml` | Windows-1252, Outlook-Zitat „Von: … Gesendet: …", „zu Punkt 3 und 4: …", „Punkt 9: erledigt." | beides **nicht zugeordnet** (mehrere Punkte; Punkt 9 gibt es nicht) |
| `03_Rueckfrage_Bodenbelag.eml` | ISO-8859-1, 8bit, kodierter Betreff; zwei Fragen und eine Aussage zum Bodenbelag | zwei neue Fragen (eine der Spur Bodenbelag zugeordnet), ein Hinweis Bodenbelag, ein Satz unsortiert |
| `04_Neuer_Index_KH-A-202.eml` | PDF `KH-A-202_Grundriss-2OG_Index-d.pdf`; „Achtung: Brüstungshöhen im 2. OG geändert" | neue Fassung KH-A-202 Index d, „alter Stand Index c überholt"; Ergänzung zu KH-A-202 |
| `05_Raumbuch_Stand-14-10.eml` | XLSX, Dateiname nach RFC 2231 in zwei Teilen mit Umlaut | neue Fassung des Raumbuchs (Stand 14.10. statt 05.10.) |
| `06_Info_Raumbuch_gilt.eml` | nur HTML (base64), „Das Raumbuch Stand 14.10. gilt …", „Die Kostenberechnung bleibt unverändert." | zwei Ergänzungen (Raumbuch, Kostenberechnung) |
| `07_Newsletter_Baustoffhandel.eml` | Rundschreiben mit `List-Unsubscribe` | unsortiert, nicht ausgewertet |
| `08_Duplikat_von_01.eml` | dieselbe Nachricht wie 01, anders gespeichert (LF, zusätzliche Kopfzeile) | übersprungen und gezählt (gleiche Message-ID) |
| `09_TGA_Heizung_und_Magazin.eml` | „zu Pkt. 7: …", „03.0010: …", Leitungen im Trockenbau, eine Frage; HTML-Teil mit eingebettetem Logo | Antwort Punkt 7 (Nummer), Antwort Punkt 6 (OZ), Hinweise Trockenbau und TGA, eine neue Frage |
| `10_WG_Bauzeitenplan.eml` | Weiterleitung mit Bauzeitenplan Stand 20.10. als XLSX | neue Fassung Bauzeitenplan; Ergänzung aus dem weitergeleiteten Text |

Die Dateien wurden mit einem kleinen Skript erzeugt (Zeilenenden CRLF, außer 08).
Eine Outlook-.msg-Datei liegt nicht bei; der Test baut eine im Speicher (`src/testhilfe.ts`).
