# Modul-Prüfliste

Eine Liste zum systematischen Durchgehen jedes Bausteins.

## Wie man die Liste benutzt

Ein Baustein pro Durchgang, alle Punkte. Nicht mehrere parallel — der Wert
liegt darin, **einen** Pfad vollständig zu verfolgen, und das geht nicht
nebenbei.

Ein Punkt ist **nicht** abgehakt, weil er plausibel aussieht. Er ist abgehakt,
wenn es dafür einen Test gibt oder man ihn gerade in der laufenden App gesehen
hat. „Sieht richtig aus" reicht nicht.

Gefundenes kommt **sofort** als Test dazu, bevor es behoben wird. Ein Fehler
ohne Test kommt wieder.

---

## A — Die Kette

Der Bereich, in dem die meisten Fehler saßen: nicht in einem Modul, sondern
zwischen zweien.

- [ ] **Hat der Baustein einen Runner?** `packages/app-state/src/runners.ts`. Ein Block
      mit fertigem Code (`isBuilt`) und ohne Runner läuft aus seinem eigenen Screen und
      meldet in der Kette „keine Ausführung hinterlegt". Genau das war bei
      `list2lv` über Wochen so.
- [ ] **Läuft er in einer echten Kette?** Nicht nur „der Runner existiert" —
      einmal `generateLv()` aufrufen und `report.ran` prüfen.
- [ ] **Passen die Ports zu dem, was er wirklich tut?** Ein Block, der Text
      erzeugt, aber `positions` deklariert, verbindet sich falsch.
- [ ] **Was passiert, wenn an einem Eingang nichts ankommt?** Erwartet: eine
      Meldung, die der Block selbst formuliert, kein stilles Nichts.
- [ ] **Was passiert, wenn an *zwei* Eingängen etwas ankommt?** Werden beide
      verarbeitet oder gewinnt stillschweigend einer?
- [ ] **Überlebt der manuelle Layer eine Neuerzeugung?** Wert entsperren,
      ändern, dann irgendetwas tun, das `generateLv()` auslöst (Einheit ändern,
      Türliste laden, Modell übernehmen). Der Wert, die Begründung und der
      Zeitstempel müssen stehen.

## B — Fehlende Werte

Die Invariante, an der dieses Projekt hängt. Jede Verletzung kostet Geld.

- [ ] **Wird aus einem fehlenden Wert jemals eine 0?** Zelle leeren und
      schauen. Erwartet: die Zeile fällt mit Grund weg.
- [ ] **Wird aus einem fehlenden Wert jemals ein „nein"?** Der Selektionsfall:
      „Material enthält Holz" bei einem Bauteil ohne Materialangabe ist
      *unklar*, nicht *nein*.
- [ ] **Wird ein leerer Regelwert als „nicht angewandt" behandelt** — und steht
      das im Ergebnis? Ein stillschweigend übersprungener Abzug sieht aus wie
      ein angewandter.
- [ ] **Kann ein leerer Wert bestätigt werden?** Darf nicht. Eine bestätigte
      Leerstelle behauptet eine Entscheidung, die niemand getroffen hat.
- [ ] **Erscheint ein übersprungenes Bauteil namentlich** in `skipped`, im
      Hinweis und — wo es hingehört — in den Vorbemerkungen?

## C — Herkunft und Nachweis

- [ ] **Sagt jede Zahl, woher sie kommt?** Herkunftsspalte, Rechenweg,
      `source`-Feld. `Geometrie.Fläche` darf nicht aussehen wie
      `Qto_SpaceBaseQuantities.NetFloorArea`.
- [ ] **Trägt jeder vorgeschlagene Wert mit, *was gelesen wurde*** — nicht nur
      das Ergebnis? „25 ohne Einheit, als 25 cm gelesen" ist prüfbar, „0,25" ist
      es nicht.
- [ ] **Ist jeder vorbelegte Wert unbestätigt?** `source: 'vorbelegt'`,
      `confirmed: false`. Kein `confirmed: true` in den Default-Einstellungen.
- [ ] **Steht in einem Regelsatz irgendwo ein Normtext?** Darf nicht — Zahl und
      Fundstelle ja, Wortlaut nein.
- [ ] **Summiert sich die Aufgliederung auf die Positionsmenge?** Ein
      Rundungsfehler je Zeile ist kein Problem, ein systematischer schon.

## D — Text und Dokument

- [ ] **Kann ein Produktname ungefragt in einen Positionstext wandern?** Jede
      Spalte, jedes Feld. Voreinstellung muss „nein" sein.
- [ ] **Hängt „oder gleichwertig" dran, wo ein Fabrikat ausgeschrieben wird** —
      und nur einmal?
