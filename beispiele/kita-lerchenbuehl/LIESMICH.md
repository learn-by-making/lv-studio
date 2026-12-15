# Kita Lerchenbühl (erfunden)

Neubau einer Kita, ein Geschoss, ein LV Bodenbelag. Bauherr, Büro („Atelier Wendrich Architekten“),
Räume und Türen sind erfunden. Das Beispiel hinter „Beispiel laden“ in der Beta.

- `01_Raumliste_Lerchenbuehl_EG.csv`: zehn Räume des EG mit Fläche, Umfang, Höhe und Belägen.
- `02_Tuerliste_Lerchenbuehl_EG.csv`: zehn Türen mit Breite, Höhe, von und nach Raum und Türschließer
  (ja/nein). „Listen → Positionen“ trennt die Positionen nach Material und Breite, macht aus dem Türschließer
  eine Zulage (Grundausführung „nein“) und schreibt den Text aus einer Positionsvorlage.
- `03_Grundriss_EG_Lerchenbuehl.pdf`: der Grundriss als Vektor-PDF, Raumstempel wie in der Raumliste.
- `04_LV_Kita_Lerchenbuehl_gedruckt.pdf`: das gedruckte LV aus `beispiele/` (für „LV aus PDF lesen“).

Alle Dateien werden an IN geladen und liegen in der Ablage. Erzeugt mit
`npx vite-node beispiele/_lerchenbuehl_erzeugen.ts`.
