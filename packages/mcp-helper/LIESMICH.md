# lv-studio-mcp — LV-Studio für Claude

Ein kleiner Hilfsprozess neben LV-Studio (Entscheidung 0039).
Claude Desktop oder Claude Code startet ihn und spricht mit ihm über MCP. Er
**liest** eine `.lvstudio`-Datei (auch die ältere `.lvprojekt`) und schreibt Claudes Vorschläge in eine
**eigene Vorschlagsdatei** daneben. Die Projektdatei selbst wird nie geschrieben.

| Datei neben dem Projekt | Inhalt | Wer schreibt |
|---|---|---|
| `Projekt.lvstudio` | das Projekt | nur LV-Studio |
| `Projekt.lvstudio.vorschlaege.json` | Vorschläge, Format `lvstudio-vorschlaege/1` | nur der Hilfsprozess (atomar) |
| `Projekt.lvstudio.mcp-protokoll.jsonl` | jede Anfrage von Claude, eine Zeile je Aufruf | nur der Hilfsprozess |
| `Projekt.lvstudio.mcp-verbindung.json` | Adresse und Token der Live-Verbindung (nur mit `--live`) | nur der Hilfsprozess |

## Voraussetzungen

- Node.js **22.18 oder neuer** (liest TypeScript selbst; getestet mit Node 24).
  Mit Node 20 geht es nur über `tsx`: `node --import tsx packages/mcp-helper/src/cli.ts …`
- Das LV-Studio-Repository mit `npm install` (für die Pakete `stapel`, `core`, `lv-model`).
- Keine weiteren Abhängigkeiten, kein Netz: MCP ist von Hand implementiert.

## 1. Starten (zum Ausprobieren)

```powershell
node packages\mcp-helper\bin\lv-studio-mcp.mjs --projekt "<Projektordner>\Lindenhof.lvstudio"
```

Der Prozess wartet dann auf MCP-Nachrichten auf der Standardeingabe; Meldungen
stehen auf stderr. Mit `--live` startet er zusätzlich die Live-Verbindung für
die Seite (siehe unten). Normalerweise startet ihn aber Claude selbst:

## 2. Mit Claude verbinden

Pfade bitte **absolut** angeben. In JSON werden Backslashes verdoppelt.

### Claude Desktop

Einstellungen → Entwickler → „Konfiguration bearbeiten“ öffnet
`%APPDATA%\Claude\claude_desktop_config.json` (macOS:
`~/Library/Application Support/Claude/claude_desktop_config.json`). Eintrag:

```json
{
  "mcpServers": {
    "lv-studio": {
      "command": "node",
      "args": [
        "<Repo-Ordner>\\packages\\mcp-helper\\bin\\lv-studio-mcp.mjs",
        "--projekt",
        "<Projektordner>\\Lindenhof.lvstudio",
        "--live"
      ]
    }
  }
}
```

Claude Desktop danach ganz beenden und neu starten. Unter „Connectors“ erscheint
„lv-studio“ mit seinen Werkzeugen. Meldungen des Hilfsprozesses stehen in
`%APPDATA%\Claude\logs\mcp-server-lv-studio.log`.
Quelle: modelcontextprotocol.io, „Connect to local MCP servers“ (abgerufen 22.10.2026).

### Claude Code

Im Projektordner, in dem gearbeitet wird:

```powershell
claude mcp add --transport stdio lv-studio -- node <Repo-Ordner>\packages\mcp-helper\bin\lv-studio-mcp.mjs --projekt <Projektordner>\Lindenhof.lvstudio
```

Alles nach `--` geht unverändert an den Hilfsprozess. `--scope project` legt den
Eintrag in `.mcp.json` ab (für alle im Projekt), `--scope user` für alle eigenen
Projekte. Als `.mcp.json` von Hand:

```json
{
  "mcpServers": {
    "lv-studio": {
      "type": "stdio",
      "command": "node",
      "args": [
        "<Repo-Ordner>\\packages\\mcp-helper\\bin\\lv-studio-mcp.mjs",
        "--projekt",
        "<Projektordner>\\Lindenhof.lvstudio"
      ]
    }
  }
}
```

Quelle: code.claude.com/docs/en/mcp (abgerufen 22.10.2026). Dort steht auch:
`MCP_PROTOCOL_NEGOTIATION=legacy` zwingt Claude Code auf das ältere
Handshake-Protokoll — der Hilfsprozess kann beide (siehe 0039).

## 3. Claude fragen

Zum Beispiel:

> Schlage für alle Positionen ohne Langtext einen Langtext vor.

Claude liest dann mit `lv_positionen` (`nurOhneLangtext: true`) die betroffenen
Positionen und ruft für jede `vorschlag_langtext` auf. Weitere Beispiele:

- „Fasse das Projekt zusammen und nenne die offenen Punkte.“
- „Kürze die Kurztexte im Bodenbelag auf GAEB-Länge (70 Zeichen) — als Vorschlag.“
- „Prüfe die Langtexte auf Fabrikatnamen ohne Gleichwertigkeitszusatz und lege Befunde mit Beleg an.“

Was Claude **nicht** kann: Mengen oder Preise schreiben, etwas bestätigen,
freigeben, exportieren oder löschen. Solche Befehle erscheinen gar nicht erst in
der Werkzeugliste; ein Aufruf trotzdem wird abgelehnt und protokolliert.

## 4. Vorschläge in LV-Studio prüfen

Jeder Vorschlag ist ein unbestätigter „KI-Vorschlag“ mit Ziel (Spur, OZ), Wert,
Begründung und dem bisherigen Wert. LV-Studio liest die Vorschlagsdatei ein
(oder empfängt sie live) und zeigt jeden Vorschlag in seiner Zeile; dort wird er
bestätigt oder verworfen — mit derselben Mechanik wie ein manueller Wert, und
mit Eintrag im Protokoll. Hat sich die Zeile seit dem Vorschlag geändert
(`bisher` passt nicht mehr), zeigt LV-Studio ihn als veraltet.

Ändert der Planer das Projekt und speichert, liest der Hilfsprozess die Datei
neu; Claude sieht beim nächsten Aufruf den aktuellen Stand.

## Live-Verbindung zur Seite (`--live`)

Nur auf `127.0.0.1`, Port zufällig, Token zufällig (128 Bit). Adresse und Token
stehen in `Projekt.lvstudio.mcp-verbindung.json` und auf stderr.

| Anfrage | Antwort |
|---|---|
| `GET /status?token=…` | Projekt und Zahl der Vorschläge |
| `GET /vorschlaege?token=…` | die Vorschlagsdatei |
| `GET /ereignisse?token=…` | Server-Sent Events: `vorschlag` (je neuer Vorschlag, `id` = laufende Nummer), `projekt` (Projektdatei neu gelesen) |

Token als `?token=` oder `Authorization: Bearer …`. Nur Seiten von `file://`
(Origin `null`) und der mit `--origin http://host:port` genannte Ursprung
erhalten Antwort. Ob Chrome einer Seite von `file://` den Zugriff auf
`127.0.0.1` erlaubt (Private/Local Network Access), ist **noch nicht getestet**
— siehe 0039, offene Tests.

## Entwicklung

- Tests: `npx vitest run packages/mcp-helper`
- Typprüfung: `npx tsc -p packages/mcp-helper --noEmit`
- Befehlsliste: `src/befehle-quelle.ts` ist die einzige Stelle, die festlegt,
  woher die Befehle kommen (heute: Platzhalter `src/eigene-befehle.ts`, bis das
  Paket `@lv-studio/befehle` seine Registry exportiert).
