import type { Manifest } from './manifest.js';

/**
 * A Vergabeeinheit renamed after its folder was given (`manifest.gewerkOrdner` names folders by the
 * VE's name). `planFiling` moves its files into the folder of the new name, file by file, when it is
 * given the renames and the paths in the folder.
 */
export interface TradeRename {
  /** The name the manifest knows the folder by. */
  alt: string;
  /** The VE's name now. */
  neu: string;
  /** Its Los now, for the new folder's name. */
  losNr?: string;
}

/** A Workflow (Spur) of the project now, with the name and Los of its Vergabeeinheit. */
export interface CurrentTrade {
  spur: string;
  gewerk: string;
  losNr?: string;
}

/**
 * The renames the manifest has not followed yet. The manifest keeps no VE id, so a folder's VE is
 * found by the Spuren of its files: a `gewerkOrdner` name that no VE has any more, whose files all
 * belong to Spuren of one VE, is that VE's old name. Nothing is changed here; a name whose files
 * name no Spur, or Spuren of several VEs, is left as it is.
 */
export function renamedTrades(manifest: Manifest | null, current: readonly CurrentTrade[]): TradeRename[] {
  if (!manifest) return [];
  const names = new Set(current.map((c) => c.gewerk));
  const bySpur = new Map(current.map((c) => [c.spur, c]));
  const out: TradeRename[] = [];
  for (const alt of Object.keys(manifest.gewerkOrdner)) {
    if (names.has(alt)) continue;
    const now = new Map<string, CurrentTrade>();
    for (const d of manifest.dateien) {
      if (d.gewerk !== alt || !d.spur) continue;
      const c = bySpur.get(d.spur);
      if (c) now.set(c.gewerk, c);
    }
    const [only] = now.values();
    if (now.size !== 1 || !only) continue;
    out.push({ alt, neu: only.gewerk, ...(only.losNr?.trim() ? { losNr: only.losNr } : {}) });
  }
  return out;
}
