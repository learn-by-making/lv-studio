# Lese-Export `lvstudio-lv/1` (lv.json)

Das LV eines Projekts als JSON-Datei für externe Werkzeuge, zum Beispiel `bauablauf-4d`. Dort geht
die Kette vom Bauteil über die Position und den Vorgang bis zur Woche. Paket:
`packages/lv-export`, Entscheidung 0054.

Die Projektdateien (`.lvstudio` und `.gbn`) sind intern und versioniert (`gbn/*`). Diese Datei ist
die **stabile** Sicht auf sie:
- Geschrieben wird sie aus dem migrierten Projekt. Eine neue `gbn/*`-Version ändert an ihr nichts.
- Ändert sich die Bedeutung eines Feldes, gibt es eine neue Formatnummer (`lvstudio-lv/2`).
- Sie wird nur gelesen; über sie kommt nichts zurück. Vorschläge eines Werkzeugs gehen als eigene
  Datei in die App und durch den normalen Abgleich.

## Aufruf

```
node --import ./packages/mcp-helper/bin/lader.mjs packages/lv-export/src/cli.ts <projekt.lvstudio|projekt.lvprojekt|projekt.gbn> [Optionen]

  -o, --ausgabe <datei>   schreibt dorthin (sonst auf die Standardausgabe)
  --x86 <datei>           Auftrag (X86): Auftragspreis je OZ, mehrfach möglich (je Los)
  --x84 <datei>           Angebot (X84): ersatzweise, wo die X86 nichts hat, mehrfach möglich
  --wahl <dateiname>      welches X84 gilt, wenn mehrere angegeben sind (dann Pflicht)
  --bieter <name>         Name des Bieters, wird beim Preis vermerkt
  --schema                gibt das JSON-Schema aus
```

Beispiel:

```
… cli.ts Feuerwache.lvstudio --x86 03_Auftrag_Trockenbau_Nordtor.X86 --bieter "Hanseklar" -o lv.json
```

Exit-Code: 0 in Ordnung, 1 abgelehnt (Datei unlesbar, Preisdateien widersprüchlich), 2 Aufruf
fehlerhaft. Gelesen und geschrieben werden nur die genannten Dateien. Es gibt keinen Netzzugriff.

## Inhalt

```jsonc
{
  "format": "lvstudio-lv/1",
  "projekt": { "name": "…", "datei": "Feuerwache.lvstudio", "projektformat": "lvstudio/5 · gbn/19" },
  "waehrung": "EUR",
  "auftragsdateien": [{ "datei": "…X86", "quelle": "x86", "bieter": "Hanseklar" }],
  "hinweise": ["…X86: Gelesen mit dem eigenen GAEB-Leser; an Dateien aus einem AVA-Programm geprüft, an anderen nicht — Ergebnis prüfen."],
  "lvs": [
    {
      "spur": "trockenbau/lv-erstellung", // null bei einer einzelnen .gbn
      "name": "Trockenbau · LV-Erstellung", // wie die App das LV nennt
      "gewerk": "Trockenbau",
      "los": "03",                      // Losnummer des Gewerks, sonst das eine Los aller OZ, sonst null
      "hinweise": ["2 Position(en) ohne Auftragspreis: …"],
      "positionen": [
        {
          "key": "import:1.01.0010",
          "oz": "1.01.0010",
          "los": "1",                   // erster Teil der OZ, wie geschrieben
          "titel": { "key": "01", "name": "Trennwände" },
          "art": "normal",              // normal, bedarf, wahl, zulage, ausfuehrungsbeschreibung, text, dokument
          "kurztext": "…",
          "einheit": "m²",
          "menge": 412.5,               // null, wenn die Menge fehlt oder die Art keine hat — nie 0
          "mengeFehlt": false,
          "einheitspreis": 48.2,        // der eigene EP des LV, sonst null
          "auftragspreis": { "wert": 51.1, "quelle": "x86", "datei": "…X86", "bieter": "Hanseklar" },
          "kostengruppe": { "kg": "342", "ebene": "position", "herkunft": "planer" },
          "mengenzeilen": [
            {
              "bezug": "bauteil",       // raum, tuer, einbau, bauteil
              "id": "W-0815", "name": "Trennwand Achse 3", "geschoss": "EG",
              "menge": 12.5,
              "elementId": "2O2Fr$t4X7Zf8NOew3FLOH",   // gbn/13, nur wenn vorhanden
              "bauabschnitt": "BA2",                   // gbn/13
              "merkmale": { "Seite": "Süd" }           // gbn/13, unverändert durchgereicht
            }
          ]
        }
      ]
    }
  ]
}
```

