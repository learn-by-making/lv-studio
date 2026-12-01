import type { BlockDefinition } from './catalogue.js';
import type { Workflow } from './workflow.js';

/**
 * The AI blocks (decisions 0013 and 0038).
 *
 * An AI block carries nothing on a wire: it does not produce rooms or
 * positions, it **enables** a chat whose model calls the command layer
 * (`packages/befehle`). So all four have no ports and never run inside
 * `runWorkflow()` — and all four are `available: false` in the catalogue
 * sense, because none of them is a link of the chain that executes.
 *
 * What the chat may do is a separate fact, `AiStage`:
 * - `vorschau` — the code path exists and can be tried (KI lokal: the Ollama
 *   adapter, the chat loop and the evaluation harness; Claude über MCP: the
 *   proposal file and its reader). Whether a page from `file://` reaches the
 *   runtime is an open test (decision 0038), so it is not called „verfügbar".
 * - `geplant` — no runtime at all yet (KI winzig, Langdock).
 *
 * Each description says **where it computes and what leaves the machine**.
 * That sentence is the promise of the block, so it is written where the
 * planner switches the block on, not in a global setting.
 */

export type AiBlockId = 'ki-winzig' | 'ki-lokal' | 'claude-mcp' | 'langdock';

export type AiStage = 'vorschau' | 'geplant';

export interface AiProfile {
  id: AiBlockId;
  /** Where the model computes. */
  computesWhere: string;
  /** What leaves the computer. „nichts" only where that is literally true. */
  leaves: string;
  /** What has to be there for it to work. */
  needs: string;
  stage: AiStage;
  /** Why it is a preview or only planned, in one sentence. */
  reason: string;
  /** Does the chat window live inside LV-Studio (local models) or in Claude's own app? */
  chatPlace: 'in-lv-studio' | 'in-claude' | 'in-langdock';
}

export const AI_PROFILES: Readonly<Record<AiBlockId, AiProfile>> = {
  'ki-winzig': {
    id: 'ki-winzig',
    computesWhere: 'in der Seite, über WebGPU',
    leaves: 'nichts',
    needs: 'Modellgewichte einmal als Datei gewählt (0,3–2 GB), ein Browser mit WebGPU',
    stage: 'geplant',
    reason:
      'Noch keine Laufzeit im Browser; Gewichte aus dem Netz zu laden bräche die Kein-Netz-Regel (Entscheidung 0001), und ob ein kleines Modell reicht, misst erst der Eval-Harness.',
    chatPlace: 'in-lv-studio',
  },
  'ki-lokal': {
    id: 'ki-lokal',
    computesWhere: 'Ollama oder llama.cpp auf diesem Rechner oder einem Rechner mit Grafikkarte im Büronetz',
    leaves:
      'nichts, solange der Dienst auf diesem Rechner läuft; über das Büronetz verlässt es den Rechner, bleibt aber im Büro',
    needs: 'einen laufenden lokalen Dienst mit genug Grafikspeicher, als Adresse eingetragen',
    stage: 'vorschau',
    reason:
      'Adapter, Chat-Schleife und Messung sind gebaut; ob die Seite aus file:// den Dienst auf localhost erreicht (OLLAMA_ORIGINS, Chrome Local Network Access), ist noch nicht auf beiden Rechnern getestet.',
    chatPlace: 'in-lv-studio',
  },
  'claude-mcp': {
    id: 'claude-mcp',
    computesWhere: 'in Claude (Desktop oder Code), mit dem eigenen Abo',
    leaves: 'was Claude über die Befehle aus dem Projekt liest',
    needs: 'Claude Desktop oder Claude Code und den kleinen Begleitprozess (MCP-Helfer)',
    stage: 'vorschau',
    reason:
      'Befehle und Vorschlagsdatei sind gebaut; der Begleitprozess entsteht gerade, und LV-Studio übernimmt nur, was hier einzeln bestätigt wird.',
    chatPlace: 'in-claude',
  },
  langdock: {
    id: 'langdock',
    computesWhere: 'bei Langdock (Cloud oder selbst betrieben)',
    leaves: 'die Projektdaten, die Langdock über die Befehle abruft',
    needs: 'einen MCP-Server, den Langdock über eine Web-Adresse erreicht',
    stage: 'geplant',
    reason:
      'Langdock erreicht nur entfernte MCP-Server; die Frage nach einem gesicherten, erreichbaren Server ist offen.',
    chatPlace: 'in-langdock',
  },
};

