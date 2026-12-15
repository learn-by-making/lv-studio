# Realschule Am Kiebitzhang (erfunden)

Neubau einer Realschule mit drei Geschossen in Ostervelde-Brakum, eine Vergabeeinheit
„Bodenbelagsarbeiten“ mit Linoleum, Kautschuk und Teppich. Schule, Ort, Büro, Räume, Türen und
Treppen sind erfunden. In der Beta neben Kita Lerchenbühl hinter „Beispiel laden“.

- `01_Raumliste_Kiebitzhang.csv`: die 51 Räume der Vergabeeinheit mit Fläche (NRF), Umfang, Belag,
  Sockel, Untergrund und Spachteldicke (2 oder 7 mm), dazu je Raum ja/nein für die Vorarbeiten und die
  Pflege (Untergrund reinigen, anschleifen, Grundierung, spachteln, Randdämmstreifen abschneiden,
  Bauschlussreinigung, Ersteinpflege, Schutzabdeckung). Räume mit Fliesen oder Beschichtung gehören
  nicht zu dieser Vergabeeinheit und stehen nicht darin.
- `02_Tuerliste_Kiebitzhang.csv`: 52 Türen mit von und nach Raum, Breite, Zarge und Leibung.
  „Flächengewerke“ liest daraus die Übergangsprofile bei Belagswechsel und das Anarbeiten an Zargen in
  den Teppichräumen; „Listen → Positionen“ die Anschlussfugen je Zarge, mit einer Zulage für die
  breitere Leibung (Grundausführung „10 bis 15 cm“).
- `03_Treppenlaeufe_Kiebitzhang.csv`: acht Treppenläufe mit Stufenzahl, Belag und Laufbreite. Der Belag
  steht als Abkürzung des Büros („KAU“); was sie bedeutet, sagt die Legende der Spalte „Belag“ im Baustein
  „Liste“ (LIN Linoleum, KAU Kautschuk, TEP Teppich), und die Positionsvorlage der Treppen schreibt das ganze
  Wort.

So entsteht das LV (ein Weg, `runWorkflow`): „Flächengewerke“ mit dem Gewerk „Bodenbeläge“ als
Eigenschaft gibt die Flächen je Belag; je Gliederungspunkt ein „Listen → Positionen“ (Untergrund
vorbereiten, Spachtelarbeiten mit der Zulage für 7 statt 2 mm, Sockel und Randstreifen aus dem Umfang,
Anschlussfugen an Türzargen, Treppen, Reinigung, Pflege und Schutz); der Leistungsfächer gibt
Baustelleneinrichtung, Dokumentation und Stundenlohn mit den Mengen des Planers. Die Positionstexte
sind für dieses Beispiel geschrieben, herstellerneutral, nach einer Recherche öffentlicher
Ausschreibungstexte; sie sagen nichts darüber, was eine Norm als Neben- oder Besondere Leistung führt.

Alle Dateien werden an IN geladen und liegen in der Ablage. Erzeugt mit
`npx vite-node beispiele/_kiebitzhang_erzeugen.ts`.
