# Demo-Prüfliste: die geführte Demo

Stand 13.12.2026 (NE5, NF4, NF4b). Die Prüfliste ist die geführte Demo selbst: ihre Schritte stehen als Daten in
`packages/app-state/src/demo.ts` (`demoSteps`), und das Fenster „Demo“ zeigt sie. Ob ein Schritt erledigt
ist, sagt der Stand des Projekts und der offenen Fenster (`demoProgress`), nie ein Klick auf „weiter“.

Vorher: App frisch öffnen (`lv-studio.html` oder `npm run dev:studio`), auf der Startseite „Beispiel
laden“, beim Beispiel „Demo starten“. Das Projekt steht dann mit seiner Vergabeeinheit und seinen Workflows
da, die Dateien liegen in der Ablage, nichts ist gerechnet. Das Fenster „Demo“ schwebt unten rechts, farbig
gefasst; die Fenster links sind zu. Je Schritt: die Stelle ist mit einem Ring markiert, daneben steht der
Kasten mit dem Satz des Schritts, sein Pfeil zeigt auf die Stelle; tun, was der Satz sagt, und sehen, dass der
Schritt „erledigt“ sagt. Ist die Stelle nicht zu sehen, steht der Satz im Fenster „Demo“. „Fertiges Beispiel
ansehen“ öffnet dasselbe Beispiel fertig gerechnet.

„weiter“ tut den Schritt, wenn er noch offen ist: mit denselben Aktionen wie der eigene Klick (Fenster öffnen, ↻, „LV erzeugen“, ein
Wert von Hand: 12,5 mit Grund „Aufmaß auf der Baustelle“, Prüfpunkt setzen und bestätigen, „Schätzpreise“ über
den Baukasten einfügen, „Beispiel ansehen“ und den ersten Vorschlag übernehmen). Das Ergebnis steht kurz da,
dann öffnet sich die Stelle des nächsten Schritts. Kann der Schritt nicht laufen, sagt der Kasten in wenigen
Worten warum, und „weiter“ bleibt stehen. Ist der Schritt schon von Hand getan, geht „weiter“ nur weiter. Auf
beiden Beispielen: nur „weiter“ klicken, bis zum letzten Schritt; am Ende sind alle Schritte erledigt.

Geprüft wird bei jedem Schritt außerdem: ein gewählter Schritt (Liste, „weiter“, „zurück“) und „Zeig mir, wo“
zeigen das Fenster oder die Seite und wählen den Baustein in „Eigenschaften“; ein Schritt, der ein Fenster
öffnen lässt, öffnet beim Wählen nichts selbst, er markiert das Zeichen; „zurück“ ändert keinen Stand;
„Hinweise“ aus (☰ → „Hinweise zeigen“ oder Einstellungen → Darstellung) lässt das Fenster stehen; „Demo beenden“
oder × am Fenster beendet die Demo, das Projekt bleibt, wie es ist. Was nicht stimmt, mit Beispiel und
Schritt notieren.

Der Kasten an der Stelle (14.12.2026): an seiner Fläche oder Titelzeile mit Maus oder Finger ziehen, er bleibt
auf dem Bildschirm und hat dann keinen Pfeil, der Ring bleibt an der Stelle; Esc während des Ziehens stellt ihn
zurück, wo er stand, und schließt sonst nichts. Mit Tab auf die Titelzeile: die Pfeiltasten schieben ihn, Enter,
Leertaste oder ein Doppelklick stellen ihn an seinen Platz zurück. ✕ schließt ihn: die Demo läuft weiter, das
Fenster „Demo“ nennt den Schritt, „Zeig mir, wo“ bringt den Kasten zurück. Der nächste Schritt hat seinen
Kasten wieder an seinem Platz. Während der Kasten steht: ☰ öffnen, das Menü liegt über Kasten und Ring, und
jeder Eintrag lässt sich anklicken, auch dort, wo der Kasten darunter liegt; ebenso ein schwebendes Fenster,
die Liste der Offenen Punkte und Strg+K.

## Kita Lerchenbühl (dreizehn Schritte)

1. **Den Projekt-Browser öffnen.** Markiert: das Zeichen „Projekt-Browser“ links. Erledigt, wenn der Projekt-Browser
   offen ist: „Kita Lerchenbühl“, Vergabeeinheit „Bodenbelag“.
2. **Das Fenster „Workflow“ öffnen.** Markiert: das Zeichen „Workflow“ links. Oben die Workflows Planung
   auswerten, Positionen, Mengen, LV zusammenstellen, Ausgabe. Erledigt, wenn das Fenster offen ist.
3. **Das Fenster „Dateien“ öffnen.** Markiert: das Zeichen „Dateien“ links. Raumliste, Türliste, Grundriss EG,
   gedrucktes LV. Erledigt, wenn das Fenster offen ist.
4. **Die Raumliste lesen.** Workflow „Planung auswerten“, Baustein „Liste“ der Räume, markiert: ↻ in
   „Eigenschaften“. Erledigt, wenn die Liste gelaufen ist und Zeilen gibt.
5. **Die Türliste lesen.** ↻ an der „Liste“ der Türen. Erledigt, wenn die Türliste gelesen ist.
6. **„Flächengewerke“: Positionen aus den Räumen.** Workflow „Mengen“, ↻ an „Flächengewerke“. Erledigt, wenn der
   Baustein Positionen gibt.
