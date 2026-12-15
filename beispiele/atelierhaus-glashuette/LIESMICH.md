# Atelierhaus Alte Glashütte (fiktiv) — Projektvorlage **vorlagen**

Eine stillgelegte (erfundene) Glashütte wird zu Ateliers, Werkstatt und Galerie
umgebaut. Das Büro beginnt nicht mit leeren Positionen, sondern mit **seinem
eigenen Standard-LV**, einem **fremden LV** aus dem Vorgängerprojekt und den
**Texten der Hersteller**. Alle Hersteller- und Produktnamen sind **frei
erfunden** („Farbwerk Nordlicht", „Belagsmanufaktur Weber & Sohn", „Teppichwerk
Hallig", „Weberflex", „NORDLICHT MINERAL MATT") und stehen nur als Testfall für
das Neutralisieren in den Dateien. Alle Positionstexte hat das fiktive Büro
selbst formuliert; es sind keine Normtexte und keine Texte aus einem Standardleistungsbuch.

**Gewerke:** Maler, Bodenbelag. 18 Räume auf zwei Geschossen.

| Datei | Wofür |
|---|---|
| `01_Raumliste_Glashuette.xlsx` | 18 Räume → Mengen für die Vorlage (**Flächengewerke**, 9 Positionen). 0.10 Treppenhaus ohne Höhe; Decke „Holzbalkendecke" und Boden „Parkett" haben keine Position im Generator |
| `02_Eigenes-Standard-LV_Maler.X81` | Eigenes Standard-LV Maler, GAEB DA XML 3.2 (X81), 4 Titel, 12 Positionen, **ohne Mengen** (eine Vorlage hat keine) → **Vorlage öffnen**, Mengen aus 01 |
| `03_Fremd-LV_Bodenbelag_Glashuette.X81` | Fremd-LV, GAEB DA XML 3.3 (X81): **OZ-Lücke** 01.0040/0050, **doppelte OZ** 01.0070, Titel 02 fehlt, Produktnamen im Langtext ohne „oder gleichwertig" → **LV prüfen**, **Produktcheck** |
| `04_Herstellertext_*.txt` | drei Herstellertexte: Silikatfarbe (Name + viele Kriterien), Kautschuk (Name + Kriterien + Systemzwang), Sauberlauf (Name, **fast keine Kriterien**) → Baustein **Herstellertexte neutralisieren** |
| `05_Eigene-Vorbemerkungen_Maler.md` | Eigene Vorbemerkungen als **fiktiver Mustertext des Büros**, mit Platzhaltern `{bauvorhaben}`, `{bauort}`, `{auftraggeber}`, `{ausfuehrungBeginn}`, `{ausfuehrungEnde}` und zwei, die kein Projektfeld sind (`{Zufahrt}`, `{Ansprechpartner}`) → **Vorbemerkungen**: diese Zeilen entfallen und werden gemeldet |
| `06_Leitfabrikate_Glashuette.xlsx` | Leitfabrikat-Liste: Spalte „Leitfabrikat Hersteller" (wird als Produktspalte erkannt), neutrale Kriterien, „Name ausschreiben" ja/nein. Eine Zeile ohne Kriterien (Sauberlauf) → „unterdrückt ohne Kriterien" soll gezählt werden |
| `07_Recherche_Bodenbelag_Glashuette.json` | Recherche-Datei im Format `lvstudio-recherche/1` (Schema: `packages/produkte/schema/`): drei **erfundene** Kautschukbeläge als Alternativen zu Weberflex Atelier 3.0, Adressen auf `.example` (gibt es nicht, werden nie aufgerufen). Bodenwerk Kranich nennt **keinen Wert für PVC-frei** → Zelle „unklar", nicht „nicht erfüllt"; sein Resteindruck 0,12 mm verfehlt „unter 0,10 mm". Bei Belagwerk Sundhagen ist „PVC-frei" ein **KI-Vorschlag** (geschlossen, nicht wörtlich angegeben) und bleibt unbestätigt, bis der Planer die Zelle bestätigt → **Produktmatrix** (Entscheidung 0037) |

## Ausprobieren

Vorlage **vorlagen** → 02 als eigene Vorlage öffnen → Raumliste 01 für die Mengen →
03 importieren und prüfen → Herstellertexte 04 einfügen und neutralisieren → 06 als
Leitfabrikat-Liste → Vorbemerkungen 05 mit den Projektangaben füllen.
