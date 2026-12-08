import { AI_PROFILES, type AiBlockId } from '../ai-blocks.js';
import type { BlockHelp, CatalogueBlockDefinition } from '../catalogue.js';

export function aiBlock<Id extends AiBlockId>(id: Id, code: string, name: string, help: BlockHelp): CatalogueBlockDefinition<Id> {
  const p = AI_PROFILES[id];
  return {
    id,
    name,
    description: `Rechnet ${p.computesWhere}. Verlässt den Rechner: ${p.leaves}.`,
    // No family: the AI blocks stand together in the group „KI (geplant)“ at the end of „Baustein einfügen“.
    family: null,
    role: 'uebersetzer',
    code,
    help,
    // Not a link of the chain: no ports, never runs, it switches the chat on.
    stationGroup: { group: null, reason: 'An AI block is not a link of the chain (0038), so not a station.' },
    status: 'planned', // noch nicht gebaut
    // No phase: a chat helps in every Spur.
    inputs: [],
    outputs: [],
    contains: [
      `Braucht: ${p.needs}`,
      p.stage === 'vorschau' ? `Vorschau: ${p.reason}` : `Geplant: ${p.reason}`,
      'Schlägt nur vor: keine Menge, keine Bestätigung, kein Export, kein Löschen (0013)',
      'Jeder Vorschlag wird einzeln bestätigt oder abgelehnt und steht im Protokoll',
    ],
  };
}
