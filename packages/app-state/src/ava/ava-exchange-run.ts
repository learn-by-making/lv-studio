import { type AvaProtocolData, readProtocol } from '@lv-studio/ava-austausch';
import type { ProjectStack } from '@lv-studio/stapel';

/*
 * What the runner of „AVA-Datenaustausch“ (`blocks/ava-austausch.ts`) shares with the store actions
 * in ava-exchange.ts. A leaf: ava-exchange.ts reaches blocks/index.ts at runtime (through
 * source-loaded.ts), so a block file that imported it from there would close a cycle.
 */

/** The log in a stack; a broken one is refused, never repaired. */
export function avaProtocolFrom(stack: ProjectStack): AvaProtocolData | { fehler: string } {
  const raw = (stack.tools as Record<string, unknown>).ava;
  const r = readProtocol(raw);
  return r.ok ? r.wert : { fehler: r.grund };
}