7. **„Listen → Positionen“: Gruppieren, dann Text.** Die Breite trennt, Türschließer ist eine Zulage. ↻.
   Erledigt, wenn er Positionen gibt.
8. **Das LV erzeugen.** Workflow „LV zusammenstellen“, Seite des LV, markiert: „LV erzeugen“. Erledigt, wenn das
   LV gelaufen ist und Positionen hat. (Dabei läuft die ganze Kette; Schritt 13 kann schon hier „erledigt“
   sagen, weil die Dateien dann da sind.)
9. **Das LV: Herkunft und Änderung von Hand.** Markiert: die Mitte. Eine Position wählen, in „Eigenschaften“
   die Herkunft der Menge; eine Menge von Hand ändern, mit Grund. Erledigt, wenn eine Position einen Wert von
   Hand trägt. Danach: ein neuer Lauf behält ihn.
10. **Einen Prüfpunkt setzen und bestätigen.** Markiert: der Bereich „Prüfpunkt“ in „Eigenschaften“ von „Listen → Positionen“
    (gewählt wie jeder Baustein, nicht erst im Baukasten); „Prüfpunkt ◆ am Ausgang“ einschalten (dahinter „ungeprüft“,
    im Bereich „◆ Prüfpunkt offen“), dann „bestätigen“ („◆✓ Prüfpunkt bestätigt“). Erledigt, wenn ein Prüfpunkt bestätigt ist.
11. **„Schätzpreise“ einfügen.** Markiert: das Zeichen „Baukasten“ oben. Im Workflow „LV zusammenstellen“ mit
    „Baustein hinzufügen“ hinter dem LV „Schätzpreise“ einfügen. Erledigt, wenn der Baustein da ist.
12. **Einen Schätzpreis ins LV übernehmen.** Preisdatenbank → „Beispiel ansehen“; auf der Seite von „Schätzpreise“ ↻, einen
    Vorschlag bestätigen, „Schätzpreise übernehmen“. Erledigt, wenn ein Schätzpreis als EP im LV steht.
13. **„LV ausgeben“: GAEB und PDF.** Workflow „Ausgabe“, ↻ an „LV ausgeben“; unter dem Baustein eine
    GAEB-Datei und ein PDF. Erledigt, wenn beide Dateien da sind.

## Realschule Am Kiebitzhang (zehn Schritte)

1. **Den Projekt-Browser öffnen.** „Realschule Am Kiebitzhang“, Vergabeeinheit „Bodenbelagsarbeiten“.
2. **Das Fenster „Workflow“ öffnen.** Fünf Workflows oben.
3. **Das Fenster „Dateien“ öffnen.** Raumliste, Türliste, Treppenläufe.
4. **Die Raumliste lesen.** ↻ an der „Liste“ der Räume: 51 Räume.
5. **Türliste und Treppenläufe lesen.** ↻ an beiden „Liste“; erledigt erst, wenn beide gelesen sind.
6. **„Flächengewerke“: das Gewerk als Eigenschaft.** Nur „Bodenbeläge“, Fläche je Raum.
7. **„Listen → Positionen“ je Gliederungspunkt.** Sechs Bausteine (Untergrund, Spachtelarbeiten mit Zulage 7
   statt 2 mm, Sockel und Randstreifen, Anschlussfugen, Treppen, Reinigung und Pflege); erledigt, wenn alle
   sechs Positionen geben.
8. **Das LV erzeugen.** Die Positionen unter sieben Gliederungspunkten. Den Leistungsfächer (früher Schritt 9,
   „Allgemeines“) hat das Beispiel nicht mehr: er ist in Vorbereitung (B5.24).
9. **Das LV: Herkunft und Änderung von Hand.** Wie bei Lerchenbühl.
10. **„LV ausgeben“: GAEB und PDF.** Wie bei Lerchenbühl.

## Automatisch geprüft

- `packages/app-state/src/example-demo-start.test.ts`: „Demo starten“ rechnet nichts, jeder Baustein sagt es.
- `packages/app-state/src/demo.test.ts`: je Beispiel ein Gang, der tut, was jeder Schritt verlangt, und sieht,
  dass genau dieser Schritt erledigt ist; diese Seite nennt jeden Schritt.
- `packages/app-state/src/demo.test.ts` (NF4b): je Beispiel die Aktion jedes Schritts der Reihe nach, jeder
  Schritt danach erledigt; eine Aktion, die nicht laufen kann, sagt warum.
- `apps/frame/src/demo-walk.test.tsx`: dasselbe im Fenster „Demo“ des Rahmens; die linken Fenster zu Beginn zu,
  „Zeig mir, wo“, „weiter“, „Demo beenden“, × am Fenster; je Beispiel nur „weiter“ vom ersten bis zum letzten
  Schritt, am Ende alles erledigt und das LV da; ein von Hand getaner Schritt wird nicht noch einmal getan.
- `apps/gemeinsam/src/dock/demo-pointer.test.ts`: welche Stelle ein Schritt markiert und wo der Kasten steht.
- `apps/gemeinsam/src/dock/demo-box.test.tsx`: den Kasten ziehen, mit Tasten schieben, zurückstellen, mit ✕
  schließen und mit „Zeig mir, wo“ zurückholen; Esc beim Ziehen hört sonst niemand.
- `apps/frame/src/demo-layer.test.ts`: Ring und Kasten liegen unter ☰, den Menüs und schwebenden Fenstern, im
  Rahmen gezeichnet; der Ring fängt keinen Klick.
