/**
 * The helper's files next to the project. The project file itself is only
 * ever **read**; the helper writes exactly three other files:
 *
 *   <projekt>.vorschlaege.json      proposals, `lvstudio-vorschlaege/1`, atomic
 *   <projekt>.mcp-protokoll.jsonl   one line per call, append-only
 *   <projekt>.mcp-verbindung.json   address + token of the live endpoint (only with --live)
 */
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { type ProjectStack, parse } from '@lv-studio/stapel';
import { PROPOSAL_FORMAT, type CommandProposal, type ProposalFile } from './interface.js';

export interface Paths {
  projekt: string;
  vorschlaege: string;
  protokoll: string;
  verbindung: string;
}

/** `Lindenhof.lvstudio` → `Lindenhof.lvstudio.vorschlaege.json` etc., in the same folder. */
export function pathsFor(projectPath: string): Paths {
  const p = path.resolve(projectPath);
  return {
    projekt: p,
    vorschlaege: `${p}.vorschlaege.json`,
    protokoll: `${p}.mcp-protokoll.jsonl`,
    verbindung: `${p}.mcp-verbindung.json`,
  };
}

/** Read and parse the project. Read-only: the file is opened with flag 'r' and nothing else. */
export function readProject(projectPath: string): ProjectStack {
  return parse(fs.readFileSync(projectPath, { encoding: 'utf8', flag: 'r' }));
}

export class ProposalFileError extends Error {
  override name = 'VorschlagsdateiFehler';
}

/** Read the proposal file. Missing file = no proposals. A foreign or broken file is refused, never overwritten. */
export function readProposals(file: string): CommandProposal[] {
  let raw: string;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ProposalFileError(
      `Die Vorschlagsdatei ${file} ist kein gültiges JSON und wird nicht überschrieben.`,
    );
  }
  const d = data as Partial<ProposalFile>;
  if (d?.format !== PROPOSAL_FORMAT || !Array.isArray(d.vorschlaege)) {
    throw new ProposalFileError(
      `Die Datei ${file} hat nicht das Format ${PROPOSAL_FORMAT} und wird nicht überschrieben.`,
    );
  }
  return d.vorschlaege;
}

/**
 * Write `inhalt` to `ziel` atomically: a temp file in the same folder, then
 * rename. A reader sees the old or the new file, never half of one. Windows
 * can refuse the rename for a moment while another process has the file
 * open; that is retried briefly.
 */
export function writeAtomic(target: string, content: string): void {
  const tmp = path.join(
    path.dirname(target),
    `.${path.basename(target)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`,
  );
  fs.writeFileSync(tmp, content, { encoding: 'utf8', flag: 'wx' });
  for (let attempt = 0; ; attempt++) {
    try {
      fs.renameSync(tmp, target);
      return;
    } catch (e) {
      const code = (e as NodeJS.ErrnoException).code;
      if (attempt < 10 && (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY')) {
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
        continue;
      }
      try {
        fs.unlinkSync(tmp);
      } catch {
        // nothing to clean up
      }
      throw e;
    }
  }
}

/**
 * Append proposals: re-read, add those whose id is not there yet, write
 * atomically. The id is derived from command, target and value, so the same
 * proposal sent twice is written once.
 */
export function appendProposals(
  paths: Paths,
  project: { id: string; name: string },
  newOnes: readonly CommandProposal[],
): { alle: CommandProposal[]; geschrieben: CommandProposal[] } {
  if (path.resolve(paths.vorschlaege) === path.resolve(paths.projekt)) {
    throw new ProposalFileError('Die Vorschlagsdatei darf nicht die Projektdatei sein.');
  }
  const existing = readProposals(paths.vorschlaege);
  const ids = new Set(existing.map((v) => v.id));
  const written = newOnes.filter((v) => !ids.has(v.id) && ids.add(v.id));
  const all = [...existing, ...written];
  if (written.length === 0) return { alle: all, geschrieben: written };
  const file: ProposalFile = {
    format: PROPOSAL_FORMAT,
    projekt: { id: project.id, name: project.name, datei: path.basename(paths.projekt) },
    vorschlaege: all,
  };
  writeAtomic(
    paths.vorschlaege,
    `${JSON.stringify(file, null, 2)}
`,
  );
  return { alle: all, geschrieben: written };
}

export interface ProtocolEntry {
  am: string;
  methode: string;
  werkzeug?: string;
  argumente?: unknown;
  ergebnis: 'ok' | 'fehler' | 'abgelehnt';
  grund?: string;
  vorschlaege?: string[];
}

/** Append one line to the call log. Never throws: a full disk must not stop answering Claude. */
export function log(file: string, e: ProtocolEntry): void {
  try {
    fs.appendFileSync(file, `${JSON.stringify(e)}\n`, 'utf8');
  } catch (err) {
    process.stderr.write(`lv-studio-mcp: Protokoll nicht schreibbar: ${(err as Error).message}\n`);
  }
}

/**
 * Watch the project file and call `neuLaden` after it settled. Watches the
 * folder, not the file: programs that save by writing a new file and renaming
 * it would otherwise end a file watch on the first save.
 */
export function watchProject(
  projectPath: string,
  loadNew: () => void,
  restMs = 150,
): () => void {
  const name = path.basename(projectPath);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const watcher = fs.watch(path.dirname(projectPath), { persistent: false }, (_kind, file) => {
    if (file !== null && file.toString() !== name) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(loadNew, restMs);
  });
  watcher.on('error', (e) =>
    process.stderr.write(`lv-studio-mcp: Beobachtung beendet: ${e.message}\n`),
  );
  return () => {
    if (timer) clearTimeout(timer);
    watcher.close();
  };
}
