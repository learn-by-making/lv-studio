/**
 * lv-studio-mcp — Claude connects to an LV-Studio project (decisions 0038, 0039).
 *
 *   node packages/mcp-helper/bin/lv-studio-mcp.mjs --projekt <datei.lvstudio> [--live] [--origin <url>]
 *   node --import tsx packages/mcp-helper/src/cli.ts --projekt <datei.lvstudio>
 *
 * stdout carries MCP messages only; everything else goes to stderr.
 */
import * as fs from 'node:fs';
import { startHelper } from './helper.js';

const HELP = `lv-studio-mcp — LV-Studio für Claude (MCP über stdio)

  --projekt <pfad>   die .lvstudio-Datei (auch .lvprojekt; wird nur gelesen)
  --live             lokalen Endpunkt für die Seite starten (127.0.0.1, Zufallsport, Token)
  --origin <url>     zusätzlich erlaubter Seiten-Ursprung (neben file:// = "null")
  --hilfe            diese Hilfe
`;

function parseArgs(argv: string[]): {
  projekt?: string;
  live: boolean;
  origin?: string;
  hilfe: boolean;
} {
  const out: { projekt?: string; live: boolean; origin?: string; hilfe: boolean } = {
    live: false,
    hilfe: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--projekt') out.projekt = argv[++i];
    else if (a?.startsWith('--projekt=')) out.projekt = a.slice(10);
    else if (a === '--live') out.live = true;
    else if (a === '--origin') out.origin = argv[++i];
    else if (a?.startsWith('--origin=')) out.origin = a.slice(9);
    else if (a === '--hilfe' || a === '--help' || a === '-h') out.hilfe = true;
    else {
      process.stderr.write(`lv-studio-mcp: unbekanntes Argument ${a}\n${HELP}`);
      process.exit(2);
    }
  }
  return out;
}

async function main(): Promise<void> {
  const a = parseArgs(process.argv.slice(2));
  if (a.hilfe) {
    process.stderr.write(HELP);
    return;
  }
  if (!a.projekt) {
    process.stderr.write(`lv-studio-mcp: --projekt fehlt\n${HELP}`);
    process.exit(2);
  }
  if (!fs.existsSync(a.projekt)) {
    process.stderr.write(`lv-studio-mcp: Projektdatei ${a.projekt} nicht gefunden\n`);
    process.exit(2);
  }
  if (a.origin && !/^https?:\/\/[^/]+$/.test(a.origin)) {
    process.stderr.write(
      'lv-studio-mcp: --origin muss die Form http://host:port haben (ohne Pfad)\n',
    );
    process.exit(2);
  }
  const helper = await startHelper({
    projekt: a.projekt,
    ein: process.stdin,
    aus: process.stdout,
    live: a.live,
    ...(a.origin ? { origin: a.origin } : {}),
  });
  process.stderr.write(
    `lv-studio-mcp: bereit — ${helper.pfade.projekt} (nur lesen), Vorschläge in ${helper.pfade.vorschlaege}\n`,
  );
  const stop = async () => {
    await helper.schliessen();
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  // The stdio spec's shutdown signal: stdin closes.
  await helper.beendet;
  await stop();
}

main().catch((e) => {
  process.stderr.write(`lv-studio-mcp: ${(e as Error).stack ?? e}\n`);
  process.exit(1);
});
