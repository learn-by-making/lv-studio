import { z } from 'zod';

/**
 * Where an AI proposal came from (decisions 0013, 0038).
 *
 * The four paths of decision 0038 plus Langdock (later). A path is part of
 * the claim a proposal makes: „KI winzig" computed in the page and nothing
 * left the machine; „Claude über MCP" means Claude read from the project. The
 * planner must be able to tell which, wherever the proposal turns up.
 *
 * Not part of the `.gbn` schema: open proposals live in the proposal file
 * (`lvstudio-vorschlaege/1`), and an accepted rule value carries this as
 * `ConfirmableValue.ki` inside the opaque module settings.
 */
export const aiPaths = ['ki-winzig', 'ki-lokal', 'claude-mcp', 'langdock'] as const;
export const AiPath = z.enum(aiPaths);
export type AiPath = z.infer<typeof AiPath>;

export const AI_PATH_LABEL: Readonly<Record<AiPath, string>> = {
  'ki-winzig': 'KI winzig',
  'ki-lokal': 'KI lokal',
  'claude-mcp': 'Claude über MCP',
  langdock: 'Langdock',
};

export const AiProvenance = z.object({
  path: AiPath,
  /** The model as the runtime names it, e.g. `llama3.2:3b`. Empty when unknown — never guessed. */
  model: z.string(),
  /** ISO timestamp of the proposal. */
  at: z.string(),
});
export type AiProvenance = z.infer<typeof AiProvenance>;

export function isAiPath(value: unknown): value is AiPath {
  return typeof value === 'string' && (aiPaths as readonly string[]).includes(value);
}

/** „KI lokal (llama3.2)" — the subject of every log line about an AI action. */
export function aiProvenanceText(h: Pick<AiProvenance, 'path' | 'model'>): string {
  const label = AI_PATH_LABEL[h.path];
  return h.model.trim() ? `${label} (${h.model.trim()})` : `${label} (Modell unbekannt)`;
}