- [ ] **Was passiert mit einem Platzhalter ohne Wert?** Erwartet: die Zeile
      fällt weg, und das Weggefallene wird genannt. Nicht: eine Lücke im Satz.
- [ ] **Entsteht irgendwo eine Überschrift ohne Inhalt?** Auf einer
      Ausschreibung liest sich das als Auslassung, und eine Auslassung liest
      sich als Antwort.
- [ ] **Steht in einer Position etwas, das schon im Einheitspreis steckt?**
      Der Nebenleistungs-Fall: doppelt bezahlt.

## E — Erkennung und Zuordnung

- [ ] **Wird irgendwo ein Regex auf deutschen Fließtext angewandt?** Zweimal
      ist das schiefgegangen (`\bt\b` in „Schalqualität", `Umfang ×` in einer
      umformulierten Formel). Besser: die Zahlen fragen, nicht die Prosa.
- [ ] **Was passiert bei einem Beinahe-Treffer?** „STB-Wand 24" gegen einen
      Eintrag „STB-Wand 25" muss **unbekannt** heißen, nicht „ungefähr".
- [ ] **Wird eine Entscheidung je Zeile oder je Bezeichnung getroffen?** Je
      Zeile ist fast immer falsch: vier Entscheidungen, die ein Mensch prüft,
      schlagen dreihundert, denen er vertrauen muss.
- [ ] **Wird gesagt, wie viel nicht verstanden wurde?** „7 Vorgaben gefunden"
      ohne „8 Zeilen nicht verstanden" lädt dazu ein, das Dokument nicht mehr
      selbst zu lesen.

## F — Zustand und Datei

- [ ] **Ist der neue Zustand im `.gbn` gespeichert?** Und wenn ja: gibt es eine
      Migration und einen Test dafür?
- [ ] **Überlebt ein Feld, das diese Version nicht kennt, einen Speicherzyklus?**
- [ ] **Setzt die Aktion `dirty`/`saved`?** Sonst geht Arbeit beim Schließen
      verloren, ohne dass gewarnt wird.
- [ ] **Steht die Aktion im Protokoll?** Append-only, mit Zeitpunkt.

## G — Oberfläche

- [ ] **Hängt irgendein Status allein an der Farbe?** Zusätzlich Symbol,
      Beschriftung, Strichart oder Schraffur.
- [ ] **Hat jedes Eingabefeld ein `aria-label`?** Sonst ist es weder testbar
      noch benutzbar.
- [ ] **Sind alle Strings über `t()`?** Keine Literale im JSX.
- [ ] **Stimmt die deutsche Zahlendarstellung?** `fmt`/`parseDe`, nicht
      `toFixed`.
- [ ] **Sagt der Screen die Wahrheit über das, was nicht geht?** Der häufigste
      Alterungsfehler: eine Warnung bleibt stehen, nachdem die Funktion gebaut
      wurde (ProjectsView warnte monatelang, Projekte ließen sich nicht
      speichern).

## H — Das Ganze

- [ ] `npm test` — alles grün, und die Zahl in der Doku stimmt.
- [ ] `npm run typecheck` und `npx biome lint .` ohne Befund.
- [ ] `npm run build:single` — und die Netzwerkprüfung des Builds (`apps/studio/dist-single`)
      zeigt nur Namespaces und Bibliotheks-Fehlerlinks.
- [ ] Die Einzeldatei startet aus `file://`.
- [ ] Handbücher und `docs/invariants.md` stimmen noch — besonders die Liste dessen, was
      **nicht** geht.

---

## Reihenfolge für den ersten Durchgang

Nach Risiko, nicht alphabetisch. Oben steht, wo ein Fehler am teuersten ist:

1. `packages/core` — Sperren, manuelle Werte, Konflikte, Update. Alles andere
   hängt daran.
2. `packages/gaeb` — geschriebene Dateien gegen XSD 3.3 geprüft und in einer AVA eingelesen,
   und jedes Ergebnis geht hier hindurch.
3. `modules/flaechen` — die meisten Regelwerte, die meisten Mengen.
4. `packages/mengenfaecher`, `packages/list-lv` — die beiden
   Positionserzeuger aus Listen.
5. `modules/bim` — am meisten Lesecode, am wenigsten echte Testdaten.
6. `packages/check` — eine Prüfung, die falsch liegt, kostet Vertrauen in alle.
7. Der Rest.

Und einmal quer: **jede Kette**, die man in der Oberfläche bauen kann,
tatsächlich bauen und laufen lassen. Die Fehler saßen zwischen den Bausteinen,
nicht in ihnen.