Das vollständige JSON-Schema (2020-12) gibt `--schema` aus. Im Code steht es als `LV_JSON_SCHEMA`.

## Regeln

- **Fehlendes bleibt fehlend.** `menge`, `einheitspreis`, `auftragspreis` und `kostengruppe` sind
  `null`, wenn das Projekt sie nicht kennt. Das Werkzeug liest dann nichts hinein.
- **Entfallene Positionen** fehlen in der Datei, wie im GAEB-Export: Sie sind nicht ausgeschrieben.
- **Kostengruppe:** Exportiert werden nur Einträge, die der Planer gesetzt hat
  (`kostenZuordnung` mit `herkunft: planer`). Sie gelten je Position, je Titel oder für das ganze
  LV, aufgelöst mit `zuordnen()` aus `packages/kosten`. Ein Vorschlag (aus der
  Kostenberechnung, der IFC-Klasse oder einem Stichwort) wird nicht exportiert. Ein
  übernommener Vorschlag zählt erst, wenn er in der Tabelle als Planereintrag steht.
- **Auftragspreis:**
  - Gelesen wird mit `leseAvaDatei` aus `packages/rueckimport`.
  - Zugeordnet wird über die **volle OZ samt Los**. Titel und Position allein reichen nicht, sonst
    bekäme Los 1 den Preis von Los 6.
  - Die X86 geht vor. Wo sie zu einer OZ nichts hat, gilt das gewählte X84.
  - Bei mehreren X84 ohne `--wahl` bricht der Export mit Grund ab. Welches Angebot gilt,
    entscheidet der Planer, das günstigste wird nicht von selbst genommen.
  - Kommt eine OZ in den Dateien mehrfach vor, wird kein Preis übernommen; der Hinweis nennt sie.
  - Der GAEB-Leser ist an Dateien aus einem AVA-Programm geprüft, an anderen nicht (`docs/was-geprueft-ist.md`).
    Jede gelesene Datei steht deshalb mit „Gelesen mit dem eigenen GAEB-Leser; an Dateien aus
    einem AVA-Programm geprüft, an anderen nicht — Ergebnis prüfen." in den `hinweise`.
- **Los:**
  - Das Los der Position kommt aus der OZ: ihr erster Teil, wenn die OZ mehr als eine
    Gliederungsebene hat (`1.01.0010` → `1`), sonst `null` (`01.0010`). `titel.key` ist der Schlüssel
    des Gliederungspunkts ohne diesen Teil (`01`; bei vier Ebenen `01.02.03`). Für LVs mit zwei Ebenen
    ist das dieselbe Bedeutung wie vor der Gliederung in vier Ebenen (Entscheidung 0070, GL.6).
  - Eine importierte X83 trägt ihr Los.
  - Das Los des LV ist die Losnummer des Gewerks im Projekt.
  - Weichen beide voneinander ab, steht das in den `hinweise`.

## Weitere Felder (0057, optional)

- `lvs[].auftrag` — `{ auftragnehmer, datum, quelle }` aus dem Auftrags-LV der Abrechnung (0056); fehlt ohne Auftrags-LV.
- `auftragspreis` — ohne X86/X84 auf der Kommandozeile aus dem Auftrags-LV der Abrechnung (`quelle` `x84` für den im Preisspiegel gewählten Bieter, `x86` für eine X86, `bieter` = Auftragnehmer).
- `mengenzeilen[].anteil` — Anteil der Zeile an der Position (`menge` ÷ Summe der Zeilen, sechs Nachkommastellen); fehlt, wenn die Zeilen keine positive Summe haben.
