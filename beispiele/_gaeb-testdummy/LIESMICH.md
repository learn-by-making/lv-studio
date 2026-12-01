# GAEB-Testdummy (fiktiv)

Kleines, frei erfundenes LV zum Testen des GAEB-Austauschs mit einer fremden AVA.
Keine echten Projekte, Firmen, Adressen oder Büro-Texte. Erzeugt mit
`python beispiele/_generator_v3/testdummy.py`. Der Ordner beginnt mit `_`, damit er nicht
in die Demodaten der App gelangt.

| Datei | Phase | Inhalt | Schema |
|---|---|---|---|
| `Testdummy_GAEB33.X81` | X81 Leistungsbeschreibung | Mengen, keine Preise | gegen XSD 3.3 gültig |
| `Testdummy_GAEB33.X82` | X82 Kostenanschlag | Mengen und Preise (EP, GP) | gegen XSD 3.3 gültig |
| `Testdummy_GAEB33.X83` | X83 Angebotsaufforderung | Mengen, keine Preise | gegen XSD 3.3 gültig |
| `Testdummy_GAEB32.X8x` | dieselben in 3.2 | gleiche Form | ungeprüft (kein 3.2-Schema da) |

## Was drinsteckt (14 Positionen, OZ-Maske 1.22.4444)

- 1 Los „Testleistungen“, drei Titel 01–03, je Titel ein Hinweistext (`Remark`) außer 02
- Lang- und Kurztext, Langtext mit mehreren Absätzen
- Sonderzeichen in 02.0020: m² m³ ≥ ≤ Ø ± × „…“ ’ – … & < > ÄÖÜ ß
- Einheiten psch, m², m³, St, m, kg, h; Mengen mit 3 Nachkommastellen
- 01.0010 Pauschale (`LumpSumItem`), 02.0060 Position **ohne Menge**
- 03.0010 Bedarfsposition mit GB, 03.0020 ohne GB (`Provis`)
- 03.0030 Grundposition, 03.0040 Wahlposition (`ALNGroupNo`/`ALNSerNo`)
- 03.0050/0060 Stundenlohn (`HourIt`)

## Testablauf mit einer AVA

1. In der AVA ein eigenes Testprojekt anlegen.
2. `Testdummy_GAEB33.X83` (und `…32.X83`) in die AVA importieren. Prüfen: Gliederung, Texte,
   Sonderzeichen, Einheiten, Mengen, Hinweistexte, Positionsarten.
3. Dasselbe mit X81 und X82 (X82: kommen die Preise an?).
4. Aus der AVA wieder **X83 und X82 exportieren** und in LV-Studio importieren.
5. In LV-Studio das LV bearbeiten, als X83 (3.3 und 3.2) exportieren und in die AVA importieren.
6. Unterschiede notieren → `docs/open-questions-gaeb.md`.

## Was LV-Studio damit tut

- X82/X83 3.3 und 3.2: Import liest alle 14 Positionen, Texte und Sonderzeichen unverändert.
  02.0060 wird als „Menge fehlt“ gemeldet, nicht als 0 gelesen.
- **Positionsarten gehen beim Import verloren**: Pauschale, Bedarf, Grund/Wahl und Stundenlohn
  kommen als normale Positionen an; der Export schreibt sie auch nicht.
- Hinweistexte erscheinen nicht unter den Positionen.
- **X81 wird abgelehnt** („Nur X82 und X83 werden unterstützt“).