function block(id: AiBlockId, name: string, icon: string): BlockDefinition {
  const p = AI_PROFILES[id];
  return {
    id,
    name,
    description: `Rechnet ${p.computesWhere}. Verlässt den Rechner: ${p.leaves}.`,
    maturity: 'experimental',
    available: false,
    icon,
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

export const AI_BLOCKS: readonly BlockDefinition[] = [
  block('ki-winzig', 'KI winzig (im Browser)', 'sliders'),
  block('ki-lokal', 'KI lokal (Ollama / llama.cpp)', 'sliders'),
  block('claude-mcp', 'Claude über MCP', 'sliders'),
  block('langdock', 'Langdock (remote)', 'sliders'),
];

export const AI_BLOCK_IDS: readonly AiBlockId[] = [
  'ki-winzig',
  'ki-lokal',
  'claude-mcp',
  'langdock',
];

export function isAiBlock(definition: string): definition is AiBlockId {
  return (AI_BLOCK_IDS as readonly string[]).includes(definition);
}

/** A stack, structurally — `packages/stapel` depends on this package, not the other way round. */
export interface WithTracks {
  tracks: readonly { id: string; workflow: Workflow }[];
}

export interface AiStatus {
  /** True when at least one AI block sits in the workflow (or any Spur's): only then is there a chat. */
  active: boolean;
  /** The AI blocks found, with the Spur they sit in (null for a single workflow). */
  blocks: { id: AiBlockId; track: string | null; stage: AiStage }[];
  /** True when one of them can be tried (stand `vorschau`). */
  chatPossible: boolean;
  /** One German line for the chat header. */
  text: string;
}

/**
 * Whether the chat is shown. Decision 0038: the chat appears only when an AI block
 * is part of the workflow; without one there is no chat, no AI setting,
 * nothing. Takes one workflow or a whole stack.
 */
export function aiActive(quelle: Workflow | WithTracks): AiStatus {
  const workflows: { track: string | null; workflow: Workflow }[] =
    'tracks' in quelle
      ? quelle.tracks.map((s) => ({ track: s.id, workflow: s.workflow }))
      : [{ track: null, workflow: quelle }];
  const blocks: AiStatus['blocks'] = [];
  for (const { track: spur, workflow } of workflows) {
    for (const b of workflow.blocks) {
      if (isAiBlock(b.definition)) {
        blocks.push({ id: b.definition, track: spur, stage: AI_PROFILES[b.definition].stage });
      }
    }
  }
  const chatPossible = blocks.some((b) => b.stage === 'vorschau');
  const names = [...new Set(blocks.map((b) => AI_BLOCKS.find((d) => d.id === b.id)?.name))];
  const text =
    blocks.length === 0
      ? 'Kein KI-Baustein im Workflow: kein Chat.'
      : chatPossible
        ? `${names.join(', ')} — Vorschau: Vorschläge werden einzeln bestätigt.`
        : `${names.join(', ')} — geplant, auf diesem Stand nicht verfügbar.`;
  return { active: blocks.length > 0, blocks: blocks, chatPossible: chatPossible, text };
}

/* ------------------------------------------------------------ hardware */

export type Quantisation = 'q4' | 'q8' | 'fp16';

/** Bytes per parameter: Q4_K_M ≈ 0,56, Q8 ≈ 1,0, fp16 = 2,0. */
export const BYTES_PER_PARAMETER: Readonly<Record<Quantisation, number>> = {
  q4: 0.56,
  q8: 1.0,
  fp16: 2.0,
};

/** KV cache by context length, in GB (§3.4: „1–3 GB je nach Kontextlänge"). */
export const KV_CACHE_GB = { kurz: 1, mittel: 2, lang: 3 } as const;

export interface ModelNeed {
  /** Model size in billions of parameters. */
  parameterBn: number;
  quantisation: Quantisation;
  context: keyof typeof KV_CACHE_GB;
}

/** Graphics memory a model needs, in GB, rounded up to 0,1. A rule of thumb, and it says so. */
export function vramNeed(m: ModelNeed): number {
  const gb = m.parameterBn * BYTES_PER_PARAMETER[m.quantisation] + KV_CACHE_GB[m.context];
  return Math.ceil(gb * 10) / 10;
}

export interface HardwareHint {
  /** `null`: the available memory is not known — not a „yes". */
  available: boolean | null;
  neededGb: number;
  presentGb: number | null;
  text: string;
}

const gb = (n: number): string => `${n.toLocaleString('de-DE', { maximumFractionDigits: 1 })} GB`;

/**
 * Compare what a model needs with what the machine has. Unknown memory stays
 * unknown („mit nvidia-smi prüfen"), never a quiet yes; too little memory is
 * „auf diesem Rechner nicht verfügbar", the same mechanism as a planned block.
 */
export function hardwareHint(neededGb: number, presentGb: number | null): HardwareHint {
  if (presentGb === null) {
    return {
      available: null,
      neededGb: neededGb,
      presentGb: presentGb,
      text: `Braucht etwa ${gb(neededGb)} Grafikspeicher; vorhanden: unbekannt (mit nvidia-smi prüfen).`,
    };
  }
  if (neededGb > presentGb) {
    return {
      available: false,
      neededGb: neededGb,
      presentGb: presentGb,
      text: `Auf diesem Rechner nicht verfügbar: braucht etwa ${gb(neededGb)}, vorhanden ${gb(presentGb)}.`,
    };
  }
  const tight = presentGb - neededGb < 1;
  return {
    available: true,
    neededGb: neededGb,
    presentGb: presentGb,
    text: tight
      ? `Passt knapp: braucht etwa ${gb(neededGb)} von ${gb(presentGb)} — wenig Kontext.`
      : `Passt: braucht etwa ${gb(neededGb)} von ${gb(presentGb)}.`,
  };
}

/** Two example machines for the block's detail panel: graphics memory in GB. */
export const KNOWN_COMPUTERS = [
  { name: 'Rechner mit kleiner Grafikkarte', vramGb: 8 },
  { name: 'leistungsstarker Rechner im Büronetz', vramGb: 32 },
] as const;
